# `web/js/app` — UI source slices

The browser UI is split into component files so the app does not become one
multi-thousand-line monolith. `build.mjs` reads the slices through
`tools/bundles.mjs`, sorts them by filename, concatenates them, and embeds the
result into the single `__APP_JS__` script tag.

- `00-base.js` opens the outer `(function () {` and declares shared settings,
  storage, utilities and app state.
- The middle files are **inside that same IIFE**. Do not add another
  `(function () {` / `})();` wrapper to them.
- `99-boot.js` closes the IIFE and starts the app.
- Numeric prefixes control the order. Add new slices with a prefix that places
  them where their dependencies are available.
- Slices must end with a newline; `readSlices()` joins them without a
  separator. Slice names must match `^\d{2}-[a-z0-9-]+\.js$`.

Architecture overview and “change X → read Y” live in
[docs/ARCHITECTURE.md](../../../docs/ARCHITECTURE.md).

## Current slices

| File | Responsibility |
|---|---|
| `00-base.js` | IIFE entry, settings, storage, utilities, persistence |
| `10-render.js` | Topbar, sidebar, chat, composer, start screen |
| `11-shop-render.js` | Shop catalog chat card (items, prices, note) |
| `20-actions.js` | Action router (`handleAction`), static bindings, send/kickoff, generic actions |
| `25-expert-workshop.js` | Shared expert workshop helpers: chat rendering, job status, version stack, parsed agent replies |
| `30-turn.js` | DM turn orchestration, deferred round open, AI player agent; hidden hints live in `core/86-turn-hints.js` |
| `31-round.js` | Round manager: AI declarations, auto-review, `round reference`/`conflict` re-poll, timeout fallback |
| `32-world-turn.js` | World DM (DM2) turn |
| `33-party-turn.js` | Party decision turn |
| `34-modals.js` | Generic modal helpers |
| `35-save.js` | Save, backup and export UI |
| `36-battle-round.js` | Battle round routing: one current actor, AI declaration, DM settlement and handoff |
| `40-scenario.js` | Scenario library and scenario expert |
| `41-scenario-workflow.js` | Staged scenario workflow shell, Stage 1, stage run loop and resume |
| `42-scenario-workflow-stages.js` | Stages 2–4 previews, auto-run, stale handling |
| `43-scenario-workflow-review.js` | Stage 5 player/DM summary, full-draft revision, save/export |
| `50-character-library.js` | Character library, join/import actions |
| `52-character-form.js` | Character form parsing and save |
| `54-character-wizard.js` | Character workshop, review and adaptation handoff |
| `55-character-actions.js` | Character action set and handlers (library + form + wizard) |
| `60-adapt.js` | Start new campaign (opening adaptation) / party builder |
| `70-api.js` | API configuration screen |
| `80-settings.js` | Settings modal |
| `82-sheet.js` | Character sheet and inventory modal |
| `83-item-icons.js` | Visual-only inventory icon agent and lazy icon queue |
| `84-levelup.js` | XP bars, level-up cards and the AI upgrade workshop |
| `85-add-character.js` | Add-character flow |
| `86-new-game-import.js` | Save import |
| `88-content.js` | Content browser, logs, notes |
| `89-encyclopedia.js` | Encyclopedia browser: chat card, search/category filters, entry detail |
| `90-encyclopedia-archivist.js` | Automatic archivist: post-turn debounced audit, term-only candidates, trimmed-context writer (5 rounds, read-only world tools) and `usage.archivist` |
| `99-boot.js` | Boot, debug hook, IIFE close |

`40-scenario.js` owns the library and entry point, `41-scenario-workflow.js` the workflow shell and Stage 1, `42-scenario-workflow-stages.js` Stages 2–4, and `43-scenario-workflow-review.js` Stage 5.

## Action handlers

`20-actions.js` routes every `data-action` by exact membership. Each feature
slice owns one `const <FEATURE>_ACTIONS = new Set([...]);` (single-line, ending
semicolon) and one `handle<Feature>Action(action, el, event)`:

| Owner | Slice | Action set | Handler |
|---|---|---|---|
| `generic` | `20-actions.js` | `GENERIC_ACTIONS` | `handleGenericAction` |
| `api` | `70-api.js` | `API_ACTIONS` | `handleApiAction` |
| `scenario` | `40-scenario.js` | `SCENARIO_ACTIONS` | `handleScenarioAction` |
| `character` | `55-character-actions.js` | `CHARACTER_ACTIONS` | `handleCharacterAction` |
| `adapt` | `60-adapt.js` | `ADAPT_ACTIONS` | `handleAdaptAction` |
| `save` | `35-save.js` | `SAVE_ACTIONS` | `handleSaveAction` |
| `sheet` | `82-sheet.js` | `SHEET_ACTIONS` | `handleSheetAction` |
| `settings` | `80-settings.js` | `SETTINGS_ACTIONS` | `handleSettingsAction` |
| `content` | `88-content.js` | `CONTENT_ACTIONS` | `handleContentAction` |
| `party` | `33-party-turn.js` | `PARTY_ACTIONS` | `handlePartyAction` |
| `add-character` | `85-add-character.js` | `ADD_CHARACTER_ACTIONS` | `handleAddCharacterAction` |
| `encyclopedia` | `89-encyclopedia.js` | `ENCYCLOPEDIA_ACTIONS` | `handleEncyclopediaAction` |

`test/action-ownership.test.mjs` and `test/helpers/action-names.mjs` assert that
every action has exactly one owner, with no duplicates or omissions.

## UI rules

- Actions only render or prefill the composer; they must not directly mutate
  game state or auto-send a message. State changes go through the DM tools.
- Do not insert model output into `innerHTML`; use `renderMarkdown` or
  `escapeHtml`.
- Keep hidden turn hints (thread isolation, meta lock, AI knowledge, quest
  offer) out of chat, saves and the player UI.

`node build.mjs` parses the concatenated bundle and fails on syntax errors;
`node tools/check-bundles.mjs` additionally checks slice names, trailing
newlines, line limits and duplicate top-level function names.
