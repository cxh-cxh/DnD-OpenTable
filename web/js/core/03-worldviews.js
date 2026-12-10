// Slice: built-in world pack registry and public interface. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const WORLDS = Array.isArray(BUILTIN_WORLDS) ? BUILTIN_WORLDS.slice() : [];
  const WORLD_BY_ID = new Map(WORLDS.map((pack) => [pack.id, pack]));
  const DEFAULT_WORLD_ID = DEFAULT_WORLD.id;

  function normalizeWorldviewId(value) {
    const id = String(value == null ? '' : value).trim().toLowerCase().slice(0, 120);
    return id || DEFAULT_WORLD_ID;
  }

  function worldviewList() {
    return WORLDS.slice();
  }

  function worldviewById(value) {
    return WORLD_BY_ID.get(normalizeWorldviewId(value)) || null;
  }

  function defaultWorldview() {
    return WORLD_BY_ID.get(DEFAULT_WORLD_ID) || WORLDS[0];
  }

  // Resolve the world for a game. Legacy saves and games without a selection
  // use the built-in default (`duanji`); unknown ids also fall back so old
  // saves keep loading.
  function worldviewFor(game) {
    const id = game?.worldviewId || game?.state?.campaign?.worldviewId;
    return worldviewById(id) || defaultWorldview();
  }

  function worldviewPrompt(value) {
    const pack = worldviewById(value) || defaultWorldview();
    return pack?.worldview || '';
  }

  function worldviewBrief(value) {
    const pack = worldviewById(value) || defaultWorldview();
    return `世界观：${pack.name}（${pack.id} v${pack.version || 1}）${pack.license ? ` · ${pack.license}` : ''}`;
  }

  DnD.Worldview = {
    list: worldviewList,
    get: worldviewById,
    default: defaultWorldview,
    forGame: worldviewFor,
    normalizeId: normalizeWorldviewId,
    prompt: worldviewPrompt,
    brief: worldviewBrief
  };
