  /* ------------------------------------------------------------------ */
  /* DM turn orchestration                                              */
  /* ------------------------------------------------------------------ */

  function setBusy(busy, label) {
    APP.busy = !!busy;
    APP.busyLabel = label || '';
    syncBusyUi();
    renderChat();
  }

  function setBusyLabel(label) {
    APP.busyLabel = label || '';
    const status = $('#turnStatus');
    if (status) status.textContent = APP.busy ? APP.busyLabel || '处理中…' : '';
    const typing = document.querySelector('.typing-text');
    if (typing) typing.textContent = APP.busyLabel || 'DM 正在思考…';
  }

  function isToolsUnsupported(err) {
    const text = `${err?.status || ''} ${err?.message || ''} ${err?.details || ''}`.toLowerCase();
    if (![400, 404, 405, 422, 501].includes(Number(err?.status))) return false;
    return /tool|function|schema|unsupported|not support|does not support/.test(text);
  }

  function lastAddressedAi(game, threadId) {
    const thread = DnD.threadById(game, threadId)
      || (game.state.threads || []).find((entry) => entry.id === threadId);
    if (!thread) return null;
    const ais = (thread.present || []).filter((id) => {
      const player = game.players[id];
      return player?.controller === 'ai' && player.enabled && !!game.characters[id];
    });
    if (!ais.length) return null;
    const cues = ['向', '对', '跟', '让', '叫', '问', '告诉', '说', '打招呼', '打手势', '示意', '暗示', '看', '盯', '递给', '交给'];
    const addressed = (message) => {
      const raw = String(message.text || '');
      const text = raw.toLowerCase();
      const compact = text.replace(/\s+/g, '');
      const hasCue = cues.some((cue) => raw.includes(cue))
        || /\b(ask|tell|wave|signal|gesture|greet|look|nod|point|give|hand)\b/i.test(raw);
      if (!hasCue) return '';
      return ais.find((id) => {
        const name = String(game.characters[id]?.name || '').toLowerCase();
        const nameCompact = name.replace(/\s+/g, '');
        return (name && text.includes(name))
          || text.includes(id.toLowerCase())
          || (nameCompact && compact.includes(nameCompact));
      }) || '';
    };
    const chat = game.chat || [];
    for (let i = chat.length - 1; i >= 0; i--) {
      const message = chat[i];
      if (message.role !== 'player' || (message.threadId || '') !== threadId) continue;
      const hit = addressed(message);
      if (!hit) continue;
      const name = game.characters[hit]?.name || hit;
      const answered = chat.slice(i + 1).some((entry) => entry.role === 'ai-player'
        && (entry.threadId || '') === threadId
        && (entry.author === name || entry.meta?.characterId === hit));
      if (answered) return null;
      return { id: hit, name, text: String(message.text || ''), ts: message.ts };
    }
    return null;
  }

  function directAiAddressHint(game, threadId) {
    const hit = lastAddressedAi(game, threadId);
    if (!hit) return '';
    return `[系统提示] 玩家最近一次直接指向 AI 玩家 ${hit.name}（${hit.id}）的动作还没有得到该角色的 SAY/DO 回应。如果该角色在场，必须先调用 \`call_player\` / \`ask_party\` 让该角色自己回应；不要替该角色写动作、表情、手势、台词或“没出声”。玩家动作的具体含义没有说明时，先问玩家，或让该角色自己理解。`;
  }

  function aiKnowledgeHint(game, threadId) {
    const hit = lastAddressedAi(game, threadId);
    if (!hit) return '';
    const raw = hit.text;
    const shares = [
      /告诉/, /告知/, /汇报/, /回顾/, /说明/, /解释/, /讲给/, /说给/, /转述/, /分享/,
      /(?:对|跟|向|和).{1,30}(?:说|讲)/,
      /把.{0,30}(?:告诉|说给|讲给)/
    ].some((pattern) => pattern.test(raw));
    if (shares) {
      return `[系统提示] 玩家正在向 AI 玩家 ${hit.name} 明确分享信息。call_player 的 scene 只能加入玩家在这条消息里实际说出的主线事实；不要补充其他主线细节、其他线过程或玩家未说出口的话。${hit.name} 的 memory 也只能记录这些被明确告知的事实。`;
    }
    return `[系统提示] ${hit.name} 没有被明确告知主线发生了什么。call_player 的 scene 只能包含它此刻能感知到的东西；不要概括主线私聊、其他线过程、玩家未说出口的话，也不要用“某某告诉了你”补全。它只能回答自己亲历的支线；如果要它知道主线，玩家必须先在主线里说出来。`;
  }

  function lastPlayerMessage(game, threadId) {
    return [...(game.chat || [])].reverse()
      .find((message) => message.role === 'player' && (message.threadId || '') === threadId) || null;
  }

  function metaQuestionHint(game, threadId, options) {
    const lastPlayer = lastPlayerMessage(game, threadId);
    if (!lastPlayer) return '';
    if (!DnD.isMetaQuestion(lastPlayer.text, lastPlayer.meta)) return '';
    const hint = '[系统提示] 玩家在询问 meta / 当前状态，不是角色行动。只回答该人类角色当前线能感知/已知的信息；不要读取、汇总或复述其他线的摘要、位置、计划、掷骰或过程。不要调用 tick、roll_dice、call_player / ask_party，也不要推进时间、触发检定或新增世界事件。';
    return options?.locked
      ? `${hint}这些工具和任何状态修改在本轮会被系统拒绝。`
      : hint;
  }

  function threadIsolationHint(game, threadId) {
    const current = DnD.threadById(game, threadId);
    if (!current) return '';
    const others = (game.state.threads || []).filter((thread) => thread.id !== current.id && thread.status !== 'closed');
    if (!others.length) return '';
    const list = others.map((thread) => `${thread.name}（${thread.id}）`).join('、');
    return `[系统提示] 当前人类线是「${current.name}」（${current.id}）。其他线（${list}）的聊天、摘要、位置、计划、掷骰和过程只供你保持世界一致性，不得出现在本回合的主线叙述、meta 回答、选项或任务卡里。玩家只知道本线亲历、本线角色明确告知、或经 contact/汇合获得的信息；不要用“你知道的人”汇总其他线。`;
  }

  function sceneTransitionHint(game, threadId) {
    const lastPlayer = [...(game.chat || [])].reverse()
      .find((message) => message.role === 'player' && (message.threadId || '') === threadId);
    if (!lastPlayer || lastPlayer.meta?.ooc) return '';
    const raw = String(lastPlayer.text || '').trim();
    if (!DnD.sceneTransitionIntent(raw)) return '';
    return '[系统提示] 玩家这句话是在移动到新地点。先 `set_scene` 更新当前线地点，再用 `narrate` 写清到达后的地点、光线、声音、气味、在场者和第一眼威胁；然后才 call_player / ask_party。不要让 AI 的 SAY/DO 成为玩家在新场景看到的第一条内容。';
  }

  function crossLineContactHint(game, threadId) {
    const thread = DnD.threadById(game, threadId);
    if (!thread) return '';
    const lastPlayer = [...(game.chat || [])].reverse()
      .find((message) => message.role === 'player' && (message.threadId || '') === threadId);
    if (!lastPlayer) return '';
    const raw = String(lastPlayer.text || '');
    if (!/传讯|送信|写信|信使|心灵|传音|喊话|托人|带话|通知|联系|联络|告诉|告知|对.{1,20}(?:说|讲)|跟.{1,20}(?:说|讲)/.test(raw)) return '';
    const absent = game.state.party
      .map((id) => game.characters[id])
      .filter((ch) => ch && !thread.present.includes(ch.id) && raw.includes(ch.name));
    if (!absent.length) return '';
    const names = absent.map((ch) => ch.name).join('、');
    return `[系统提示] ${names} 不在当前线。跨线联系必须用 \`contact\`：先确认通道（信使/喊话/心灵感应/法器）和即时/延迟；传讯只发送发件人实际说出的内容，不共享聊天或记忆。如果要让对方更新任务，必须用 \`quest_ids\` 附上发件人当前分支的完整任务线，并先确认发件人同意分享完整任务线；不能只发一句“任务完成”就改对方任务，也不能替收件人确认。`;
  }

  function contactQuestHint(game, threadId) {
    const humanId = game.activeCharacterId || activeHumanId();
    if (!humanId) return '';
    const pending = (game.state.dispatches || []).filter((dispatch) => (
      dispatch.toCharacterId === humanId
      && dispatch.status === 'delivered'
      && (dispatch.questSnapshots || []).some((snapshot) => snapshot.confirmation === 'pending')
    ));
    if (!pending.length) return '';
    const lastPlayer = [...(game.chat || [])].reverse()
      .find((message) => message.role === 'player' && (message.threadId || '') === threadId);
    if (!lastPlayer) return '';
    const raw = String(lastPlayer.text || '');
    const acceptText = raw.replace(/不更新|暂不更新|不接受|不确认|不要更新|先不/g, '');
    const accepts = /更新|接受|确认|按这个来|用这条|同意/.test(acceptText);
    const declines = /不更新|暂不|先不|拒绝|保留|不确认|不要更新/.test(raw);
    if (!accepts && !declines) return '';
    const named = pending.some((entry) => (entry.questSnapshots || [])
      .some((snapshot) => snapshot.confirmation === 'pending' && raw.includes(snapshot.title)));
    if (pending.length > 1 && !named && !/全部|所有|都更新/.test(raw)) {
      return '[系统提示] 当前有多条待确认的跨线任务线。先问玩家要更新哪一条/哪些任务，不要替玩家选择，也不要一次接受全部。';
    }
    const dispatch = pending.find((entry) => (entry.questSnapshots || [])
      .some((snapshot) => snapshot.confirmation === 'pending' && raw.includes(snapshot.title)))
      || pending[pending.length - 1];
    const snapshots = (dispatch.questSnapshots || []).filter((snapshot) => snapshot.confirmation === 'pending');
    const matched = snapshots.filter((snapshot) => raw.includes(snapshot.title));
    const ids = (matched.length ? matched : snapshots).map((snapshot) => snapshot.id);
    if (accepts && !declines && snapshots.length > 1 && !matched.length && !/全部|所有|都更新/.test(raw)) {
      return `[系统提示] 这条传讯包含多条任务线（${snapshots.map((snapshot) => snapshot.title).join('、')}）。先问玩家要更新哪几条，或用 \`contact resolve\` 的 snapshot_ids 精确处理；不要默认接受全部。`;
    }
    if (accepts && declines) {
      return `[系统提示] 玩家对跨线任务线的回复同时包含接受和拒绝的措辞。先确认到底更新哪些任务，不要替玩家决定；确认后再用 \`contact resolve\`。`;
    }
    if (accepts) {
      return `[系统提示] 玩家明确确认更新跨线任务线（dispatch ${dispatch.id}）。只在玩家确实接受后调用 \`contact resolve\`：{ dispatch_id:"${dispatch.id}", decision:"accept"${ids.length && matched.length ? `, snapshot_ids:${JSON.stringify(ids)}` : ''} }。不要用 quest update 手工拼接；contact merge 只改玩家这条线。玩家没提到的任务不要自动接受。${pending.length > 1 ? '如果还有别的待确认传讯，逐个处理，不要一次替玩家接受全部。' : ''}`;
    }
    return `[系统提示] 玩家明确表示暂不更新跨线任务线（dispatch ${dispatch.id}）。调用 \`contact resolve\`：{ dispatch_id:"${dispatch.id}", decision:"decline"${ids.length && matched.length ? `, snapshot_ids:${JSON.stringify(ids)}` : ''} }，不要改任务状态，也不要反复追问。`;
  }

  function questOfferHint(game, threadId) {
    const offers = DnD.playerQuestLog(game, activeHumanId(), threadId).offered;
    if (!offers.length) return '';
    const offerTime = offers.reduce((max, quest) => {
      const at = Date.parse(quest.offeredAt || quest.createdAt || '') || 0;
      return Math.max(max, at);
    }, 0);
    const players = [...(game.chat || [])].reverse().filter((message) => {
      if (message.role !== 'player' || message.meta?.ooc || (message.threadId || '') !== threadId) return false;
      const at = Date.parse(message.ts || '') || 0;
      return !offerTime || at >= offerTime;
    });
    let response = null;
    let accepts = false;
    let declines = false;
    for (const message of players) {
      const raw = String(message.text || '');
      if (/\[ooc\]/i.test(raw) || /[?？]|吗|是否|要不要/.test(raw)) continue;
      const acceptText = raw.replace(/不接受|不接|不干|不了/g, '');
      const nextAccepts = /接受|答应|接下|同意|成交|愿意/.test(acceptText);
      const nextDeclines = /拒绝|不接|不接受|不干|算了|放弃|不了/.test(raw);
      if (!nextAccepts && !nextDeclines) continue;
      response = message;
      accepts = nextAccepts;
      declines = nextDeclines;
      break;
    }
    if (!response) return '';
    const text = String(response.text || '');
    const offer = offers.find((quest) => text.includes(quest.title)) || offers[0];
    if (accepts && declines) {
      return `[系统提示] 玩家对任务「${offer.title}」（${offer.id}）的回复同时包含接受和拒绝的措辞。先确认玩家到底选哪个，不要替玩家决定，也不要更新任务状态。`;
    }
    if (accepts) {
      return `[系统提示] 玩家的话里出现接受待决定任务「${offer.title}」（${offer.id}）的表态。如果玩家已经明确接受、没有继续谈条件，用 \`quest update\` 把 status 设为 active；如果还在谈判或确认细节，先让 NPC 回应，不要提前改状态，也不要替玩家决定后续行动。`;
    }
    return `[系统提示] 玩家的话里出现拒绝待决定任务「${offer.title}」（${offer.id}）的表态。如果这是最终拒绝，用 \`quest update\` 把 status 设为 declined 并归档；如果还在谈判或讨价还价，先让 NPC 回应，不要提前归档，也不要强迫或惩罚玩家。`;
  }

  async function runDMTurn(options) {
    if (!APP.game) return;
    const opts = options || {};
    if (APP.busy && !opts.headless) {
      toast('DM 正在说话，等这一回合结束');
      return;
    }
    if (!dmReady()) {
      openApiScreen();
      toast('先配置 DM 模型', 'bad');
      return;
    }
    const turnThreadId = opts.headless
      ? (opts.threadId || APP.game.state.activeThreadId || 'main')
      : playerViewThreadId(APP.game);
    if (!opts.headless) APP.game.state.activeThreadId = turnThreadId;
    const turnThread = DnD.threadById(APP.game, turnThreadId);
    if (turnThread && !opts.headless) {
      // A normal turn that starts after a wait expired must show the wake in
      // this prompt instead of leaving the character parked until the next cycle.
      if (turnThread.kind === 'main') {
        const humanWait = DnD.mainHumanWait(APP.game);
        if (humanWait && DnD.diffWorldClock(turnThread.clock, humanWait.until) <= 0) {
          DnD.finalizeMainWait(APP.game);
        }
      }
      DnD.wakeDueWaits(APP.game, turnThread);
    }
    const lastPlayer = (!opts.headless && !opts.kickoff)
      ? lastPlayerMessage(APP.game, turnThreadId)
      : null;
    const metaLock = lastPlayer
      ? DnD.isMetaQuestion(lastPlayer.text, lastPlayer.meta, { explicit: true })
      : false;
    const metaHint = (!opts.headless && !opts.kickoff)
      ? metaQuestionHint(APP.game, turnThreadId, { locked: metaLock })
      : '';
    // A meta / status question must not trigger new deliveries or world events.
    const delivered = metaHint ? [] : DnD.deliverDueDispatches(APP.game, { threadId: turnThreadId });
    if (delivered.length && !opts.headless) renderChat({ forceScroll: true });
    const directAiHint = (!opts.headless && !opts.kickoff && !metaHint)
      ? directAiAddressHint(APP.game, turnThreadId)
      : '';
    const sceneHint = (!opts.headless && !opts.kickoff && !metaHint)
      ? sceneTransitionHint(APP.game, turnThreadId)
      : '';
    const isolationHint = (!opts.headless && !opts.kickoff && !metaHint)
      ? threadIsolationHint(APP.game, turnThreadId)
      : '';
    const knowledgeHint = (!opts.headless && !opts.kickoff && !metaHint)
      ? aiKnowledgeHint(APP.game, turnThreadId)
      : '';
    const offerHint = (!opts.headless && !opts.kickoff && !metaHint)
      ? questOfferHint(APP.game, turnThreadId)
      : '';
    const contactHint = (!opts.headless && !opts.kickoff && !metaHint)
      ? crossLineContactHint(APP.game, turnThreadId)
      : '';
    const contactUpdateHint = (!opts.headless && !opts.kickoff && !metaHint)
      ? contactQuestHint(APP.game, turnThreadId)
      : '';
    const turnHints = [metaHint, sceneHint, isolationHint, directAiHint, knowledgeHint, offerHint, contactHint, contactUpdateHint].filter(Boolean).join('\n\n');
    APP.lastTurnAborted = false;
    const profile = DnD.ApiConfig.resolve(APP.settings.assignments.dm);
    if (!profile) {
      openApiScreen();
      toast('DM 绑定的供应商不存在，请重新选择', 'bad');
      return;
    }
    let mode = profile.toolMode === 'text' ? 'text' : 'native';
    const limits = { playerCalls: opts.playerCalls || 0, worldTurns: 0, timeSkips: 0, narrations: 0, meta: metaLock };
    const controller = new AbortController();
    APP.abort = controller;
    APP.waitHeartbeat = !!opts.waitHeartbeat;
    setBusy(true, 'DM 正在思考…');

    const turnContent = contentForGame(APP.game);
    let budgetWarned = false;
    const makeTurnContext = (textMode) => {
      const base = { ...APP.settings };
      const limit = DnD.clamp(DnD.intOr(base.contextBudgetTokens, 32000), 8000, 200000);
      const tools = textMode ? null : DnD.DM_TOOLS;
      const toolTokens = tools ? DnD.API.estimateTokens(JSON.stringify(tools)) : 0;
      const extraTokens = (opts.extraUserMessage ? DnD.API.estimateTokens(opts.extraUserMessage) : 0)
        + (turnHints ? DnD.API.estimateTokens(turnHints) : 0);
      const settings = { ...base };
      let system = '';
      let history = [];
      let tokens = 0;
      let degraded = false;
      for (let attempt = 0; attempt < 8; attempt++) {
        system = DnD.buildDMSystemPrompt({
          game: APP.game,
          content: turnContent,
          settings,
          textMode,
          heartbeat: !!opts.headless && !opts.waitHeartbeat,
          waitHeartbeat: !!opts.waitHeartbeat,
          meta: !!metaHint
        });
        history = DnD.buildDMHistory(APP.game, settings, { threadId: turnThreadId });
        tokens = DnD.API.estimateTokens(system)
          + DnD.API.estimateTokens(history.map((m) => String(m.content || '')).join('\n'))
          + toolTokens
          + extraTokens;
        if (tokens <= limit || attempt === 7) break;
        degraded = true;
        if (settings.contentInjection === 'full') {
          settings.contentInjection = 'retrieval';
          if (settings.contextMode === 'full') settings.contextMode = 'standard';
        } else if (settings.worldManifestChars > 2000) {
          settings.worldManifestChars = 2000;
        } else if (settings.worldManifestChars > 1000) {
          settings.worldManifestChars = 1000;
        } else if (settings.worldWorkingSetChars > 2000) {
          settings.worldWorkingSetChars = 2000;
        } else if (settings.worldWorkingSetChars > 1000) {
          settings.worldWorkingSetChars = 1000;
        } else if (settings.sessionTailChars > 800) {
          settings.sessionTailChars = 800;
        } else if (settings.historyLimit > 20) {
          settings.historyLimit = Math.max(20, Math.floor(settings.historyLimit / 2));
        } else if (settings.contextMode !== 'compact') {
          settings.contextMode = 'compact';
        } else if (settings.historyLimit > 4) {
          settings.historyLimit = 4;
        } else {
          break;
        }
      }
      if (degraded) {
        system = DnD.buildDMSystemPrompt({
          game: APP.game,
          content: turnContent,
          settings,
          textMode,
          heartbeat: !!opts.headless && !opts.waitHeartbeat,
          waitHeartbeat: !!opts.waitHeartbeat,
          meta: !!metaHint
        });
        history = DnD.buildDMHistory(APP.game, settings, { threadId: turnThreadId });
        tokens = DnD.API.estimateTokens(system)
          + DnD.API.estimateTokens(history.map((m) => String(m.content || '')).join('\n'))
          + toolTokens
          + extraTokens;
      }
      const over = tokens > limit;
      if (!opts.headless) APP.lastContextUsage = { tokens, limit, degraded, over, mode: settings.contextMode, injection: settings.contentInjection };
      if (degraded && !budgetWarned && !opts.headless) {
        budgetWarned = true;
        toast(over
          ? `上下文仍超出预算：${formatTokenCount(tokens)} / ${formatTokenCount(limit)}，已尽量精简`
          : `上下文超出预算，已自动精简到 ${formatTokenCount(tokens)} / ${formatTokenCount(limit)}`);
      }
      return { system, history, settings, tokens, limit, degraded, over };
    };
    const buildMessages = (textMode) => {
      const ctx = makeTurnContext(textMode);
      const messages = [
        { role: 'system', content: ctx.system },
        ...ctx.history
      ];
      if (opts.extraUserMessage) messages.push({ role: 'user', content: opts.extraUserMessage });
      if (turnHints) {
        const last = messages[messages.length - 1];
        if (last && last.role === 'user') {
          messages[messages.length - 1] = { ...last, content: `${last.content}\n\n${turnHints}` };
        } else {
          messages.push({ role: 'user', content: turnHints });
        }
      }
      return messages;
    };

    let apiMessages = null;
    let finalText = null;
    let turnFailed = false;
    let iterations = 0;
    let fallbackNotified = false;

    try {
      apiMessages = buildMessages(mode === 'text');
      while (iterations < APP.settings.maxToolIterations) {
        if (controller.signal.aborted) {
          const err = new Error('aborted');
          err.kind = 'aborted';
          throw err;
        }
        let result;
        try {
          result = await DnD.API.chat(profile, apiMessages, {
            tools: mode === 'native' ? DnD.DM_TOOLS : null,
            signal: controller.signal
          });
        } catch (err) {
          if (mode === 'native' && profile.toolMode === 'auto' && isToolsUnsupported(err)) {
            mode = 'text';
            // Native tool messages are not valid for a no-tools request. Convert
            // them into plain transcript text so the fallback request is safe.
            apiMessages = apiMessages.map((m) => {
              if (m.role === 'tool') return { role: 'user', content: `[工具结果]\n${m.content}` };
              if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
                const calls = m.tool_calls.map((t) => `[工具调用] ${t.function?.name || '?'}(${t.function?.arguments || '{}'})`).join('\n');
                return { role: 'assistant', content: `${m.content || ''}\n${calls}`.trim() };
              }
              return m;
            });
            apiMessages[0] = { role: 'system', content: makeTurnContext(true).system };
            if (!fallbackNotified) {
              fallbackNotified = true;
              toast('该 API 不支持原生工具调用，已切换为文本工具协议');
            }
            continue;
          }
          throw err;
        }

        if (mode === 'native') {
          if (result.toolCalls?.length) {
            apiMessages.push({ role: 'assistant', content: result.content || null, tool_calls: result.toolCalls });
            for (const call of result.toolCalls) {
              const toolResult = await runToolCall(call, limits);
              apiMessages.push({ role: 'tool', tool_call_id: call.id, content: toolResult });
            }
            iterations++;
            continue;
          }
          finalText = DnD.stripReasoningText(result.content || '');
        } else {
          const parsed = extractTextToolCalls(result.content || '');
          if (parsed.calls.length) {
            apiMessages.push({ role: 'assistant', content: result.content || '' });
            const results = [];
            for (const call of parsed.calls) {
              results.push(await runToolCall(call, limits));
            }
            apiMessages.push({
              role: 'user',
              content: `[工具结果]\n${results.join('\n\n')}\n\n继续。不要重复已经成功的工具调用；不需要工具时直接叙述。`
            });
            iterations++;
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
        throw new Error('模型返回了空内容');
      }

      if (finalText == null || !String(finalText).trim()) {
        // The model spent its entire tool budget without writing the final
        // narration. Give it one last no-tools call so the turn ends with a
        // scene instead of a dead error card.
        setBusyLabel('DM 正在收尾…');
        try {
          const closing = await DnD.API.chat(profile, [
            ...apiMessages,
            {
              role: 'user',
              content: opts.waitHeartbeat
                ? '[系统] 本回合工具轮次已经用完。请不要再调用任何工具，只用文字叙述当前已经发生的结果。不要向玩家提问，不要替玩家行动，也不要以“你做什么？”收尾。'
                : '[系统] 本回合工具轮次已经用完。请不要再调用任何工具，只用文字叙述当前已经发生的结果；如果需要玩家行动，把场景停在安全点并问“你做什么？”。'
            }
          ], { tools: null, signal: controller.signal });
          finalText = DnD.stripReasoningText(closing.content || '')
            .replace(/```(?:dnd-tool|tool)\s*\n[\s\S]*?```/gi, '')
            .replace(/<dnd-tool>[\s\S]*?<\/dnd-tool>/gi, '')
            .trim();
        } catch (err) {
          if (controller.signal.aborted || err?.kind === 'aborted' || err?.name === 'AbortError') throw err;
          // Keep the hard stop below; a failed closing call must not mask the turn.
        }
      }
      if (finalText != null && String(finalText).trim()) {
        DnD.pushChat(APP.game, {
          role: 'dm',
          author: 'DM',
          threadId: turnThreadId,
          text: String(finalText).trim(),
          meta: { model: profile.model, heartbeat: !!opts.headless, closing: true }
        });
      } else {
        DnD.pushChat(APP.game, {
          role: 'error',
          threadId: turnThreadId,
          text: '工具调用循环达到上限，已停止本回合。',
          meta: {
            includeInHistory: false,
            retry: true,
            detail: 'DM 用完了工具轮次，最后的无工具收尾也没有返回可用叙述。可以直接重试，或到设置 → 游戏提高“工具循环上限”。'
          }
        });
      }

      // Safety net: if a tick was scheduled but not resolved inside the tool loop,
      // run the world turn once before releasing the table. Headless side turns
      // never own the world turn; the main line does.
      if (!opts.headless && !metaHint && !controller.signal.aborted && APP.game.worldTurnDue?.due && limits.worldTurns === 0) {
        setBusyLabel('世界状态推进…');
        const world = await runWorldTurn({
          reason: APP.game.worldTurnDue.reasons.join('、'),
          signal: controller.signal,
          internal: true
        });
        if (!world.ok && world.error !== 'aborted') {
          DnD.pushChat(APP.game, {
            role: 'system',
            threadId: turnThreadId,
            text: `世界回合未能结算：${world.error}`,
            meta: { includeInHistory: false }
          });
        }
        setBusyLabel('DM 正在思考…');
      }
    } catch (err) {
      if (controller.signal.aborted || err?.kind === 'aborted' || err?.name === 'AbortError') {
        APP.lastTurnAborted = true;
        DnD.pushChat(APP.game, { role: 'system', threadId: turnThreadId, text: '已停止生成。', meta: { includeInHistory: false } });
      } else {
        turnFailed = true;
        const friendly = DnD.API.friendlyError(err);
        DnD.pushChat(APP.game, {
          role: 'error',
          author: 'system',
          threadId: turnThreadId,
          text: 'DM 调用失败',
          meta: {
            detail: `${friendly}${err?.details ? `\n\n${err.details}` : ''}`,
            retry: true
          }
        });
        toast('DM 调用失败，见聊天中的错误卡', 'bad');
      }
    } finally {
      APP.abort = null;
      APP.waitHeartbeat = false;
      if (!opts.headless && turnThread) {
        for (const id of turnThread.present) delete APP.game.lastWakes[id];
      }
      if (!opts.keepBusy) setBusy(false);
      renderLive({ forceScroll: true });
      await saveGameNow().catch((e) => toast(`保存失败：${e.message}`, 'bad'));
      if (!opts.headless) flushItemIconQueue();
    }

    // Meta / status / recap questions must not advance any clock or wake a
    // side line: the DM prompt already forbids tick/rolls/AI calls for them,
    // and the automatic side cycle has the same rule.
    if (!opts.headless && opts.cycle !== false && !turnFailed && !APP.lastTurnAborted && !metaHint) {
      await runSideLineCycle();
    }
  }

  async function runSideLineCycle() {
    if (!APP.game || APP.cycleRunning) return;

    const settleMainWait = () => {
      const result = DnD.finalizeMainWait(APP.game);
      if (!result) return false;
      scheduleSave();
      renderLive({ forceScroll: true });
      return true;
    };

    if (APP.settings.sideLineCycles === false) {
      settleMainWait();
      return;
    }
    if (!dmReady()) {
      settleMainWait();
      return;
    }

    // A newly created side line skips exactly one cycle attempt. Consume the
    // flag even when no cycle starts, otherwise a single new side line would
    // never become eligible. Sides created during this cycle keep skipPending
    // and are picked up next turn.
    let skipChanged = false;
    for (const thread of DnD.sideThreads(APP.game)) {
      if (!thread.skipPending) continue;
      thread.skipPending = false;
      thread.updatedAt = DnD.nowIso();
      skipChanged = true;
    }
    if (skipChanged) {
      DnD.touchGame(APP.game);
      scheduleSave();
    }

    const readyAiIds = () => DnD.aiPlayers(APP.game).filter((id) => (
      APP.game.players[id]?.enabled && playerReady(id)
    ));
    const cycleOptions = () => {
      const ready = readyAiIds();
      const readySet = new Set(ready);
      return {
        settings: APP.settings,
        readyAiIds: ready,
        eligibleIds: DnD.sideThreads(APP.game)
          .filter((thread) => thread.present.some((id) => readySet.has(id)))
          .map((thread) => thread.id)
      };
    };
    if (!DnD.nextLineEvent(APP.game, {
      ...cycleOptions(),
      seen: [],
      exclude: [],
      exhausted: []
    })) {
      settleMainWait();
      return;
    }

    const prevThread = APP.game.state.activeThreadId;
    const cycle = DnD.beginCycle(APP.game);
    const processed = [];
    const seen = new Set();
    const excluded = new Set();
    const exhausted = new Set();
    APP.cycleRunning = true;
    setBusy(true, '推进时间线…');
    try {
      for (let step = 0; step < DnD.MAX_SIDE_SCHEDULER_STEPS; step++) {
        if (APP.lastTurnAborted) break;
        const next = DnD.nextLineEvent(APP.game, {
          ...cycleOptions(),
          exclude: [...excluded],
          exhausted: [...exhausted],
          seen: [...seen]
        });
        if (!next) break;
        if (next.kind === 'main-end') {
          settleMainWait();
          seen.add(next.thread.id);
          continue;
        }
        const thread = DnD.threadById(APP.game, next.thread.id);
        if (!thread || thread.status === 'closed') {
          excluded.add(next.thread.id);
          continue;
        }
        const isMain = thread.kind === 'main';
        const beforeClock = { day: thread.clock.day, minute: thread.clock.minute };
        const beforeWaitIds = new Set(DnD.waitingCharacterIds(APP.game, thread));
        processed.push(thread.id);
        seen.add(thread.id);
        APP.game.state.activeThreadId = thread.id;
        APP.headless = thread.id;
        APP.waitHeartbeat = isMain;
        DnD.setCyclePhase(APP.game, 'side');

        if (next.kind === 'wake' || next.kind === 'main-wake') {
          const earliest = DnD.nextCharacterWake(APP.game, thread);
          if (earliest && DnD.diffWorldClock(thread.clock, earliest) > 0) {
            thread.clock = { day: earliest.day, minute: earliest.minute };
            thread.updatedAt = DnD.nowIso();
            if (isMain) DnD.syncWorldToMainThread(APP.game);
            DnD.appendWorldLog(APP.game, {
              kind: 'tick',
              summary: `等待到期推进 ${thread.name}：${DnD.worldClockText(beforeClock)} → ${DnD.worldClockText(thread.clock)}`,
              threadId: thread.id,
              at: thread.clock,
              location: thread.location,
              tags: ['thread', 'wait', 'wake'],
              secret: true
            });
            DnD.touchGame(APP.game);
          }
        }
        const wakeEvents = DnD.wakeDueWaits(APP.game, thread);
        DnD.deliverDueDispatches(APP.game, { threadId: thread.id });
        const beforeSummary = String(thread.summary || '');
        const message = isMain
          ? DnD.buildWaitHeartbeatMessage(APP.game, thread, cycle, wakeEvents, APP.settings)
          : DnD.buildSideHeartbeatMessage(APP.game, thread, cycle, wakeEvents, APP.settings);
        await runDMTurn({
          threadId: thread.id,
          headless: true,
          waitHeartbeat: isMain,
          heartbeat: !isMain,
          cycle: false,
          keepBusy: true,
          extraUserMessage: message
        });
        const afterThread = DnD.threadById(APP.game, thread.id);
        if (afterThread && String(afterThread.summary || '') === beforeSummary) {
          const lastDm = [...APP.game.chat].reverse().find((entry) => entry.role === 'dm' && (entry.threadId || '') === thread.id);
          if (lastDm?.text) {
            DnD.executeTool(APP.game, 'thread', {
              action: 'summarize',
              thread_id: thread.id,
              summary: DnD.truncate(String(lastDm.text).replace(/\s+/g, ' ').trim(), 500)
            }, { content: contentForGame(APP.game), settings: APP.settings });
          }
        }
        if (afterThread) {
          const progressed = DnD.diffWorldClock(beforeClock, afterThread.clock) > 0;
          const waitingNow = DnD.waitingCharacterIds(APP.game, afterThread);
          const gainedWait = waitingNow.some((id) => !beforeWaitIds.has(id));
          if (!progressed && !gainedWait) {
            if (isMain) exhausted.add(afterThread.id);
            else if (waitingNow.length) exhausted.add(afterThread.id);
            else excluded.add(afterThread.id);
          }
          for (const id of afterThread.present) delete APP.game.lastWakes[id];
        }
        APP.headless = null;
        APP.waitHeartbeat = false;
        APP.game.state.activeThreadId = prevThread;
        if (isMain && afterThread) {
          const humanWait = DnD.mainHumanWait(APP.game);
          if (humanWait && DnD.diffWorldClock(afterThread.clock, humanWait.until) <= 0) settleMainWait();
        }
        await saveGameNow().catch((e) => toast(`时间线保存失败：${e.message}`, 'bad'));
      }
    } catch (err) {
      const friendly = DnD.API.friendlyError(err);
      DnD.pushChat(APP.game, {
        role: 'error',
        threadId: prevThread,
        text: '时间线推进失败',
        meta: { detail: friendly, retry: false }
      });
    } finally {
      try {
        DnD.finishCycle(APP.game, cycle, processed);
      } catch {
        // Keep whatever clocks and lastCycleId were already written.
      }
      settleMainWait();
      DnD.deliverDueDispatches(APP.game, { threadId: prevThread });
      APP.headless = null;
      APP.waitHeartbeat = false;
      APP.game.state.activeThreadId = prevThread;
      APP.cycleRunning = false;
      setBusy(false);
      renderLive({ forceScroll: true });
      await saveGameNow().catch((e) => toast(`保存失败：${e.message}`, 'bad'));
      flushItemIconQueue();
    }
  }

  async function runToolCall(call, limits) {
    const name = call.function?.name || call.name || '';
    // A headless side heartbeat must never continue on the human line after
    // the side was merged/closed by one of its own tool calls. Stop instead of
    // letting later tick/narrate/call_player calls leak into the main line.
    if (APP.headless) {
      const headlessThread = DnD.threadById(APP.game, APP.headless);
      if (!headlessThread || headlessThread.status === 'closed') {
        return `ERROR: 当前支线（${APP.headless}）已经关闭或合并；本回合不能再调用工具。直接结束叙述，不要再推进这条线。`;
      }
    }
    const parsedArgs = parseToolArguments(call);
    if (parsedArgs.error) return `ERROR: ${name} 的参数不是合法 JSON：${parsedArgs.error.message}`;
    const args = parsedArgs.args;
    if (limits.meta) {
      const blocked = DnD.metaBlockedTool(name, args);
      if (blocked) {
        return `ERROR: 本轮是 meta / 现状问题，系统已锁定 ${blocked}。只回答已有状态；不要重试，不要推进时间、掷骰、调用 AI 或修改任何状态。`;
      }
    }
    if (name === 'narrate') {
      if (limits.narrations >= 3) {
        return 'ERROR: 本回合 narrate 已达上限（3 次）。把剩余内容留到最终叙述，不要再拆成更多中间段落。';
      }
      limits.narrations++;
    }

    const res = DnD.executeTool(APP.game, name, args, {
      content: contentForGame(APP.game),
      settings: APP.settings,
      threadId: APP.game.state.activeThreadId,
      headlessThreadId: APP.headless || '',
      waitHeartbeat: !!APP.waitHeartbeat
    });
    if (res.narrated || res.questEvent) renderLive({ forceScroll: true });

    if (res.deferred?.type === 'call_player') {
      const d = res.deferred;
      const ch = APP.game.characters[d.characterId];
      if (limits.playerCalls >= APP.settings.maxPlayerCallsPerTurn) {
        return `ERROR: 本回合 call_player 已达上限（${APP.settings.maxPlayerCallsPerTurn} 次）。不要再召唤玩家；把场景停在安全点，让玩家自己继续。`;
      }
      limits.playerCalls++;
      setBusyLabel(`${ch?.name || d.characterId} 正在考虑行动…`);
      try {
        const text = await callPlayerAgent(d.characterId, d.scene, d.private, d.threadId);
        const visibility = d.private
          ? '是私密的，玩家看不到这条回应'
          : '已经在桌面显示为 SAY/DO 两段';
        return `call_player ${d.characterId} 的回应${visibility}（INTENT 只给你裁决，不要展示给玩家）：\n${text}\n\n不要复述这段 SAY/DO，也不要用该角色名开头总结；${d.private ? '只写人类能感知的结果，' : ''}直接从环境、NPC 和掷骰结果继续。`;
      } catch (e) {
        const friendly = DnD.API.friendlyError(e);
        DnD.pushChat(APP.game, {
          role: 'error',
          author: 'system',
          text: `${ch?.name || d.characterId} 的玩家暂时无法回应`,
          meta: { detail: friendly, retry: false }
        });
        return `ERROR: ${ch?.name || d.characterId} 的玩家无法回应（${friendly.split('\n')[0]}）。不要替他/她行动；把场景停在安全点，等待玩家。`;
      } finally {
        setBusyLabel('DM 正在思考…');
      }
    }

    if (res.deferred?.type === 'ask_party') {
      const d = res.deferred;
      const max = APP.settings.maxPlayerCallsPerTurn;
      const remaining = Math.max(0, max - limits.playerCalls);
      if (!remaining) {
        return `ERROR: 本回合询问玩家的次数已达上限（${max}）。不要再召唤玩家；把场景停在安全点。`;
      }
      const ids = (d.ids || []).slice(0, remaining);
      limits.playerCalls += ids.length;
      const lines = [];
      for (const id of ids) {
        const ch = APP.game.characters[id];
        setBusyLabel(`${ch?.name || id} 正在考虑行动…`);
        try {
          const text = await callPlayerAgent(id, d.scene, d.private, d.threadId, {
            mode: d.mode,
            question: d.question,
            options: d.options
          });
          lines.push(`【${ch?.name || id}】\n${text}`);
        } catch (e) {
          const friendly = DnD.API.friendlyError(e);
          DnD.pushChat(APP.game, {
            role: 'error',
            author: 'system',
            threadId: d.threadId,
            text: `${ch?.name || id} 的玩家暂时无法回应`,
            meta: { detail: friendly, retry: false }
          });
          lines.push(`【${ch?.name || id}】无法回应（${friendly.split('\n')[0]}）`);
        }
      }
      setBusyLabel('DM 正在思考…');
      const dropped = (d.ids || []).length - ids.length;
      return `ask_party（${d.mode}）的回应${d.private ? '是私密的，玩家看不到' : '已经在桌面逐人显示'}（INTENT 只给你裁决，不要展示给玩家）：\n${lines.join('\n\n')}`
        + (d.skipped?.length ? `\n\n以下等待中的角色已被跳过：${d.skipped.join('、')}。不要叫醒他们或替他们行动；需要时先 thread wake。` : '')
        + (dropped > 0 ? `\n\n还有 ${dropped} 名 AI 因本回合询问上限未回应；不要替他们行动。` : '')
        + `\n\n不要复述这些 SAY/DO / CHOICE，也不要用角色名开头总结；${d.private ? '只写人类能感知的结果，' : ''}直接从环境、NPC 和掷骰结果继续。`;
    }

    if (res.deferred?.type === 'tick') {
      const d = res.deferred;
      if (limits.worldTurns >= 1) {
        return `${res.result}\n（本回合世界回合已达上限；世界引擎会在本回合结束后补结算。）`;
      }
      limits.worldTurns++;
      setBusyLabel('世界状态推进…');
      try {
        const world = await runWorldTurn({ reason: d.reason, signal: APP.abort?.signal, internal: true });
        if (!world.ok) {
          if (!world.aborted) {
            DnD.pushChat(APP.game, {
              role: 'system',
              threadId: d.threadId || APP.game.state.activeThreadId,
              text: '世界回合结算失败，世界状态保持上一次快照；下次触发时会重试。',
              meta: { includeInHistory: false, detail: world.error, retry: false }
            });
          }
          return `${res.result}\n世界回合结算失败：${world.error}。时间已经推进，世界状态保持上一次快照；不要编造世界变化。`;
        }
        return `${res.result}\n\n[世界引擎]\n${world.brief || '世界状态已更新，但没有额外简报。'}\n\n请根据这个世界简报继续叙述，只呈现角色能感知到的结果。`;
      } finally {
        setBusyLabel('DM 正在思考…');
      }
    }

    if (res.deferred?.type === 'time_skip') {
      const d = res.deferred;
      if (limits.timeSkips >= 1) {
        return 'ERROR: 本回合已经提交过一次时间跳跃；不要在一个回合里连续跳跃。';
      }
      limits.timeSkips++;
      if (typeof confirm === 'function') {
        const ok = confirm(
          `世界时间将跳过：${DnD.worldClockText(d.request.from)} → ${DnD.worldClockText(d.request.to)}\n\n`
          + `原因：${d.request.reason || '未说明'}\n\n`
          + '同意让世界推进这段时间吗？'
        );
        if (!ok) {
          const record = (APP.game.timeSkips || []).find((skip) => skip.id === d.timeSkipId);
          if (record && record.status === 'pending') {
            record.status = 'rejected';
            record.summary = '玩家取消了这次时间跳跃。';
            record.decisionReason = '玩家不同意';
            DnD.appendWorldLog(APP.game, {
              kind: 'time-skip',
              summary: '玩家拒绝了时间跳跃请求。',
              tags: ['time-skip', 'rejected']
            });
            DnD.touchGame(APP.game);
            scheduleSave();
          }
          return '玩家拒绝了这次时间跳跃。不要推进时间；继续当前场景，或询问玩家想怎么安排。';
        }
      }
      setBusyLabel('世界时间推进…');
      try {
        return await runTimeSkip(d.request, { signal: APP.abort?.signal });
      } finally {
        setBusyLabel('DM 正在思考…');
      }
    }

    if (!res.ok) return res.result;
    if (name === 'inventory') queueInventoryItemIcons(args);
    scheduleSave();
    renderLive();
    return res.result;
  }

  function extractTextToolCalls(text) {
    const calls = [];
    const raw = String(text || '');
    const blocks = [];
    const re = /```(?:dnd-tool|tool)\s*\n([\s\S]*?)```/gi;
    let m;
    while ((m = re.exec(raw))) blocks.push(m[1]);
    const re2 = /<dnd-tool>([\s\S]*?)<\/dnd-tool>/gi;
    while ((m = re2.exec(raw))) blocks.push(m[1]);
    if (!blocks.length) return { calls, hadBlock: false };
    let error = '';
    for (const block of blocks) {
      try {
        const data = JSON.parse(block.trim());
        const items = Array.isArray(data) ? data : data.tools && Array.isArray(data.tools) ? data.tools : data.tool ? [data] : [];
        for (const item of items) {
          const name = item.tool || item.name;
          if (!name) continue;
          calls.push({ id: DnD.uid('call'), type: 'function', function: { name, arguments: JSON.stringify(item.args || item.arguments || {}) } });
        }
      } catch (e) {
        error = e.message;
      }
    }
    return { calls, hadBlock: true, error };
  }

  async function callPlayerAgent(characterId, scene, isPrivate, threadId, ask) {
    const game = APP.game;
    const ch = game.characters[characterId];
    if (!ch) throw new Error(`角色不存在：${characterId}`);
    const p = game.players[characterId];
    if (!p || p.controller !== 'ai') throw new Error('该角色不是 AI 玩家');
    const thread = DnD.characterThread(game, characterId);
    const lineId = threadId || thread?.id || game.state.activeThreadId;
    if (thread && lineId && thread.id !== lineId) {
      throw new Error(`${ch.name} 不在当前线（${thread.id}），不能从这条线调用`);
    }
    const profile = DnD.ApiConfig.resolve(DnD.playerProfile(game, characterId, APP.settings));
    if (!profile) throw new Error('玩家模型未配置：请检查供应商绑定');
    const system = DnD.buildPlayerSystemPrompt({ game, char: ch, content: contentForGame(game), characterId, threadId: lineId });
    const user = DnD.buildPlayerUserMessage({ game, char: ch, scene, characterId, threadId: lineId, ask });
    const messages = [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ];
    // An AI player can occasionally return only reasoning / memory / plan
    // tags and no readable body. Retry up to twice, then fall back to the raw
    // result instead of showing "player unavailable".
    const maxAttempts = 3;
    let text = '';
    let lastRaw = '';
    let parsed = { entries: [] };
    let planParsed = { plan: null };
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const result = await DnD.API.chat(profile, messages, {
        tools: null,
        signal: APP.abort?.signal,
        maxTokens: profile.maxTokens || 420
      });
      lastRaw = String(result.content || '').trim();
      let candidate = DnD.stripReasoningText(lastRaw);
      candidate = candidate.replace(/^```(?:[a-zA-Z-]+)?\s*\n([\s\S]*?)```$/m, '$1').trim();
      const memoryParsed = DnD.parsePlayerMemory(candidate, { characterId, session: game.state.session.number });
      candidate = memoryParsed.text;
      const planCandidate = DnD.parsePlayerPlan(candidate, { characterId, threadId: lineId });
      candidate = planCandidate.text;
      if (candidate) {
        text = candidate;
        parsed = memoryParsed;
        planParsed = planCandidate;
        break;
      }
      console.warn(`player ${characterId}: no readable text (attempt ${attempt + 1}/${maxAttempts})`);
      if (attempt < maxAttempts - 1) {
        messages.push({ role: 'assistant', content: lastRaw.slice(0, 2000) || '（空回复）' });
        messages.push({
          role: 'user',
          content: '[系统] 上一次回复没有可读正文。请用 SAY/DO 两段重新回复；不要只输出记忆或计划标签，也不要只输出思考过程。'
        });
      }
    }
    if (!text) {
      const fallback = DnD.stripReasoningText(lastRaw).trim();
      if (!fallback) throw new Error('玩家模型没有返回可读的 SAY/DO');
      console.warn(`player ${characterId}: showing raw output after ${maxAttempts} attempts`);
      DnD.pushChat(game, {
        role: 'ai-player',
        author: ch.name,
        characterId,
        threadId: lineId,
        text: fallback,
        meta: {
          model: profile.model,
          private: !!isPrivate,
          askMode: ask?.mode || '',
          say: '',
          do: '',
          intent: '',
          choice: '',
          reason: '',
          raw: true,
          parseFailed: true
        }
      });
      scheduleSave();
      renderLive();
      return fallback;
    }
    const reply = DnD.parsePlayerReply(text, { mode: ask?.mode });
    const displayText = (reply.say || reply.do)
      ? [reply.say, reply.do].filter(Boolean).join('\n\n')
      : (reply.display || text);
    if (planParsed.plan) {
      game.plans = game.plans || {};
      game.plans[characterId] = planParsed.plan;
    }
    if (parsed.entries.length) {
      game.memories = DnD.normalizeMemories(game.memories);
      const seen = new Set(game.memories.filter((memory) => memory.characterId === characterId).map((memory) => memory.text.toLowerCase()));
      let count = game.memories.filter((memory) => memory.characterId === characterId).length;
      for (const memory of parsed.entries) {
        if (seen.has(memory.text.toLowerCase())) continue;
        if (count >= DnD.MAX_MEMORIES_PER_CHARACTER) break;
        game.memories.push(memory);
        seen.add(memory.text.toLowerCase());
        count++;
      }
    }
    DnD.pushChat(game, {
      role: 'ai-player',
      author: ch.name,
      characterId,
      threadId: lineId,
      text: displayText,
      meta: {
        model: profile.model,
        private: !!isPrivate,
        askMode: ask?.mode || '',
        say: reply.say || '',
        do: reply.do || '',
        intent: reply.intent || '',
        choice: reply.choice || '',
        reason: reply.reason || ''
      }
    });
    scheduleSave();
    renderLive();
    return text;
  }

