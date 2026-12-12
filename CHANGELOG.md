# Changelog

All notable changes to DnD Open Table.

## [Unreleased]

### Added

- **《围攻》 is now the second published sample scenario.** `library/scenarios/siege/` is tracked in the repo alongside `five-days-post-road`; the library README and test sample order list it as the second sample. The package remains a normal editable scenario entry, not embedded in `dist`.
- **Scenario player identity is a first-class field.** `scenario.playerIdentity` is normalized, validated (warning if missing), copied to `campaign.playerIdentity` at game creation, and injected into the DM stable prompt and every AI-player system prompt. The 《围攻》 scenario now carries the Greyford Freemen identity; the current save was refreshed from the scenario package and its `campaign.playerIdentity`, `dm/screen.md`, DM notes, commission item and static handouts were updated. Existing saves without the field simply omit the block.
- **Shop catalog cards.** New `shop` tool renders a merchant's wares as a chat card instead of a prose price table. Each item is `{name, description, price}`; `kind` selects 出售 / 收购 / 服务. The tool is display-only: it does not charge currency, add items, or persist a shop state. Canonical stock and prices stay in the NPC/location world files, and completed trades still use `inventory consume` / `add`. AI players see a compact `[商店目录]` block in their recent public events, and `buildDMHistory` uses the same format, so the table does not have to repeat the catalog in prose.
- **Death and revival.** A dead character is marked with the `dead` condition after failed death saves. Outside combat, `character revive` supports `scroll` (consumes a carried item tagged `revive` via `item_id`), `temple`, `dark_ritual` or `other`; `cost` is required, the action clears death/unconscious conditions, restores HP (default 1), and writes an audit entry. `temple` adds `复生虚弱`; `dark_ritual` adds `灰烬印记`, sets `morkanMarked`, and tells the DM to advance `ritual`/`siege`. The system does not auto-charge gold or spell slots. In 《围攻》, the `revivify-scroll` is a very-low-probability exploration find (once per site, d100 99–00, max one per campaign), not a fixed reward.
- **Siege militia is strategic, not a second party.** `dm/militia.md` separates the off-screen `militia` clock and event-text battles from the player battlefield, where at most 1–2 supporting militia NPCs appear. The full militia roster is not put into initiative.
- **《围攻 / Siege》开放世界围城剧本。** 单 session 框架、Greyford hub、10 个可探索地点、10 条锁钥关系、6 波围城/压力与 0–20 的细粒度 `siege` 时钟（城镇压力由 2–3 天自然增长 + 4–5 天/波次前后的敌方破坏行动组成，探索不推进 `siege`；总攻只作为玩家拖延导致的被迫决战，重铸 Dawnbreak 不触发）、民兵/设施/圣剑重铸与 7 条支线；含 5e 昼夜遭遇、主/小 Boss、线索/手札和 1–8 级成长；装备按 tier 1–4 铺开（民兵/普通/银制 → +1 → +2 → Dawnbreak），商店/地牢有 `preset_id` 库存，重铸后的 Dawnbreak 是可装备的 +2 longsword（1d8+2 radiant，对亡灵/邪魔额外 1d8），对 Morkan Ash 有 Dawnbrand 特效（DC 17 Cha save，切断传奇动作/传送/回血的窗口），不是剧情道具。经济有 Council 定期经费、Greyford 防御基金、打工/悬赏/情报/卖战利品与反刷钱规则；圣剑重铸法拆成九块跨来源拼图，含民间隐喻和 `forge-rubbing` 实体线索；DM 即兴准则允许对剧本未覆盖的行为按常识/世界设定裁决，并添加合理的装备/敌人/事件/物品；开局固定为队伍抵达 South Gate / White Crow Bridge 的一幕，DM 不自动把队伍带到 Greyford Hall；支线不预发布（发现后 `quest add`），剧本可用系统级 `start.items` + `start.itemRecipients`（`human` 默认 / `all`）在开局自动发放物品；本剧本给主控人类角色 Ironcliff Council Commission、Council Letter of Credit 和 Greyford Ferry Token。分阶段创作新增“开放世界 / 沙盒”结构与 `open-world` tag 推断。
- **《围攻》玩家身份：Greyford 自由人。** 小队不隶属 Greyford Hall、民兵、行会或神庙，也不占民兵编制；只对 Ironcliff Council 的守城任命负责。在防务议事中与守备队长 Oswin Tarr 同级，不是他的下属；民兵的日常指挥仍属 Oswin。玩家可以协助管理城镇防务（防务会议、部署建议、训练/装备民兵、经 Mara 或 Oswin 同意协调城门/工事），但镇公所、Mara、Oswin 或镇民不能强行安排玩家守夜、巡逻、送信、训练、参加仪式或远征；请求/雇佣/交易必须由玩家自愿接受，拒绝不自动敌对（违法除外）。已同步到任命书、城镇/派系/民兵指引、工作板、剧本 JSON 与 DM 速查。
- **AI player scenario background.** The AI player system prompt now includes a bounded `## 世界背景` block with the campaign title, premise and tone, so AI players know the scenario premise as players without being handed the full world bible. It deliberately does not inject the global worldview, `dmNotes`, `dm/` files or undisclosed lore/books/handouts.
- **Kickoff always opens a round.** The new-campaign kickoff message now explicitly requires `round open` with scene/question/options/handoff instead of merely asking “你做什么？”. If a model still only narrates the opening, `ensureKickoffRound` opens an explore round from the last DM narration so the table is not stranded without an action prompt.
- **Transient combat NPCs.** Enemies created through `npc add` with `session_enemy_id`, `fallback_role` or combat fields are marked `combatant`; a defeat (HP 0 or `status: dead`) removes them from the sidebar and archives their world file. Fallback/random enemies are also dropped when the battle ends via `round close`; named recurring villains can opt out with `persistent:true`. Normal NPCs are unchanged.
- **NPC requests become quests.** When the player accepts a concrete NPC request (find a missing person, escort, investigate, deliver a message, keep watch), the DM prompt now requires `quest add` with title/objective/giver even when there is no reward; human-facing offers use `offer:true`, already-accepted tasks use `status:"active"`. A request must not survive only as narration.
- **Tiered equipment and weapon-driven attacks.** Inventory items now carry structured equipment fields (`tier` 0–5, `weaponType`, `damage`, `damageType`, `weaponProperties`, `range`, `requirements`, `effects`, `price`). Weapons drive the attack profile shown on the character sheet and in prompts (`characterAttackProfiles` / `characterAttackLines`), armor/other items expose structured effects for DM adjudication, and `inventory equip` hard-checks only `requirements.attributes` (no class restrictions; a high-STR wizard can wield a greatsword). `force:true` plus `note` overrides a failed check and writes an audit entry. The system never auto-merges item effects into AC or attack totals.
- **Scenario preset loot and once-only awards.** `scenario.worldSeed.items` projects into `world/items/<id>.md`; structured item data lives in `meta.item`, trigger metadata in `meta.spawn`. The current session card lists undisbursed presets tied to that session or its key events. The DM awards them with `inventory add` + `preset_id`; the system copies the preset values and records awards in `game.state.lootAwards`, so `once` presets cannot be granted twice even if the world file is later rewritten. `tier` stays DM-only and never appears in player UI, item descriptions, chat or AI-player prompts.
- **Combat strategy guidance for the DM.** The 5e DM protocol now tells the DM to reject impossible actions before rolling (range, line of sight, reach, ammunition, action economy, conditions) and to adjudicate advantage/disadvantage from positioning, terrain, weapon properties and armor form via `roll_check`/`roll_dice` `mode`, without stacking or hidden flat modifiers.
- **Global worldview packs.** The default `duanji` world pack provides the original ~300-character “断脊大陆” worldview; an optional `blackmarsh` pack adapts Robert Conley’s **Blackmarsh** (CC BY 4.0; condensed, translated and reorganized). DM1, DM2, the scenario agent and the encyclopedia writer receive the selected pack as a `# 全局世界观` prompt block; scenario/current-campaign facts always take precedence, and the worldview only fills style and macro anchors for uncovered content. The game settings expose a “全局世界观” selector backed by `game.worldviewId`; new scenarios and games inherit the current selection. It contains no Forgotten Realms or other WotC non-SRD setting text; attribution is in `NOTICE.md`. The open game's world is authoritative in Settings, and scenario drafts keep their `worldviewId`, so continuing or overwriting a package does not silently switch worlds.
- **Automatic encyclopedia archivist.** After a successful DM turn, a background term-only archivist reads at most 2000 characters of just that turn's narration and proposes up to ten terms; the system filters party names and duplicates, attaches existing matches, and narrows them to ten candidates, which a writer then adds or updates using trimmed scenario/world context and read-only world tools (`world_lookup`, `world_read`, `world_search`, a restricted `get_state`) plus `encyclopedia`. A per-line 600ms debounce, a 5-round writer cap with at most two research rounds, one batch write round (unwritten candidates count as deliberate skips), a hard 10-entry automatic add cap and best-effort failure handling keep it off the critical path. It is on by default in Settings, can be turned off, and records usage under `game.usage.archivist`.
- **Campaign encyclopedia.** The DM can record short, public world knowledge (places, factions, religions, customs, history, people, events and items) with `encyclopedia add`, deduped by term and aliases; `update` revises an entry and `search` retrieves it without bloating prompts. Players can open the encyclopedia from the sidebar, composer or an add-card and search/filter entries by text and category. Entries are reference only — they do not advance the story, and secrets or undiscovered clues are not stored.
- **NPC companions can join and leave mid-campaign.** The DM can add a full, DM-controlled character from an existing NPC, a new sheet, or an offstage archive with `companion join`. `companion leave` removes the NPC from the party and every line, archives the full sheet and per-character state under `offstageCharacters`, writes a lightweight `state.npcs` record (attitude, location, shared battle history, quest hooks) and syncs `world/npcs/<id>.md`. Companions participate in rounds and battles but are never polled as AI players; their loyalty/bond/quest hooks stay DM-only while `publicNote` can appear on the character sheet. Backups include the archive, player character exports strip `companion` metadata, and empty side lines demote in-scene former companions before closing.
- **Ruleset-bound team assembly.** The new-campaign flow now rejects adding a character whose `rulesetId` differs from the selected scenario, filters mismatched entries when switching scenarios, blocks readiness/start with an actionable message, and asserts the scenario ruleset when creating the game. The created game records a `meta.ruleset` snapshot, and the adaptation evaluation prompt receives the scenario's attributes/resources/skills instead of assuming 5e.
- **Ruleset labels in the library UI.** Scenario cards/previews, character cards/previews/pickers, party cards, character sheet subtitles and adaptation cards now show the active ruleset name. The public sample characters also carry `attributes` / `resources` / `skills` mirrors of their 5e fields.
- **Generic character attributes, resources and skills.** Character cards now carry ruleset-defined `attributes`, `resources` and numeric `skills`. The `dnd5e` pack keeps `abilities` / `combat.hp` / `proficiency.skills` as a compatibility layer and mirrors them through normalization, `character set`, damage/heal and level-up. Non-5e characters render through the ruleset-aware sheet, character form JSON fields, party card and DM/AI character packet; 5e-only spell and level-up UI is hidden. `character create` accepts generic `attributes`/`resources`/`skills`, and `roll_check` uses the active pack's skill map.
- **Ruleset-aware checks.** `roll_check` resolves d20-vs-DC checks from the active pack (attribute/skill/save modifiers, advantage/disadvantage) and supports d100 roll-under packs with difficulty multipliers. d20 success is `total >= DC`; natural 20/1 are narrative tags, not automatic skill-check success/failure, and a missing DC is rejected. `roll_dice` stays the raw-dice path for damage and random tables; the 5e DM protocol now tells the DM to use `roll_check` for rule checks. Meta/table-talk locks and battle settlement allowlists include `roll_check`.
- **Ruleset packs are a first-class seam.** Built-in rulesets live in `library/rulesets/<id>/` and are embedded at build time, so the single-file app keeps working offline. `library/rulesets/dnd5e/` is the first pack; its data now supplies the ability/skill/hit-die/XP constants and the DM protocol, and `DnD.Ruleset` exposes the registry plus prompt hooks for future packs. Scenarios, characters and campaigns carry a `rulesetId` (legacy data defaults to `dnd5e`), and character attachment rejects an explicit cross-ruleset card until a conversion is made.

### Changed

