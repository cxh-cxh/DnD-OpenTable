  /* ------------------------------------------------------------------ */
  /* Boot                                                               */
  /* ------------------------------------------------------------------ */

  async function boot() {
    APP.settings = loadSettings();
    applyTheme();
    bindStatic();
    if (APP.settings.legacyMigrationPending) {
      try {
        const old = JSON.parse(localStorage.getItem(LEGACY_SETTINGS_KEY) || 'null');
        APP.legacyApi = old?.api && typeof old.api === 'object' ? old.api : null;
      } catch {
        APP.legacyApi = null;
      }
    }
    // ApiConfig must resolve the mode first: server mode makes the scenario and
    // character libraries file-backed, browser mode keeps IndexedDB. The save
    // store depends on the same mode, so initialize it before the libraries.
    await DnD.ApiConfig.init();
    await Store.init();
    await Promise.all([DnD.Scenario.init(), DnD.Character.init()]);
    DnD.API.setRedactor(DnD.ApiConfig.redact);

    if (APP.legacyApi) {
      try {
        const mapping = await DnD.ApiConfig.importLegacy(APP.legacyApi);
        if (mapping?.dm && !APP.settings.assignments.dm.providerId) {
          APP.settings.assignments.dm.providerId = mapping.dm.providerId;
          if (!APP.settings.assignments.dm.model) APP.settings.assignments.dm.model = mapping.dm.model || '';
        }
        if (mapping?.player && !APP.settings.assignments.player.providerId) {
          APP.settings.assignments.player.providerId = mapping.player.providerId;
          if (!APP.settings.assignments.player.model) APP.settings.assignments.player.model = mapping.player.model || '';
        }
        delete APP.settings.legacyMigrationPending;
        APP.legacyApi = null;
        persistSettings();
        try { localStorage.removeItem(LEGACY_SETTINGS_KEY); } catch { /* ignore */ }
        toast(DnD.ApiConfig.info().mode === 'server'
          ? '旧版 API 设置已迁移到本地配置文件'
          : '旧版 API 设置已迁移到浏览器密钥库');
      } catch (e) {
        APP.settings.legacyMigrationPending = true;
        persistSettings();
        toast(`旧版 API 设置迁移失败：${e?.message || e}。请到 API 配置页手动添加。`, 'bad');
      }
    } else {
      APP.settings.legacyMigrationPending = false;
      persistSettings();
      try { localStorage.removeItem(LEGACY_SETTINGS_KEY); } catch { /* ignore */ }
    }

    await refreshGames();
    const active = Store.getActive();
    if (!APP.content.files || !Object.keys(APP.content.files).length) {
      renderStartScreen();
      toast('警告：这个 HTML 没有嵌入内容。请用 build.mjs 构建。', 'bad');
      return;
    }
    if (active) {
      const ok = await loadGameById(active);
      if (ok) return;
    }
    renderStartScreen();
  }

  if (new URLSearchParams(location.search).has('debug')) {
    window.__DND_DEBUG__ = {
      app: APP,
      save: () => saveGameNow(),
      render: () => renderAll(),
      runCycle: () => runSideLineCycle(),
      runWorldTurn: (opts) => runWorldTurn(opts || {}),
      runDMTurn: (opts) => runDMTurn(opts || {}),
      runTableTalkRequests: (threadId, requests, signal) => runTableTalkRequests(threadId || playerViewThreadId(APP.game), requests, signal),
      startRound: (payload) => startRound(payload),
      showBattleIntro: (round, threadId) => showBattleIntro(round, threadId || playerViewThreadId(APP.game)),
      reasoning: () => APP.game?.meta?.reasoningTrace || []
    };
  }

  boot()
    .then(() => startRoundReconciler())
    .catch((e) => {
      console.error(e);
      document.body.innerHTML = `<div style="padding:40px;font-family:sans-serif;color:#e9dfcd;background:#0d0c0a;min-height:100vh"><h1>启动失败</h1><pre>${esc(e.stack || e.message)}</pre></div>`;
    });
})();
