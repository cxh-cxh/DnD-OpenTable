# Changelog

All notable changes to DnD Open Table.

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
