  function lastAddressedAis(game, threadId) {
    const thread = DnD.threadById(game, threadId)
      || (game.state.threads || []).find((entry) => entry.id === threadId);
    if (!thread) return [];
    const ais = (thread.present || []).filter((id) => {
      const player = game.players[id];
      return player?.controller === 'ai' && player.enabled && !!game.characters[id];
    });
    if (!ais.length) return [];
    const cues = ['向', '对', '跟', '让', '叫', '问', '告诉', '说', '帮', '请', '求', '拜托', '请求', '麻烦', '打招呼', '打手势', '示意', '暗示', '看', '盯', '递给', '交给'];
    const collectiveAddress = /(?:和|跟|对|向|同)\s*(?:队友|同伴|队伍|全队|大家|大伙|各位|伙计们|你们)(?:们)?\s*(?:说|讲|问|喊|聊|商量|交代|提醒|谈)|^\s*(?:队友|同伴|队伍|全队|大家|大伙|各位|伙计们|你们)(?:们)?\s*[，,：:、]|\b(?:tell|ask|talk to|speak to)\s+(?:the\s+)?(?:team|party|everyone|guys|companions)\b/i;
    const addressed = (message) => {
      const raw = String(message.text || '');
      const text = raw.toLowerCase();
      const compact = text.replace(/\s+/g, '');
      const trimmed = raw.trim();
      const talk = message.meta?.mode === 'talk' || message.meta?.ooc;
      if (talk && collectiveAddress.test(raw)) return ais.slice();
      const hasCue = cues.some((cue) => raw.includes(cue))
        || /\b(ask|tell|wave|signal|gesture|greet|look|nod|point|give|hand|help)\b/i.test(raw);
      const startsWithAis = ais.filter((id) => {
        const name = String(game.characters[id]?.name || '').toLowerCase();
        const lower = trimmed.toLowerCase();
        return (name && lower.startsWith(name))
          || lower.startsWith(id.toLowerCase());
      });
      const named = ais.filter((id) => {
        const name = String(game.characters[id]?.name || '').toLowerCase();
        const nameCompact = name.replace(/\s+/g, '');
        return (name && text.includes(name))
          || text.includes(id.toLowerCase())
          || (nameCompact && compact.includes(nameCompact));
      });
      if (startsWithAis.length) {
        if (!hasCue) return startsWithAis;
        return startsWithAis.concat(named.filter((id) => !startsWithAis.includes(id)));
      }
      if (!hasCue) return [];
      return named;
    };
    const chat = game.chat || [];
    for (let i = chat.length - 1; i >= 0; i--) {
      const message = chat[i];
      if (message.role !== 'player' || (message.threadId || '') !== threadId) continue;
      const hits = addressed(message);
      if (!hits.length) continue;
      const unanswered = hits.filter((id) => {
        const name = game.characters[id]?.name || id;
        return !chat.slice(i + 1).some((entry) => entry.role === 'ai-player'
          && (entry.threadId || '') === threadId
          && (entry.author === name || entry.meta?.characterId === id));
      });
      if (!unanswered.length) return [];
      return unanswered.map((id) => ({
        id,
        name: game.characters[id]?.name || id,
        text: String(message.text || ''),
        ts: message.ts
      }));
    }
    return [];
  }

  function lastAddressedAi(game, threadId) {
    return lastAddressedAis(game, threadId)[0] || null;
  }

  function directAiAddressHint(game, threadId) {
    const hit = lastAddressedAi(game, threadId);
    if (!hit) return '';
    const round = roundForThread(game, threadId);
    const action = round && round.phase === 'review'
      ? `用 \`round reference\`（from: 人类角色 id，to: ${hit.id}）`
      : round && round.phase === 'declare'
        ? '本轮宣言还在收集中；等系统进入审查后再用 `round reference`，不要现在 open 第二轮'
        : '`round open`';
    return `[系统提示] 玩家最近一次直接指向 AI 玩家 ${hit.name}（${hit.id}）的动作还没有得到该角色的 SAY/DO 回应。如果该角色在场，必须先${action}让该角色自己回应；不要替该角色写动作、表情、手势、台词或“没出声”。玩家动作的具体含义没有说明时，先问玩家，或让该角色自己理解。`;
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
      return `[系统提示] 玩家正在向 AI 玩家 ${hit.name} 明确分享信息。\`round open\` 的 scene 只能加入玩家在这条消息里实际说出的主线事实；不要补充其他主线细节、其他线过程或玩家未说出口的话。${hit.name} 的 memory 也只能记录这些被明确告知的事实。`;
    }
    return `[系统提示] ${hit.name} 没有被明确告知主线发生了什么。\`round open\` 的 scene 只能包含它此刻能感知到的东西；不要概括主线私聊、其他线过程、玩家未说出口的话，也不要用“某某告诉了你”补全。它只能回答自己亲历的支线；如果要它知道主线，玩家必须先在主线里说出来。`;
  }

  function lastPlayerMessage(game, threadId) {
    return [...(game.chat || [])].reverse()
      .find((message) => message.role === 'player' && (message.threadId || '') === threadId) || null;
  }

  function metaQuestionHint(game, threadId, options) {
    const lastPlayer = lastPlayerMessage(game, threadId);
    if (!lastPlayer) return '';
    // A round action is reviewed as an action, even when its text looks meta.
    // The review turn must stay able to call round resolve.
    if (lastPlayer.meta?.mode === 'action') return '';
    if (!DnD.isMetaQuestion(lastPlayer.text, lastPlayer.meta)) return '';
    const hint = '[系统提示] 玩家在询问 meta / 当前状态，不是角色行动。只回答该人类角色当前线能感知/已知的信息；不要读取、汇总或复述其他线的摘要、位置、计划、掷骰或过程。不要调用 tick、roll_check、roll_dice、`round open`，也不要推进时间、触发检定或新增世界事件。';
    return options?.locked
      ? `${hint}这些工具和任何状态修改在本轮会被系统拒绝。`
      : hint;
  }

  // A concept question is the table-talk fallback: retrieve an existing entry
  // or record a public explanation before answering. This is a prompt hint,
  // not a mechanical settlement; the DM still decides whether the concept is
  // public and static enough to store.
  function loreQuestionHint(game, threadId) {
    const lastPlayer = lastPlayerMessage(game, threadId);
    if (!lastPlayer) return '';
    if (lastPlayer.meta?.mode === 'action') return '';
    const raw = String(lastPlayer.text || '').trim();
    if (!raw) return '';
    const asksConcept = /(?:是什么|什么是|是什么地方|是谁|什么来头|介绍一下|讲讲|说说|讲一下|解释一下|什么意思|什么组织|什么宗教|什么习俗|什么封印)/.test(raw);
    if (!asksConcept) return '';
    return '[系统提示] 玩家正在追问世界概念。回答前先用 `encyclopedia` 的 search 查找已有词条；没有就 add 写入公开、静态的解释，再回答。一次问了多个概念时逐个 search/add，不要合并成一条。只写公开知识，不写秘密、剧情走向或未发现线索；不记“剑/面包”这类常识。';
  }

  function threadIsolationHint(game, threadId) {
    const current = DnD.threadById(game, threadId);
    if (!current) return '';
    const others = (game.state.threads || []).filter((thread) => thread.id !== current.id && thread.status !== 'closed');
    if (!others.length) return '';
    const list = others.map((thread) => `${thread.name}（${thread.id}）`).join('、');
    const present = (current.present || [])
      .map((id) => game.characters?.[id]?.name || id)
      .join('、') || '（无）';
    return `[系统提示] 当前人类线是「${current.name}」（${current.id}），在场：${present}。其他线（${list}）的聊天、摘要、位置、计划、掷骰和过程只供你保持世界一致性，不得出现在本回合的主线叙述、meta 回答、选项或任务卡里。本回合只写当前线在场角色的地点、行动和感知；不要写其他线的场景、对话或行动，也不要用“X 个人在 X 处”这类跨线汇总。玩家只知道本线亲历、本线角色明确告知、或经 contact/汇合获得的信息；不要用“你知道的人”汇总其他线。`;
  }

  function sceneTransitionHint(game, threadId) {
    const lastPlayer = [...(game.chat || [])].reverse()
      .find((message) => message.role === 'player' && (message.threadId || '') === threadId);
    if (!lastPlayer || lastPlayer.meta?.ooc) return '';
    const raw = String(lastPlayer.text || '').trim();
    if (!DnD.sceneTransitionIntent(raw)) return '';
    return '[系统提示] 玩家这句话是在移动到新地点。先 `set_scene` 更新当前线地点，再用 `narrate` 写清到达后的地点、光线、声音、气味、在场者和第一眼威胁；然后才 `round open`。不要让 AI 的 SAY/DO 成为玩家在新场景看到的第一条内容。';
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

  function contactQuestHint(game, threadId, humanId) {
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

  function questOfferHint(game, threadId, humanId) {
    const offers = DnD.playerQuestLog(game, humanId, threadId).offered;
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

  function buildTurnHintState(game, threadId) {
    const lastPlayer = lastPlayerMessage(game, threadId);
    const roundAction = lastPlayer?.meta?.mode === 'action';
    const metaLock = lastPlayer && !roundAction
      ? DnD.isMetaQuestion(lastPlayer.text, lastPlayer.meta, { explicit: true })
      : false;
    const metaHint = roundAction ? '' : metaQuestionHint(game, threadId, { locked: metaLock });
    return { metaLock, metaHint };
  }

  function buildTurnHints(game, threadId, options) {
    const opts = options || {};
    if (opts.headless || opts.kickoff) return '';
    if (opts.metaHint) return [opts.metaHint, loreQuestionHint(game, threadId)].filter(Boolean).join('\n\n');
    return [
      loreQuestionHint(game, threadId),
      sceneTransitionHint(game, threadId),
      threadIsolationHint(game, threadId),
      directAiAddressHint(game, threadId),
      aiKnowledgeHint(game, threadId),
      questOfferHint(game, threadId, opts.offerHumanId),
      crossLineContactHint(game, threadId),
      contactQuestHint(game, threadId, opts.humanId)
    ].filter(Boolean).join('\n\n');
  }
