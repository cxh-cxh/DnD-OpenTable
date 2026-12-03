# Backlog

Last updated: 2026-12-03 · version 0.35.0

The first three context optimizations are implemented:

- Stable/dynamic prompt split with `PROMPT_CACHE_MARKER`
- Retrieval-first adventure content
- Context budget manager with automatic degradation

Everything below is still open.

## P1 — Context and cost

### Tool schema slimming / phase-based tools

Current `DM_TOOLS` is ~4.1k tokens in every native request. Long descriptions (especially `inventory`, `thread`, `memory`, `character`) duplicate static protocol rules.

- Shorten tool descriptions to one or two lines.
- Move detailed usage into `dm/tool-guide.md` and read it on demand.
- Optionally expose only phase-relevant tools: exploration / combat / downtime / side heartbeat.
- Keep the text-mode tool catalog in sync.

### History rolling summary / microcompaction

`buildDMHistory` still keeps up to 40 raw messages. Long campaigns will grow this.

- Keep the last 10–15 messages raw.
- Compress older messages into one rolling summary.
- Update the summary every N beats or on `new_session`.
- Keep world log / thread summaries as the durable source instead of old narration.

### Tool result truncation and in-turn dedupe

- Cap `read_content` output (for example 6k chars) and require pagination.
- Cache idempotent tool results within a turn: `get_state`, `list_content`, `search_content`, `read_content`, `world_snapshot`.
- Replace old tool results in the API message history with one-line summaries.
- Add a per-iteration budget check; the current budget is checked only when the turn starts.

### Cheap summarizer / lore scout

- Add a `summarizer` role binding for rolling summaries and session compaction.
- Add an optional `lore scout` subagent: reads large `dm/` files and returns 5 bullet points to the DM.
- Keep the main DM model for adjudication and narration.

### Provider cache capabilities

- Add a provider/profile flag for prompt caching.
- Anthropic uses `cache_control`; OpenAI-compatible providers rely on prefix caching.
- Some proxies may reject `cache_control`; allow disabling it per provider.

## P2 — Multi-line and long campaigns

### Quest capture fallback

The quest UI depends on the DM calling the existing `quest` tool. If playtesting shows the DM often narrates an NPC request without recording it, add a player-side “pin this request” form in the quest modal. Do not auto-parse narration into authoritative quests: false positives and spoilers are worse than a missing journal entry. Side-line AI quests are carried by `knownTo`; they only appear for the human after `quest update share`.

### Archived original-campaign import

`tools/import-original.mjs` imports the active original `saves/` campaign, including characters, world state, session logs, rolls, AI memories and the built-in scenario package. Archived campaigns under `DnD/saves/archive/` use flat `NNN-*.md` files and different scenario layouts; add per-archive scenario mapping / `--scenario-root` examples if those saves should also be switchable.

### Item icon agent verification / icon library

- Real-model test the icon agent’s JSON adherence, emoji validity, batching and fallback when the DM model is unavailable or reasoning-heavy.
- Add optional disable / separate model binding if icon calls become noisy or costly.
- Replace emoji with an open-source RPG icon library: store `icon` as an icon id/source (or add `iconSet`), render SVG/CSS, and migrate existing emoji. Keep it purely visual and outside DM prompts/tool results.

### Scene background images (optional, server-proxied)

**Idea:** after each `round open` scene, optionally generate one wide background image from the player-visible scene and show it behind the chat, with a dark scrim for readability. Candidate providers: Seedream / Volcengine, an OpenAI-compatible image endpoint, or a local Stable Diffusion server.

- Trigger only when the round scene changes. Cache by `roundId + scene hash + style + model + aspect ratio`; do not regenerate on every message or for side-line heartbeats unless explicitly enabled.
- Send only player-visible data: `round.scene`, `handoff`, `thread.location`, public time/weather and a style preset. Never send DM secrets, hidden quests, NPC agendas, character sheets, API keys or other lines.
- Generate scene-only art: no canonical PC faces/gear, no on-image text/UI. Use a 16:9 or 21:9 canvas with a safe lower-third; keep the current CSS gradient as the fallback.
- Server proxy only: add an image adapter to `server.mjs` and `config/providers.json`; the key stays server-side. No CDN or runtime dependency; the feature is off by default and offline play must keep working.
- Store generated WebP/PNG in user data (for example `library/backgrounds/<hash>.webp`) or IndexedDB; never commit images or put them in `dist/`. Enforce size, count, retention and path sandbox, and add a “clear backgrounds” action.
- Cost/performance: generate asynchronously after the text turn, with timeout, retry, fallback, a per-session budget and a settings toggle; never block text or tool calls. Show a stable placeholder while loading.
- UI: settings toggle, provider/model/style preset, aspect ratio, regenerate/delete, reduced-motion and contrast controls. The background is decorative only and must never change scene state.
- Tests: mock image API, cache key/hit, failure fallback, path traversal/SSRF, size/count caps, no-key/offline behavior; manual check at 16:9 and narrow mobile widths.
- Open questions: Seedream vs OpenAI-compatible vs local; image storage location; content-safety filter; whether side lines/battles get backgrounds; licensing of generated images.

