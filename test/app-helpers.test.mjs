import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'web', 'js', 'app');

const files = Object.fromEntries(fs.readdirSync(APP)
  .filter((name) => name.endsWith('.js'))
  .map((name) => [name, fs.readFileSync(path.join(APP, name), 'utf8')]));

function declares(source, name) {
  return new RegExp(`function\\s+${name}\\s*\\(`).test(source || '');
}

function owners(name) {
  return Object.entries(files)
    .filter(([, source]) => declares(source, name))
    .map(([file]) => file);
}

function bodyOf(source, name) {
  const start = (source || '').search(new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`));
  if (start < 0) return '';
  const open = source.indexOf('{', start);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  return '';
}

test('app helpers: companion notes and exports stay separated from dm metadata', () => {
  assert.match(files['82-sheet.js'], /ch\.companion\?\.publicNote/);
  assert.doesNotMatch(files['82-sheet.js'], /companion\.dmNote/);
  assert.match(files['35-save.js'], /sanitizePlayerCharacter\(ch\)/);
  assert.match(files['82-sheet.js'], /sanitizePlayerCharacter\(ch\)/);
  assert.match(files['82-sheet.js'], /companion: ch\.companion/);
});

test('app helpers: reasoning traces are wired for DM1, DM2 and AI players', () => {
  assert.match(files['30-turn.js'], /DnD\.recordReasoningTrace\(/);
  assert.match(files['30-turn.js'], /reasoningCalls/);
  assert.match(files['30-turn.js'], /actor:\s*'ai'/);
  assert.match(files['30-turn.js'], /actor:\s*'dm1'/);
  assert.match(files['32-world-turn.js'], /DnD\.recordReasoningTrace\(/);
  assert.match(files['32-world-turn.js'], /actor:\s*'dm2'/);
  assert.match(files['99-boot.js'], /reasoning:\s*\(\)\s*=>/);
});

test('app helpers: shared expert workshop helpers live in 25-expert-workshop.js', () => {
  assert.ok(files['25-expert-workshop.js'], '25-expert-workshop.js is missing');

  assert.deepEqual(owners('requestParsed'), ['25-expert-workshop.js']);
  for (const name of ['agentChatMessageHtml', 'agentChatHtml', 'appendAgentChatMessage', 'setJobStatus', 'pushBoundedVersion']) {
    assert.deepEqual(owners(name), ['25-expert-workshop.js'], `${name} owner`);
  }

  assert.match(files['40-scenario.js'], /setJobStatus\('#scenarioJobStatus'/);
  assert.match(files['54-character-wizard.js'], /setJobStatus\('#characterJobStatus'/);
  assert.match(files['40-scenario.js'], /appendAgentChatMessage\('#scenarioChatLog'/);
});

test('app helpers: DM turns settle survival and use the dynamic tool catalog', () => {
  const source = files['30-turn.js'];
  assert.match(source, /settleAllSurvival\(APP\.game\)/);
  assert.match(source, /dmToolsFor\(APP\.game\)/);
  assert.doesNotMatch(source, /DnD\.DM_TOOLS/);
});

test('app helpers: survival setup controls exist and are wired', () => {
  assert.match(files['60-adapt.js'], /adaptSurvival/);
  assert.match(files['60-adapt.js'], /id="adaptSurvival"/);
  assert.match(files['80-settings.js'], /setting-survival/);
  assert.match(files['20-actions.js'], /adaptSurvival/);
});

test('app helpers: journey card exists without travel-round orchestration', () => {
  assert.match(files['10-render.js'], /travelCardHtml/);
  assert.match(files['10-render.js'], /journey\.status === 'traveling'/);
  assert.doesNotMatch(files['10-render.js'], /旅行决策点/);
  assert.doesNotMatch(files['30-turn.js'], /runTravelCheckpointTurn/);
  assert.doesNotMatch(files['31-round.js'], /markTravelCheckpoint/);
});

test('app helpers: topbar no longer duplicates journey progress', () => {
  assert.doesNotMatch(files['10-render.js'], /pill-journey/);
  const css = fs.readFileSync(path.join(ROOT, 'web', 'css', 'app.css'), 'utf8');
  assert.doesNotMatch(css, /\.pill-journey/);
});

test('app helpers: round strip shows journey progress from route start to end', () => {
  const render = files['10-render.js'];
  assert.match(render, /round-strip-journey/);
  assert.match(render, /round-strip-journey-endpoint/);
  assert.match(render, /round-strip-journey-track/);
  assert.match(render, /journeyForThread\(game, thread\.id\)/);
  assert.match(render, /journeyProgress\(journey\)/);
  const css = fs.readFileSync(path.join(ROOT, 'web', 'css', 'app.css'), 'utf8');
  assert.match(css, /\.round-strip-journey/);
  assert.match(css, /\.round-strip-journey-endpoint/);
  assert.match(css, /\.round-strip-journey-track/);
});

test('app helpers: wait interruption offers a continue button', () => {
  assert.match(files['10-render.js'], /continue-wait/);
  assert.match(files['20-actions.js'], /case 'continue-wait'/);
});

test('app helpers: round strip shows question/options and only pre-fills the composer', () => {
  const render = files['10-render.js'];
  assert.match(render, /roundQuestionMessageHtml/);
  assert.match(render, /msg-round-question/);
  assert.match(render, /m\.meta\?\.question/);
  assert.match(render, /m\.meta\?\.options/);
  assert.match(render, /data-action="round-option"/);
  assert.match(render, /data-round-id/);
  assert.match(render, /点选项只填入输入框/);
  assert.match(render, /选项之外的行动/);
  assert.doesNotMatch(render, /公开宣言 · 桌边交谈与行动分开/);
  assert.doesNotMatch(render, /round-progress/);
  const actions = files['20-actions.js'];
  assert.match(actions, /case 'round-option'/);
  assert.match(actions, /round\.id !== roundId/);
  assert.match(actions, /prefillComposer\(option\)/);
  assert.doesNotMatch(actions, /case 'round-option'[\s\S]{0,400}sendHumanMessage/);
  assert.match(files['00-base.js'], /ensureRoundQuestionCards/);
  assert.match(files['33-party-turn.js'], /scene\/question\/options\/mode\/handoff/);
  assert.match(files['33-party-turn.js'], /question\/options 写 2–3 个具体行动选项/);

  const index = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
  const topStart = index.indexOf('<div class="composer-top">');
  const noticeStart = index.indexOf('id="roundNotice"');
  const topBlock = index.slice(topStart, noticeStart);
  assert.match(topBlock, /id="composerModes"/);
  assert.match(topBlock, /id="charSelect"/);
  assert.match(topBlock, /id="oocToggle"/);
});

test('app helpers: round manager owns async declarations and auto resolve', () => {
  const source = files['31-round.js'];
  assert.ok(source, '31-round.js is missing');
  assert.match(source, /function startRound\(/);
  assert.match(source, /function submitRoundAction\(/);
  assert.match(source, /function maybeAutoResolveRound\(/);
  assert.match(source, /roundCanAutoResolve/);
  assert.match(source, /Promise\.allSettled/);
  assert.match(source, /roundSummary/);
  assert.match(source, /roundBeginEdit/);
  assert.match(bodyOf(files['20-actions.js'], 'ensureKickoffRound'), /DnD\.roundOpen\(game, threadId, \{ scene, question, options, mode: 'explore' \}\)/);
  assert.match(bodyOf(files['20-actions.js'], 'kickoff'), /ensureKickoffRound\(\)/);

  const index = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
  assert.match(index, /id="roundStrip"/);
  assert.match(index, /data-composer-mode="talk"/);
  assert.match(index, /data-composer-mode="action"/);
});

test('app helpers: table talk goes to the DM unless a direct AI address uses the fallback', () => {
  const actions = files['20-actions.js'];
  assert.match(actions, /talkTurn = true/);
  assert.doesNotMatch(actions, /replyAddressedAi\(lineId\)/);
  assert.match(actions, /runDMTurn\(\{ tableTalk: true \}\)/);
  assert.match(actions, /const directAsked = await ensureDirectTableTalkReply\(lineId\)/);
  assert.match(actions, /if \(!directAsked\) await runDMTurn\(\{ tableTalk: true \}\)/);
  assert.match(actions, /else \{\s*await runDMTurn\(\);/s);
  assert.match(actions, /startPendingOpen\(lineId\)/);
  assert.match(files['31-round.js'], /active\.id === pending\.roundId/);

  const turn = files['30-turn.js'];
  assert.match(turn, /const tableTalk = !!opts\.tableTalk/);
  assert.match(turn, /tableTalkBlockedTool/);
  assert.match(turn, /tableTalk: tableTalk && !metaLock/);
  assert.match(turn, /tableTalkQueue/);
  assert.match(turn, /deferred\?\.type === 'tableTalk'/);
  assert.match(turn, /runTableTalkRequests\(/);
  assert.match(turn, /如果玩家在向某个 AI 提出请求、计划或命令/);
  assert.match(actions, /ensureDirectTableTalkReply\(lineId\)/);

  const party = files['33-party-turn.js'];
  assert.match(party, /function runTableTalkRequests/);
  assert.match(party, /function directTableTalkTarget/);
  assert.match(party, /function tableTalkAiRepliedSince/);
  assert.match(party, /function ensureDirectTableTalkReply/);
  assert.match(party, /message\.meta\?\.mode !== 'talk'/);
  assert.match(party, /message\.characterId === targetId/);
  assert.match(party, /const replied = await runTableTalkRequests/);
  assert.match(party, /return replied\.length > 0/);
  assert.match(party, /if \(round\.mode === 'battle'\) \{/);
  assert.match(party, /battleCurrentActor\(round\)/);
  assert.match(party, /mode: 'talk'/);
  assert.match(party, /sceneLabel/);
  assert.match(files['31-round.js'], /sceneLabel: `DM 对/);
  assert.match(party, /function applyTableTalkAction/);
  assert.match(party, /applyTableTalkAction\(threadId, id/);
  assert.match(files['99-boot.js'], /runTableTalkRequests/);
  assert.doesNotMatch(files['99-boot.js'], /replyAddressedAi:/);
  const actionBody = party.slice(
    party.indexOf('function applyTableTalkAction'),
    party.indexOf('async function runTableTalkRequests')
  );
  assert.doesNotMatch(actionBody, /maybeAutoResolveRound/);
});