- **World turns are background, not a plot engine.** DM2 now receives the scenario's `dm/world.md` (or `dm/screen.md`) as a world-layer quick reference and is told that a world turn may be quiet: it only settles processes that are already scheduled or due, does not invent a new event/clue every turn, cannot create new clocks (`clock_update` only updates clocks defined by the scenario/DM1), and may write at most two `world_event`s per turn. This prevents the world engine from turning every ~20 in-game minutes into a new crisis and keeps scenario clock pacing (for example, `siege` +1 every 2–3 days) authoritative. DM1 also gets an explicit pacing rule: do not append a new event/threat/clue every round to force a decision; let the players set the pace. Clock changes now write a `clock` world-log entry with the before/after values and label, so a clock that jumps can be traced to the turn that changed it. Updating an existing global clock without `thread_id` no longer binds it to the active line; scenario clocks stay global across threads, and only a brand-new clock defaults to the current line.
- **Scenes return to the hub instead of auto-queuing the next key event.** The DM prompt now says that when a threat or negotiation is resolved and no clock trigger is due, the next `round open` should ask “接下来你们想去哪里/做什么？” with 2–4 destination/activity options, not introduce the next `sessionPlan` key event. The session card repeats that key events are not a queue, safe/town scenes should not be framed as per-round crises, and NPC requests do not carry a hidden “must finish today” deadline unless the scenario/clock says so. The siege screen now includes a compact “玩家节奏” section, and the DM prompt injects the whole screen (up to 6000 characters) so retrieval mode can see it.
- **Narrative rhythm: event → completion → cooldown → next event.** The DM prompt now defines this as a hard rule. An event must come from current world state (NPC goals/clocks/location/consequences of the party's last action) and require decisions and checks; after it resolves, the DM must run a quiet cooldown beat that summarizes the situation, known clues, available locations/resources and time pressure, then asks “接下来你们想去哪里/做什么？” with destination/activity options. It must not add a new threat, clue or event during cooldown, but it may use background description to hint at distant threats/world state (smoke, bells, refugees, patrols, weather, rumors); it must not put the next event in front of the party or make the cooldown question about reacting to it. The next event starts only when the players choose a direction, time reaches a clock/world trigger, or the world produces a consequence that must be handled immediately. The siege `dm/screen.md` and `dm/adventure.md` carry the same four-beat rule.
- **AI party trust and split safety.** The AI player prompt now treats the party as a mutually trusting team: don't take clearly excessive risks alone (warn the team, ask for backup or change the plan); splitting up is allowed, but the AI should state a rendezvous point, signal or latest time in INTENT/plan and prioritize regrouping. If it cannot meet the rendezvous, it should leave a trackable trail or return to the agreed point.
- **AI players focus on the main problem.** The AI player prompt now says to act on the party's current main problem and avoid aimless questioning, arguing and checks: don't re-ask known information, re-confirm the plan, inspect risk-free empty rooms, or reopen settled decisions. Before acting, ask whether the action advances the current main problem; if not, don't do it or say what the character is waiting for.
- **Merge arrivals always get a round.** After `thread merge`/`move` puts characters into a line, the merge result and DM prompt now explicitly require `round open` after the arrival narration. If the DM only narrates and ends, `ensureMergedLineRound` opens an explore round from the last DM narration on that line (falling back to the line's last mid-turn narration) and consumes the pending arrivals. The fallback also runs when loading a save stuck in this state, so the human is not left without an action card.
- **Sample character cards now use the structured equipment model.** The bundled/imported cards no longer carry `attacks` or legacy `equipment` strings; their weapons have `weaponType`/`damage`/`damageType`/`weaponProperties`/`range`, armor and shields have structured `effects`, potions use `heal`, and ammunition uses `quantity` instead of count-prefixed names.
- **Player character cards no longer ask for `attacks`.** The character form's attack textarea and parser are gone; attacks are derived from equipped weapons, with legacy `attacks` shown only as a fallback when no weapon is equipped. The character expert and adaptation prompts now ask for structured starting weapons instead of attack rows and never write `tier`; the expert's create/review/repair prompts explicitly enforce the equipment format (no `attacks`/legacy `equipment`, structured weapon fields, armor `effects`, attribute-only `requirements`, `quantity` for ammo).
- **The main DM no longer writes encyclopedia entries automatically.** The DM prompt and the meta/table-talk lore hint no longer tell the DM to search for or add every new concept during normal narration; automatic recording now runs in the background archivist, while the `encyclopedia` tool remains available for explicit/manual search, add and update. This removes the per-turn prompt pressure and the duplicate-entry risk from two writers working at once.
- **Encyclopedia entries now carry real context.** The archivist writer and the manual `encyclopedia` tool target 3–5 sentences / roughly 100–200 characters instead of the old 1–2/1–3-sentence guidance, with category-specific guidance (for places: location, nature, history, culture and economy) and a research-first rule. When the sources are thin, the writer may add safe public background detail (geography, climate, street life, daily customs, ordinary impressions) but must not invent key facts or contradict `worldSeed`, generated world files, existing entries or the turn narration. People and organizations are capped at 3 sentences, use only sourced facts and stay at 2–3 sentences when sources are thin rather than filling age, appearance, habits, motives, relationships or speculative inner thoughts. The forced write round may retry once if the model only sent a disallowed query, and still only calls add/update. The 1200-character cap and 10-entry batch cap are unchanged.

### Fixed

- **DM2 clock updates cannot move or delete clocks.** `clock_update` now ignores raw `action`/`thread_id` fields and always performs a `set` in the clock's existing scope, so a global scenario clock like `siege` cannot be rebound to a line or deleted by a text-mode or malformed world-turn call. Added a regression test.
- **Timed statuses no longer expire on the next tick.** `settleCharacterStatuses` compared the expiry clock in the wrong direction, so `Mage Armor` and any other timed status were removed on the first tick after being added, even with hours left. The comparison now keeps a status until its `expiresAt` and removes it only when the line clock reaches that point. Added a regression test for a status with 8 hours remaining after a 5-minute tick.

## [0.36.0] - 2026-12-09

### Added

- **Travel-priority thread merge.** `thread merge` no longer rejects lines with an active journey. A non-travel line merged with a travel line keeps the journey; when both lines travel, the merged line takes the journey with higher progress (same or different route), keeping its `traveling`/`paused` status. `thread move` now follows the same travel-priority rule, so moving a character into a traveling/paused line no longer cancels the journey.
- **Local reasoning trace for debugging.** DM1, DM2, and AI-player turns now store provider reasoning in `game.meta.reasoningTrace` (last 10 turns, capped per turn). The trace is never rendered or sent to a model, and `exportSave` removes it; it remains in the local `saves/` file and can be inspected with `__DND_DEBUG__.reasoning()` in `?debug` mode.
- **Departure rounds seed the journey.** If the party leaves a settlement in a round with no active journey, `round resolve` accepts `departure_to` plus `departure_route_id`/`departure_minutes` and creates the journey before advancing the clock; the round's `travel_minutes` is credited as the first leg. This prevents the previous “travelled an hour, progress still 0%” failure caused by starting the journey only after the travel round.
- **Travel progress appears in the round status panel.** When a journey is active, the “本轮状态” card shows the start point → progress track → destination, plus percent; the top bar no longer duplicates it, and the sidebar travel card keeps the full journey view.
- **Character statuses are a generic timed ledger.** `character status add/remove/list` stores an arbitrary status name plus a short description, optional `status_minutes`, and source. Timed statuses expire on any line-clock advance (explore tick, round resolve, wait, travel, merge) and are announced with “状态结束”; statuses are not tied to battle rounds. The system does not interpret status semantics or auto-change AC/attack/saves; use `character set` for those numbers.
- **Chat keeps the last three rounds, with a round-based history browser.** The conversation now renders only the three most recent round groups and shows a “查看历史” link for older records. The new “📜 历史” button opens a modal with a round selector and the full messages for any round. This is rendering-only: chat history is never deleted or rewritten.
- **History can switch between witnessed lines.** The “📜 历史” modal now has a line selector. It lists every line where the active human character appears in `witnesses`, current line first, and shows that line’s rounds and messages. The live chat still only shows the current line; DM-only carryover and unwitnessed messages stay hidden.
- **Jump to latest message.** New chat messages no longer move the scroll position while you are reading history. A floating “↓ 最新消息” button appears when the view is not at the bottom and scrolls smoothly to the newest message; opening a campaign or switching lines still starts at the latest message.
- **In-game home button.** The top title bar now has a 主界面 button that saves the current game and returns to the start screen (campaign list). It reuses the existing “所有战役” behavior: it refuses to leave while a turn is running and keeps the save resumable from the list. The start screen now sorts games by last save time, so the 继续 button resumes the game you just left instead of an older save.
- **Ceasefire / 停手 stance.** Characters and enemies can choose to lower their weapons as an action. `round next(..., stand_down:true)` marks the battle actor as standing down; it stays in the order and remains attackable, and can still act or attack on a later turn. Attacking/casting/preparing to fight clears the stance with `stand_down:false`; being attacked does not clear it automatically. When every usable actor (excluding skipped/left/downed/incapacitated actors) is standing down, `battleEndHint` returns `ceasefire:true` and the battle summary shows a ceasefire prompt; the DM still decides whether to end the encounter with `round close(reason)`. The battle strip shows 停手 on affected actors.
- **Cinematic battle start prompt.** When the DM opens the first battle round of an encounter, the app shows a “战斗开始” overlay over the conversation area (the top title bar and sidebar stay visible) with the location, enemies and initiative order. A translucent scrim keeps the conversation visible behind it; player UI input is blocked until they click “确定” or 10 seconds pass, while AI and DM settlement continue. The same location/enemy/initiative summary is also left as a persistent “战斗开始” card in the chat, so a missed overlay can still be reviewed. Later rounds of the same fight do not repeat the prompt; a new encounter does.
- **Battle round mode.** `round open` accepts `mode:"battle"` with a DM-rolled initiative `order`; only the current actor may declare, and the DM settles one actor at a time with `round next(actor)`. Consecutive DM/NPC actors can be settled in the same DM turn, the last turn enters `round_end`, and `round resolve(2)` advances exactly two minutes. Later rounds can reuse the previous order; a mid-fight actor joining during an active round uses the DM's `position` (`first` / `next` / `last`) to act in that same round, while a join at a resolved boundary waits for the next round and opens it at the front. Thread move/merge arrivals from another line are only allowed at that resolved boundary. Leavers are dropped and temporarily downed actors are skipped. Orders require a `side` on every entry and are capped at 48 entries / 24 characters. `battleEndHint` surfaces a suggested end but the DM decides, with `round close(reason)` recording why; it recognizes the Chinese `逃离` status and stays quiet for neutral-only fights. Battle rounds do not enter review, and the app holds at a resolved battle boundary instead of auto-returning to exploration.
- **Staged scenario authoring.** “让 agent 创作” now offers 分阶段创作 or 快速生成. The staged workflow authors 大纲 → 世界 → 细节 → 数值 in four confirmed stages, then 汇总与修订 for the full draft. Each stage previews, chats, regenerates and undoes; confirming a stage unlocks the next, and an upstream edit marks downstream stages 需重做. Drafts persist in IndexedDB (localStorage fallback) and resume after reload; `继续完善` maps a saved scenario back into the workflow (`draftFromScenario`).
- **Player-safe summary and final save gates.** Stage 5 defaults to the player-safe summary; the DM summary needs confirmation and carries 含剧透; copy always copies the player version. Save and export are blocked by hard validation problems or player-summary secret problems, and secret problems also block copy. A continued scenario is saved as a copy by default (`副本`, `origin.kind: duplicate`); overwriting the original asks first.
- **Stage-aware scenario agent budgets and tools.** The scenario expert sizes per-stage output budgets and tool-result caps from the model context window (API config, 0 = auto), and each stage has its own tool allowlist; Stage 5 adds full-draft write and delete tools. Auto-run confirms and chains stages 1–4, then stops at 汇总与修订.

### Fixed

- **DM defaults are unlimited output and a 100k context budget.** The DM assignment still defaults to `maxTokens: 0` (provider default/unlimited), and the context budget default is raised from 32k to 100k across the core constant, settings merge, turn budget and settings save path. Existing custom budgets are preserved.
- **Scenario library selection now loads the selected preview.** Clicking another scenario card updates `APP.scenarioCurrent` with `DnD.Scenario.get(id)` before re-rendering; switching from one scenario to another no longer leaves the preview pane empty.
- **Scenario content warnings are removed.** The “内容提示” block is gone from the scenario library and workflow previews, and `contentWarnings` is no longer written by scenario normalization, workflow briefs, summaries, character scenario context or the expert JSON example. The 《五日驿路》 brief also drops the mechanical “第一/二/三段” description in favor of a continuous route description.
- **`thread move` now follows travel-priority merge.** Moving characters into a line with a traveling or paused journey no longer rejects; the target journey stays active and the moved characters join `participantIds`. If the moved characters bring a whole journey, the line keeps the journey with higher progress and preserves its `traveling`/`paused` state, with a world-log note for different routes. This closes the case where the DM had to cancel a paused journey before moving Torvald into Maro's line, which hid the route progress.
- **The review equipment summary no longer hides items behind a silent 12-item cap.** Information items are now always listed in full; ordinary items put items named in the current action and equipped gear first, and the cap appends “另有 N 件其他物品，完整清单用 character show” when it truncates. The review prompt tells the DM to call `character show` before rejecting or adding an item that the truncated section might contain. This closes the case where Maro's 15th item (柜印提单) was invisible to the review prompt, so the DM added a duplicate 柜印提单（驮骡）. Information items whose names differ only by a trailing parenthetical now count as the same item and require `duplicate:true` for a genuinely separate copy.
- **Table talk during a review no longer reports “审查回合没有结算”.** The end-of-turn review guard now exempts table-talk and meta turns; asking the DM or an AI a question while the round is waiting for a valid action no longer produces a false review-failure card or retry.
- **A rejected action no longer locks the composer into action mode.** After `round reject`, the action composer is forced only once for that rejection; switching to 桌边交谈 is respected across re-renders, and the round reconciler no longer clears the table-talk draft every 15 seconds. This closes the case where the player could not ask a follow-up question after their action was sent back.
- **Status updates are announced before they expire.** Adding a status now posts a visible “状态获得/状态更新” message; re-adding a status without `status_minutes` clears any old expiry instead of inheriting it, so an indefinite condition can no longer expire in the same settlement. The protocol also tells the DM to re-add a status if the fictional condition persists after a timed status ends. This closes the case where Maro was narrated as newly wet and cold but the only system message was “状态结束”.
- **Level-ups are surfaced at the next boundary.** The next-round opening now names every character whose XP has reached the threshold and tells the DM to call `character levelup` before `round open`; the party XP prompt repeats the boundary rule and pending-card state. This closes the case where a card stayed at “可升级 · 等待 DM” for several rounds because the DM went straight from the resolved boundary to the next scene.
- **Narration follows the world clock.** The DM prompt now states that the world clock is factual and that environmental descriptions (lighting, NPC routines, shop/road state) must match the current time and season; it no longer gives fixed time-of-day hints. `travelPromptLines` also shows the next waypoint and destination ETA from the current clock, so a 14:59 scene no longer reads as “last grey light / everything dark”.
- **The DM can no longer enter the destination before the route is finished.** While a journey still has reference minutes left, `set_scene` to the destination (including `destination · sublocation`) is rejected and tells the DM to resolve `travel_minutes` or explicitly `travel cancel`; an arrival-type key-event XP award is also rejected until the journey is complete. This closes the case where the party stood inside 灰桅驿站 and claimed its arrival event while the journey card still showed 89 reference minutes (about 1.5 hours) left. Road-segment updates during travel still work, and a legacy save already at its destination is repaired to `arrived` on load. The travel prompt and session event card now say that arrival events are not available yet, and the five-days-post-road station event was changed from a fixed 16:00 trigger to “after the journey arrives” so the DM is not pushed to skip the last leg to hand out the event.
- **Travel openings no longer pre-narrate an unsettled leg.** The “下一轮开场 — 只开轮” turn now keeps the scene at the current location and clock and explicitly forbids “走了大半个时辰” or arriving at the next place in `scene`/`handoff`; travel time and route progress are still settled only by `round resolve`. `travelPromptLines` and the opening hint also name the next waypoint and its remaining reference minutes, so the DM no longer shortens a four-hour leg to half an hour. This closes the repeated case where the narration walked the party forward while the journey card stayed at the old percentage.
- **AI player replies are no longer capped at 420 tokens.** The player call now uses the configured player `maxTokens` (0 = provider default), matching the settings page; long replies that previously ended mid-sentence because reasoning and text hit the hidden 420-token cap can complete.
- **Standing up now clears prone.** `round next` accepts `stand_up:true` and removes `prone`/`倒地` from the current character or NPC. The battle prompt and schema require it when a prone actor stands up; exploration rounds use `character set path:"combat.conditions"` or `npc set conditions`. This closes the case where the DM narrated standing up but the character card stayed prone.
- **Round options are suggestions, not a menu.** The AI player prompt now says the numbered options are suggestions and the AI may act outside them; the player round strip hint says the same. The DM protocol and schema explicitly accept actions outside `options` and forbid rejecting them merely for not matching an option.
- **Line moves preserve the departing character's recent context.** When a character is split, moved or merged into another line, the destination DM now receives a hidden carryover note containing the last messages that character personally witnessed. This closes the case where Torvald left Maro at the gate, joined Aelira, and the DM later treated Maro's much older trip to the stable as his current location. The DM prompt also forbids inferring an absent character's current location from an old errand: it must answer with the last fact the current line knows, or say it does not know.
- **Review actions other than resolve count as handling the round.** `round reject`, `round reference`, `round conflict` and `round warn` no longer trigger “审查回合没有结算” or discard the DM's explanation. The review turn can now process an invalid/conflicting/risky action and let the system re-poll; `round resolve` is only required when the DM actually settles the round.
- **Same-name information items no longer duplicate silently.** `inventory add` now rejects a second information item with the same name when it would not simply stack, and tells the DM to use `annotate`/`update` instead. A genuinely separate physical copy still works by passing `duplicate:true`. This covers the case where a bill carried across a line merge was added again during settlement and appeared twice in the character's inventory.
- **Leaving the party no longer turns one settlement into a three-location montage.** When a round ends with the party in different places, the main-line settlement only narrates who left and who stayed; the split happens next, and each line narrates its own scene when scheduled. Round-opening turns now always receive the thread-isolation hint, even when the system opens the next round. `set_scene` and mid-turn `narrate` are locked during a non-battle review until `round resolve`, and after a `thread split` the turn must end instead of narrating the new side or opening another round. This closes the case where the main line narrated three characters in three locations and then repeated the other line's scene.
- **Departing characters settle their new scene in the side line.** The main round now only settles a character's departure; shopping, conversations, checks and `inventory` changes in the new location belong to the side line and must not happen before `thread split`/`move`. The review hint and the `round resolve` result both spell out that order, so a character no longer receives supplies before the split that creates their side line.
- **World turns survive the tool-round cap.** If the world DM spends its whole tool budget without calling `world_brief`, the app now makes one final no-tools call for a 2–5 sentence brief and commits the already-applied world changes instead of discarding the turn with “世界回合结算失败”. The default world tool budget is raised from 8 to 12 (an existing stored 8 is migrated), because normal world turns use 9–10 tool rounds.
- **Short documents become real inventory items.** The DM protocol now treats lists, notes, maps, ledgers and similar short files as information items: when the player writes, stows, shows or hands one over, the DM must create it with `inventory add` and settle item actions before `round resolve`. This closes the case where the DM narrated “把清单收进背包” without adding an item.
- **Level-up tool results now carry the decision details.** A pending `character levelup` result tells the DM whether the card needs a choice, lists the options and defaults, and names who confirms it; an applied level-up summary now includes the ASI and the new ability score. This keeps the DM's narration aligned with the upgrade card instead of guessing.
- **Empty battle lines close automatically.** When the last character leaves an active battle line through `thread split`/`move`/`merge`/`close`, the system now records `battle.endReason` (“所有角色离开战斗线”), sets the round to `closed`/`ended`, and advances no time. The tool result reports “战斗自动结束”; split lines close normally, while a moved-empty source stays available for its boundary `thread merge`. This prevents an active battle round from being stranded on a closed or empty line that the scheduler ignores, and a successful thread departure is treated as a battle advance so the DM turn is not falsely retried.
- **Mid-battle arrivals can join at a resolved boundary.** If a character reaches the battlefield from another line and that line becomes empty, the battle boundary turn now allows `thread move`/`thread merge` to clear the pending merge and `round join` to add the arrival before `round open`. Previously `round open` was rejected with “pending thread merge” while the boundary guard blocked the merge, so the DM could only close the encounter. The boundary prompt and stable battle rules also state that `round close` ends the whole encounter, not the current round, and that arrivals should merge/join before continuing. Arrival hints are now consumed after one DM turn instead of repeating through every battle turn.
- **Battle start prompt no longer repeats across rounds.** The “already shown” marker now lives on the battle round (`battle.introShown`) instead of only in app memory, so a page reload or runtime reset cannot re-show the overlay on a later round of the same encounter. Consecutive battle rounds inherit the marker; a new encounter after `round close` starts with a fresh prompt.
- **Battle start prompt appears before the DM's opening.** The overlay and persistent “战斗开始” card now trigger as soon as `round open(mode:"battle")` executes, instead of waiting for the end-of-turn round handoff. The card is inserted before the round scene message, so the encounter header appears before the DM's battle opening text.
- **Battle AI participant status.** Only the current AI actor is marked `thinking` while preparing a declaration; other AI participants stay `pending`. This stops `ask_players` from rejecting non-current battle AI as “正在提交本轮行动”, and keeps the AI watchdog from treating every AI in the order as pending work. Legacy saves with all AI marked `thinking` remain readable because `ask_players` now allows non-current battle actors explicitly.
- **XP awards leave a visible notice.** A successful `round resolve`/`character xp` XP award now appends a `role:"system"` “Kael 获得 150 XP、…” chat pill with the per-character totals. It is hidden from the DM history (`includeInHistory:false`) but visible to the player, alongside the existing world-log audit entry.
- **Direct-address table-talk fallback.** If a table-talk message starts with an AI character's name and the DM still does not call `ask_players`, the app now asks that AI directly for a verbal reply once. It does not execute an action or change the current actor; ambiguous/indirect references remain DM-decided.
- **Healing potions apply their HP effect when consumed.** Items can carry a `heal` effect (`2d4+2` or a flat value). For dice effects the DM rolls with `roll_dice` first and passes the total to `inventory consume`, which applies it in the same atomic call; the system never rolls item effects itself and rejects a missing amount. Flat effects apply directly. The inventory notice shows the actual healing and current HP, and legacy “Potion of healing” / “治疗药水” items are migrated automatically. This closes the gap where the potion was consumed and narrated but HP stayed unchanged because the DM also had to call `character heal`.

### Changed

- **Both DM protocols fix the default world style.** The table DM and the world engine are told that the campaign is a DnD-style medieval Western fantasy setting; scenario-uncovered places, NPCs, organizations, items, customs and events must be filled in that style and checked against existing world facts. Modern technology, modern slang/brands, sci-fi, cyberpunk and Eastern xianxia elements are excluded unless the scenario explicitly sets a different world.
- **Travel is a 60-minute montage, not a round mode.** Journeys now use ordinary explore rounds: each non-battle `round resolve` supplies `travel_minutes` (route reference minutes; `0` for encounter/exploration rounds, `= duration_minutes` for normal pace, more for fast travel), and the clock advances by `duration_minutes` (capped at 60). The DM decides at each next-round opening whether the round is travel, a continuing event, or a new encounter, and rolls any encounter with `roll_dice(secret)` using the route guidance; the system never rolls encounters and only sends waypoint/low-supplies notices. Encounter and exploration rounds can span multiple rounds with `travel_minutes:0`, then travel resumes at 60 minutes. The old 6-hour checkins, travel waits and `mode:"travel"` rounds are gone; the status bar keeps showing route/progress.
- **Travel progress is the party's real position.** The travel prompt and DM protocol now state that elapsed/remaining reference minutes are the distance from the start/end, so the narrated location, visible landmarks and apparent distance to the destination must match that position. The DM must not move the party closer or into the destination merely to trigger a key event; empty stretches are filled with “nothing happens”, roadside detail, or route-guidance random events instead.
- **Event repetition self-check at `round open`.** The DM protocol and round tool ask the DM to compare each new event with the last 2–3 events the players actually experienced, using the player decision, opposition goal, and cost/consequence rather than the surface topic. If they are too similar, the DM should change the conflict shape, opposition goal, cost or pressure, or compress the repeated part into a transition. This is a soft prompt rule: there is no validator and no forced rejection.
- **Five-days-post-road now has a safe–dangerous–safe travel curve.** The party receives the sealed cargo and leaves without weigh-house, gate, registration or en-route verification; only the final delivery in Silverforge checks the seal. The road's three legs are now: relatively safe town→post (environmental hazards, few NPCs), most dangerous post→stronghold (the raiders pursue, ambush and block the road to steal the cargo, not to charge tolls), and relatively safe stronghold→city (trade road, no organized ambush). The road encounter chances are 5/30/5, and the old toll/checkpoint handout was replaced with a raid warning.
- **Clear conflict, varied obstacles, and AI players who may observe.** Scenario authoring now requires a central dramatic conflict driven by an NPC/faction goal that directly opposes the party, and warns against multiple NPCs/events that serve the same dramatic function. The DM protocol asks for varied obstacle sources (environment, attacks, resources, time, moral choices) instead of repetitive information dialogue. AI players are explicitly allowed to observe, wait or hold position, written directly in SAY/DO like a human player; the DM is told not to force a response when the AI clearly chooses to watch, and to ask for a plan only when the AI has left its intent unclear.
- **Round questions are chat cards.** `round open` posts a question card after the handoff, with the round's question and option buttons; clicking an option only pre-fills the composer. Options disappear after the human submits an action or the round ends. Existing open rounds get a card on load.
- **Composer controls share one row.** 桌边交谈 / 行动, 以…行动 and OOC now sit on the same row; the separate mode row is removed.
- **Round strip is more compact.** The “公开宣言 · 桌边交谈与行动分开” subline and the progress bar under the participant chips are removed; the round title, clock, participants, pending state, question/options remain.
- **Round question/options are player-visible.** `round open` now shows the round's `question` and `options` in the player's round strip. Clicking an option only pre-fills the action composer; it never sends. The DM prompt and schema ask for 2–3 concrete options when a human is in the line. `handoff` remains a 1–3 sentence narrative update and no longer needs to repeat the action prompt.
- **DM and AI subagent default max tokens are unlimited.** New settings use `0`/blank for both the DM assignment and the player/subagent default; stored old defaults of 1,800, 1,600 and 5,000 migrate once to unlimited. OpenAI-compatible requests omit `max_tokens` when unlimited; Anthropic still requires the field and uses an 8,192 fallback. The world DM remains at 2,200, and explicit per-character overrides are unchanged.
- **Reasoning effort is configurable per model binding.** DM, world DM, player/subagent, scenario, character and adapt bindings expose a `Reasoning effort` select (default: not sent; minimal/low/medium/high). It is forwarded as `reasoning_effort` for OpenAI-compatible requests; Anthropic ignores it.
- **Provider templates are a flat list.** “添加供应商” no longer separates templates into provider categories; all presets appear in one grid, while each card still shows its protocol and URL.
- **Round openings use a full scene plus a short handoff.** `round open` now accepts a `handoff` after the scene: 1–3 sentences of new, decision-relevant information that must not restate the scene. The scene and handoff are posted as two DM messages, then the opening turn ends without a second final-text message. Every AI player receives the same `scene + handoff` text, including battle turns and side lines.
- **Top bar is reduced to the campaign essentials.** The DM model pill and the 队友 / 剧本 / 角色 shortcuts are removed from the title bar; those screens remain reachable from the sidebar and start screen. The composer's 队友行动 button is unchanged.
- **Character sheet hides quick HP adjustment and the JSON editor.** The sheet no longer shows the 快速 HP 调整 controls or the 编辑 JSON button; HP changes stay with the DM/`character` tool, and the raw sheet editor is not exposed from this screen.
- **Sample library characters ship with full level 2–20 progression.** Aelira, Bram, Maro, Rilla and Torvald now carry a complete race/class-aware route through level 20, with subclass features, ASI choices, full spell-slot snapshots and spell additions. The level-up expert now converts an `asi` choice (such as “+2 STR”) into the matching ability increase instead of dropping the choice.
- **Character creation builds a race/class-aware level-up route.** The character expert now fills `progression` from the class's 5e level table and the race's level-scaling traits whenever it creates, reviews, revises or repairs a card: subclass levels (Cleric/Sorcerer/Warlock 1, Druid/Wizard 2, others 3), ASI levels (4/8/12/16/19; Fighter 6/14; Rogue 10), full spell-slot snapshots by casting type, key class milestones and racial features such as dragonborn breath scaling or tiefling/drow innate spells. Undecided subclass, ASI and new-spell branches use `choices` (`id`/`label`/`options`/`default`; subclass uses `id: "subclass"`) for the level-up card, and the level-up expert now receives the character's race.
- **Legacy Orlane fallback removed from the bundle.** The initial scenario now ships only as the `library/scenarios/reptile-god-of-orlane` package. `content/source/dm/` keeps only the generic DM screen, and the example seed is opt-in with `tools/sync.mjs --seed`. Saves bound to a scenario are unaffected; scenario-less legacy seed/import saves no longer get the Orlane fallback content.
- **开始新战役 is the only new-campaign entry.** The third-level party builder formerly labeled 开局适配 is now 开始新战役, with the same scenario → characters → controller flow. The quick new-game modal, seed loading, empty-scenario campaign creation, and “create a generic campaign from a character card” shortcut were removed; every new campaign now goes through the adaptation page. Importing an existing save remains available. The start screen, scenario preview, sidebar, and save dialog all open the same page, which still requires a scenario and exactly one human-controlled character.
- **Ambush first-strike reuses the explore round.** When the party ambushes before battle, the DM opens a normal explore round for the collective attack; the enemies are not participants and do not act. After the usual `round resolve(1)`, the boundary turn rolls initiative and opens the battle round normally. This is not a new round type and does not add a `surprised` flag or skip the enemies' first battle turn; the free ambush round itself is the first-strike advantage. If the ambush fails, combat starts normally.
- **Battle rounds last two minutes and mid-fight joiners use a DM-chosen position.** Each completed battle round now advances the line clock by 2 minutes instead of 1. A `round join` during an active round accepts `position:"first" | "next" | "last"` (default `next`), so the DM decides where a summoned creature or reinforcement acts in the current round: `first` becomes the current actor, `next` acts right after the current actor, and `last` acts after the other unacted actors. A join at a resolved boundary still waits for the next round and is moved to the front when that round opens. Moving or merging a character from another line into the battle line is rejected until the round resolves; the arrival can then join at that boundary and open the next round first. The core rejects any battle `round resolve` duration other than 2 minutes.
- **Spell slots are tracked when spells are cast.** The DM must check `spells.slots.N`, update the remaining value with `character set path:"spells.slots.N"` and a note after casting a leveled spell, and cannot cast from a slot at 0. Cantrips do not consume slots; long rests and level-ups restore them as before.
- **Strict battle round boundaries.** After a battle `round resolve(2)`, the DM only publishes the settlement, time advance and narration, then ends the turn; it can no longer open or close the next round in the same turn. The scheduler advances lines, and the resolved battle waits for its boundary turn, where the DM chooses battle/explore/close. A new encounter rolls initiative before `round open`; a continuation reuses the previous order. The app rejects a same-turn open/close after a battle resolve.
- **Battle table talk can ask AI players.** The battle prompt now states that table talk is not limited by initiative and `ask_players` remains available; only the current actor can execute an action.
- **Table-talk designation is a DM decision.** The stable DM protocol now explicitly covers players naming, nicknaming, describing or otherwise pointing at a character during table talk. The DM decides whether a character is being addressed and uses `ask_players` for an AI player; there is no name-matching hint and the DM must not write the AI's reaction or movement. A continuity-correction rule also makes clear that AI actions in prior DM narration are not established facts until they appear in the AI's own SAY/DO. AI replies to `ask_players` are parsed silently: an `ACTION` line updates the AI's round declaration without a DM acknowledgment, and the DM only adds a visible follow-up when the AI explicitly targets a DM-controlled character. A repeated table-talk request requires a fresh `ask_players`; prior consent does not carry over. The older “do not loop-ask the same person in one turn” rule is now explicitly scoped to `round open` action turns, so it no longer conflicts with table talk.
- **Scenario expert entry is a choice.** “让 agent 创作” now opens a chooser instead of starting a one-shot generation, lists unfinished drafts for resume, and keeps 快速生成 for the old one-shot flow. Existing scenario drafts stay in the browser and are not written to `library/` until the final save.
- **Event index and complete event cards.** Key events are now indexed inside `# 当前 session` with a short trigger, XP and a `world/events/...` path; the full event (trigger, progression, outcome) lives in a DM-only World file and is read with one `world_read`. The old “参考节拍，不是必做清单” warning is kept in both the session card and every event card. `adventure.md` keeps the full event prose.

## [0.35.0] - 2026-11-26

### Changed

- **Directory scenario and save packages.** Scenarios now live in `library/scenarios/<id>/` as `scenario.json` plus real `dm/`/`players/` Markdown files, and saves live in `saves/<path>/` as `save.json` plus a copied `scenario/` package. Starting a campaign imports the scenario files into the save; campaigns no longer depend on the library copy. Legacy flat scenario/save JSON files stay readable and migrate on the next save (old save files are moved under `saves/.backups/`). The save dialog also has a “reload scenario files” action that replaces only the DM files.
- **Sample scenarios now live in the file library.** The three bundled scenarios moved from `scenarios/` to `library/scenarios/` and are now directory packages; `dist/index.html` no longer embeds them. Server mode reads them as ordinary library packages (editable and deletable); browser mode starts with an empty scenario library and uses import/IndexedDB. The samples carry `origin.kind: "sample"` so the library labels them as 示例 instead of AI-created.

### Added

- **System-managed XP awards.** `round resolve` accepts `xp_awards` (key event, quest, or explicit amount) and `character xp` awards or claims XP directly; event and quest rewards can be mixed in one resolution. Events and quest roots can only be claimed once, the system records every award in `game.xpAwards`, and `character set` can no longer change `level`, `xp` or `progression`. Each session tracks per-character `xpAwarded` and the DM prompt shows the current session's XP budget.
- **Pending level-up cards.** When XP reaches the next threshold, `character levelup` creates a level-up record with the character card's `progression` entry. Creating a pending level-up enforces the boundary and checks the next-level route; applying re-checks HP, XP, level, the next level and the progression route, and only one level-up per resolved round or session boundary is allowed. A human character always gets a pending card that requires confirmation; an AI/DM character with `choices` also defers, while an AI without choices applies immediately. The app shows the pending card with the requested choices, a `确认升级` action and a `取消` action that voids the pending card; level-up choices are resolved by the character expert (v1). If the expert is unavailable, a subclass-only choice is resolved from its authored default with one system note; any non-subclass choice leaves the card pending for the character expert or player.
- **XP bars and level-up UI.** Character sheets and the party strip now show current XP, the next threshold, and a pending level-up badge. The sheet lists the pending card with a `升级` action and a `提醒 DM` hint when XP is ready but the DM has not triggered the level-up yet, and applied level-ups post a system message in chat. The UI never edits XP or level directly; it only opens the card or pre-fills a request.
- **Scenario `sessionPlan` and `advance_session`.** Scenario packages can define up to 50 planned sessions with title, summary, XP budget, key events (label, description, XP, kind), key checks, key enemies and fallback XP/DC/enemy templates. `advance_session` (with `new_session` as a legacy alias) is only allowed when no round is open — an open round must be resolved or closed first — archives the current session's summary and per-character XP, and switches to the next planned node with a compact session card. Key events are reference beats, not a checklist: skipping one grants no XP and does not block advancement. A completed quest with unclaimed XP only produces a warning.
- **Key checks and session enemies.** `roll_dice` accepts `check_id` for a current session key check and `dc_tier` for a fallback DC; both come from the session plan and are rejected when there is no plan. `npc add` accepts `session_enemy_id` to copy a planned key enemy statblock or `fallback_role` to create one inside the session's HP/AC/range template. Enemy HP, AC and conditions stay tracked as normal NPC state, and event/session ids are validated against the current plan.
- **Quest XP.** Quests can carry `xp` and `xpScope` (`party`, `participants` or explicit ids). Completing a quest does not award XP by itself; the DM grants it through `round resolve`'s `xp_awards` or `character xp` with `quest_id`, and each root quest can only be rewarded once.
- **Token usage ledger.** API usage is now accumulated per role in `game.usage` (`dm`, `worldDm`, `player`, plus expert roles): prompt, completion, total, cached prompt tokens and call count. This makes future DM / AI-player token totals exact; pre-ledger calls are not recoverable.
- **Round protocol.** Exploration and travel now use a persisted `thread.round`: every able character declares once, AI declarations run in parallel, the human submits from the composer, and the system auto-starts a DM review when everyone has an action. The DM can trigger targeted re-polls with `round reference` and reopen conflicting actions with `round conflict`; `TARGET` is a hint, not an automatic trigger.
- **Invalid action rejection.** During a unified review after every able character has declared, the DM can call `round reject` on any human or AI participant to return its action to `未行动`/re-poll with a reason. The invalid action is cleared, the round does not advance time, every other declaration stays, and the system posts a visible DM review line listing each rejected action and reason before re-polling the rejected AI or waiting for the human to resubmit. This is capped by the same revision limit as reference/conflict.
- **Shared round scene is delivered as DM narration.** The `scene` passed to `round open` is posted to chat as the DM's natural-language message before AI declarations, included in DM history, and the AI receives the same text. There is no separate “本轮场景” card or hidden scene-only information; the DM is instructed to write it as player-perceivable prose, not an HP/risk/system briefing.
- **Status metadata stays in the topbar.** The date/time/location/weather prefix on a round scene is stripped from the chat narration; the top status panel already shows the current location, date, clock and weather. The AI prompt still receives the full scene context.
- **Danger warnings before risky actions.** When an action is possible but clearly dangerous or foolish (attacking a neutral NPC, jumping into a guarded pit, provoking a superior enemy), the DM can call `round warn` instead of silently allowing it. The system posts a conversational warning with the planned action and consequences; the human can choose “仍然执行” or “调整行动.” Confirming keeps the exact action, marks it `confirmedAction`, and tells the DM not to warn again. AI warnings are re-polled with the same prompt.
- **Test scenario.** `library/scenarios/thornbury-thieves/` is a one-session, three-character village manhunt built for Torvald, Aelira and Maro; it exercises `round open`, table talk, `round reference`/`round conflict`, group stealth, negotiation, and a non-lethal resolution.
- **Travel test scenario.** `library/scenarios/five-days-post-road/` is a three-leg delivery scenario with seeded routes, waypoint checkpoints, hostile bandits, and a post-delivery investigation. `worldSeed.routes` is now preserved by scenario normalization so sample and user scenarios can seed `world/routes/*.md`.
- **Chat-style composer.** A `桌边交谈 / 行动` toggle keeps table talk separate from the round action. Player actions are right-aligned chat rows with an `ACTION` badge; table talk does not consume the turn.
- **Round strip.** The current round, phase, clock, participant states and pending actors are shown at the top of the conversation.
- **Travel checkpoints** now use the same round protocol with `mode: "travel"`; one checkpoint can span multiple rounds and the DM decides at a resolved boundary whether to open another round, split off a guard, or resume/stop.
- AI timeouts fall back to the character's saved plan or a neutral action; reloading an open round recovers unresolved AI declarations as timeouts.

### Fixed

- **Cross-line combat writes are rejected.** `npc damage` / `npc heal` now checks that an in-scene NPC belongs to the current line, and `roll_dice` with `character_id` checks that the character is present in the current line before rolling or consuming ammunition. Headless side-line calls keep using their own thread context, so the check does not block legitimate side-line combat.
- **Directory package hardening.** A damaged `scenario/scenario.json` no longer hides readable DM Markdown; a deleted `scenario/` is recreated on the next save; legacy flat saves keep their own inline files instead of reading a sibling `scenario/`; save listing includes root `save.json`, `scenario/`-named packages and nested packages; case-insensitive duplicate scenario paths and Windows-invalid names are rejected; large CJK scenario files round-trip correctly; package read warnings now surface through the save store and the “reload scenario files” action.
- **Every line now has equal scheduling status.** The scheduler no longer filters by `kind: main/side`; the active human's line is only the UI anchor (`playerThreadId`), and `schedulerThreads` includes every other open line. The earliest round line advances first, the player's line can wait for input, and the DM table labels lines as `玩家线` / `其他线` instead of main/side.
- **Merges are enforced at round boundaries.** Moving the last character out of a line marks the empty source with `pendingMergeInto`; the next `round open` on the target line is refused until the DM calls `thread merge`. The merge takes the later of the two clocks (never moves time backwards), records arriving character ids in `pendingArrivals`, and adds a system arrival message. The next DM prompt says “汇合到达：XXX 刚进入当前线” and requires the DM to describe the arrival in prose rather than just naming the character.
- **Side lines run rounds and are scheduled by clock.** The main round loop used `cycle:false` for every review, so side lines could sit idle indefinitely. After any `round resolve`, the system now runs a side-line cycle before opening the next main round; open side rounds collect AI declarations and go through `startRoundReview`, just like the main line. Ordinary side ticks pace themselves to the main frontier, while a round already in progress resolves before any other line advances. The DM's next-round `pendingOpen` is deferred until earlier side rounds finish, and the main action composer refuses to submit while an earlier side round is still open. The busy label names the side line, and the round strip shows each side line's name and clock.
- **Blocking round order and real durations.** Only one unresolved round may exist across all lines: the line with an open round resolves it before any other line advances, and `round open` is rejected on a line that is not currently scheduled. After a resolve, the system re-schedules by earliest clock (player line wins ties) and only then opens the next round. Side-line `round resolve` now advances by the DM's actual `duration_minutes` even when it passes the main clock; ordinary side `tick` still catches up to the frontier. Example: A resolves 09:30 → 09:45 while B is at 09:40, so B runs next instead of A being clamped back to 09:30.
- **No missing round prompt after a side-line race.** If the main review's side-line cycle returned early because another cycle was already running, the next main round could fail to open and the player saw a resolved round with no start prompt. The side-cycle finally hook and the round reconciler now re-check scheduling and auto-open the scheduled player's resolved round, so the round strip and action input return.
- **Auto-opened rounds get a real opening scene.** When the player line is scheduled at a resolved boundary, the system now runs a dedicated opening turn that only allows `round open`/`status`/`close`, so the DM writes a fresh scene instead of silently copying the previous resolve text. If the DM does not open a round, the old fallback still opens one from the last DM narration.
- **Merged characters are introduced on the page.** Arrival hints created during a DM turn now survive to the next turn instead of being cleared at that same turn's end. The prompt also lists every character present in the merged line and requires the DM to show who the arriving player sees, with visible position/condition/equipment details, rather than dropping a name into the last sentence.
- **Short notes are not books.** The DM now distinguishes a book or long document (which uses `book start` + a reading wait and progress) from a note, slip, short journal entry, bill, list or margin note. Short content is read immediately and narrated in the current round; it must not create a book entry, start a reading wait or consume reading progress just because its name contains “note” or “booklet.”
- **Review turns cannot silently end without resolving.** The review packet now opens with `[审查回合 — 必须结算]`, forbids asking “你做什么？” or opening a new scene, and requires `round resolve(duration_minutes)`. When a retry does resolve the round, the stale “DM 没有结算本轮” card is cleared; old notices for retired rounds are pruned on load.
- **Event clocks stay internal; time and location stay public.** DM prompts now distinguish public time/date/location/weather from internal event-clock values. Narration may say `08:21`, `第 1 天` or `老磨坊`, but must not quote `1/3`, `0/4`, `还剩 N 格` or clock-name/value pairs; it uses loading speed, dog distance or rope state as hints instead. Round-scene time/location lines are no longer stripped from chat.
- **DM questions in table talk.** During an open round, OOC or explicit meta/background questions sent from `桌边交谈` now get an immediate meta-only DM answer. That turn cannot advance time, roll dice, open rounds or change state; ordinary table talk still stays in the review context. DM-addressed identity/background questions such as “DM，我们三人是谁” and other interrogatives after “DM，” are now detected too, instead of being silently stored as table talk.
- **Accidental meta actions no longer jam a round.** Meta/OOC text submitted through the action card is rerouted to table talk and leaves the current action unspent. Round review also ignores meta hard-locks for `meta.mode === 'action'`, so an invalid action can still be resolved instead of leaving the round stuck in `review`.
- **Ranged attacks consume ammunition.** `roll_dice` now accepts `character_id`, `consume_ammo`, and `ammo_item_id`. On an attack roll with `consume_ammo: true` the system removes one `ammunition` item (or the specified thrown weapon) before rolling, posts the inventory event, and refuses the roll when none are left. Damage rolls must not repeat the flag.
- **Mixed review notices no longer stall.** When one DM review turn both rejects one participant and reopens a conflict/reference for another, the app now processes every open notice instead of returning after the first. The round no longer stays stuck with a `referenced` AI.
- **The DM decides who table talk addresses.** The app no longer matches player messages against character names or a list of collective words. In table talk the DM judges who was called, including nicknames, descriptions and “队友/大家/你们”, and calls `ask_players` with the character ids. The system validates that each target is a present, able AI, then polls them after the DM turn. This also covers names the system has never seen. Table talk stays inside one line: a character on another line is rejected and must use `contact` or `thread move`/`merge` first.
- **AI player calls are serialized.** A per-character in-flight lock prevents round declarations, review re-polls, table talk and watchdog retries from calling the same AI twice. `ask_players` skips AIs still submitting a declaration and refuses to run during review or while a reference/conflict/rejection/warning is open.
- **AI players no longer borrow other characters' equipment.** Player prompts now label who a scene is speaking to and whether “I/you” means the human or the AI. They also state that only items listed under the character's own Attacks/Inventory/Spells exist for that character. Review turns now include a compact `[装备核对]` list of each participant's Attacks/Inventory. The DM compares the natural-language action to that state and uses `round reject` with a concrete reason when a character uses equipment it does not have; there is no keyword or alias matching. This fixes Aelira writing Torvald's crossbow into her own DO/ACTION without hard-coding weapon names.
- **Table talk can revise an AI action, never execute it.** DM table talk still cannot execute a chat command or plan: no movement, arrival, checks, combat or consequences. An AI named in table talk can output `ACTION:` to revise its own pending round declaration; the revision still waits for `round resolve` and does not run immediately.
- **AI declaration recovery.** A round can no longer sit indefinitely with AI participants marked `thinking`. A stale round-open payload now continues on the current `declare` round instead of returning early, a final sweep turns any still-thinking AI into a plan/timeout fallback, and a 45-second watchdog retries declarations if the AI calls never started.
- **Spatial continuity before the next round.** At review, the DM is told to check whether characters are still in the same place. If some are inside/outside, on another street, or one group chased someone away while another stayed, the DM must `thread split`/`move` after `round resolve` and open separate rounds instead of grouping distant characters.

### Changed

- **New campaigns require a playable plan.** Starting a campaign now checks that the scenario defines at least one `sessionPlan` node and that every team character below level 20 has a `progression` entry for its next level. Missing content produces an actionable message naming the scenario or character and asking the corresponding expert to fill it in, instead of starting a campaign that cannot award XP or level up. Existing saves keep loading and playing; old scenarios without a plan still load for reference but cannot start a new campaign until the scenario expert adds `sessionPlan`.
- **Hand-filled and quick characters get a basic route.** The manual character form and the new-campaign quick character now generate a basic 2–20 `progression` (HP and proficiency only) so they can join a campaign immediately. Features, spells and subclass choices are left for the character expert. A scenario `sessionPlan` is now validated for a complete `fallback` (all XP kinds, all DC tiers and all four enemy roles); incomplete plans are rejected when saved instead of relying on runtime defaults.
- **Table talk is routed through the DM.** Every `桌边交谈` message is now sent to the DM as a table-talk turn, even during an open round. The DM decides whether to answer directly, ask another character/player, or refuse; its reply is always shown in chat. Table-talk turns cannot advance time, roll dice, resolve the round or mutate state. If no round is open and the DM wants structured AI replies, it may call `round open`; with an open round it should call `ask_players` instead of opening another round. When the player directly addresses an AI (for example “Maro，帮我把箭取下来”, a nickname, or “队友们”), the DM decides the targets and calls `ask_players`; the system polls those AIs after the DM turn and shows each SAY/DO in chat. They can still revise a pending declaration with `ACTION:`, but nothing executes until `round resolve`.
- **Resolved rounds flow into the next round.** After `round resolve`, the DM should immediately `round open` the next exploration round. If it forgets, the app opens one from the DM's final narration and starts AI declarations instead of leaving the table at an idle `resolved` boundary. Travel checkpoints, downtime, closed scenes and human waits are skipped.
- **Round event boundary.** Exploration/social time now advances once per round through `round resolve(duration_minutes)`, with the DM choosing one duration from all declarations. Direct `tick` / `request_time_skip` is rejected while a round is `declare`, `review`, or `resolved`. After resolve, thread split/move/merge/close is allowed; during declare/review the line topology is locked.
- **Same-line participation is strict.** Explore rounds include every able character on the line; the DM can no longer request a partial subset. Travel checkpoint rounds also include every able character; a wagon guard is excluded with `thread wait` or a boundary split/move.
- AI player prompts now prioritize direct, concrete SAY/DO: `DO` carries observable actions instead of similes, stage directions or psychological prose, and `SAY` avoids repeated wording corrections, catchphrases and decorative rhetoric. Reactions are 1–2 sentences; plans are 2–3. AI players may still directly command or assign tasks to other characters, but must not narrate their compliance.
- The player model default is now temperature 0.8 with a 1600-token budget; the old 420-token budget truncated longer AI declarations.
- `call_player` / `ask_party` and the `maxPlayerCallsPerTurn` setting were removed. The DM now opens a round with `round open`; the app owns declaration collection, auto-review and re-polling.
- AI `INTENT` and `TARGET` stay DM-only; replies with only private labels are treated as a parse failure instead of leaking into chat.
- The legacy `30-turn.js` deferred call/ask handlers were removed; the new manager lives in `web/js/app/31-round.js`.

### Fixed

- **Party rounds no longer drop present actors.** `round open` now includes every able character on the line by default, so a party decision cannot resolve with only the AI players or only the human. The DM cannot request a partial subset; travel checkpoints keep their system `awaiting` subset. The DM prompt and round tool description now say the human submits their action in the same round.
- **Travel checkpoints share the round decision state.** A checkpoint is now a lightweight context (`reasons` + `roundCount`); participants, declarations, references/conflicts and resolution live in `thread.round` with `mode:"travel"`. One checkpoint can span multiple rounds, and the DM decides at any `resolved` boundary whether to open another round, split/move a wagon guard, or `travel resume`/`stop`. The old `checkpoint.awaiting`/`responses` list and the "all responses first" gate are removed.
- **Round boundary hard guards.** `round close` is only allowed after resolve; `thread create/split/move/merge/close`, `thread wait/wake/continue`, and `travel start/stop/resume/cancel` are rejected during `declare`/`review`. A normal world turn cannot call `advance_time`. A missing `round resolve` leaves the round open and shows a persistent retry card instead of silently advancing time or closing.
- **Travel rounds require a paused checkpoint.** `mode:"travel"` now uses exactly the checkpoint's `awaiting` set; arbitrary `character_ids` can no longer recreate a partial round. A participant who becomes waiting/unable after the round opens is marked excluded instead of blocking auto-resolve.

## [0.34.0] - 2026-11-21

### Added

- **Wait tiers.** `thread wait` now has a medium tier (under 24 hours) that keeps decaying survival resources and auto-interrupts at a projected low-resource clock, and a long tier (24 hours or more) that requires `self_sufficient: true`, pauses survival decay, and routes main-line long waits through the world engine.
- **Resumable waits.** A survival/event interruption now creates `game.pausedWaits`; `thread wait continue` resumes the remaining duration and remaining recovery without double-counting. A short recovery wait does not delete the paused plan, and DM/player prompts show what can be continued.
- **`applyTimeSkipOutcome`.** Time skips now distinguish classic skips from long waits: classic skips keep the old decay-plus-upkeep behavior, while wait skips advance the survival clock without decay and apply the planned recovery.
- A `继续等待` button on wait-interruption system messages fills the input; it never sends or changes state directly.
- **Travel system.** `travel start/status/stop/resume/cancel` manages line-level journeys with safe direct travel or unsafe 2-hour hidden encounter checks, route files (`world/routes/`), waypoints and a 6-hour travel-time decision point. Unsafe travel can pause for low supplies; `travel stop` preserves remaining road while the party camps, sleeps and keeps watch, and `travel resume` continues from the current clock.
- **All-party travel checkpoints.** Decision points and encounters create a checkpoint; the DM broadcasts, asks every enabled AI with `ask_party`, and waits for the human before resolving. `travel resume/stop/cancel` and participant `thread wait` are blocked until every awaiting response is marked. Arrival is a destination scene, not a gated checkpoint.
- Travel prompts/UI show the journey and waiting responses; hidden encounter chance and AI private replies never reach the player prompt. Safe main-line journeys of 24h+ use the world-engine time skip.

## [0.33.0] - 2026-11-20

### Added

- **Optional survival resources.** Campaigns can enable 饱腹 (satiety) and 精力 (energy) at setup. Both start at 100, decay by 2 per game hour, and are settled by the system whenever game time advances (`tick`, waits, wakes, time skips and DM turn start). Low values show labels and durations in the DM prompt but do **not** auto-apply exhaustion, HP loss or conditions; the DM decides and records those with `character`.
- Food/potions can carry optional `satiety`/`energy` effects, `inventory consume` applies them, and `thread wait` accepts `rest: short|long` (short rest +10 per actual hour, long rest +100). The dedicated `survival` tool handles meals, potions, corrections and per-character rates.
- Disabled campaigns inject no survival tool, prompt section, schema fields or UI; character cards and exports never carry current survival values.
- Survival values are stored and settled as floats; UI, DM/player prompts and tool summaries round them to integers for display.
- `get_state` no longer throws on its default path: `compactState` now receives its filtering options correctly.

## [0.32.1] - 2026-11-20

### Changed

- The DM protocol now explicitly requires ranged and thrown actions to consume ammunition or thrown items from the inventory; insufficient ammunition blocks the action. Recovery is an action that may require a check, and magic effects may recover ammunition/thrown weapons automatically.
- Refactor: DM turn hidden hints and their assembly moved into core (`86-turn-hints.js`) with Node tests; player-visible behavior is unchanged.
- Refactor: top-level browser modules now load through a single manifest (`tools/web-modules.mjs`) guarded by a Node contract test; behavior is unchanged.
- Refactor: provider header parsing now lives in core and is shared by the API and config modules; config keeps its 120/2000 limits, API stays unbounded.
- Refactor: core utilities are split into time, JSON and library-store slices; behavior is unchanged.
- Refactor: browser library and save adapters share a JSON request client with the same timeout and error mapping; the library still sends content-type on every request.
- Refactor: the scenario/character file-library state machine (migration, read-only fallback, warnings) now lives in core; CRUD and UI behavior are unchanged.
- Refactor: the scenario/character expert workshops share chat, job-status, version-stack and parsed-reply helpers; UI behavior is unchanged.
- Refactor: the build now syntax-checks the core bundle, the browser module manifest declares its direct core aliases, and adapter tests lock the library/save content-type split.
- Refactor: DM and world-DM protocol prose now lives in `prompts/*.md` and is injected into core at build/load time; runtime prompt bytes are unchanged and guarded by a stable-prefix hash.

## [0.32.0] - 2026-11-20

### Added

- **Inventory stack quantities.** Items now carry an optional `quantity` (default 1). `inventory add` merges identical stackable items (same name, tags and description); equipment and books stay separate. `consume` defaults to one item, `remove`/`transfer` default to the whole stack, and all three accept `count` for partial use. The inventory UI shows `×N`, the character form accepts `2× 药水` prefixes, and legacy non-equipment names such as `20 bolts`, `2 药水` or `20 支箭` migrate to a name plus quantity.
- Consuming a stack now decrements it instead of deleting the entire entry: using one potion from a stack of two leaves `药水 ×1`.

## [0.31.1] - 2026-11-20

### Changed

- After a campaign starts, the in-game character library no longer shows the “加入战役” action; pre-game party building, library editing and existing roster-lock guards are unchanged.

## [0.31.0] - 2026-11-20

### Added

- **Local file-backed campaign saves.** In server mode (`npm start` / `node server.mjs`), saves are read from and written to `saves/**/*.json`; files are the canonical store and the relative path is the save identity. Browser mode (`file://` or static hosting) keeps using IndexedDB.
- **Full save files.** New saves keep the complete game — state, characters, chat, rolls, sessions, world files and backups — in a `dnd-open-save` wrapper, stripping only credential fields. The manual “导出完整存档” export remains lossy (no backups, text scrubbing) for sharing.
- **First-run migration.** Existing IndexedDB campaigns move into `saves/` on the first server-mode start, matched by `game.id` across all files (top-level preferred, newest otherwise). `saves/.initialized` is written only after a complete migration, so partial failures retry idempotently.
- **Save dialog storage state and refresh.** The save dialog shows the storage location, the current save path, warnings and a “⟳ 刷新本地存档” button. After an external deletion, a save created purely in file mode disappears on refresh, while a migrated or fallback-backed save may reappear as an `idb:<id>` recovery entry (migration intentionally keeps its IndexedDB records); the current file shows a warning and is recreated on the next save.
- **Recoverable fallback.** If the local save API is unreachable (network, 403 or 5xx), saving falls back to IndexedDB with a clear “only in the browser, not in `saves/`” warning; after recovery, IndexedDB-only entries appear as `idb:<id>` recovery entries that can be saved back to a new file. Invalid paths, oversized saves and malformed requests (400/413/415/422) are hard errors and never fall back.
- **Safe deletion.** Deleting a save file keeps a newer `idb:<id>` recovery copy instead of destroying it; file deletes fail clearly when the local save API is unavailable rather than silently removing only the browser copy.
- **Local save API.** `GET /api/saves`, `GET/PUT/DELETE /api/saves/item?path=...` and `POST /api/saves/init`, loopback-only even with `DND_ALLOW_REMOTE=1`, with a `saves/` path sandbox, 32MB items/bodies, a 200-file list limit and a 256MB list cap. `GET /api/health` reports `saves: true`.
- **Auto-save extension points.** `saveGameNow({ reason, path, signal })`, `scheduleSave({ delayMs, reason })`, `Store.put(game, { path, reason, snapshot, baseUpdatedAt, signal })`, `Store.subscribe(listener)` and `DnD.defaultSavePolicy`; v1 keeps the existing 450ms debounce and adds no timers or snapshots.
- **Docs.** New `docs/rules/save-files.md`; README, architecture, contributing and security notes describe the file-backed saves, migration, recovery and limits.

### Changed

- Version is 0.31.0.

## [0.30.0] - 2026-11-20

### Added

- **Local file-backed character and scenario libraries.** In server mode (`npm start` / `node server.mjs`), the libraries read and write `library/characters/<id>.json` and `library/scenarios/<id>.json`, and files are the only truth. Browser mode (`file://` or static hosting) keeps using IndexedDB.
- **First-run migration.** Existing IndexedDB entries are copied into `library/` on the first server-mode start. A `.initialized` marker is written only after a complete migration, so partial failures retry idempotently and externally deleted files stay deleted.
- **Library UI state and refresh.** Library pages show the storage location, skipped or truncated file warnings, and a “刷新文件库” button. If the file API is unavailable the library enters read-only mode instead of silently falling back to IndexedDB.
- **Local file API.** `GET /api/library/:kind`, `GET/PUT/DELETE /api/library/:kind/:id` and `POST /api/library/:kind/init`, loopback-only, with id validation, a `library/<kind>/` path sandbox, 10MB request bodies, 8MB items, a 500-item list limit and atomic writes.
- **Docs.** New `docs/rules/library-files.md` and `library/README.md`; README, architecture, contributing and syncing notes describe the file library and its boundaries.

### Changed

- Version is 0.30.0.

## [0.29.1] - 2026-11-19

### Added

- **Scenario `worldSeed`.** Scenario packages can pre-fill key World files at game start: locations, NPCs, factions, books, lore and handouts. Only missing files are created; NPC/book entities link to `state` records by id. Events and sessions are not pre-filled.
- **Larger scenario-agent budget.** Scenario generation defaults to 24,000 output tokens and a 96,000-token context budget; file adaptation accepts up to 150,000 source characters. The context budget trims source material before generation.

### Changed

- **Internal refactor.** `web/js/core.js` is split into ordered `web/js/core/*.js` slices, the monolithic core test file is split by domain, and the `AGENTS.md` rule packs moved to `docs/rules/`. Build, tests and `tools/import-original.mjs` share `tools/bundles.mjs`. No user-visible behavior, prompt text, tool schema, save format or `DnD.*` API change.
- Version is 0.29.1.

## [0.29.0] - 2026-11-19

### Added

- **World FS.** `game.worldFs` stores a campaign-scoped, versioned Markdown file system under `world/`: locations, maps, NPCs, factions, books, lore, quests, events, briefs, notes and handouts.
- **DM read/write tools.** `world_index`, `world_lookup`, `world_read`, `world_search`, `world_write`, `world_append`, `world_archive`, `world_restore`, `world_pin` and `world_unpin`; DM2 has a restricted write surface for events, briefs and world lore.
- **Migration.** Existing `campaignNotes`, `state.dmNotes` and NPC notes become World files on load; a campaign card is generated for new and imported campaigns.
- **Prompt replacement.** DM1 now receives a campaign card, world manifest, current-scene working set, recent world-file changes and a session tail instead of `buildContentBrief`, full campaign/DM notes, full world briefs/events or the full session log. The compact DM screen remains.
- **Public World browser.** Players can read campaign notes, the campaign card and handouts; DM-only world files are not listed.
- **Persistence.** Full saves, backups, export/import and `gameStats` include World FS; original-compatible export includes an optional `worldFiles` field.

### Changed

- `world_write` is patch-by-default and requires `base_rev` for updates; `npc` creates/updates a linked `world/npcs/<id>.md`, and `set_scene` pins exact location matches.
- `world_event` and `world_brief` now write event/brief files in addition to the existing world log/brief fields.
- Version is 0.29.0.

## [0.28.0] - 2026-11-19

### Added

- **Global book catalog and wait-based reading.** `state.books` stores works; inventory copies link through `bookId`; per-character progress and results live in `game.readings`. Reading is a character-level `thread wait` started by `book start`, with interruption, resume, shared/own progress and completion effects.
- **Language, checks, saves and discoveries.** Books can require a language (with character/NPC translators), start or completion checks, completion saves and structured rewards/penalties. Fixed effects are applied by the system; `book resolve` fills DM-authored discoveries.
- **Owner-only book cards.** Backpack and character sheets show reading progress, results, resolved discoveries and private notes only for the owning human character. AI/DM sheets show static book metadata only; reading chat events are witnessed by participants.
- **Preset scenario books.** `scenario.seed.books` is normalized and written into `state.books` when a scenario campaign is created; the scenario expert JSON includes a book example.
- **Persistence and isolation.** `books`, `readings` and reading waits survive backup, restore, export/import. `set_state` cannot write books/readings, and reading APIs are DM-only.

### Changed

- Multi-reader default is `shared`: the group reads from the lowest non-completed progress and each character keeps `max(own, shared)`. `progress_mode:'own'` is a DM override.
- Reading source invalidation covers item transfer/removal, `bookId` changes, `set_scene`, thread moves and NPCs leaving the scene.
- Version is 0.28.0.

## [0.27.0] — 2026-11-19

### Changed

- **Wait is character-level, not line-level.** `thread wait` now accepts `character_ids` / `character_id` (or `all_present:true`) and stores waits on `game.waits`. The line clock stays put, but only the specified characters stop acting. Other active characters in the same line keep receiving heartbeats.
- **Rotating watch works.** Aelira can wait until 02:00 while Maro keeps watch; the line remains schedulable and `call_player` / `ask_party` only address the active character. At 02:00 the system wakes Aelira, records `lastWakes`, and runs a resume heartbeat; Maro can then take a wait.
- **A player wait no longer freezes same-line AI.** While the human rests/reads, the main line gets a headless **main wait heartbeat**: the player is present but passive, AI may talk, watch, prepare or split off, and only AI act. `main` ticks are capped at the player's `until`; when the clock reaches it, `finalizeMainWait` posts the visible “等待结束” time notice.
- **Fully waiting lines park instead of looping.** If every present character is waiting, the line event is the earliest `wait.until`. The scheduler advances the line clock to that time, wakes whoever is due, and starts a heartbeat. A line with no active character cannot `tick`.
- **Waiting characters are protected.** `call_player` rejects them and `ask_party` filters them out (reporting who was skipped). The AI party modal also skips them with a toast.
- **Move / split / merge / close interrupt character waits.** The moved character's wait is cleared, `lastWakes` records `move`, `split`, `merge` or `close`, and a world-log entry is written to prevent clock drift across lines. The destination line keeps its own waits.
- **0.26 line waits migrate automatically.** Loading an older save copies a main-line wait to the active human (or enabled AI if the line has no human), a side-line wait to its enabled AI, and `thread.lastWake` to the matching `game.lastWakes`. The legacy `thread.wait` fields are then cleared.

### Added

- `game.waits` and `game.lastWakes`, included in normalize, backup, restore and export/import.
- Core helpers: `normalizeWaits`, `normalizeLastWakes`, `characterWait`, `waitingCharacterIds`, `activeCharacterIds`, `activeAiPlayersInThread`, `waitingAiPlayersInThread`, `nextCharacterWake`, `mainHumanWait`, `nextLineEvent`, `mainLineEvent`, `wakeCharacters`, `wakeDueWaits`, `clearCharacterWait`, `clearThreadWaits`.
- `buildWaitHeartbeatMessage` for the main-line player-wait heartbeat.

## [0.26.0] — 2026-11-19

### Changed

- **The scheduler repeatedly advances the earliest line.** After a main turn the system picks the open AI line with the smallest `nextTime` (wait `until`, otherwise `clock`). A 12:00 line goes before 12:10 and 12:30. After it acts, it is re-ranked; if it is still the earliest it runs again (A 12:00 tick 10 → 12:10 is still before B 12:30), and ties prefer a line that has not acted yet this turn. There is no per-turn side-line count limit; a safety cap of 32 scheduler steps prevents runaway loops.
- **The main line is a soft frontier, including while the player waits.** A side behind the frontier catches up in one `tick`; once at/after it, a side can advance at most `sideLineMaxTick` (default 60 minutes) per tick and lead by at most `sideLineMaxLead` (default 60 minutes). `mainFrontierClock` uses the main `wait.until` while the player is waiting, so AI lines can continue through the player's downtime; when the loop finishes, `finalizeMainWait` advances the main clock and `world` to `until` and posts a “wait ended” time notice.
- **`thread wait` works for both main and side lines.** `activity` + `until` parks the line without moving its clock; the scheduler skips it. It wakes when the frontier reaches `until` (or when the line is explicitly woken/merged/closed) and runs one resume heartbeat. Main waits are for player downtime under 24 hours; longer jumps still use `request_time_skip`. The DM sees the activity, end time and wake reason in tool results, the thread table and hidden heartbeat hints.
- **`thread wake` interrupts a wait.** Supports an optional event time and reason; merges and closes clear the wait automatically and record the interruption. A waiting line cannot `tick` until it is woken.
- **No more forced pre-tick / sync-to-main.** Unprocessed side lines keep their clocks; `finishCycle` only updates `lastCycleId` for lines actually processed. The settings page exposes the maximum lead and per-tick cap; the old per-turn line cap was removed.
- **Side heartbeats do not require the side to be behind main.** They can act at a time tied with main and then lead by the soft cap; the scheduler will pause them until main catches up.

### Added

- `thread wait` / `thread wake` with `activity`, `to_day` / `to_minute` or `advance_minutes`, `interruptible`, `at_day` / `at_minute`, and `reason`.
- Scheduler helpers in core: `nextSideLine`, `sideLineEvent`, `mainFrontierClock`, `wakeThreadWait`, `finalizeMainWait`, `finishCycle`.
- Wait/last-wake fields are saved, exported, restored and shown in the DM thread table and state digest.

## [0.25.4] — 2026-11-19

### Fixed

- **World time and the main line stay on the same clock.** `advance_time` and `time_skip_result` now advance the main thread clock together with `world.day` / `world.minute`. Previously a world turn or a long time skip could leave `world` ahead of the table, and the next `tick` failed with “world clock cannot move backwards” (or partially advanced the main thread while returning an error). `tick` also heals a stale main-thread clock before computing its target.
- **Side-line heartbeats keep operating on their own line.** A `thread` tool call inside a headless side turn used to run `reconcileMainThread`, which switched `activeThreadId` back to the human line; later `tick`, `narrate`, `call_player` and other scoped tools in the same heartbeat could then land on the main line. The active turn line is now preserved unless the side line was actually closed.
- **Moving or closing lines never sends characters back in time.** `thread close` advances the destination line to the closed line’s clock when needed. `thread create` inherits the latest clock among the characters’ source lines.
- **Old main lines are renamed immediately.** When the human moves out of a line, the former main line is renamed by location and present characters right away instead of waiting for the next load.
- **Meta / OOC turns no longer wake side lines, and cannot mutate or read other lines.** The automatic pre-tick → side heartbeat → sync cycle is skipped for meta / status / recap questions, matching the existing “meta does not advance time or call AI” rule. Detection now covers common phrasings such as `问一下DM`, `问问DM`, `向DM提问`, `DM，现在什么情况`, `复盘`, `现在几点` and the OOC toggle, while avoiding action text like `DM，现在我要推门`. On explicit meta turns the runtime blocks `tick`, `roll_dice`, `call_player`, `ask_party`, `set_scene`, `narrate`, `log_event`, `get_state`, `thread`, `contact`, and thread/quest/inventory/character/plan/memory mutations; content search and per-line `list` / `show` tools remain available. The meta prompt also filters the state digest and thread table to the current line (other threads, their quests, NPCs, clocks and dispatches are omitted), and world events are not delivered. Action-oriented hints (direct AI address, quest offer, contact) are suppressed.
- **Cycle sync logs now name the lines that were actually processed.** With more open side lines than `sideLineMaxThreads` (default 3), the remaining lines keep their clocks and are prioritized in the next cycle; the log no longer claims every open side line was aligned.

## [0.25.3] — 2026-11-19

### Added

- **Presence status after thread moves and merges.** `thread` `split` / `move` / `merge` results now include each present character’s HP/AC/conditions, exhaustion and equipped items. The DM is instructed to use that snapshot for adjudication, then describe the arriving characters’ visible state in the first post-move narration (injured, exhausted, soaked, weapon drawn, spell active, bound, unconscious, conspicuous gear) instead of only listing names.
- DM protocol, runtime instructions and the `thread` tool description now require this sensory status framing and forbid dumping raw HP/AC numbers into narration.

## [0.25.2] — 2026-11-19

### Changed

- **AI players sound more like their characters.** The player prompt now reads Personality / Notes / Background / class / race and uses traits, ideals, bonds and flaws to shape tone. AI players can joke, complain, banter, worry, be stubborn or show fear; they are no longer pushed into pure tactical analysis.
- Plan scenes keep the concrete INTENT plan, but the visible SAY/DO should carry character voice and emotion. “I agree / I follow” without a concrete attitude or relationship action is discouraged.
- DM scenes are explicitly allowed to leave room for emotional reactions; the DM should not turn AI players into tactical Q&A machines.
- Quiet/serious characters are asked to show emotion through restrained actions and short lines rather than forced joking.

## [0.25.1] — 2026-11-19

### Fixed

- **Cross-line leakage into the main chat.** Main turns now carry a hidden per-turn isolation hint: the current human line is named explicitly, and the DM is told that other lines’ chat, summaries, locations, plans, rolls and outcomes are for consistency only and must not appear in main narration, meta answers, options or recap cards.
- Meta / “what is the situation” answers are explicitly limited to the current human line; the DM can no longer turn other threads’ summaries into a “people you know” recap.
- A side thread that loses main-line status and is still named “主线” is automatically renamed from its location and present characters, so the old main thread cannot be mistaken for the human’s current line.

## [0.25.0] — 2026-11-19

### Changed

- **AI player responses now require a concrete INTENT plan.** The player prompt no longer treats INTENT as optional. Simple reactions stay 1–3 sentences; plan meetings, analysis and complex choices may use 2–5 sentences and must cover goal, steps and risks/retreat. `PLAN:` is accepted as an alias for `INTENT`.
- **Richer AI scenes.** `call_player` / `ask_party` now require scenes with time/place, perceptible details, known facts, status/resources and immediate risks/choices. Plan scenes must explicitly ask for a 2–5 sentence plan instead of a one-line attitude.
- **Plan schema keeps risks.** `<plan_json>` supports `risks`, and the stored plan/prompt/`plan` tool now preserve goal, next step and risks/fallback.
- `buildPlayerUserMessage` detects plan/analysis/decision scenes and adds a `## 计划要求` section. The final player instruction requires a concrete next step in INTENT.

## [0.24.2] — 2026-11-19

### Added

- **Original-project importer.** `tools/import-original.mjs` converts an original `DnD/saves` folder (`campaign.json`, `characters/`, `rolls.jsonl`, `sessions/`, optional `players/memory/`) into a full `dnd-open-save` JSON. It preserves world state, quests, NPCs, flags, clocks, session logs, campaign notes, rolls, controllers, AI memories and an optional built-in scenario package. The generated save can be imported from the app's existing “导入存档” flow.

### Fixed

- The player-facing NPC list no longer renders DM-only `npc.notes`; it only shows name, attitude, location and an optional `publicNotes` field.

## [0.24.1] — 2026-11-19

### Fixed

- **Scene transitions narrate before AI reactions.** When the player moves to a new location, the DM is now required to `set_scene` and use `narrate` to show the arrival — location, light, sound, smell, who is present and the first visible threat — before calling `call_player` / `ask_party`. AI SAY/DO must no longer be the first thing the player sees in a new scene.
- Added the same rule to the `narrate`, `call_player` and `ask_party` tool descriptions and the runtime instructions.
- Added a hidden movement-intent hint in `30-turn.js` for player messages such as “去船屋 / 前往 / 回到 / enter / go to”, with negation and meta-question guards.

## [0.24.0] — 2026-11-19

### Added

- **Inventory chat notices.** Successful `inventory` mutations now post a small, thread-scoped chat bubble: gained, lost, consumed, transferred, updated, annotated, equipped or unequipped items. Notices respect the current line and witnesses, appear immediately during DM turns, and enter DM history as `[物品]` context.
- **Equipment modifiers in descriptions.** Equippable items now require their attack/damage/AC/save/check/initiative bonuses or penalties to be written in full in `description`, including values, targets, triggers and stacking. The rule is in the DM protocol and both inventory tool descriptions; equipment changes still do not auto-edit derived character stats.

### Changed

- Repeated `equip` / `unequip` calls and no-op `update` calls no longer post duplicate notices.

## [0.23.0] — 2026-11-19

### Added

- **Inventory item icons.** Inventory rows now show a visual icon before the item name. Item icons are a player-side `icon` field (currently one emoji, with 📦 as the fallback), rendered in the backpack and character sheet. The field is excluded from DM prompts, DM tool results, quest/check logic, and AI decisions.
- **Lightweight visual icon agent.** A small app-side agent uses the DM provider/model at zero temperature and a low token budget with a short JSON-only prompt. It sees only item name/tags/slot/description and writes only `item.icon`; it does not run a DM turn, use tools, read chat/memories, or modify game state beyond the icon.
- **Lazy updates.** Icons are requested only when new items are added, an item is renamed, or the player opens the backpack/character sheet with missing icons. Requests are batched (up to 16 items), run outside DM turns, and are skipped while a turn/side cycle is busy. Missing icons display 📦 until filled.
- Visual icon normalization accepts one emoji grapheme and rejects text/HTML; renaming an item clears its stale icon for the next lazy pass. The emoji layer is intentionally replaceable by a future RPG icon library.

## [0.22.1] — 2026-11-19

### Changed

- **Quest category colors.** Mainline quests use the gold accent and side quests use the ice/blue accent in the sidebar, quest modal, quest chat cards, and contact task sections. Group headings and category badges use the same colors. Quest status remains visible through the status badge and progress bar; the category accent no longer competes with the status border.

## [0.22.0] — 2026-11-19

### Added

- **Mainline vs side quests.** Quests now carry `category:"main" | "side"`. `main` is the scenario's core plot and party objective; one scenario may have multiple serial mainline quests. `side` is an NPC commission. `quest add` accepts `category`; when omitted, a `giver` or `offer:true` implies `side`, otherwise `main`. `quest update` can correct the category. Legacy quests infer the same way on load.
- **Grouped player UI.** The sidebar and quest modal group active/offered/archived quests into “主线任务 / 支线任务” with counts. Quest cards, quest chat cards, contact cards, the DM list, state digest, and AI prompts all show the category.
- **Merge and contact safety.** Line merges and contact merges preserve the recipient/source category and record a `任务分类` conflict if the two sides disagree; they never silently reclassify a task. Contact snapshots carry the category so a shared mainline quest stays mainline.

## [0.21.2] — 2026-11-18

### Fixed

- **Hidden the player-side dice history entry.** Removed the sidebar “骰子记录” button (and its public-roll count) because the modal listed public rolls across lines and could expose side-line activity. The roll audit data, secret filtering, `rolls.jsonl` export, and DM chat roll cards are unchanged; the modal and action remain in the code for a future line-scoped player view.

## [0.21.1] — 2026-11-18

### Fixed

- **Progress clocks are DM-only.** Removed the sidebar “时钟” section from the player UI. `state.clocks` / `visibleClocks` remain available to the DM prompt and `clock` tool, but player-facing screens no longer render progress clocks. The top bar still shows the in-world date/time, which is player-visible world information.

## [0.21.0] — 2026-11-18

### Added

- **Cross-line contact.** New `contact` tool with persistent links and one-way dispatches. Links define endpoints, direction, instant/travel/rendezvous timing, privacy, fidelity and delivery conditions. Dispatches carry only the sender's explicit `body` and explicit attachments; they never copy chat, memories, quest state, character sheets or location.
- **Instant, travel and rendezvous delivery.** Instant messages resolve at the next beat boundary; travel uses a minute delay; rendezvous waits for the recipient to reach the target line. Delivery is causal: a message never arrives before its send time in the recipient line. Due dispatches are delivered on `tick`, `thread` changes, cycle sync and turn start.
- **Full quest-line snapshots.** `contact send` accepts up to 8 `quest_ids`. The system captures each sender branch's complete player-visible task line (status, all stages, objective, giver, reward) and excludes `notes`, `knownTo`, `mergeConflicts` and other internal fields.
- **Recipient-confirmed contact merge.** Recipients see the complete task line in a “传讯” card. The DM asks in the recipient's own line: AI via `call_player` / `ask_party`, human via the composer. Only explicit acceptance resolves through `contact resolve` with `decision:"accept"`; the human card's buttons only prefill the composer.
- **Non-destructive contact merge.** A contact merge changes only the recipient's branch. The sender's branch stays, `notes` and `knownTo` are not copied, and the sender gets no automatic receipt. Terminal quest status beats `active`; terminal-vs-terminal or recipient-only unfinished stages create `mergeConflicts` for DM adjudication. A recipient without a matching `rootId` branch is never auto-adopted.
- **AI consistency.** Delivered contacts are added to the recipient AI's memory with `source:"contact"` and the prompt's “收到的传讯” section. Accepted quest lines add a “传讯确认” memory and a “任务已更新” quest card, explicitly distinct from a line merge.
- **Safety rails.** `crossLineContactHint` detects cross-line contact attempts and reminds the DM to use `contact` and require the full task line; `contactQuestHint` detects explicit acceptance/refusal and routes it to `contact resolve`. The sender card never shows the recipient's later confirmation or delivery state unless the recipient replies.

## [0.20.0] — 2026-11-18

### Added

- **Quest branches across lines.** When an active shared quest is split, each line gets a branch copy with the same `rootId` and its own stage/status progress. A branch is created only for characters who knew the quest; the source keeps its own witnesses.
- **Automatic system merge.** `thread merge` / `thread move` / `thread close` automatically merge every branch with the same `rootId`, including player-AI and AI-AI merges, and automatically add new side-line quests to the shared list. All present characters are added to `knownTo`. Legacy `pendingMerge` branches are merged automatically on load.
- **Stage/status union.** Stages are unioned by text. Stage status uses `done > active > failed > pending`; quest status uses `active > completed > failed > declined`. Divergent next steps such as D and E are both kept and marked parallel. Same-stage done/failed and different active next steps are recorded in `mergeConflicts` for the DM/expert to adjudicate with `quest update`; conflict details are DM-side, not shown in the player task card.
- **“任务同步” chat cards** show the merged stages and source line. This is a system synchronization, not an in-fiction information exchange; the DM does not need to explain how the party learned it.
- **AI consistency.** Every merge adds a `source:"system"` memory note to affected AI characters stating that the task update came from a line merge, not from a scene they heard. AI player prompts also include the canonical shared quest list, so AI and player task state agree.

## [0.18.1] — 2026-11-18

### Changed

- **Split the UI monolith.** `web/js/app.js` (about 8.5k lines) is now `web/js/app/*.js`, grouped by component: base/settings/storage, rendering, actions, DM/world/party turns, modals, save, scenario, character library/form/wizard, adaptation, API, settings, sheet, content and boot. `build.mjs` concatenates the files in numeric filename order into the same single IIFE, so there is no runtime module loader or dependency change. The build now also parses the concatenated app bundle to catch syntax errors.

## [0.18.0] — 2026-11-18

### Changed

- **Quest offers no longer block the DM turn or mutate state directly.** `quest add offer:true` now only creates the offered quest and a chat card. The card's `接受` / `拒绝` buttons fill a natural-language reply into the main composer (`我接受任务「…」。` / `我拒绝任务「…」。`) without sending it. The player can edit and send through the normal dialogue box.
- The DM handles the reply in the normal turn: a hidden `questOfferHint` detects explicit acceptance/refusal and tells the DM to call `quest update` with `status:"active"` or `status:"declined"`. `quest update` records `respondedAt` / `respondedBy` and emits the normal accepted/declined chat cards.
- Removed the `quest_offer` deferred wait, direct accept/decline state mutation, and the related app waiters. This keeps all player actions on the single main conversation path.

## [0.17.0] — 2026-11-18

### Added

- **Multi-target subobjectives.** `quest` now accepts `targets` plus a `{target}` placeholder in `stages`, expanding one parallel stage per target (for example `stages:"找到 {target}"` + `targets:"Ned Pike,Tomm Brack,Elias Crane"`). Parallel stages can all be active at once and completed in any order. `|` is also accepted as a stage separator. If no placeholder is used, the first stage is expanded with `：A` / `：B` / `：C`, so a generic “找3个人” still becomes three checkable subobjectives. Adding a new stage preserves the status of existing stages by text.
- **Quest offer cards.** `quest add` accepts `offer:true` in the human's line. The quest is stored as `offered` and a special card appears in chat with `接受` / `拒绝`. The card updates to `已接受` / `已拒绝` after the decision. Side-line offers are rejected; AI quests use `call_player` / `ask_party` first and are then added as `active` or `declined`.
- **Quest event cards.** Creating a quest, accepting/declining an offer, completing/failing a subobjective, adding a subobjective, sharing a side-line quest, and completing/failing the quest all emit a chat card similar to a dice card. Cards are thread- and witness-scoped, so private AI side-line events stay hidden. DM-only `notes` are not copied into chat cards.
- **Declined quests** are archived as `已拒绝`; the quest modal now has a `待决定` tab when offers are pending, plus `进行中` and `已归档`.

## [0.16.0] — 2026-11-18

### Added

- **Structured quests with stages and progress.** The existing `quest` tool now accepts `giver`, `stages` (one objective per line), and `stage` + `stage_status`. No new DM tool was added: old `quest add title/objective` calls still produce a single-stage quest, and the new fields are optional. The sidebar shows active quests with a compact stage checklist and progress bar; the quest modal has `进行中` and `已归档` tabs.
- **Automatic archive.** `quest done` / `fail` set `resolvedAt` and move the quest to the archive. Marking the last open stage `done` completes the quest automatically, so the DM does not need a second call. Open stages become `failed` only on an explicit `fail` or when every remaining stage has failed.
- **Per-quest witnesses.** Quests record `knownTo`. A quest created in the main line includes the human; a quest accepted by an AI in a side line includes only that line's present characters. `thread merge` / `thread move` carry the quest to the new line but do not add the human viewer. After the AI tells or invites the player, the DM can call `quest update` with `share: true` or `known_to` to publish it.
- **Player-safe quest modal.** It now shows giver, reward, stage status and progress; DM-only `notes` are no longer rendered. Legacy quests gain one implicit stage from `objective`, and legacy side quests backfill `knownTo` from their line.

## [0.15.18] — 2026-11-18

### Fixed

- **Movement is now symmetric.** The player can `thread move` into a side line (the human's line becomes main), and an AI can `thread move` into the main line. The DM prompt and `thread` tool description now describe both directions; movement still happens at beat boundaries and requires `set_scene` first.
- **`thread move` clock sync.** When characters move into a line, the target clock advances to the latest source clock, so the player or AI never moves backwards in time.
- **`thread merge` clock bug.** The merge chose the earlier of the two clocks instead of the later one. It now keeps the later clock, syncs the closed side line's clock and location to the merge time, and records the gap in the world log. This fixes the Elowen side line ending at 20:49 while merging at 20:58.
- **Main → side knowledge boundary.** After a merge, AI players do not automatically know main-line history. `call_player` scenes and AI memories may only include what the AI perceived or what the player explicitly told/showed in the main line. A hidden per-turn hint detects whether the player is explicitly sharing; if not, the DM is told not to summarize main-line private conversations. The AI player prompt now tells the AI to reject unremembered “X told you” claims.
- This covers the Elowen case where she answered with `Sayer` / Vane's confession from Kaelen's sea-cave conversation, which she did not witness.

## [0.15.17] — 2026-11-18

### Fixed

- **Meta / status questions no longer advance time.** Phrases such as `现在什么情况`, `用地图描述一下`, `（非行动）`, `问DM`, `复盘` and similar now trigger a hidden per-turn hint: answer from existing state only, do not `tick`, roll, call `call_player` / `ask_party`, or add world events. The DM prompt has the same rule.
- This covers the one observed case where `现在什么情况，画个地图` advanced the clock from 20:10 to 20:14; the other status questions in this campaign had not ticked.

### Notes

- DM1 ticks are event-driven, not per message. In this campaign: 34 main-line ticks across 75 player messages, average +5.1 game minutes per tick, interval range 2–15 minutes.

## [0.15.16] — 2026-11-18

### Added

- **`roll_dice` secret checks.** `secret: true` records the roll for audit but does not add a roll card to chat. The DM gets the result plus a "幕后判定" note. Use it for imperceptible randomness: number of enemies, random tables, hidden NPC reactions, ambushes, secret doors, weather, and background events.
- The dice modal, public roll count, and `rolls.jsonl` export now exclude secret rolls.

### Fixed

- Removed the exposed `Old Boathouse 内正在卸货的走私者人数` roll from the main chat. It is now a background/secret roll; the narration keeps only what the characters can perceive.
- Prompt and tool description now explain when to use `secret`.

## [0.15.15] — 2026-11-18

### Fixed

- **AI player replies retry before giving up.** When an AI player returns only reasoning, memory/plan tags, or no readable body, the app now retries the player model up to **2 additional times** (3 attempts total) with a corrective instruction asking for SAY/DO. This covers the `Pip 的玩家暂时无法回应 / 玩家模型没有返回可读的 SAY/DO` failure.
- If all attempts still have no parseable body but the model returned any text, the raw text is posted as the AI player's bubble instead of an error. The message is marked internally with `raw` / `parseFailed`; it is not split into SAY/DO.
- If every attempt is completely empty, the existing "player unavailable" error remains.

## [0.15.14] — 2026-11-18

### Fixed

- **Tool-budget exhaustion no longer leaves a dead turn.** If the DM uses all tool rounds without writing a final narration, the app now makes one last no-tools call with a "stop calling tools and narrate the current result" instruction. The resulting text is posted as the DM message; raw tool blocks are stripped.
- The old `工具调用循环达到上限，已停止本回合。` message now appears only if that closing call also fails or returns nothing, and it is rendered as a retryable error card with a **重试 DM** button.
- This applies to main turns and headless side-line turns.

### Notes

- The current campaign still has `工具循环上限` set to 8 (Settings → 游戏). The source default is 14; raising it reduces how often the closing fallback is needed.

## [0.15.13] — 2026-11-18

### Added

- **`narrate` mid-turn DM message.** The DM can send an immediate, player-visible narration to the current line without ending the turn. The intended sequence is: AI action → roll → `narrate` the perceivable consequence (water sound, light, vibration, NPC movement) → `call_player` / `ask_party` → final DM narration.
- This makes the failed-check consequence visible on the main line before the AI reacts, instead of only appearing as an NPC's later reaction.
- `narrate` is limited to 3 messages per DM turn, writes only to the current thread, and is not available to the world DM.
- The failed-roll reminder and the DM prompt now instruct the DM to use `narrate` for the immediate consequence before asking the AI player.

## [0.15.12] — 2026-11-18

### Fixed

- **Failed checks must show their declared consequence.** `roll_dice` now returns a DM-only reminder on a failed result: the failure consequence announced before the roll (water sound, exposure, damage, time loss, alarm) must be narrated in the same thread. The DM prompt carries the same rule.
- This covers cases like Pip's rope check: the roll said failure would make a loud splash, but the main-line narration only showed the chain-man noticing the moving rope, not the splash itself.
- The reminder is part of the tool result and is not shown in the player UI.

## [0.15.11] — 2026-11-18

### Added

- **Direct-address guard for AI players.** When the latest player message directly addresses an on-scene AI character (for example `向 Pip 打手势`), the DM request appends a hidden per-turn system hint requiring `call_player` / `ask_party` before that AI's response is narrated. The hint is never saved to the transcript or shown in the player UI.
- This catches the failure where the DM wrote Pip's head-turn, hat-tip, pointing and silent question instead of letting Pip answer through the AI-player channel.

## [0.15.10] — 2026-11-18

### Changed

- **AI players now get an explicit reaction chance in emergencies.** When a new direct threat, negotiable NPC, key item, or moral fork appears, the DM must call `call_player` / `ask_party` for a relevant on-scene AI player before narrating their response. It may only skip the call when that AI's existing `plan` already covers the situation (for example, "stay hidden and do not reveal yourself").
- The DM may no longer invent a new AI decision such as "Pip didn't make a sound" and present it as a consequence when the AI was never asked.
- `call_player` / `ask_party` tool descriptions and the DM run instructions now carry the same trigger.

## [0.15.9] — 2026-11-18

### Fixed

- **Side-line skip markers could block every side line forever.** New side lines used `lastCycleId = cycleNumber + 1` to skip the next cycle. When all open side lines were new, no cycle started, `cycleNumber` never advanced, and they stayed permanently ineligible. The deadline never expired, so a side line could be merged or closed without ever taking a heartbeat.
- Skip is now an explicit one-shot `skipPending` flag: it is consumed once, even when no cycle starts. Legacy `lastCycleId > cycleNumber` markers are migrated automatically on load.
- This affected the `old-pike` line (closed with no messages) and `elowen-mara` (still open but never eligible).

### Changed

- Side-line tests now assert the one-shot flag and legacy migration.

## [0.15.8] — 2026-11-18

### Fixed

- **World turns no longer stall or replay after `world_brief`.** `world_brief` is now the terminal action: once it succeeds, the world turn ends immediately and its brief becomes the turn summary. Previously the DM2 loop needed one more model call after the brief; if the tool budget was already spent, the whole world turn failed, kept `worldTurnDue` set, and the safety net ran the entire pass again.
- The safety net no longer re-runs a world turn that was already attempted and failed in the same DM turn. A failure now leaves one visible system note instead of silently doubling the wait.
- The busy label now says `世界状态推进…（第 n 步）` and updates per world-tool round, so a long DM2 pass is distinguishable from a frozen UI.

### Changed

- The world DM prompt now asks for a bounded pass (target 4–6 tool rounds), forbids browsing the whole content library, and states that a world turn is not a time skip; the party clock is advanced by DM1's `tick`.
- Normal world turns explicitly do not call `advance_time`; only a long time skip uses it for intermediate settlement.

## [0.15.7] — 2026-11-18

### Added

- **Roll outcome badges.** Roll cards now show `DC n` and a deterministic outcome: `成功` / `失败` when the total meets or misses the DC, and `大成功` / `大失败` on natural 20 / natural 1.
- `roll_dice` accepts an optional `dc` argument; if omitted, the system parses `DC 13` / `难度 13` from the roll reason.
- Outcomes are computed by the core (`rollOutcome` / `rollDC`), not by DM narration. DM still adjudicates fictional consequences.
- Roll history/export text includes the outcome label.

### Notes

- Natural 20/1 is shown as a table hint. D&D 5e automatic critical rules apply only where the rules say so; the DM still has final adjudication.

## [0.15.6] — 2026-11-18

### Changed

- **AI departure order is now explicit:** when the player asks an AI to leave or act elsewhere, the DM must first call `call_player` / `ask_party` so the AI answers in the main line, then create the side line with `thread split` / `move`, then narrate the departure. The DM cannot split first and let the side line answer later.
- Newly created side lines skip the immediately following cycle. Their first heartbeat runs on the next main turn, preventing a just-departed AI from replying only in the hidden side thread.
- `thread` tool description and all relevant prompt sections now describe this sequence and the first-cycle delay.
- Tests assert that a newly split side line gets `lastCycleId = current + 1`.

## [0.15.5] — 2026-11-18

### Fixed

- **Main chat no longer disappears when an internal thread switch happens.** Player-facing chat, sidebar, composer and main DM turns now always use the human character's actual thread (`DnD.characterThread`) instead of the transient internal `state.activeThreadId`.
- This prevents the history from being replaced by an empty side-line view when the DM creates a side line or the cycle switches internal context during a turn.
- Human messages are written to the human's line explicitly, so they cannot leak into a side thread.

## [0.15.4] — 2026-11-18

### Fixed

- **Leaving characters must use the thread tool.** The DM prompt and `roll_dice` description now state that a character who leaves the current line must be moved/split into a side thread before the departure is narrated; that character's checks and combat must be rolled in the side thread, not the main line.
- This fixes the case where Pip left the docks, stayed in the main thread, and his Stealth/Perception rolls were visible to the human player.

### Changed

- Added “角色离场立即分线” to `分线纪律`, `分线、计划与待办`, `每回合的回应` and runtime notes.
- `AGENTS.md` now requires thread split/move before narrating a character leaving the current line.

## [0.15.3] — 2026-11-18

### Added

- New **海雾灯塔（Greywater）** theme: deep sea-blue panels, cold fog highlights and brass/amber accents, tuned for the Greywater lighthouse campaign.
- Theme selector now offers 暗夜 / 羊皮纸 / 海雾灯塔; the current workspace is set to 海雾灯塔.
- Theme color metadata and body background gradients follow the selected theme.

## [0.15.2] — 2026-11-18

### Changed

- AI player SAY and DO are now rendered as **two separate chat bubbles** with no `SAY` / `DO` labels. The message header is shown once; the two bubbles are grouped under it.
- `INTENT` remains hidden from the UI and is sent only to the DM as a private adjudication hint.
- Stored AI player text and “复制” now copy the clean SAY/DO paragraphs without labels; DM history reconstructs `SAY: / DO:` labels privately.
- DM prompt now explicitly forbids starting a reply with the AI character's name or restating their SAY/DO. It must continue from environment, NPC and dice consequences.
- Proper names are preserved: English character, place, organization and item names must not be transliterated or translated; character names follow the character sheet.
- AI player prompt also requires preserving English proper names while writing SAY/DO/INTENT in Chinese.

## [0.15.1] — 2026-11-17

### Changed

- **AI player replies are presented as two paragraphs.** `SAY` and `DO` are parsed separately and rendered as two blocks in the chat. `INTENT` is no longer displayed; it is stored in message metadata and sent only to the DM as an adjudication hint.
- **The DM no longer repeats AI actions.** The DM prompt and `call_player` / `ask_party` tool results now say the SAY/DO are already on the table; the DM should continue from environment, NPC, dice and consequences only. Private AI replies only expose what the human can perceive.
- AI player prompt now makes `INTENT` optional and explicitly says it is DM-only.
- Player output accepts combat labels (`MOVE` / `ACTION` / `BONUS`) as the `DO` paragraph.
- Reasoning models: `stripReasoningText` removes `</think>` and `<think>…</think>` leakage before DM, AI player and DM2 text is stored.
- AI player `maxTokens` guidance raised to 4000 for reasoning-heavy models; the player prompt now requires Chinese SAY/DO/INTENT.
- Side heartbeat prompt is stricter about not asking absent players and about calling `thread summarize`; the cycle also fills an empty summary from the last DM narration.

### Added

- `parsePlayerReply` and tests for SAY/DO/INTENT, inline labels, combat labels, decision CHOICE/REASON, fallback and private INTENT handling.
- Guarded `?debug=1` hook (`window.__DND_DEBUG__`) for local end-to-end testing.

## [0.15.0] — 2026-11-17

### Changed

- **Prompt assembly is now cache-friendly.** Stable material (rules, runtime notes, content index, adventure brief, campaign notes, text tool catalog) comes first; volatile state, clocks, threads, pending/plans, party, session log come after a `PROMPT_CACHE_MARKER`.
- **Adventure content is retrieval-first by default.** The DM prompt always includes the screen, an adventure intro, thread notes, background events and sections matching the current location/party/quests. Other `dm/` files stay in the content index and are read with `search_content` / `read_content`.
- `settings.contentInjection` can switch back to `全量注入`; `settings.contentBriefChars` controls the injected character budget.
- **Context budget manager.** Before each DM turn, the app estimates `system + history + tool schemas + extra message`; over budget it degrades content brief, history limit, context mode and finally history to 4. The composer shows `上下文 x / y` and `已精简` / `仍超出`.
- `settings.contextBudgetTokens` defaults to 32000 and can be set from 8000 to 200000.
- `stateDigest` replaces the pretty-printed full campaign JSON in the prompt: it drops `createdAt`, `updatedAt`, `lastPlayed`, `lastWorldTurnAt` and other volatile fields, and compacts quests/NPC/thread records.
- Anthropic requests split the system prompt at the cache marker into a cached stable block plus a dynamic block, and mark the last tool as cacheable. OpenAI-compatible requests strip the marker and rely on automatic prefix caching.
- Runtime notes now tell the DM to read content in slices, batch independent reads, avoid repeated file reads and avoid repeated `get_state`.

### Added

- `PROMPT_CACHE_MARKER`, `DEFAULT_CONTENT_BRIEF_CHARS`, `DEFAULT_CONTEXT_BUDGET_TOKENS`, `stateDigest`, `buildContentBrief`, `contentBriefText`, `splitMarkdownSections` and `sceneTerms` in the core.
- Tests for cache-marker ordering, scene-relevant content selection, full-injection fallback, Anthropic/OpenAI cache handling and reasoning stripping (92 total).

### Notes

- In the demo campaign the DM system prompt drops from ~18.6k to ~9.2k tokens; the full request drops from ~23.5k to ~14k. `full` injection still uses the old all-files behavior.
- Further optimizations (tool schema slimming, rolling summaries, tool-result compaction, cheap summarizer/lore scout) are tracked in `BACKLOG.md`.

## [0.14.0] — 2026-11-17

### Added

- **Multi-line cycle.** After every main-line DM turn, open side lines with enabled AI players run `main → pre-tick → side heartbeat → sync`. Pre-tick leaves a 5–60 minute action window; sync aligns every open side clock to the main clock and records `lastCycleId`.
- **Headless side-line DM turns.** Each side line gets its own DM1 turn with thread-scoped history, prompt and tools. Side narration, AI replies and tool results stay in that thread and are never rendered in the human player's chat.
- **`ask_party`.** DM tool with `decision` (question + options), `declare` (simultaneous declarations) and `spotlight` (one actor, others react). Validates AI control, enablement and current line.
- **`plan`.** Per-character goal / next action store for AI players, with `list / set / clear`; AI can submit `<plan_json>` and the DM can correct it. Plans stay hidden from the player UI and other characters.
- **Thread pending actions.** `thread` gains a `pending` action to add, list, resolve and clear side-line consequences; heartbeat prompts handle them first.
- **Local quests and clocks.** `quest` and `clock` accept `thread_id`; new entries default to the current line, `global` makes them party-wide. Sidebar and quest modal filter with `visibleQuests` / `visibleClocks`.
- **Memory compaction.** `memory` gains `compact`, replacing older entries with one summary and keeping the newest N (default 40). The DM prompt warns at 80 entries.
- Settings for enabling side-line cycles and limiting how many side lines run per cycle (default 3).
- Tests for `ask_party`, plans, pending actions, cycles/clocks, quest/clock scoping, merge carry-over and memory compaction (88 total).

### Changed

- Side-line `tick` is clamped to the main clock; the cycle sync moves it to the main clock afterwards.
- The DM prompt now lists pending actions and AI plans for the current line and explains heartbeat turns, plan updates and local quest/clock rules.
- The player prompt includes the character's own plan and allows `<plan_json>` updates.
- Mock API now exercises a side-line heartbeat with `ask_party` and `thread summarize/pending`.

### Notes

- The cycle is intentionally sequential and capped; extra side lines are left for the next cycle.
- Verification against a real provider is still pending; the full cycle has only been exercised against the mock API.

## [0.13.0] — 2026-11-17

### Changed

- **Characters and controllers are fixed at campaign start.** Once the campaign has its first DM/player/AI message, the roster, human/AI/DM control assignment and active human character can no longer be changed in-game.
- The in-game settings modal now only shows **游戏** and **关于**. The “角色 / AI 玩家” tab, controller selectors, AI enable toggles and active-character selector are removed.
- The composer’s character selector is read-only; character sheets no longer expose “设为当前角色” or “控制者设置”.
- Adding characters, importing character JSON and joining the current campaign from the character library are blocked after play starts. The sidebar add button is hidden.
- Only one human-controlled character is allowed; additional characters must be AI or DM-controlled.
- `character` tool `create` is rejected after the campaign starts, and rejects a second human character before start.

### Added

- `campaignHasStarted(game)` helper, based on the first DM/player/AI chat message.
- Tests for the roster/controller lock.

### Notes

- Pre-game setup still happens through 开局适配 and the character library; model bindings can still be changed from API 配置 without changing control.

## [0.12.2] — 2026-11-17

### Changed

- Side-line party members remain visible in the sidebar so the player can still see their names, but their cards are greyed out, dashed, non-clickable and show only “不在当前线” instead of HP, AC, conditions or controller status.
- Side-line NPCs are shown by name with the same muted treatment; their attitude, location and notes are hidden.
- Character sheet, inventory and sheet-editing guards remain: greyed cards cannot open hidden side-line details.
- `version` is now `0.12.2`.

## [0.12.1] — 2026-11-17

### Fixed

- The player-facing sidebar, character sheets, inventory and NPC records are now scoped to the active main line. Characters and NPCs in side lines are hidden and cannot be opened through stale UI actions.
- Party counts and the empty-chat roster use the same line-scoped filtering.
- `version` is now `0.12.1`.

## [0.12.0] — 2026-11-17

### Added

- **Multi-line foundation**: `state.threads` with main/side lines, `activeThreadId`, per-line location, present characters, clock, summary, pending actions and beat count.
- **`thread` tool**: list / create / split / move / merge / close / summarize. One character can only belong to one line; the line containing the human character is always the main line.
- **Per-message witnesses**: chat messages now carry `threadId` and `witnesses`. Human UI only renders the active line and messages their character witnessed.
- **Thread-scoped tools**: `set_scene`, `tick`, `log_event`, `call_player`, `inventory`, `character`, `memory` and `npc` now respect the active line. Side-line inventory, HP, memory and NPC changes are rejected from the main line.
- **Thread-aware prompts**: DM prompt gets a `# 分线` table and line rules; player prompt gets its own line, present characters and line-scoped recent events.
- **World log thread ids**: structured world log entries record `threadId`.
- **Migration**: old single-line saves get a `main` thread, legacy chat is tagged, and private AI messages become witness-only.
- **Backup / export**: threads, active line, wall-clock declarations and witnesses survive backup, restore and full save export.
- Mock flows: `SPLITTEST` splits the AI teammate into a side line; `JOINTEST` merges it back.

### Changed

- Private AI chat is no longer expandable by the human player. It is hidden unless the human character is an explicit witness.
- `partyPromptTable` only includes the active line; other lines are shown as summaries, not full sheets.
- `package.json` and `DnD.VERSION` are now `0.12.0`.

## [0.11.0] — 2026-11-17

### Added

- **World clock**: `world.day` + `world.minute` are the numeric master clock; `inWorldDate` and `timeOfDay` are display labels. Legacy saves are migrated from `timeOfDay`.
- **`tick` tool**: advances scene time, increments `world.beat`, writes a structured world log entry, and schedules a world turn on day changes or every N beats.
- **Structured world log**: `game.worldLog` entries carry kind, time, location, actors, tags, secret flag and summary. `log_event` writes both the session log and the world log.
- **World DM (DM2)**: a separate global agent reads the world log and updates time, weather, NPC agendas, clocks, flags, world events and a world brief. It does not write player dialogue or touch PC sheets. Defaults to inheriting the DM model.
- **World events and briefs**: `game.worldEvents` / `game.worldBrief` are injected into DM1’s prompt as in-world signals, never as confirmed player knowledge.
- **Long time skips**: `request_time_skip` is a deferred DM1 tool; DM2 resolves it through `time_skip_result` with approved / modified / rejected outcomes. DM1 cannot advance 24 hours or more without explicit player consent.
- **World tools**: `world_snapshot`, `read_world_log`, `advance_time`, `time_skip_result`, `set_weather`, `npc_update`, `clock_update`, `flag_update`, `world_event`, `world_brief`, `roll_dice` and read-only content tools.
- **Settings**: world turn interval, world tool iteration cap, and an optional world DM model binding that inherits DM1 when empty.
- Mock flows: `SETTEST` now advances eight hours via `tick`; `LONGSKIPTEST` submits a multi-day skip to the mock DM2.

### Changed

- `set_scene` now only changes location, region and the world-date label. Time and weather are owned by `tick` / DM2.
- `set_state` rejects direct writes to `world.day`, `world.minute`, `world.beat`, `world.timeOfDay` and `world.weather`.
- `npc` records can mark `in_scene`; DM2 will not move or kill NPCs while they are in the current scene.
- `backup` / `restore` and `ensureGame` include the world log, events, briefs, world turns and time skips.
- `package.json` and `DnD.VERSION` are now `0.11.0`.

## [0.10.1] — 2026-11-17

### Fixed

- AI player memories are no longer rendered in the player-facing character sheet. They remain private campaign state and are only accessible through the DM `memory` tool.

## [0.10.0] — 2026-11-17

### Added

- **AI player memory**: campaign-scoped memories attached to `game.memories`, keyed by `characterId`. Human-controlled characters and DM companions do not use automatic memory.
- **Memory retrieval**: `buildPlayerSystemPrompt` injects the AI character’s own memories; other characters’ private memories and previous campaigns are excluded.
- **AI memory submission**: AI players may append a `<memory_json>` block with 0–3 entries (`observation`, `relationship`, `promise`, `clue`, `goal`, `emotion`, `summary`, `intent`) after their SAY/DO/INTENT. The app parses, dedupes and stores them; the raw block is stripped from chat.
- **DM memory tool** (`memory`): list / add / update / delete for AI characters, used to correct false memories, amnesia or magical tampering. AI memories are not rendered in the player-facing character sheet.
- Mock flow: `THIEFTEST` has an AI teammate witness a theft; `THIEFNEXT` has the NPC approach the next day, and the AI reacts using the stored memory.

### Changed

- `players/memory/<characterId>.md` is explicitly labeled as pre-game background, not campaign memory.
- `backup` / `restore` and `ensureGame` include `game.memories`.
- `package.json` and `DnD.VERSION` are now `0.10.0`.

## [0.9.0] — 2026-11-17

### Changed

- **Player-facing manual dice removed**: the topbar and composer no longer show a 🎲 roll button, and the manual dice modal is gone. All checks, attacks, saves and random tables are rolled by the DM through `roll_dice`.
- Dice results from the DM tool are still written to the chat, `game.rolls` audit log, exports and DM history. The “骰子记录” viewer remains available.
- `package.json` and `DnD.VERSION` are now `0.9.0`.

## [0.8.0] — 2026-11-17

### Added

- **Information annotations**: existing notes, maps and clues can be supplemented without overwriting the original text. `inventory` now supports `annotate` with `kind`: `inferred` / `confirmed` / `rumor` / `correction` / `other`.
- **Original + updates in the UI**: expanded items show a separate “原始记录” and “补充记录” section; each update has a type badge and preserves multiline text.
- **Update counter**: information items with annotations show a “N 条补充” badge in the collapsed item summary.
- **Chat ASCII map rendering**: messages containing box-drawing characters or aligned diagram blocks are automatically rendered in a monospace `<pre>` block with preserved spaces and horizontal scrolling. Fenced code blocks now use `white-space: pre`; the DM prompt asks for `text` fences when showing maps in chat.
- **Player and DM context**: character packets include annotations, so AI players and the DM can see both the original note and later deductions/confirmations.
- Mock DM test flow for the “A. C.” note: add the note, annotate a guess, then annotate the confirmed real name.

### Changed

- `inventory` tool actions are now `list` / `add` / `update` / `remove` / `consume` / `transfer` / `equip` / `unequip` / `annotate`.
- DM protocol distinguishes `inferred` (player guess), `confirmed` (in-world fact), `rumor` (unverified), `correction` (old information corrected) and `other`.
- Manual character editing preserves existing item annotations by matching item names.
- `package.json` and `DnD.VERSION` are now `0.8.0`.

## [0.7.0] — 2026-11-17

### Added

- **Equippable inventory items**: items can carry `slot` (`weapon` / `armor` / `shield` / `accessory`) and an `equipped` flag. Slots are inferred from common tags and equipment names, so legacy gear becomes equippable automatically.
- **Equipment markers**: the backpack shows slot badges and a highlighted “已装备” state; equipped items are summarized at the top of the backpack.
- **Expandable item cards**: each backpack item can be expanded to show its full description, tags, slot and equip action; collapsed cards show a short preview.
- **Self-contained information items**: notes, passwords and maps must put complete information in `description`. Maps use a compact symbol legend and route, so the item remains readable outside the current chat context.
- **Multiline map support**: line breaks, indentation and ASCII/Unicode box drawing are preserved in item descriptions and rendered in a monospace block when expanded. Manual character editing uses `\n` to represent line breaks.
- **Equip / unequip flow**: for the active player character, each equippable item has an “装备” or “卸下” button. The button only prefills the composer with `装备「物品名」` / `卸下「物品名」` and focuses the input; it never sends automatically or changes state.
- **DM adjudication**: the `inventory` tool now supports `equip` and `unequip`. The DM decides whether the current situation allows the change (unconscious, restrained, disarmed, donning/doffing time, combat, damaged or dropped gear, etc.).

### Changed

- Transferring an item to another character clears its `equipped` state.
- Manual character editing preserves existing item IDs, slots and equipped state by matching item names.
- Character expert and adaptation prompts now output `slot` and `equipped` for equipment items, while ordinary items omit them.
- Equipment state does not automatically change AC, attacks or saves; the DM may update stats through the `character` tool when the rules require it.
- `package.json` and `DnD.VERSION` are now `0.7.0`.

## [0.6.0] — 2026-11-17

### Added

- **Per-character inventory** (“背包”): every character has an `inventory` list of items made of `name`, `tags` (short keywords/properties) and a short `description`.
- **Inventory viewer**: a 🎒 button above the composer opens the active player character’s backpack. Character sheets in the character library and in campaigns also show the backpack, item tags and descriptions.
- **DM inventory tool** (`inventory`): `list` / `add` / `update` / `remove` / `consume` / `transfer`, with item transfer between characters and to NPCs.
- **Manual inventory editing** in the character form: one item per line as `name | tags | description`.
- Information items (notes, passwords, hints) keep their content in `description`, visible to the player who owns the item.
- Legacy `equipment` strings are migrated into inventory items automatically; `equipment` stays synchronized as item names for backward compatibility.

### Changed

- Non-Latin names (for example Chinese character, quest and scenario names) now get stable short IDs instead of all collapsing to `untitled`; this prevents collisions when creating multiple Chinese-named characters.
- Character expert and adaptation expert prompts now output `inventory` instead of a flat equipment list; item descriptions must stay short and must not contain undiscovered DM secrets.
- DM protocol now requires all item changes to go through the `inventory` tool, and forbids item transfers between characters/NPCs in different scenes.
- Campaign character sheets share the backpack rendering with the character library.
- `package.json` and `DnD.VERSION` are now `0.6.0`.

### Security

- Item descriptions are player-visible; DMs are instructed not to put undiscovered secrets in them.
- Cross-scene transfers are explicitly rejected by protocol: only characters/NPCs in the same scene can exchange items.
- NPCs have no persisted inventory; items given to an NPC leave the player’s backpack, and later returns must be recreated by the DM.

## [0.5.0] — 2026-11-17

### Added

- **Third-level party builder / adaptation screen** (“开局适配”): choose or import a scenario, add character cards from the library, and configure each as the single player-controlled character, an AI player, or a DM companion.
- **Exactly one player-controlled character** is enforced in the UI and validated again when starting. Additional characters default to AI; setting another character to human demotes the previous main character to AI.
- **Adaptation expert agent binding** in the API page (fifth role next to scenario, character, DM and player default), with a 4096-token budget and 300 s timeout.
- **Scenario/party fit evaluation**:
  - genre and technology-level conflicts (for example a modern hacker in a medieval fantasy scenario);
  - level range, party size, class/role balance, healing/frontline/investigation gaps;
  - controller composition and force-start risks;
  - 0–100 score, verdict, per-character issues and party advice.
- **Adapted character generation**: the adaptation expert can create a new scenario-compatible character card based on a flagged original. The new card is saved separately and replaces the original only in the selected party; the original stays in the character library.
- **Force start**: players can ignore warnings and start anyway after a confirmation.
- Local pre-checks for level range, party size, healing/frontline/investigation roles, plus a mock API path for evaluation and adaptation flows.
- Scenario preview now offers “用它组建队伍” (party builder) and keeps “创建空战役” as a quick path.

### Changed

- `settings.assignments` now includes `adapt`; existing v2 settings migrate automatically with an empty adaptation binding.
- Start screen and sidebar link to the party builder; scenario/character screens return correctly when the party builder opens the character library.
- Campaign character sheets now reuse the character-library sheet renderer, so skill names, attack ranges and spellcasting details display consistently in both places.
- Shared text/JSON parsing, IndexedDB library persistence and agent request helpers replace duplicated copies in the scenario, character and adaptation modules. Save formats and browser storage keys are unchanged.
- `package.json` and `DnD.VERSION` are now `0.5.0`.

### Security

- The adaptation expert receives only player-visible scenario context and selected character cards; `dm/` secrets, campaign state and API configuration are excluded from its prompts.
- Adapted cards are sanitized and validated through the same character schema before being saved; original cards are never overwritten.
- API keys remain outside the party builder, character cards, exports and agent prompts.

## [0.4.0] — 2026-11-17

### Added

- **Character library page** (top bar 👤 / start screen / sidebar), with character cards fully decoupled from scenarios and campaigns.
- **Character cards** (`dnd-open-character`): self-contained D&D 5e characters saved in IndexedDB (`dnd-open-characters`), with preview, edit, duplicate, delete, filter, single export and whole-library export/import.
- **Character expert agent binding** in the API page. It is a fourth role next to scenario expert, DM and player default.
- **Interactive character workshop**:
  - Free mode with a generic background and no scenario binding.
  - Story mode with a scenario picker; the expert receives only player-visible scenario material, never `dm/` secrets.
  - The expert asks one question at a time with 3–5 concrete options; players can choose, answer freely, or ask the expert to decide randomly.
  - “Direct generate” and “all random” paths.
  - Full-card revisions after generation, with undo for the last 10 versions.
  - Closing the workshop keeps the in-progress conversation/draft; it can be resumed from the character page or the campaign banner.
- **Manual character sheet form**: all core fields, proficiency checkboxes, attacks, gear, features, spells, personality and notes. Before or after saving, the character expert can validate and correct the card.
- **Any card, any scenario**: adding a library card to a campaign copies it; campaign changes do not alter the library card. Existing campaign characters can be saved back to the library.
- Mock API support for character interview turns, final cards, review and revision, for end-to-end UI testing.

### Changed

- `settings.assignments` now includes `character` with a default 4096-token budget and 300000 ms timeout. Existing v2 settings migrate automatically with an empty character binding.
- Campaign “add character” is now a choice between the character library, expert creation, manual entry and JSON import.
- `package.json` and `DnD.VERSION` are now `0.4.0`.

### Security

- The character expert only receives the current card, the user's choices and player-visible scenario context. It never receives API configuration, keys, campaign state or DM-only files.
- Character cards are sanitized and validated on save/import; scenario DM secrets are filtered out of the character prompt context.
- Character library exports contain no API keys, authorization headers or provider configuration.

## [0.3.0] — 2026-11-17

### Added

- **Scenario library page** (top bar 📜 / start screen / sidebar), completely separate from player characters.
- **Scenario packages** (`dnd-open-scenario`): self-contained adventure metadata, start state, seed quests/NPCs/clocks, and `dm/` + `players/` content files. Built-in scenario: *The Reptile God of Orlane*.
- **Scenario expert agent binding** in the API page. It is a third role (next to DM and player default), so the scenario writer can use a different provider/model.
- **Interactive scenario workshop**: after generation, preview and revision chat sit side by side. Feedback prompts return a full revised package, preview updates immediately, and the last 10 versions can be undone. Closing the workshop keeps the unsaved draft on the scenario page.
- Scenario creation modes:
  - Original writing from a title/premise/tone/level brief.
  - Adapt or rewrite a user file (`.md`, `.txt`, `.pdf`; PDF text extraction is best effort).
  - Public-web research through the local server (`/api/search`, `/api/fetch`).
- Scenario library operations: preview, use, export JSON, duplicate, delete, import JSON, filter.
- **Mock API preset** (`Mock API（本地测试）`) and `npm run mock` for exercising DM, player, and scenario-expert flows without a real key.
- **Scenario → campaign** creation without any characters: world, opening scene, quests, NPCs, clocks, flags, and DM content are seeded; characters are a separate layer.
- Scenario-aware DM content: only the selected scenario's `dm/` files are merged with rules and player rules; upstream Orlane material is excluded from other scenarios.
- Local research endpoints with loopback + same-origin checks and SSRF protection (private/reserved addresses, ports, redirects, size/time limits).

### Changed

- `settings.assignments` now includes `scenario`; existing v2 settings migrate automatically with an empty scenario binding.
- DM prompt selection treats scenario packages as the adventure source of truth; `compact` mode includes only `dm/adventure.md` + `dm/screen.md`.
- Save exports include the selected scenario package; imports restore it.
- `package.json` and `DnD.VERSION` are now `0.3.0`.

### Security

- The scenario expert agent only sees prompts and material the user provides; it never receives API configuration or keys.
- Scenario files are restricted to `dm/` and `players/` `.md`/`.txt` paths; `config/`, traversal and unsafe URLs are rejected.
- `/api/search` and `/api/fetch` reject non-loopback/cross-origin requests and private/reserved network targets.
- Research source URLs are limited to http(s); scenario preview renders all text through escaping/Markdown.

## [0.2.0] — 2026-11-17

### Added

- **Dedicated API configuration page** (top bar 🔌 / start screen / settings), separate from game and character settings.
- **Provider library**: add any number of OpenAI-compatible or Anthropic-compatible providers, with presets for OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter, Moonshot, Zhipu, Qwen, SiliconFlow, Groq, xAI, Mistral, Together, Fireworks, Cerebras, Ollama, LM Studio and vLLM.
- **Decoupled model bindings**: DM, player default, and per-AI-character overrides reference `providerId + model`; the same provider can be reused with different models.
- Provider tools: save-and-test, fetch model list, clear key, clear extra headers, reload config file.
- **Local secret file mode**: `server.mjs` stores provider keys in `config/providers.json` (gitignored, 0600 on POSIX). The browser receives only sanitized metadata; `/api/chat` and `/api/models` attach keys server-side.
- **Browser vault mode** for `file://` / static hosting, with keys in a dedicated localStorage key.
- Legacy v1 settings and per-character API profiles are migrated automatically (browser vault or local config file).
- New tests for provider presets, sanitized config, server transport, secret redaction, and export scrubbing.

### Changed

- Connection tests now use a 512-token budget instead of 20, so reasoning models don't report an empty reply just because hidden reasoning consumed the whole budget.
- Settings schema is now `dnd-open.settings.v2`; the old per-role API block is gone.
- `config/providers.json` is the recommended place for keys. `config/providers.example.json` documents the schema.
- All exports now strip credential-shaped fields and erase current key values from text, in addition to removing per-character keys.

### Security

- `/api/config`, `/api/chat`, `/api/models` and `/api/proxy` reject non-loopback and cross-origin requests by default (`DND_ALLOW_REMOTE=1` to opt out explicitly).
- DM/player agents have no tool that can read the config file or arbitrary URLs.
- Diagnostics list provider metadata and `hasKey` only; never keys or extra-header values.

## [0.1.0] — 2026-11-17

### Added

- Standalone browser D&D 5e table (`dist/index.html`) with no runtime dependencies.
- Bring-your-own API:
  - OpenAI-compatible chat completions.
  - Anthropic Messages.
  - Per-DM and per-AI-player profiles.
  - Native function calling, text tool protocol, and automatic fallback.
  - Optional same-origin CORS proxy (`server.mjs`).
- DM toolset: auditable dice, campaign state, character sheets (HP / damage / heal / XP / conditions), quests, NPCs, clocks, scene metadata, session logs, backups, content reading/search, handouts, and `call_player`.
- AI player subagents with isolated prompts: character packet + player rules + DM-provided scene only.
- IndexedDB save slots, automatic saving, 12 rolling snapshots.
- Import/export:
  - Full web save JSON.
  - Original-compatible JSON.
  - Markdown logs and `rolls.jsonl`.
  - `tools/convert-save.mjs` for restoring the original folder layout.
- Single-file build pipeline (`build.mjs`) embedding rules/adventure content and seed saves.
- Content sync (`tools/sync.mjs`) from the upstream `DnD/` project, with drift checking and SHA-256 manifest.
- Example campaign: *The Reptile God of Orlane* (seed save + full content mirror).
- Dark fantasy and parchment themes; responsive layout; safe Markdown renderer.
- Tests for dice, state, tools, prompt isolation, Markdown XSS, API conversion, and save round-trips; mock OpenAI server for end-to-end checks.
- Documentation: README, CONTRIBUTING, SYNCING, AGENTS, NOTICE, MIT license.

### Notes

- This is the web/open-source edition. The original `DnD/` file-and-CLI project is untouched and remains the content upstream.
- Real multi-browser multiplayer is not included in 0.1.