### Mainline quest sequencing

Mainline quests are separate `category:"main"` records grouped in the UI; the current design relies on the DM only activating the current mainline objective and adding the next one after it resolves. If published scenarios need a formal act/sequence field, add an explicit order/gating model and show future mainline quests as locked rather than active.

### Main-line heartbeat decision

Side lines use headless heartbeat turns. The main line currently advances only when the player sends a message. Decide whether to add an explicit “推进一拍 / 等待” action, and how to prevent it from skipping player agency.

### Embedding / tag-based content retrieval

Current retrieval uses heading and term matching. For large homebrew packs:

- add frontmatter tags (`location`, `npc`, `quest`, `chapter`)
- optionally use local embeddings or a cheap retrieval model
- keep the always-include list small and deterministic

### Queryable item / spell / recipe world files

Future content packs should make weapons, armor, consumables, spells, recipes and similar entries first-class world files instead of prose in `dm/` or hard-coded tables.

- Add stable world kinds/prefixes (or one shared catalog kind) for item, spell and recipe entries; define id, name, aliases, tags, type, rarity/level, source and the mechanics each consumer needs.
- Keep retrieval first: `world_index` kind filters, `world_lookup` by name/alias/tag, `world_search`; `world_read` one entry. Never inject the whole catalog into the DM prompt.
- Let inventory/equipment, character spells, crafting, shops/loot and scenario `worldSeed` reference the entry id instead of duplicating numbers.
- Define recipe shape (inputs/outputs, tool/location, time, checks, failure) and spell shape (level, school, classes, components, range, duration, resolution) before implementation.
- The system still owns validation and resolution; a world entry is the queryable content source, not a way to bypass tools or hard rules.
- Add import/export, source/license fields and redistributable sample packs; validate duplicate ids, broken references, unsupported fields and catalog size limits.
- Optional UI: a catalog browser and pickers; previews only, no direct state mutation.

### Long skips and multi-line catch-up

0.27.0 makes wait character-level and adds a main wait heartbeat, so a resting player no longer freezes same-line AI and rotating watch works. A large main-line tick/time skip can still require many heartbeats for active lines behind the frontier, and the 32-step safety cap may stop an exceptionally long catch-up. Decide whether a long main skip should also auto-queue an interval summary for every open side line or run a cheaper catch-up pass until all lines reach the frontier.

### `thread create` / `thread move` bookkeeping

`thread split` moves the characters’ quest branches to the new line and closes an empty source line. `thread create` accepts `character_ids` but currently only removes those characters from other lines; it does not move quest branches, close an empty source, or carry pending actions. `thread move` also leaves an emptied source line open; it is renamed but remains in `thread list` until the DM closes it. Either route `create` through the same move/split bookkeeping and auto-close empty sources on move, or reject `character_ids` on `create` and require `split` for populated lines.

### Self-merging side heartbeat

If a headless side line merges itself into the human line, subsequent tool calls are blocked by the closed-line guard, but the final narration is still pushed to the now-closed side thread and may be invisible. End the heartbeat cleanly and hand the merge narration to the destination line without leaking side-only details.

### Side-line quest/clock visibility review

Quests and clocks are line-scoped by default with `thread_id="global"` as an escape hatch. Revisit whether some world-level clocks should be visible to all lines automatically.

### Closed-line and dormant-line retention

Closed threads keep their summary, quests, clocks and pending records. Open but dormant lines (no present characters, or only DM-controlled characters) are not in `sideThreads`, so they never enter the autonomous cycle and keep their old clocks until a move/merge/close. Add a retention policy or archive view, and decide whether dormant open lines should be auto-closed or synced manually so long campaigns do not accumulate stale ghost lines.

### Line-scoped dice history

The sidebar “骰子记录” entry is hidden because the modal listed public rolls across all lines and could leak side-line activity. Before re-enabling, filter by the human's current line and witnesses, remove the global public-roll count, and decide whether players should see only their own rolls or all rolls in their line. Roll audit data and DM roll cards remain available.

### Cross-line contact follow-ups

The 0.21 contact MVP covers text dispatches, instant/travel/rendezvous timing, privacy/fidelity, and complete quest-line snapshots with recipient confirmation. Still open:

