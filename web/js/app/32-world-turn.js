  /* ------------------------------------------------------------------ */
  /* World DM (DM2)                                                     */
  /* ------------------------------------------------------------------ */

  function parseToolArguments(call) {
    let args = call?.function?.arguments ?? call?.arguments ?? {};
    if (typeof args === 'string') {
      try {
        args = args.trim() ? JSON.parse(args) : {};
      } catch (e) {
        return { error: e };
      }
    }
    if (!args || typeof args !== 'object') args = {};
    return { args };
  }

  function worldTurnUserMessage(reason) {
    return [
      '执行一次世界回合。',
      reason ? `触发原因：${reason}` : '',
      '',
      '请先读取世界日志，然后推进世界层：时间、天气、NPC 远行动、clocks、flags、世界事件。',
      '不要写玩家对话，不要裁决局部战斗，不要改 PC 的 HP/背包/记忆。',
      '结束前必须调用 world_brief，写 2–5 句给 DM1 的简报。'
    ].filter(Boolean).join('\n');
  }

  async function runWorldTurn(options) {
    const opts = options || {};
    if (!APP.game) return { ok: false, error: '没有正在进行的战役' };
    const profile = DnD.ApiConfig.resolve(worldDmBinding());
    if (!profile) return { ok: false, error: '世界 DM 模型未配置' };
    const reasoningCalls = [];
    let reasoningRecorded = false;
    const recordWorldReasoning = (target) => {
      if (reasoningRecorded) return null;
      reasoningRecorded = true;
      try {
        return DnD.recordReasoningTrace(target, {
          actor: 'dm2',
          actorName: 'DM2',
          threadId: target?.state?.activeThreadId || '',
          roundId: '',
          model: profile.model,
          provider: profile.provider,
          day: target?.state?.world?.day || 1,
          minute: target?.state?.world?.minute || 0,
          calls: reasoningCalls
        });
      } catch (err) {
        console.warn('reasoning trace failed', err);
        return null;
      }
    };
    const settings = APP.settings;
    const beforeClock = DnD.worldClockSnapshot(APP.game.state.world);
    const working = DnD.deepClone(APP.game);
    const worldTurnBudget = { events: 0 };
    const signal = opts.signal || APP.abort?.signal;
    let mode = profile.toolMode === 'text' ? 'text' : 'native';
    const buildMessages = (textMode) => [
      {
        role: 'system',
        content: DnD.buildWorldDMSystemPrompt({
          game: working,
          content: contentForGame(working),
          settings,
          textMode
        })
      },
      {
        role: 'user',
        content: opts.timeSkip
          ? DnD.buildTimeSkipUserMessage(opts.timeSkip)
          : worldTurnUserMessage(opts.reason)
      }
    ];
    let apiMessages = buildMessages(mode === 'text');
    let finalText = null;
    let iterations = 0;
    let briefed = false;
    let fallbackNotified = false;
    const maxIterations = DnD.clamp(DnD.intOr(settings.maxWorldToolIterations, 12), 1, 20);

    try {
      while (iterations < maxIterations) {
        if (signal?.aborted) {
          const err = new Error('aborted');
          err.kind = 'aborted';
          throw err;
        }
        setBusyLabel(`世界状态推进…（第 ${iterations + 1} 步）`);
        let result;
        try {
          result = await DnD.API.chat(profile, apiMessages, {
            tools: mode === 'native' ? DnD.WORLD_TOOLS : null,
            signal,
            maxTokens: profile.maxTokens || 2200
          });
        } catch (err) {
          if (mode === 'native' && profile.toolMode === 'auto' && isToolsUnsupported(err) && iterations === 0) {
            mode = 'text';
            apiMessages = buildMessages(true);
            if (!fallbackNotified) {
              fallbackNotified = true;
              toast('世界 DM 不支持原生工具调用，已切换为文本工具协议');
            }
            continue;
          }
          throw err;
        }
        DnD.addApiUsage(APP.game, 'worldDm', result.usage);
        if (Array.isArray(result.reasoning) && result.reasoning.length) {
          reasoningCalls.push({ phase: 'main', finishReason: result.finishReason || '', reasoning: result.reasoning });
        }

        if (mode === 'native') {
          if (result.toolCalls?.length) {
            apiMessages.push({ role: 'assistant', content: result.content || null, tool_calls: result.toolCalls });
            for (const call of result.toolCalls) {
              const name = call.function?.name || call.name || '';
              const parsed = parseToolArguments(call);
              const res = parsed.error
                ? { ok: false, result: `ERROR: ${name} 的参数不是合法 JSON：${parsed.error.message}` }
                : DnD.executeWorldTool(working, name, parsed.args, { content: contentForGame(working), settings, worldTurn: true, worldTurnBudget, timeSkip: !!opts.timeSkip });
              if (name === 'world_brief' && res.ok && !opts.timeSkip) briefed = true;
              apiMessages.push({ role: 'tool', tool_call_id: call.id, content: res.result });
            }
            iterations++;
            if (briefed) {
              finalText = working.worldBrief?.text || '';
              break;
            }
            continue;
          }
          finalText = DnD.stripReasoningText(result.content || '');
        } else {
          const parsed = extractTextToolCalls(result.content || '');
          if (parsed.calls.length) {
            apiMessages.push({ role: 'assistant', content: result.content || '' });
            const results = [];
            for (const call of parsed.calls) {
              const name = call.function?.name || call.name || '';
              const args = parseToolArguments(call);
              const res = args.error
                ? { ok: false, result: `ERROR: ${name} 的参数不是合法 JSON：${args.error.message}` }
                : DnD.executeWorldTool(working, name, args.args, { content: contentForGame(working), settings, worldTurn: true, worldTurnBudget, timeSkip: !!opts.timeSkip });
              if (name === 'world_brief' && res.ok && !opts.timeSkip) briefed = true;
              results.push(res.result);
            }
            apiMessages.push({
              role: 'user',
              content: `[世界工具结果]\n${results.join('\n\n')}\n\n继续。不要重复已经成功的调用；结束时必须调用 world_brief。`
            });
            iterations++;
            if (briefed) {
              finalText = working.worldBrief?.text || '';
              break;
            }
            continue;
          }
          if (parsed.hadBlock) {
            apiMessages.push({ role: 'assistant', content: result.content || '' });
            apiMessages.push({ role: 'user', content: `[系统] 工具块解析失败：${parsed.error || 'JSON 格式错误'}。请只输出合法的 dnd-tool JSON，或直接叙述。` });
            iterations++;
            continue;
          }
          finalText = DnD.stripReasoningText(result.content || '');
        }
        if (finalText != null) break;
        throw new Error('世界 DM 返回了空内容');
      }

      if (finalText == null) {
        // world_brief is the terminal action. If the model spent its last tool
        // round on it, use the brief as the turn summary instead of failing and
        // replaying the whole world turn.
        if (working.worldBrief?.text) {
          finalText = working.worldBrief.text;
        } else {
          // The model used its whole tool budget without a brief. Ask once more
          // without tools so the already-applied world changes can still commit;
          // discarding the turn here would replay every mutation next time.
          setBusyLabel('世界引擎正在收尾…');
          const closing = await DnD.API.chat(profile, [
            ...apiMessages,
            {
              role: 'user',
              content: opts.timeSkip
                ? '[系统] 工具轮次已经用完。请不要再调用任何工具。用 2–5 句写出这次时间跳跃的最终结果；如果无法结算，明确说明原因。'
                : '[系统] 工具轮次已经用完。请不要再调用任何工具。用 2–5 句写出本轮世界简报，只写已经通过工具确认的变化，不要编造未写入的世界状态。'
            }
          ], { tools: null, signal, maxTokens: profile.maxTokens || 2200 });
          DnD.addApiUsage(APP.game, 'worldDm', closing.usage);
          if (Array.isArray(closing.reasoning) && closing.reasoning.length) {
            reasoningCalls.push({ phase: 'closing', finishReason: closing.finishReason || '', reasoning: closing.reasoning });
          }
          finalText = DnD.stripReasoningText(closing.content || '')
            .replace(/```(?:dnd-tool|tool)\s*\n[\s\S]*?```/gi, '')
            .replace(/<dnd-tool>[\s\S]*?<\/dnd-tool>/gi, '')
            .trim();
          if (!finalText) throw new Error('世界回合达到工具循环上限');
          DnD.executeWorldTool(working, 'world_brief', { text: finalText }, {
            content: contentForGame(working),
            settings,
            worldTurn: true,
            timeSkip: !!opts.timeSkip
          });
        }
      }

      if (opts.timeSkip) {
        const record = (working.timeSkips || []).find((skip) => skip.id === opts.timeSkip.id);
        if (!record || record.status === 'pending') {
          throw new Error('世界 DM 没有调用 time_skip_result 结算时间跳跃');
        }
      }

      const problems = DnD.validateWorldState(working, { beforeClock });
      if (problems.length) throw new Error(`世界状态校验失败：${problems.join('；')}`);

      const every = DnD.clamp(DnD.intOr(settings.worldTurnEveryBeats, 4), 1, 20);
      working.worldTurnDue = { due: false, reasons: [], requestedAt: null };
      working.state.world.lastWorldTurnBeat = working.state.world.beat;
      working.state.world.lastWorldTurnDay = working.state.world.day;
      working.state.world.nextWorldTurnBeat = working.state.world.beat + every;
      working.state.world.lastWorldTurnAt = DnD.nowIso();
      if (!working.worldBrief?.text && finalText) {
        working.worldBrief = DnD.normalizeWorldBrief({
          text: finalText,
          at: DnD.worldClockSnapshot(working.state.world),
          updatedAt: DnD.nowIso()
        });
      }
      DnD.appendWorldTurn(working, {
        summary: finalText || (opts.timeSkip ? '时间跳跃结算' : '世界回合'),
        kind: opts.timeSkip ? 'time-skip' : 'world'
      });
      DnD.touchGame(working);
      APP.game = working;
      recordWorldReasoning(working);
      scheduleSave();
      renderLive();
      return { ok: true, text: finalText || '', brief: APP.game.worldBrief?.text || '' };
    } catch (err) {
      recordWorldReasoning(APP.game);
      if (reasoningCalls.length) scheduleSave();
      if (err?.kind === 'aborted' || err?.name === 'AbortError') {
        return { ok: false, error: 'aborted', aborted: true };
      }
      return { ok: false, error: DnD.API.friendlyError(err) };
    }
  }

  async function runTimeSkip(request, options) {
    const result = await runWorldTurn({ timeSkip: request, signal: options?.signal, internal: true });
    const record = (APP.game?.timeSkips || []).find((skip) => skip.id === request.id);
    if (!result.ok || !record) {
      if (record && record.status === 'pending') {
        record.status = 'rejected';
        record.summary = `世界引擎无法结算：${result.error || '未知错误'}`;
        record.decisionReason = result.error || '';
        DnD.touchGame(APP.game);
        scheduleSave();
      }
      return `ERROR: 世界引擎无法结算这次时间跳跃：${result.error || '未知错误'}。时间没有推进。`;
    }
    const labels = { approved: '批准', modified: '修改/中断', rejected: '拒绝' };
    const lines = [];
    lines.push(`时间跳跃结果：${labels[record.status] || record.status}`);
    if (record.actualTo) lines.push(`实际结束：${DnD.worldClockText(record.actualTo)}`);
    if (record.interruptedAt) lines.push(`中断于：${DnD.worldClockText(record.interruptedAt)}`);
    lines.push(`结果摘要：${record.summary || (APP.game.worldBrief?.text || '')}`);
    if (record.decisionReason) lines.push(`世界理由：${record.decisionReason}`);
    const brief = APP.game.worldBrief?.text || '';
    if (brief && brief !== record.summary) lines.push(`世界简报：${brief}`);
    lines.push('请只叙述角色能感知到的结果；不要展示世界引擎的推演过程。');
    return lines.join('\n');
  }