test('app helpers: battle start leaves a persistent chat card', () => {
  const battle = files['36-battle-round.js'];
  assert.match(battle, /function recordBattleStart/);
  assert.match(battle, /role: 'battle-start'/);
  assert.match(battle, /recordBattleStart\(game, round, threadId\)/);
  const render = files['10-render.js'];
  assert.match(render, /battle-start/);
  assert.match(render, /battleStartMessageHtml/);
  const css = fs.readFileSync(path.join(ROOT, 'web', 'css', 'app.css'), 'utf8');
  assert.match(css, /\.battle-start-card/);
});

test('app helpers: table-talk AI actions apply silently and only DM targets get a reply', () => {
  const party = files['33-party-turn.js'];
  const actionBody = bodyOf(party, 'applyTableTalkAction');
  assert.match(actionBody, /reply\?\.do|reply\.do|String\(reply/);
  assert.match(actionBody, /status: 'declared'/);
  assert.match(actionBody, /revision/);
  assert.doesNotMatch(actionBody, /pushChat|narrate/);

  const run = bodyOf(party, 'runTableTalkRequests');
  assert.match(run, /applyTableTalkAction\(threadId, id, result\?\.reply\)/);
  assert.match(run, /reply\?\.target/);
  assert.match(run, /controller === 'dm'/);
  assert.match(run, /tableTalkFollowUps/);
  assert.match(party, /function flushTableTalkFollowUps/);
  assert.match(files['20-actions.js'], /flushTableTalkFollowUps\(\)/);
  assert.match(files['30-turn.js'], /tableTalkReply/);
});

test('app helpers: review puts resolve first and clears stale resolve notices', () => {
  const round = files['31-round.js'];
  const turn = files['30-turn.js'];
  assert.match(round, /\[审查回合 — 必须结算\]/);
  assert.match(round, /不要问“你做什么？”/);
  assert.match(round, /final review must call round resolve|最终审查必须调用 round resolve/);
  assert.match(turn, /clearRoundResolveNotice\(APP\.game/);
  assert.match(turn, /pruneStaleRoundResolveNotices\(APP\.game/);
});

test('app helpers: earlier side rounds run before the main next round', () => {
  const actions = files['20-actions.js'];
  const round = files['31-round.js'];
  assert.match(actions, /function resolveEarlierSideLines/);
  assert.match(actions, /DnD\.scheduledLineThread/);
  assert.match(round, /let pendingOpen = result\?\.ok \? runtime\.pendingOpen : null/);
  assert.match(round, /if \(APP\.settings\.sideLineCycles !== false\) await runSideLineCycle\(\)/);
  assert.match(round, /if \(pendingAllowed\)/);
  assert.match(round, /scheduledNow = DnD\.scheduledLineThread\(game\)/);
  assert.match(round, /runSideLineCycle\(\)\.catch/);
  assert.match(round, /scheduled = DnD\.scheduledLineThread\(game\)/);
  assert.ok(
    round.indexOf('await runSideLineCycle()') < round.indexOf('await startRound(pendingOpen)'),
    'side cycle must run before the pending main round starts'
  );
});

test('app helpers: arrival hints are consumed after a DM turn', () => {
  assert.match(files['30-turn.js'], /arrivalIdsAtStart/);
  assert.match(files['30-turn.js'], /if \(!metaHint && !tableTalk\) DnD\.clearThreadArrivals\(APP\.game, turnThreadId, arrivalIdsAtStart\)/);
});

test('app helpers: battle boundary can merge late arrivals and join them', () => {
  const turn = files['30-turn.js'];
  assert.match(turn, /\[\'open\', \'close\', \'status\', \'join\'\]/);
  assert.match(turn, /thread move\/merge/);
  assert.match(turn, /战斗结束回合只允许 thread move\/merge/);
  const battle = files['36-battle-round.js'];
  assert.match(battle, /thread move\/merge 处理/);
  assert.match(battle, /round close 只用于结束整场遭遇/);
  assert.match(battle, /round join 把他排到下一轮最前面/);
  assert.match(battle, /立即切换当前行动者/);
  assert.match(battle, /position/);
  assert.match(battle, /round resolve\(2\)/);
  assert.match(turn, /battleAction === 'join' && res\.joinedThisRound/);
  assert.match(turn, /name === 'thread'.*battleAdvances\+\+/);
});

test('app helpers: side-line progress and stuck review recovery are visible', () => {
  const turn = files['30-turn.js'];
  const round = files['31-round.js'];
  assert.match(turn, /正在推进支线/);
  assert.match(turn, /DM 正在审查本轮/);
  assert.match(round, /runningSince = Date\.now\(\)/);
  assert.match(round, /stale review|stale round runtime/);
  assert.match(round, /roundCanAutoResolve\(game, thread\.id\)/);
  assert.match(round, /正在重试/);
  assert.match(round, /await runSideLineCycle\(\)/);
  assert.match(files['10-render.js'], /其他线：/);
  assert.match(files['10-render.js'], /schedulerThreads/);
  assert.match(files['10-render.js'], /round-side/);
  assert.match(turn, /DnD\.schedulerThreads/);
  const party = files['33-party-turn.js'];
  assert.match(party, /function advanceSideThreadRound/);
  assert.match(party, /roundCanAutoResolve\(game, thread\.id\)/);
  assert.match(party, /startRoundReview\(round\)/);
  assert.match(turn, /advanceSideThreadRound\(thread\)/);
  assert.match(turn, /roundResult === 'handled'/);
  assert.match(turn, /pendingRounds/);
  assert.match(turn, /advanceSideThreadRound\(live\)/);
  assert.match(turn, /scheduledLineThread\(APP\.game\)/);
  assert.match(round, /scheduledLineThread\(game\)/);
  assert.match(round, /scheduledId = DnD\.scheduledLineThread\(game\)/);
  assert.match(round, /thread\.id !== scheduledId\) continue/);
  assert.match(round, /pendingAllowed/);
  assert.match(party, /function maybeOpenScheduledPlayerRound/);
  assert.match(party, /function openScheduledPlayerRound/);
  assert.match(party, /openingNext/);
  assert.match(party, /openNextRound: true/);
  assert.match(party, /下一轮开场 — 只开轮/);
  assert.match(party, /DnD\.travelTurnHint\(DnD\.journeyForThread\(game, thread\.id\), thread\)/);
  assert.match(party, /travelHint \? `- \$\{travelHint\}/);
  assert.match(party, /DnD\.partyLevelUpBoundaryHint\(game\)/);
  assert.match(party, /levelUpHint \? `- \$\{levelUpHint\}/);
  assert.match(party, /本轮 scene 必须发生在当前地点/);
  assert.match(party, /旅行时间\/路程只能在玩家宣言后的 round resolve 结算/);
  assert.match(party, /也不要在 scene\/handoff 里写已经走过的时间/);
  assert.match(round, /maybeOpenScheduledPlayerRound\(\)/);
  assert.match(turn, /maybeOpenScheduledPlayerRound\(\)/);
  assert.match(turn, /limits\.openNextRound/);
  assert.match(turn, /DM 正在写下一轮开场/);
});

test('app helpers: review sends participant equipment to the DM, not a keyword check', () => {
  const round = files['31-round.js'];
  const party = files['33-party-turn.js'];
  assert.match(round, /roundEquipmentSummary\(game, threadId\)/);
  assert.match(round, /\[装备核对\]/);
  assert.match(round, /character show/);
  assert.match(round, /查阅、阅读、观察/);
  assert.match(round, /实际看到、读到/);
  assert.doesNotMatch(round, /equipmentViolation/);
  assert.doesNotMatch(party, /equipmentViolation/);
  assert.doesNotMatch(party, /EQUIPMENT_ALIAS/);
});

test('app helpers: AI player calls are serialized per character', () => {
  const round = files['31-round.js'];
  assert.match(round, /function playerCallLockKey/);
  assert.match(round, /APP\.playerCallLocks/);
  assert.match(round, /APP\.playerCallLocks\.has\(/);
  assert.match(round, /APP\.playerCallLocks\.delete\(/);
  assert.match(round, /resetRoundRuntimeForGame[\s\S]*playerCallLocks/);
  assert.match(files['30-turn.js'], /ask_players 只在桌边交谈回合可用/);
});

test('app helpers: battle prompts require a tool call to end the turn', () => {
  assert.match(files['36-battle-round.js'], /本回合必须用工具结束/);
  assert.match(files['36-battle-round.js'], /不会推进战斗游标/);
  assert.match(files['30-turn.js'], /战斗结算尚未成功推进/);
});

test('app helpers: AI player replies are not capped at 420 tokens', () => {
  const turn = files['30-turn.js'];
  assert.match(turn, /maxTokens: profile\.maxTokens \|\| 0/);
  assert.doesNotMatch(turn, /maxTokens: profile\.maxTokens \|\| 420/);
});

test('app helpers: meta text in action mode is rerouted to table talk, not a round action', () => {
  const actions = files['20-actions.js'];
  assert.match(actions, /DnD\.isMetaQuestion\(text, \{\}, \{ explicit: true \}\)/);
  assert.match(actions, /submitTableTalk\(text, true\)/);
  assert.match(actions, /本轮行动尚未提交/);

  const party = files['33-party-turn.js'];
  assert.match(party, /function pruneStaleRoundResolveNotices/);
  assert.match(party, /clearRoundResolveNotice\(game, roundId\)/);
});

test('app helpers: round reject returns invalid actions to pending/re-poll', () => {
  const round = files['31-round.js'];
  assert.match(round, /function handleRoundRejections/);
  assert.match(round, /runtime\.pendingReject/);
  assert.match(round, /round\.rejections/);
  assert.match(round, /Promise\.allSettled\(aiRejections/);
  assert.match(round, /你准备「/);
  assert.match(round, /做什么？/);
  assert.doesNotMatch(round, /【本轮行动审查】|以下行动未通过/);

  const turn = files['30-turn.js'];
  assert.match(turn, /d\.action === 'reject'/);

  const render = files['10-render.js'];
  assert.match(render, /DM 退回了你的行动/);
  assert.match(render, /myRejection/);
  assert.match(render, /roundRejectNotice|rejections\.length/);
  assert.match(render, /const forceKey = needsHuman/);
  assert.match(render, /APP\.forcedActionKey !== forceKey/);
  assert.match(round, /if \(!already\) \{\s+APP\.composerMode = 'action';/);
});

test('app helpers: danger warnings can be confirmed or adjusted', () => {
  const round = files['31-round.js'];
  assert.match(round, /function handleRoundWarnings/);
  assert.match(round, /function confirmRoundWarning/);
  assert.match(round, /round\.warnings/);
  assert.match(round, /confirmed: action === warning\.originalAction/);

  const render = files['10-render.js'];
  assert.match(render, /DM 提醒/);
  assert.match(render, /round-confirm/);
  assert.match(render, /round-adjust/);

  const actions = files['20-actions.js'];
  assert.match(actions, /case 'round-confirm'/);
  assert.match(actions, /case 'round-adjust'/);
});

test('app helpers: review handles a conflict and a rejection from the same turn', () => {
  const round = files['31-round.js'];
  assert.match(round, /const hadConflict = !!\(current\.conflict && current\.conflictTarget\)/);
  assert.match(round, /if \(current\.conflict && current\.conflictTarget\) \{/);
  assert.match(round, /if \(current\.rejections\?\.length\) await handleRoundRejections/);
});

test('app helpers: resolved rounds auto-open the next round', () => {
  const round = files['31-round.js'];
  assert.match(round, /function maybeOpenNextRound/);
  assert.match(round, /maybeOpenNextRound\(threadId, current\)/);
  assert.doesNotMatch(round, /live\.mode === 'travel'/);
  assert.doesNotMatch(round, /\['traveling', 'paused'\]\.includes\(journey\.status\)/);
  assert.match(round, /roundCanAct\(game, humanId\)/);
  assert.match(round, /auto-open|自动开下一轮/i);
});

test('app helpers: a merged line with pending arrivals opens a fallback round', () => {
  const round = files['31-round.js'];
  const fallback = bodyOf(files['20-actions.js'], 'ensureMergedLineRound');
  assert.match(fallback, /pendingArrivals/);
  assert.match(fallback, /DnD\.roundOpen/);
  assert.match(fallback, /startRound/);
  assert.match(fallback, /clearThreadArrivals/);
  assert.match(round, /ensureMergedLineRound\(\)/);
  const turn = files['30-turn.js'];
  assert.match(turn, /ensureMergedLineRound\(\)/);
});

test('app helpers: shop cards have a dedicated render slice', () => {
  assert.match(files['10-render.js'], /if \(m\.role === 'shop'\) return shopMessageHtml\(m\)/);
  assert.match(files['11-shop-render.js'], /function shopMessageHtml/);
  assert.match(files['11-shop-render.js'], /shop-item-price/);
  assert.doesNotMatch(files['10-render.js'], /function shopMessageHtml/);
});

test('app helpers: AI declarations have a watchdog and stale-payload recovery', () => {
  const round = files['31-round.js'];
  assert.match(round, /function scheduleAiWatchdog/);
  assert.match(round, /function callPlayerWithTimeout/);
  assert.match(round, /AI_DECLARE_TIMEOUT_MS/);
  assert.match(round, /runtime\.aiWatchdog/);
  assert.match(round, /stale payload/);
  assert.match(round, /thinking\.length && !hasNotices && thread\.id === scheduledId/);
  assert.match(round, /thread\.id !== scheduledId\) continue/);
  assert.match(round, /function fallbackThinkingAi/);
  assert.match(round, /fallbackThinkingAi\(game, threadId\)/);

  const turn = files['30-turn.js'];
  assert.match(turn, /scheduleAiWatchdog\(d\.payload\?\.threadId\)/);
  assert.match(files['33-party-turn.js'], /callPlayerWithTimeout/);
});

test('app helpers: opening rounds stop before a second narration', () => {
  const turn = files['30-turn.js'];
  assert.match(turn, /DnD\.roundToolAction\(args\)/);
  assert.match(turn, /DnD\.roundOpeningArgsError\(args\)/);
  assert.match(turn, /requireHandoff: !!limits\.openNextRound/);
  assert.match(turn, /roundOpenedScene = true/);
  assert.match(turn, /if \(limits\.roundOpenedScene\) break/);
  assert.match(turn, /limits\.roundResolved && name === 'round'/);
  assert.match(turn, /openingFailed/);
  const actions = files['20-actions.js'];
  assert.match(actions, /limits\.roundOpenedScene/);
  assert.match(files['31-round.js'], /payload\.roundId === round\.id/);
  assert.match(files['31-round.js'], /round\.handoff \? ''/);
});

test('app helpers: character and scenario UI show the active ruleset', () => {
  assert.match(files['00-base.js'], /function rulesetName/);
  assert.match(files['40-scenario.js'], /rulesetName\(s\.rulesetId\)/);
  assert.match(files['40-scenario.js'], /rulesetName\(scenario\.rulesetId\)/);
  assert.match(files['50-character-library.js'], /rulesetName\(c\.rulesetId\)/);
  assert.match(files['60-adapt.js'], /rulesetName\(scenario\.rulesetId\)/);
  assert.match(files['82-sheet.js'], /ruleset\.name/);
});

test('app helpers: DM defaults to unlimited max tokens and a 100k context budget', () => {
  const base = files['00-base.js'];
  assert.match(base, /dm: \{[^}]*maxTokens: 0/);
  assert.match(base, /player: \{[^}]*maxTokens: 0/);
  assert.match(base, /contextBudgetTokens: DnD\.DEFAULT_CONTEXT_BUDGET_TOKENS \|\| 100000/);
  assert.match(base, /contextBudgetTokens = DnD\.clamp\(DnD\.intOr\(s\.contextBudgetTokens, 100000\)/);
  const coreBase = fs.readFileSync(path.join(ROOT, 'web', 'js', 'core', '00-base.js'), 'utf8');
  assert.match(coreBase, /DEFAULT_CONTEXT_BUDGET_TOKENS = 100000/);
  assert.match(base, /reasoningEffort: ''/);
  const api = files['70-api.js'];
  assert.match(api, /assign-\$\{prefix\}-reasoningEffort/);
  assert.match(api, /reasoningEffort/);
});

test('app helpers: provider presets are shown as one flat list', () => {
  const body = bodyOf(files['70-api.js'], 'presetPickerHtml');
  assert.match(body, /DnD\.ApiConfig\.PRESETS/);
  assert.doesNotMatch(body, /preset-group-title/);
});

test('app helpers: AI rounds receive scene plus handoff', () => {
  assert.match(files['31-round.js'], /DnD\.roundOpeningText\(round/);
  assert.match(files['36-battle-round.js'], /DnD\.roundOpeningText\(round/);
  assert.match(files['33-party-turn.js'], /round\?\.handoff/);
  assert.match(files['33-party-turn.js'], /meta: \{ roundId: round\.id, handoff: true \}/);
  assert.match(files['33-party-turn.js'], /roundOpeningText\(round\)/);
  assert.match(files['33-party-turn.js'], /handoff/);
  assert.match(files['33-party-turn.js'], /不要复述 scene/);
});

test('app helpers: stuck AI declarations can be retried manually', () => {
  const round = files['31-round.js'];
  assert.match(round, /function startRoundReconciler/);
  assert.match(round, /function reconcileStuckRounds/);
  assert.match(round, /visibilitychange/);
  assert.match(round, /runtime\.runningSince/);
  assert.match(round, /runtime\.runId !== runId/);
  const party = files['33-party-turn.js'];
  assert.match(round, /function fallbackThinkingAi/);
  assert.match(party, /function ensureRoundSceneNarration/);
  assert.match(party, /const scene = String\(round\?\.scene \|\| ''\)\.trim\(\)/);
  assert.match(round, /ensureRoundSceneNarration\(game, threadId, round\)/);
  assert.match(round, /ensureRoundSceneNarration\(game, thread\.id, round\)/);
  assert.match(party, /roundScene: true/);
  assert.match(round, /callPlayerWithTimeout\(target, payload\.text/);
  assert.match(round, /callPlayerWithTimeout\(target, rejection\.text/);
  assert.match(round, /callPlayerWithTimeout\(target, warning\.text/);
  assert.match(round, /startRound failed/);

  const actions = files['20-actions.js'];
  assert.match(actions, /case 'round-retry-ai'/);
  assert.match(actions, /重新询问 AI 玩家/);

  const render = files['10-render.js'];
  assert.match(render, /AI 还没有表态/);
  assert.match(render, /round-retry-ai/);
});

test('app helpers: player actions auto-open a round when none is active', () => {
  const actions = files['20-actions.js'];
  assert.match(actions, /!activeRound && APP\.composerMode === 'action'/);
  assert.match(actions, /DnD\.finalizeMainWait\(APP\.game\)/);
  assert.match(actions, /DnD\.roundCanAct\(APP\.game, charId\)/);
  assert.match(actions, /DnD\.roundOpen\(APP\.game, lineId/);
  assert.match(actions, /startRound\(\{/);

  const render = files['10-render.js'];
  assert.match(render, /开始行动/);
  assert.match(render, /const actionMode = APP\.composerMode === 'action'/);
  assert.match(render, /round\.phase !== 'closed' && round\.phase !== 'resolved'/);

  const round = files['31-round.js'];
  assert.match(round, /current\.phase === 'resolved'/);
});

test('app helpers: review requires round resolve and leaves a boundary', () => {
  const source = files['31-round.js'];
  assert.match(source, /current\.phase === 'resolved'/);
  assert.match(source, /round resolve/);
  assert.doesNotMatch(source, /DnD\.roundResolve\(game, threadId\);\s*\n\s*DnD\.roundClose\(game, threadId\);/);

  const turn = files['30-turn.js'];
  assert.match(turn, /时间只在 round 结算时推进/);
  assert.match(turn, /name === 'tick'/);
  assert.match(turn, /heartbeat:.*!opts\.roundReview/);
  assert.match(source, /result\?\.busy/);
  assert.match(source, /round\.phase === 'review' && round\.reference/);
  assert.match(source, /roundReviewNotice/);

  const actions = files['20-actions.js'];
  assert.match(actions, /round\?\.phase === 'review'[\s\S]*!limits\.roundResolved[\s\S]*!limits\.roundReviewHandled[\s\S]*!limits\.tableTalk[\s\S]*!limits\.meta/);
});

test('app helpers: round messages are chat rows with an action badge', () => {
  const source = files['10-render.js'];
  assert.match(source, /function renderRoundUi\(/);
  assert.match(source, /function roundStripHtml\(/);
  assert.match(source, /badge-action/);
  assert.match(source, /msg-player-action/);
});


test('app helpers: survival bars are gated and shared', () => {
  assert.match(files['10-render.js'], /function survivalBarsHtml/);
  assert.match(files['10-render.js'], /survivalEnabled/);
  assert.match(files['82-sheet.js'], /survivalBarsHtml/);
  assert.match(files['50-character-library.js'], /showSurvivalEffects/);
  const css = fs.readFileSync(path.join(ROOT, 'web', 'css', 'app.css'), 'utf8');
  assert.match(css, /\.survival-bars/);
  assert.match(css, /\.survival-fill\.danger/);
});

test('app helpers: the sheet hides quick HP and the JSON editor', () => {
  const sheet = bodyOf(files['82-sheet.js'], 'openSheet');
  assert.doesNotMatch(sheet, /快速 HP 调整/);
  assert.doesNotMatch(sheet, /data-action="sheet-hp"/);
  assert.doesNotMatch(sheet, /编辑 JSON/);
  assert.doesNotMatch(sheet, /data-action="sheet-edit"/);
  assert.match(sheet, /data-action="sheet-to-library"/);
});

test('app helpers: the topbar omits the DM model pill and library shortcuts', () => {
  const index = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
  assert.doesNotMatch(index, /id="btnPlayers"/);
  assert.doesNotMatch(index, /id="btnScenario"/);
  assert.doesNotMatch(index, /id="btnCharacter"/);
  assert.match(index, /id="btnPlayers2"/);
  const topbar = bodyOf(files['10-render.js'], 'renderTopbar');
  assert.doesNotMatch(topbar, /<strong>DM<\/strong>/);
  assert.doesNotMatch(topbar, /assignmentLabel/);
  assert.match(topbar, /pill-location/);
});

test('app helpers: level-up UI is wired to core apply/cancel', () => {
  assert.ok(files['84-levelup.js'], '84-levelup.js is missing');
  assert.match(files['84-levelup.js'], /openLevelUpModal/);
  assert.match(files['84-levelup.js'], /DnD\.applyLevelUp/);
  assert.match(files['84-levelup.js'], /DnD\.cancelLevelUp/);
  assert.match(files['30-turn.js'], /levelUpQueue/);
  assert.match(files['30-turn.js'], /runLevelUpRequests/);
  assert.match(files['30-turn.js'], /levelUpDeferredMessage/);
  assert.match(files['84-levelup.js'], /function levelUpDeferredMessage/);
  assert.match(files['20-actions.js'], /LEVELUP_ACTIONS/);
});

test('app helpers: level-up expert prompt includes the character race', () => {
  const block = bodyOf(files['54-character-wizard.js'], 'levelUpCharacterBlock');
  assert.match(block, /race: ch\?\.race \|\| ''/);
});

test('app helpers: new campaigns gate plans and character progression before creation', () => {
  const startAdapted = bodyOf(files['60-adapt.js'], 'startAdaptedGame');
  assert.match(startAdapted, /DnD\.Adapt\.readiness\(scenario, APP\.adaptTeam\)/);
  assert.ok(startAdapted.indexOf('DnD.Adapt.readiness') < startAdapted.indexOf('DnD.Adapt.toGame'));

  const addCard = bodyOf(files['50-character-library.js'], 'addCardToCurrentCampaign');
  assert.match(addCard, /DnD\.Adapt\.progressionProblem\(card\)/);
  assert.ok(addCard.indexOf('rosterLocked') < addCard.indexOf('progressionProblem'));
  assert.ok(addCard.indexOf('progressionProblem') < addCard.indexOf('attachToGame'));

  const importCards = bodyOf(files['85-add-character.js'], 'triggerCharacterImport');
  assert.match(importCards, /DnD\.Adapt\.progressionProblem\(card\)/);
  assert.ok(importCards.indexOf('progressionProblem') < importCards.indexOf('attachToGame'));

  const createForm = bodyOf(files['85-add-character.js'], 'createCharacterFromForm');
  assert.match(createForm, /DnD\.Adapt\.progressionProblem\(ch\)/);
  assert.ok(createForm.indexOf('progressionProblem') < createForm.indexOf('APP.game.characters[id] = ch'));
});

test('app helpers: adaptation is the only new-campaign entry', () => {
  const render = files['10-render.js'];
  assert.doesNotMatch(render, /data-action="(?:start-new|start-seed)"/);
  assert.doesNotMatch(files['40-scenario.js'], /data-action="scenario-use"/);
  assert.doesNotMatch(files['50-character-library.js'], /data-action="character-join-new"/);
  assert.doesNotMatch(files['35-save.js'], /'start-new'|'start-seed'|'create-game'/);
  assert.match(render, /data-action="open-adapt"[^>]*>🧭 开始新战役/);
  assert.match(files['60-adapt.js'], /<h1>开始新战役<\/h1>/);
});

test('app helpers: hand-filled characters start with a basic route', () => {
  const createForm = bodyOf(files['85-add-character.js'], 'createCharacterFromForm');
  assert.match(createForm, /progression: DnD\.basicProgression\(20\)/);
  const readForm = bodyOf(files['52-character-form.js'], 'readCharacterForm');
  assert.match(readForm, /DnD\.basicProgression\(20\)/);
  assert.match(readForm, /original\?\.progression/);
});

test('app helpers: AI level-up falls back to defaults and session advance guards hold', () => {
  const levelup = files['84-levelup.js'];
  assert.match(levelup, /function resolveLevelUpDefaults/);
  assert.match(levelup, /choices\.some\(\(choice\) => choice\.id !== 'subclass'\)/);
  assert.match(levelup, /已按默认子职结算本次升级/);
  assert.match(levelup, /需要角色专家或玩家确认/);
  assert.match(levelup, /choice\?\.id !== 'subclass'\) return null/);
  assert.match(levelup, /levelUpId: record\.id, retry: false/);
  const turn = files['30-turn.js'];
  assert.match(turn, /name === 'advance_session' \|\| name === 'new_session'/);
});

test('app helpers: adaptation repair also demands a progression route', () => {
  assert.match(files['60-adapt.js'], /DnD\.Adapt\.adaptationProblems/);
  assert.match(files['54-character-wizard.js'], /problemsFor/);
});

test('scenario library: selecting a scenario loads its preview', () => {
  const action = bodyOf(files['40-scenario.js'], 'handleScenarioAction');
  assert.match(action, /case 'scenario-select':/);
  assert.match(action, /APP\.scenarioCurrent = id \? await DnD\.Scenario\.get\(id\) : null/);
});

test('scenario workflow: entry, state and stage 1 shell are wired', () => {
  assert.match(files['41-scenario-workflow.js'], /APP\.scenarioWorkflow/);
  assert.match(files['41-scenario-workflow.js'], /function openScenarioWorkflow/);
  assert.match(files['41-scenario-workflow.js'], /function runWorkflowTurn/);
  assert.match(files['40-scenario.js'], /scenario-workflow-create/);
});

test('scenario workflow: a late run cannot re-save a discarded or replaced draft', () => {
  const source = files['41-scenario-workflow.js'];
  assert.match(source, /APP\.scenarioWorkflowJob === job && APP\.scenarioWorkflow\?\.id === draft\.id/);
  assert.match(source, /event\.stopPropagation\(\)/);

  const open = bodyOf(source, 'openScenarioWorkflow');
  assert.match(open, /controller\?\.abort\(\)/);
  assert.match(open, /APP\.scenarioWorkflowJob = null/);

  const discard = bodyOf(source, 'discardScenarioWorkflow');
  assert.match(discard, /controller\?\.abort\(\)/);
  assert.match(discard, /APP\.scenarioWorkflowJob = null/);
});

test('scenario workflow: stages 2-4 render and auto-run are wired', () => {
  const shell = files['41-scenario-workflow.js'];
  const stages = files['42-scenario-workflow-stages.js'];
  assert.ok(stages, '42-scenario-workflow-stages.js is missing');
  assert.match(shell, /renderWorldStage/);
  assert.match(shell, /renderDetailsStage/);
  assert.match(shell, /renderStatsStage/);
  assert.match(shell, /autoRun/);
  assert.match(shell, /stale/);
  assert.match(stages, /function renderWorldStage/);
  assert.match(stages, /function renderDetailsStage/);
  assert.match(stages, /function renderStatsStage/);

  // Regression: the book on_complete summary is model text and must be escaped.
  assert.match(stages, /on_complete \$\{esc\(workflowMetaSummary\(book\.onComplete\)/);
  assert.doesNotMatch(stages, /\$\{workflowMetaSummary\(/);

  // Auto-run must advance an approved stage instead of regenerating it, and it
  // must confirm Stage 4 before stopping at the Stage 5 summary.
  const confirm = bodyOf(shell, 'confirmWorkflowStage');
  assert.match(confirm, /entry\.status !== 'ready' && entry\.status !== 'approved'/);
  const advance = bodyOf(shell, 'workflowAutoRunAdvance');
  assert.match(advance, /entry\.status !== 'ready' && entry\.status !== 'approved'/);
  assert.match(advance, /四个创作阶段已完成并确认/);
  const start = bodyOf(shell, 'workflowAutoRunStart');
  assert.match(start, /entry\.status === 'ready' \|\| entry\.status === 'approved'/);
});

test('scenario workflow: stage 5 summary and full revision are wired', () => {
  assert.match(files['43-scenario-workflow-review.js'], /buildSummary/);
  assert.match(files['43-scenario-workflow-review.js'], /summaryMode/);
  assert.match(files['43-scenario-workflow-review.js'], /显示 DM 秘密/);
  assert.match(files['41-scenario-workflow.js'], /versions\.review/);
});

test('scenario workflow: review copy is gated and snapshots stay flat', () => {
  const review = files['43-scenario-workflow-review.js'];
  const shell = files['41-scenario-workflow.js'];

  const render = bodyOf(review, 'renderReviewStage');
  assert.match(
    render,
    /data-action="scenario-workflow-copy-summary" \$\{running \|\| secretProblems\.length > 0 \? 'disabled' : ''\}/
  );

  const copy = bodyOf(review, 'copyScenarioWorkflowSummary');
  assert.match(copy, /const secretProblems = Array\.isArray\(summary\.secretProblems\)/);
  assert.match(
    copy,
    /if \(secretProblems\.length\) \{\s*return toast\(`玩家摘要安全检查未通过，不能复制：\$\{secretProblems\[0\]\}`, 'bad'\);/s
  );
  assert.ok(
    copy.indexOf('secretProblems.length') < copy.indexOf('navigator.clipboard'),
    'copy must check secretProblems before touching the clipboard'
  );

  const run = bodyOf(shell, 'runWorkflowTurn');
  assert.match(run, /snapshot\.versions\.review = \[\]/);

  const undo = bodyOf(review, 'undoScenarioWorkflowReview');
  assert.match(undo, /restored\.versions\.review = DnD\.deepClone\(versions\)/);
});

test('scenario workflow: saved scenarios continue and save as copy or overwrite', () => {
  assert.match(
    files['40-scenario.js'],
    /data-action="scenario-workflow-continue" data-id="\$\{attr\(scenario\.id\)\}"/
  );
  assert.match(files['40-scenario.js'], /'scenario-workflow-continue'/);

  const shell = files['41-scenario-workflow.js'];
  assert.match(shell, /case 'scenario-workflow-continue':/);
  const cont = bodyOf(files['43-scenario-workflow-review.js'], 'continueScenarioWorkflow');
  assert.match(cont, /DnD\.Scenario\.get\(/);
  assert.match(cont, /baseScenarioId === scenario\.id && d\.status === 'active'/);
  assert.match(cont, /已恢复未完成草稿/);
  assert.match(cont, /DnD\.ScenarioWorkflow\.draftFromScenario\(scenario\)/);

  const save = bodyOf(files['43-scenario-workflow-review.js'], 'saveScenarioWorkflowFinal');
  assert.match(save, /draft\.baseScenarioId/);
  assert.match(save, /confirm\(`覆盖原剧本《\$\{scenario\.title\}》？取消将保存为副本。`\)/);
  assert.match(save, /（副本）/);
  assert.match(save, /draft\.baseScenarioId = saved\.id/);
});

test('app helpers: battle rounds own their own turn routing', () => {
  const round = `${files['31-round.js']}\n${files['36-battle-round.js'] || ''}`;
  assert.match(round, /function startBattleRound\(/);
  assert.match(round, /function startBattleAiTurn\(/);
  assert.match(round, /function startBattleDmTurn\(/);
  assert.match(round, /function battleTurnPrompt\(/);
  assert.match(round, /mode === 'battle'/);
  assert.match(round, /battleCurrentActor/);
  const turn = files['30-turn.js'];
  assert.match(turn, /battleTurn/);
  assert.match(turn, /battleBoundary/);
  assert.match(turn, /round next|action === 'next'/);
});

test('app helpers: battle start overlay gates the player but not the battle flow', () => {
  const battle = files['36-battle-round.js'];
  assert.ok(battle, '36-battle-round.js is missing');
  assert.match(battle, /const BATTLE_INTRO_MS = 10000/);
  assert.match(battle, /function maybeShowBattleIntro\(/);
  assert.match(battle, /function beginBattleRound\(/);
  assert.match(battle, /function positionBattleIntro\(/);
  assert.match(battle, /querySelector\('main\.main'\)/);
  assert.match(battle, /main\.getBoundingClientRect\(\)/);
  assert.match(battle, /addEventListener\('resize'/);
  assert.match(battle, /function resetBattleIntroForLine\(/);
  assert.match(battle, /function showBattleIntro\(/);
  assert.match(battle, /function dismissBattleIntro\(/);
  assert.match(battle, /function clearBattleIntro\(/);
  assert.match(battle, /round\.battle\?\.introShown/);
  assert.match(battle, /round\.battle\.introShown = true/);
  assert.doesNotMatch(battle, /runtime\.battleIntroShown/);
  assert.match(battle, /\.inert\s*=\s*true/);
  assert.match(battle, /data-battle-intro-confirm/);
  assert.match(battle, /threadId !== playerViewThreadId\(APP\.game\)/);
  assert.match(battle, /APP\.headless/);
  assert.match(battle, /if \(!state \|\| state\.leaving\) return/);

  const begin = bodyOf(battle, 'beginBattleRound');
  assert.match(begin, /maybeShowBattleIntro\(round, threadId\)/);
  assert.doesNotMatch(begin, /await maybeShowBattleIntro/);
  assert.ok(
    begin.indexOf('maybeShowBattleIntro(round, threadId)') < begin.indexOf('startBattleRound(payload)'),
    'the overlay must be triggered before the first battle actor is routed'
  );

  const maybe = bodyOf(battle, 'maybeShowBattleIntro');
  assert.match(maybe, /if \(round\.battle\?\.introShown\) return false/);
  assert.match(maybe, /round\.battle\.introShown = true/);
  assert.match(maybe, /recordBattleStart/);

  const reset = bodyOf(battle, 'resetBattleIntroForLine');
  assert.doesNotMatch(reset, /battleIntroShown/);
  assert.match(reset, /clearBattleIntro\(\)/);

  const start = bodyOf(files['31-round.js'], 'startRound');
  assert.match(start, /beginBattleRound\(payload, round, threadId\)/);
  assert.match(start, /resetBattleIntroForLine\(threadId\)/);

  const record = bodyOf(battle, 'recordBattleStart');
  assert.match(record, /roundScene/);
  assert.match(record, /splice\(sceneIndex, 0, card\)/);

  const turn = files['30-turn.js'];
  assert.match(turn, /resetBattleIntroForLine\(turnThreadId\)/);
  const runTool = bodyOf(turn, 'runToolCall');
  assert.match(runTool, /maybeShowBattleIntroOnOpen\(name, args, res\)/);
  const early = bodyOf(battle, 'maybeShowBattleIntroOnOpen');
  assert.match(early, /res\.deferred\.action !== 'open'/);
  assert.match(early, /String\(args\?\.mode \|\| ''\) !== 'battle'/);
  assert.match(early, /maybeShowBattleIntro\(round, threadId\)/);
  assert.match(runTool, /resetBattleIntroForLine/);
  assert.match(runTool, /roundAction === 'close'/);

  const battleAfter = bodyOf(battle, 'battleAfterDmTurn');
  assert.match(battleAfter, /beginBattleRound\(pending, opened, threadId\)/);
  const boundary = bodyOf(battle, 'startBattleBoundaryTurn');
  assert.match(boundary, /beginBattleRound\(pending, live, id\)/);

  const actions = files['20-actions.js'];
  assert.match(actions, /if \(APP\.battleIntro\) \{ dismissBattleIntro\(\); return; \}/);

  const css = fs.readFileSync(path.join(ROOT, 'web', 'css', 'app.css'), 'utf8');
  assert.match(css, /\.battle-intro\s*\{[^}]*pointer-events:\s*auto/s);
  assert.match(css, /\.battle-intro\s*\{[^}]*z-index:\s*80/s);
  assert.match(css, /\.battle-intro\s*\{[^}]*inset:\s*64px 0 0 0/s);
  assert.match(css, /\.battle-intro\s*\{[^}]*--ink:\s*#f2e6cc/s);
  assert.match(css, /\.battle-intro\s*\{[^}]*rgba\(5, 4, 3, 0\.58\)/s);
  assert.match(css, /@keyframes battle-intro/);
});

test('app helpers: battle settlement ends before the next round opening', () => {
  const battle = files['36-battle-round.js'];
  const guard = bodyOf(battle, 'battleTurnRoundError');
  assert.match(guard, /action === 'close' && battleRound\?\.phase === 'resolved'/);
  assert.match(guard, /battleAdvances > 0/);
  assert.match(guard, /本轮已经推进\/结算/);
  assert.match(guard, /下一拍由系统调度/);

  const runTool = bodyOf(files['30-turn.js'], 'runToolCall');
  assert.match(runTool, /battleTurnRoundError\(action, limits, battleRound\)/);
  assert.match(runTool, /!\['narrate', 'roll_dice', 'roll_check', 'encyclopedia'\]\.includes\(name\)/);

  const endPrompt = bodyOf(battle, 'battleRoundEndPrompt');
  assert.match(endPrompt, /不要在同一回合/);
  assert.match(endPrompt, /boundary/);

  const boundary = bodyOf(battle, 'startBattleBoundaryTurn');
  assert.match(boundary, /复用上一轮顺序/);
  assert.match(boundary, /先 roll_dice 掷先攻/);
  assert.match(boundary, /round open\(mode:"battle"/);
});

test('app helpers: battle settlement permits join and topology changes outside resolving', () => {
  const turn = files['30-turn.js'];
  const gate = bodyOf(turn, 'runToolCall');
  const start = gate.indexOf('if (limits.battleTurn)');
  const end = gate.indexOf('if (limits.battleBoundary)');
  assert.ok(start >= 0 && end > start, 'battleTurn gate is missing');
  const battle = gate.slice(start, end);
  assert.match(battle, /action === 'join'/);
  assert.match(battle, /\['split', 'move', 'merge', 'close'\]/);
  assert.match(battle, /'wait', 'wake', 'continue'/);
  assert.match(battle, /turnPhase === 'resolving'/);
  assert.match(battle, /thread/i);
});

test('app helpers: battle handoff and boundary recovery are explicit', () => {
  const round = `${files['31-round.js']}\n${files['36-battle-round.js'] || ''}`;
  assert.match(round, /function startBattleBoundaryTurn\(/);
  assert.match(round, /function resumeBattleTurn\(/);
  assert.match(round, /turnPhase === 'round_end'/);
  assert.match(round, /battle.*boundary/i);
  assert.match(round, /if \(round\.mode === 'battle'\) return false/);
  const turn = files['30-turn.js'];
  assert.match(turn, /battleBoundary/);
});

test('app helpers: battle recovery holds at the resolved boundary instead of explore', () => {
  const battle = files['36-battle-round.js'];
  const boundary = bodyOf(battle, 'startBattleBoundaryTurn');
  assert.match(boundary, /battleBoundary: true/);
  assert.match(boundary, /round\.phase !== 'resolved'/);
  assert.doesNotMatch(boundary, /mode:\s*'explore'/);
  assert.match(boundary, /scheduleBattleRetry\((?:id|threadId)/);

  const reconcile = bodyOf(files['31-round.js'], 'reconcileStuckRounds');
  assert.match(reconcile, /if \(round\.mode === 'battle'\) \{/);
  assert.match(reconcile, /reconcileBattleRound\(thread, runtime\)/);
  const reconcileBattle = bodyOf(battle, 'reconcileBattleRound');
  assert.match(reconcileBattle, /resumeBattleTurn\(thread\.id\)/);
  assert.match(reconcileBattle, /turnPhase === 'round_end'/);

  const auto = bodyOf(files['31-round.js'], 'maybeAutoResolveRound');
  assert.match(auto, /if \(round\.mode === 'battle'\) return false/);

  const review = bodyOf(files['31-round.js'], 'startRoundReview');
  assert.match(review, /if \(round\.mode === 'battle'\) return/);

  const next = bodyOf(files['31-round.js'], 'maybeOpenNextRound');
  assert.match(next, /startBattleBoundaryTurn\(threadId\)/);

  const scheduled = bodyOf(files['33-party-turn.js'], 'maybeOpenScheduledPlayerRound');
  assert.match(scheduled, /round\.mode === 'battle'/);
  assert.match(scheduled, /startBattleBoundaryTurn\(scheduled\.id\)/);
});

test('app helpers: failed battle settlements retry and resume the current actor', () => {
  const battle = files['36-battle-round.js'];
  const dm = bodyOf(battle, 'startBattleDmTurn');
  assert.match(dm, /finally \{/);
  assert.match(dm, /scheduleBattleRetry\(threadId/);
  assert.match(dm, /round_end/);

  const resume = bodyOf(battle, 'resumeBattleTurn');
  assert.match(resume, /turnPhase === 'resolving'/);
  assert.match(resume, /startBattleDmTurn\(/);
  assert.match(resume, /startBattleAiTurn\(/);

  const turn = files['30-turn.js'];
  assert.match(turn, /battleAdvances/);
  assert.match(turn, /没有推进战斗回合/);
  assert.match(turn, /!opts\.battleTurn && !opts\.battleBoundary/);
  assert.match(turn, /!opts\.battleTurn && !opts\.battleBoundary && roundRuntime/);
  assert.match(turn, /scheduled\.round\?\.mode === 'battle'/);
  const runTurn = bodyOf(turn, 'runDMTurn');
  assert.match(runTurn, /limits\.worldTurns === 0 && !battleMode/);
});

test('app helpers: typing during a resolved battle cannot open explore', () => {
  const actions = bodyOf(files['20-actions.js'], 'sendHumanMessage');
  assert.match(actions, /const resolvedBattle = round\?\.mode === 'battle' && round\.phase === 'resolved'/);
  assert.match(actions, /战斗轮已结算，等 DM 选择继续战斗或回到探索/);
  assert.match(actions, /resumeBattleTurn\(lineId, \{ force: true \}\)/);
  const guard = actions.indexOf('if (resolvedBattle)');
  const open = actions.indexOf('DnD.roundOpen');
  assert.ok(guard >= 0 && open > guard, 'resolved-battle guard must precede roundOpen');
});

test('app helpers: battle recovery exhausts instead of retrying forever', () => {
  const battle = files['36-battle-round.js'];
  const retry = bodyOf(battle, 'scheduleBattleRetry');
  assert.match(retry, /BATTLE_RETRY_LIMIT/);
  assert.match(retry, /battleRetryExhausted = true/);
  assert.match(retry, /!dmReady\(\)/);
  assert.doesNotMatch(retry, /battleCooldown/);

  const reconcile = bodyOf(battle, 'reconcileBattleRound');
  assert.match(reconcile, /battleRetryTimer/);
  assert.match(reconcile, /battleRetryExhausted/);

  const resume = bodyOf(battle, 'resumeBattleTurn');
  assert.match(resume, /battleRetryTimer/);
  assert.match(resume, /battleRetryExhausted/);
  assert.match(resume, /opts\.force/);

  const boundary = bodyOf(battle, 'startBattleBoundaryTurn');
  assert.match(boundary, /round close\(reason:/);
  assert.match(boundary, /!dmReady\(\)/);
  assert.match(battle, /没有当前行动者/);
});

test('app helpers: battle strip and composer show the current actor', () => {
  const render = files['10-render.js'];
  assert.match(render, /round\.mode === 'battle'/);
  assert.match(render, /battleCurrentActor/);
  assert.match(render, /战斗/);
  assert.match(render, /等待.*行动|当前行动/);
  assert.match(render, /standDown/);
  assert.match(render, /停手/);

  const submit = bodyOf(files['31-round.js'], 'submitRoundAction');
  assert.match(submit, /battleSubmissionBlocked\(round, humanId\)/);
  assert.ok(
    submit.indexOf('battleSubmissionBlocked(round, humanId)') < submit.indexOf('DnD.roundDeclare'),
    'the battle gate must run before roundDeclare'
  );

  const composer = bodyOf(render, 'setComposerModeUi');
  const battleStart = composer.indexOf('if (actionMode && battle) {');
  const gateStart = composer.indexOf('if (battleGate) {');
  const gateEnd = composer.indexOf('} else if (actionMode && round && human', gateStart);
  assert.ok(battleStart >= 0 && gateStart > battleStart && gateEnd > gateStart, 'battle composer gate is missing');
  const battleBranch = composer.slice(battleStart, gateEnd);
  assert.match(battleBranch, /battleCurrent\.id !== humanId/);
  assert.match(battleBranch, /if \(battleGate\) \{\s*input\.disabled = true;\s*input\.placeholder = battleGate;/);

  const css = fs.readFileSync(path.join(ROOT, 'web', 'css', 'app.css'), 'utf8');
  assert.match(css, /\.round-chip\.current\b/);
  assert.match(css, /\.round-chip\.current \.round-dot\b/);
  assert.match(css, /\.round-chip\.skipped\b/);
  assert.match(css, /\.round-chip\.left\b/);
});

test('app helpers: battle rounds hide the explore AI-notice', () => {
  const body = bodyOf(files['10-render.js'], 'renderRoundUi');
  assert.match(body, /AI 还没有表态/);
  assert.match(
    body,
    /round\.mode !== 'battle' && round\.participants\.some\(\(entry\) => entry\.controller === 'ai' && entry\.status === 'thinking'\)/
  );
});

test('app helpers: retry-dm resumes a battle recovery instead of a generic turn', () => {
  const body = bodyOf(files['20-actions.js'], 'handleGenericAction');
  const start = body.indexOf("case 'retry-dm':");
  const end = body.indexOf("case 'round-confirm':");
  assert.ok(start >= 0 && end > start, 'retry-dm branch is missing');
  const retry = body.slice(start, end);
  assert.match(retry, /battleRetryExhausted/);
  assert.match(retry, /battleRetryExhausted = false/);
  assert.match(retry, /resumeBattleTurn\([^)]*\{ force: true \}\)/);
  assert.ok(
    retry.indexOf('resumeBattleTurn(') < retry.indexOf('await runDMTurn()'),
    'battle recovery must run before the generic DM turn'
  );
});

test('app helpers: start screen offers the most recently saved game first', () => {
  const body = bodyOf(files['10-render.js'], 'renderStartScreen');
  assert.match(body, /\[\.\.\.APP\.games\]\.sort\(/);
  assert.match(body, /b\.updatedAt/);
  assert.match(body, /games\[0\]/);
});

test('app helpers: scenario context window replaces the legacy budget field', () => {
  assert.match(files['70-api.js'], /setting-scenario-context-window/);
  assert.match(files['70-api.js'], /contextWindow/);
  assert.doesNotMatch(files['70-api.js'], /setting-scenario-context-budget/);

  assert.match(files['40-scenario.js'], /resolveContextWindow/);
  assert.doesNotMatch(files['40-scenario.js'], /scenarioContextBudgetTokens,\s*96000/);
});

test('app helpers: round-opening turns keep the thread isolation hint', () => {
  const body = bodyOf(files['30-turn.js'], 'runDMTurn');
  assert.match(body, /const fullTurnHints/);
  assert.match(body, /opts\.openNextRound/);
  assert.match(body, /DnD\.threadIsolationHint/);
  assert.match(body, /filter\(Boolean\)\.join/);
});

test('app helpers: review and split boundaries suppress out-of-order turn text', () => {
  assert.match(files['20-actions.js'], /function pushDmTurnResult/);
  assert.match(files['20-actions.js'], /round\?\.phase === 'review'/);
  assert.match(files['20-actions.js'], /limits\.splitTurn/);
  assert.match(files['20-actions.js'], /limits\.roundReviewHandled/);
  assert.match(files['30-turn.js'], /pushDmTurnResult/);
  assert.match(files['30-turn.js'], /roundResolved = true/);
  assert.match(files['30-turn.js'], /DnD\.roundReviewActionHandled\(roundAction\)/);
  assert.match(files['30-turn.js'], /splitTurn = true/);
  assert.match(files['30-turn.js'], /ERROR: 分线已完成/);
});

test('app helpers: the chat keeps three rounds and history can jump to a round', () => {
  const renderChat = bodyOf(files['10-render.js'], 'renderChat');
  assert.match(renderChat, /recentChatRounds\(allMessages, CHAT_RECENT_ROUNDS\)/);
  assert.match(files['10-render.js'], /const CHAT_RECENT_ROUNDS = 3/);
  assert.match(files['10-render.js'], /function groupChatRounds/);
  assert.match(files['10-render.js'], /data-action="open-history"/);
  assert.match(files['34-modals.js'], /function openHistoryModal/);
  assert.match(files['34-modals.js'], /historyRoundSelect/);
  assert.match(files['20-actions.js'], /open-history/);
  const index = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
  assert.match(index, /id="btnHistory"/);
  assert.match(fs.readFileSync(path.join(ROOT, 'web', 'css', 'app.css'), 'utf8'), /\.history-shell\s*\{/);
});

test('app helpers: encyclopedia has a card, modal and composer entry points', () => {
  assert.match(files['10-render.js'], /m\.role === 'encyclopedia'/);
  assert.match(files['10-render.js'], /data-action="open-encyclopedia"/);
  assert.match(files['89-encyclopedia.js'], /const term = m\.meta\?\.term \|\| m\.text/);
  assert.match(files['89-encyclopedia.js'], /esc\(term\)/);
  assert.match(files['89-encyclopedia.js'], /attr\(m\.meta\?\.entryId \|\| ''\)/);
  assert.match(files['89-encyclopedia.js'], /function openEncyclopediaModal/);
  assert.match(files['89-encyclopedia.js'], /DnD\.renderMarkdown\(entry\.description\)/);
  assert.match(files['20-actions.js'], /ENCYCLOPEDIA_ACTIONS/);
  assert.match(files['30-turn.js'], /'encyclopedia'/);
  assert.doesNotMatch(files['30-turn.js'], /DnD\.loreQuestionHint/);
  assert.match(files['89-encyclopedia.js'], /event\.isComposing/);
  assert.match(files['89-encyclopedia.js'], /搜索概念、别名或描述…/);
  assert.match(files['89-encyclopedia.js'], /又称：/);
  const index = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
  assert.match(index, /data-action="open-encyclopedia"/);
  assert.match(index, /title="百科全书"/);
});

test('app helpers: encyclopedia archivist agent is wired to the core contract', () => {
  const slice = files['90-encyclopedia-archivist.js'];
  assert.match(slice, /ENCYCLOPEDIA_ARCHIVIST_DEBOUNCE_MS\s*=\s*600/);
  assert.match(slice, /ENCYCLOPEDIA_WRITER_MAX_ADDS\s*=\s*10/);
  assert.match(slice, /ENCYCLOPEDIA_WRITER_MAX_RESEARCH_ROUNDS\s*=\s*2/);
  assert.match(slice, /ENCYCLOPEDIA_WRITER_TEMPERATURE\s*=\s*0\.2/);
  assert.match(slice, /ENCYCLOPEDIA_WRITER_MAX_WRITE_ROUNDS\s*=\s*2/);
  assert.match(slice, /3–5 句/);
  assert.match(slice, /100–200 字/);
  assert.match(slice, /资料不足时可以补充安全的公开背景细节/);
  assert.match(slice, /worldSeed/);
  assert.match(slice, /不要编造关键事实/);
  assert.match(slice, /按系统 prompt 的类别角度/);
  assert.match(slice, /写入轮只允许 encyclopedia 的 add\/update/);
  assert.match(slice, /立刻改用 add\/update/);
  assert.match(slice, /研究轮先查世界文件/);
  assert.match(slice, /人物和组织条目.*只写资料或叙事明确给出的信息/);
  assert.match(slice, /资料不足时保持 2–3 句/);
  assert.match(slice, /人物和组织条目最多 3 句/);
  assert.match(slice, /不要写推测性的内心想法/);
  assert.match(slice, /writeRounds \+= 1/);
  assert.match(slice, /writeRounds >= ENCYCLOPEDIA_WRITER_MAX_WRITE_ROUNDS/);
  assert.doesNotMatch(slice, /if \(!researchRound\) break;/);
  assert.doesNotMatch(slice, /不要编造叙事和世界资料里没有的内容/);
  assert.doesNotMatch(slice, /地点：位置与地形|按类别选择 3–4 个稳定角度/);
  assert.doesNotMatch(slice, /description 只写 1–3 句/);
  assert.doesNotMatch(slice, /supplementTried|还没有写入/);
  assert.doesNotMatch(slice, /maxTokens:\s*1200/);
  assert.match(slice, /DnD\.ENCYCLOPEDIA_ARCHIVIST_PROMPT/);
  assert.match(slice, /DnD\.ENCYCLOPEDIA_WRITER_PROMPT/);
  assert.match(slice, /function encyclopediaWriterSystemPrompt/);
  assert.match(slice, /DnD\.Worldview\.forGame\(game\)/);
  assert.match(slice, /# 全局世界观/);
  assert.match(slice, /剧本 \/ 世界文件 \/ 已有百科 \/ 本回合叙事优先/);
  assert.match(slice, /encyclopediaWriterSystemPrompt\(game\)/);
  assert.match(slice, /DnD\.prepareEncyclopediaArchivistCandidates/);
  assert.match(slice, /DnD\.buildEncyclopediaWriterContext/);
  assert.match(slice, /DnD\.addApiUsage\(game, 'archivist'/);
  assert.match(slice, /world_lookup/);
  assert.match(slice, /world_read/);
  assert.match(slice, /world_search/);
  assert.match(slice, /get_state/);
  assert.match(files['00-base.js'], /encyclopediaArchivist: true/);
});

test('app helpers: worldview setting is exposed in game settings', () => {
  assert.match(files['00-base.js'], /worldview: 'duanji'/);
  assert.match(files['00-base.js'], /DnD\.Worldview\.normalizeId\(s\.worldview\)/);
  assert.match(files['80-settings.js'], /setting-worldview/);
  assert.match(files['80-settings.js'], /APP\.game\?\.worldviewId \|\| APP\.settings\.worldview/);
  assert.match(files['80-settings.js'], /data-current=/);
  assert.match(files['80-settings.js'], /APP\.game\.worldviewId = nextWorldview/);
  assert.match(files['80-settings.js'], /if \(!APP\.game \|\| changed\) APP\.settings\.worldview = nextWorldview/);
});

test('app helpers: DM turns queue one debounced encyclopedia audit', () => {
  assert.match(files['30-turn.js'], /queueEncyclopediaAuditForTurn/);
  assert.match(files['30-turn.js'], /auditChatStart/);
  assert.match(files['30-turn.js'], /APP\.settings\.encyclopediaArchivist !== false/);
  assert.match(files['90-encyclopedia-archivist.js'], /function queueEncyclopediaAuditForTurn/);
  assert.match(files['90-encyclopedia-archivist.js'], /ENCYCLOPEDIA_ARCHIVIST_MIN_TEXT/);
  assert.match(files['80-settings.js'], /setting-encyclopediaArchivist/);
  assert.match(files['80-settings.js'], /encyclopediaArchivist/);
});

test('app helpers: new messages keep the reader position and offer a jump button', () => {
  const renderChat = bodyOf(files['10-render.js'], 'renderChat');
  assert.match(files['10-render.js'], /function updateChatJump/);
  assert.match(files['10-render.js'], /function scrollChatToLatest/);
  assert.match(files['10-render.js'], /scrollChatToLatest\(false\)/);
  assert.doesNotMatch(renderChat, /forceScroll/);
  assert.doesNotMatch(renderChat, /isNearBottom\(scroller, 180\)/);

  const index = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
  assert.match(index, /id="btnJumpLatest"/);
  assert.match(index, /class="chat-wrap"/);
  assert.match(files['20-actions.js'], /btnJumpLatest/);
  assert.match(files['20-actions.js'], /chatScroll.*addEventListener\('scroll'/s);
  assert.match(files['20-actions.js'], /window\.addEventListener\('resize', updateChatJump/);
  assert.match(fs.readFileSync(path.join(ROOT, 'web', 'css', 'app.css'), 'utf8'), /\.chat-jump\s*\{/);
});