- item/document attachments (physical item in transit, interception, loss)
- delivery receipts and failed-delivery notifications
- rumor/fidelity rewriting, language/readability checks
- courier NPC tracking and route interception
- a known-contact panel; currently links are DM-managed only
- real-model verification that the DM uses `contact` instead of narrating a boundary leak, and that recipients confirm per quest line.

## P3 — Verification and cleanup

### Real provider verification

2026-11-18: first OpenRouter run completed against `openrouter` + `nvidia/nemotron-3.5-lightning:free` (the requested `inclusionai/ling-3.2-flash:free` was rate-limited upstream).

Passed:

- plain connectivity and native tool calls
- main DM turn with real tools
- AI player `round` declaration after raising `maxTokens` to 4000
- DM2 long time skip and world brief
- multi-line earliest-first scheduler / side heartbeat / tick cap / wait / wake / `finishCycle` / `lastCycleId`
- OpenAI-compatible prefix cache hit (`cached_tokens: 2112`)
- context budget display and auto-degrade
- 429 error handling

Still to verify:

- `round open` / `round reference` / `round conflict` with real models
- scenario / character / adaptation experts on OpenRouter
- inventory / quest / clock / memory / plan tool calls chosen by real models
- Anthropic explicit `cache_control` with a real Anthropic-compatible provider

The OpenRouter free-model daily limit (50 requests) was exhausted at the end. Wait for reset or add credits/BYOK before continuing.

### Side heartbeat adherence

The free model sometimes:

- asks the absent player “你有什么选择？”
- forgets `thread summarize`
- leaves side `pending` unresolved

Mitigations already added: stronger heartbeat prompt, “do not ask the player”, and a deterministic summary fallback from the last DM narration. Still needs a stronger model or a post-turn validator for pending and questions.

### Reasoning-model output hygiene

`stripReasoningText` handles `</think>` and `<think>…</think>` leakage. Player `maxTokens` should stay high enough for reasoning models (4000 in the test). Add a provider-level reasoning budget/config option if more reasoning models are supported.

### Live web search / PDF limits

- Live web search is still unverified in this environment (DNS limitations).
- Scanned PDFs and complex CJK-font PDFs remain unsupported.

### Demo cleanup

The demo save still contains mock artifacts (`THIEFTEST`, `THIEFNEXT`, `ROLLTEST`, `SETTEST`, `LONGSKIPTEST`, `SPLITTEST`, `JOINTEST`) in older backups/session logs. Add a “clean demo/test records” maintenance action or rebuild the demo save before publishing.

### Batch tool calls

The prompt now tells the DM to batch independent reads, but there is no test or metric for it. Add a mock flow that emits multiple read calls in one assistant message and verify the tool loop handles them efficiently.

## P3 — Structure follow-ups

### Optional feature-oriented regrouping (plan option B)

0.29.1 split `core.js` into ordered slices along the existing sections (state, thread/scheduler, tools, schemas, prompts). That keeps review risk low, but a change to one feature still spans several slices: implementation, tool handler, schema and prompt, plus its domain test.

- Regroup only when a feature keeps growing; candidates are World FS, books/reading, threads and quests.
- Target layout: one feature slice (or a `web/js/core/<feature>/` sub-bundle read by `tools/bundles.mjs`) holding normalize + tool handler + schema + prompt, with the numeric-prefix ordering rules unchanged.
- Full regrouping up front was rejected: it crosses the existing partitions and makes the reading/world/thread fine rules hard to review in one diff.
- Keep `test/fixtures/core-declarations.json` (missing declarations), `test/action-ownership.test.mjs` (action ownership, one handler case per action) and `tools/check-bundles.mjs` (slice naming/size, duplicate top-level functions) as the guards so a regroup cannot drop or duplicate functions silently. They do not check declaration order; the only order-sensitive guard is `test/schema.test.mjs` for `DM_TOOLS`, plus the fixed action map in `test/helpers/action-names.mjs`.

## P3 — Reading follow-ups

### Library bookshelf and global catalog UI

0.28 supports global book works, inventory copies and runtime library/NPC sources, but has no player-facing bookshelf. Add a location-scoped book list, a browse/borrow flow, and a DM-only catalog view; reuse `book list` and `state.books`.

### Book editor and multi-copy management

Add a UI for creating/editing book works, attaching copies, and managing `locations`. Keep the `book` tool schema compact by moving detailed forms out of the tool description.

### Re-read effects

`repeatable:true` re-reads currently provide no repeated mechanical effects. Add an explicit `reapply_effects` flag for cursed or consumable books, with tests for double-application safety.

### Reading progress log

The owner-only book card shows progress, but there is no standalone reading journal. Consider a private character-sheet section or export for long campaigns; do not expose other characters' records.
