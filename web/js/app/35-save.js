  /* ------------------------------------------------------------------ */
  /* Save modal                                                         */
  /* ------------------------------------------------------------------ */

  function openSaveModal() {
    if (!APP.game) return;
    const game = APP.game;
    const info = Store.info();
    const storageLabel = saveStorageLabel(info);
    const currentPath = game.meta?.savePath || '';
    const recoveryPath = game.meta?.recoveryPath || '';
    const pathLine = currentPath
      ? `当前存档目录：<span class="mono">${esc(saveFileLabel(currentPath))}</span>`
      : game.meta?.recoveryKey
        ? `浏览器恢复条目${recoveryPath ? `（原目录：<span class="mono">${esc(saveFileLabel(recoveryPath))}</span>）` : ''}；保存后会写入本地目录。`
        : '';
    const warningHtml = info.warning ? `<div class="notice bad mt-12 tiny">${esc(info.warning)}</div>` : '';
    const errorHtml = APP.saveError ? `<div class="notice bad mt-12 tiny">上次保存失败：${esc(APP.saveError)}</div>` : '';
    const missingHtml = currentPath && APP.missingSavePath === currentPath
      ? `<div class="notice bad mt-12 tiny">当前存档目录 ${esc(saveFileLabel(currentPath))} 已被外部删除；继续保存会重新创建它。</div>`
      : '';
    const refreshButton = info.fileMode
      ? '<button class="btn btn-ghost" type="button" data-action="save-refresh">⟳ 刷新本地存档</button>'
      : '';
    const reloadScenarioButton = APP.game.scenario && currentPath && info.fileMode && !info.fallback
      ? '<button class="btn" type="button" data-action="reload-scenario-files">重新读取剧本文件</button>'
      : '';
    const backups = game.backups || [];
    const backupHtml = backups.length
      ? backups.map((b) => `<div class="backup-row"><span>${esc(DnD.formatDate(b.createdAt))}</span><span class="muted">${esc(b.label)}</span><span class="spacer"></span><button class="btn btn-xs" type="button" data-action="restore-backup" data-id="${attr(b.id)}">恢复</button><button class="btn btn-xs btn-ghost" type="button" data-action="delete-backup" data-id="${attr(b.id)}">删除</button></div>`).join('')
      : '<div class="empty">还没有备份。建议每场 session 结束创建一个。</div>';

    const currentKey = saveKeyFor(game);
    const otherGames = APP.games.filter((g) => saveKeyFor(g) !== currentKey);
    const switchHtml = otherGames.length
      ? otherGames.map((g) => `<div class="backup-row"><span>${esc(g.title)}</span><span class="muted">S${g.state.session.number} · ${esc(g.state.world.currentLocation)}</span><span class="spacer"></span><button class="btn btn-xs" type="button" data-action="open-game" data-path="${attr(saveKeyFor(g))}" data-id="${attr(g.id)}">切换</button></div>`).join('')
      : '<div class="empty">没有其他战役。</div>';

    openModal({
      title: '存档与导出',
      subtitle: `${game.title} · S${game.state.session.number} — ${game.state.session.title}`,
      size: 'modal-lg',
      body: `
        <div class="section-title">当前状态</div>
        <div class="data-grid">
          <div class="data-card"><b>${esc(game.state.world.currentLocation)}</b><span>${esc(game.state.world.inWorldDate)} · ${esc(game.state.world.timeOfDay)} · ${esc(game.state.world.weather)}</span></div>
          <div class="data-card"><b>${game.state.party.length} 名角色 · ${game.rolls.filter((r) => !r.secret).length} 次公开掷骰</b><span>${game.chat.length} 条桌面消息 · ${backups.length} 份备份</span></div>
        </div>
        <div class="tiny faint mt-6">存档位置：<strong>${esc(storageLabel)}</strong></div>
        ${pathLine ? `<div class="tiny faint mt-6">${pathLine}</div>` : ''}
        ${warningHtml}
        ${errorHtml}
        ${missingHtml}
        <div class="form-actions">
          <button class="btn" type="button" data-action="save-now">立即保存</button>
          <button class="btn" type="button" data-action="backup">创建备份</button>
          ${reloadScenarioButton}
          ${refreshButton}
          <button class="btn btn-ghost" type="button" data-action="open-settings" data-tab="game">游戏设置</button>
        </div>
        <div class="divider"></div>
        <div class="section-title">导出 / 导入</div>
        <div class="form-actions">
          <button class="btn" type="button" data-action="export-save">导出完整存档 (JSON)</button>
          <button class="btn" type="button" data-action="export-cli">导出原版兼容存档</button>
          <button class="btn" type="button" data-action="export-md">导出 Markdown 日志</button>
          <button class="btn" type="button" data-action="export-rolls">导出 rolls.jsonl</button>
          <button class="btn btn-ghost" type="button" data-action="import-save">导入存档</button>
        </div>
        <div class="hint mt-6">原版兼容存档用 <span class="mono">node tools/convert-save.mjs &lt;file.json&gt; --out &lt;dir&gt;</span> 还原成 <span class="mono">campaign.json / characters/ / rolls.jsonl / sessions/</span>。</div>
        ${game.backups?.length ? '' : ''}
        <div class="divider"></div>
        <div class="section-title">备份 <span class="tiny faint">（${backups.length}/12）</span></div>
        <div class="backup-list">${backupHtml}</div>
        <div class="divider"></div>
        <div class="section-title">切换战役</div>
        <div class="backup-list">${switchHtml}</div>
        <div class="form-actions"><button class="btn" type="button" data-action="start-new">＋ 新建战役</button><button class="btn btn-danger" type="button" data-action="delete-current-game">删除当前战役</button></div>
      `,
      footer: `<span class="tiny faint">自动保存已开启；导出文件不包含 API Key。</span><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="show-start">所有战役</button><button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`
    });
  }

  async function reloadScenarioFiles() {
    if (!APP.game) return;
    const info = Store.info();
    const path = APP.game.meta?.savePath || '';
    if (!info.fileMode || info.fallback || !path) {
      toast('只有本地文件存档可以重新读取剧本文件', 'bad');
      return;
    }
    try {
      const loaded = await Store.get(path);
      const files = loaded?.scenario?.files;
      if (!files || !Object.keys(files).length) {
        toast('存档的 scenario/ 里没有剧本文件', 'bad');
        return;
      }
      APP.game.scenario = {
        ...(APP.game.scenario || loaded.scenario || {}),
        files: DnD.deepClone(files)
      };
      renderAll();
      const warnings = Store.info().lastWarnings || [];
      if (warnings.length) {
        toast(`已重新读取剧本文件，但有 ${warnings.length} 条警告；请查看存档提示`, 'bad');
      } else {
        toast('已重新读取剧本文件');
      }
    } catch (e) {
      toast(`重新读取剧本文件失败：${e.message}`, 'bad');
    }
  }

  async function createBackup() {
    if (!APP.game) return;
    const label = `S${APP.game.state.session.number} checkpoint ${DnD.formatClockTime()}`;
    const b = DnD.backupGame(APP.game, label);
    await saveGameNow();
    toast(`已创建备份：${b.label}`);
    openSaveModal();
  }

  async function restoreBackup(id) {
    if (!APP.game) return;
    if (!confirm('恢复这个备份？当前对话和状态会被覆盖（会保留一份“恢复前”的自动备份）。')) return;
    try {
      DnD.backupGame(APP.game, 'before restore');
      DnD.restoreBackup(APP.game, id);
      DnD.pushChat(APP.game, { role: 'system', text: '已从备份恢复。' });
      await saveGameNow();
      renderAll({ forceScroll: true });
      openSaveModal();
      toast('已恢复备份');
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  function deleteBackup(id) {
    if (!APP.game) return;
    if (!confirm('删除这个备份？')) return;
    APP.game.backups = APP.game.backups.filter((b) => b.id !== id);
    saveGameNow();
    openSaveModal();
  }

  function exportSaveFile() {
    if (!APP.game) return;
    const hasSecrets = Object.values(APP.game.worldFs?.files || {})
      .some((file) => file.visibility === 'dm' || file.secret);
    if (hasSecrets && !confirm('完整存档包含 DM 私有世界文件/剧透。不要直接发给玩家。继续导出？')) return;
    const data = DnD.exportSave(APP.game, { secrets: DnD.ApiConfig.secretValues() });
    download(`dnd-open-${safeFilename(APP.game.title)}-${dateStamp()}.json`, JSON.stringify(data, null, 2));
    toast('已导出完整存档');
  }

  function exportCliFile() {
    if (!APP.game) return;
    const data = DnD.exportForCli(APP.game, { secrets: DnD.ApiConfig.secretValues() });
    download(`dnd-cli-${safeFilename(APP.game.title)}-${dateStamp()}.json`, JSON.stringify(data, null, 2));
    toast('已导出原版兼容存档');
  }

  function exportMarkdownFile() {
    if (!APP.game) return;
    download(`dnd-log-${safeFilename(APP.game.title)}-${dateStamp()}.md`, DnD.gameToMarkdown(APP.game, { secrets: DnD.ApiConfig.secretValues() }), 'text/markdown;charset=utf-8');
    toast('已导出 Markdown 日志');
  }

  function exportRollsFile() {
    if (!APP.game) return;
    download(`rolls-${safeFilename(APP.game.title)}-${dateStamp()}.jsonl`, DnD.exportRollsJsonl(APP.game, { secrets: DnD.ApiConfig.secretValues() }), 'application/x-ndjson;charset=utf-8');
  }

  function exportCharacterFile(id) {
    const ch = APP.game?.characters[id];
    if (!ch) return;
    const clean = DnD.scrubSecretValues(
      DnD.scrubSecretFields(structuredClone(ch)),
      DnD.ApiConfig.secretValues()
    );
    download(`${safeFilename(ch.name)}.json`, JSON.stringify(clean, null, 2));
  }

  function exportDiagnostics() {
    if (!APP.game) return;
    const apiInfo = DnD.ApiConfig.info();
    const data = {
      app: 'DnD Open Table',
      version: DnD.VERSION,
      builtAt: APP.content.builtAt,
      settings: APP.settings,
      api: {
        mode: apiInfo.mode,
        configPath: apiInfo.mode === 'server' ? apiInfo.configPath : null,
        providers: DnD.ApiConfig.list().map((p) => ({
          id: p.id,
          name: p.name,
          kind: p.kind,
          baseUrl: p.baseUrl,
          models: p.models,
          hasKey: p.hasKey
        }))
      },
      scenario: APP.game.scenario ? {
        id: APP.game.scenario.id,
        title: APP.game.scenario.title,
        level: APP.game.scenario.level,
        origin: APP.game.scenario.origin?.kind || '',
        files: Object.keys(APP.game.scenario.files || {}).length
      } : null,
      stats: DnD.gameStats(APP.game),
      content: {
        files: Object.keys(contentForGame(APP.game).files || {}).length,
        baseFiles: Object.keys(APP.content.files || {}).length,
        manifest: APP.content.manifest
      },
      userAgent: navigator.userAgent
    };
    const clean = DnD.scrubSecretValues(
      DnD.scrubSecretFields(data),
      DnD.ApiConfig.secretValues()
    );
    download(`dnd-diagnostics-${dateStamp()}.json`, JSON.stringify(clean, null, 2));
  }

  async function deleteGame(key) {
    if (!key) return;
    if (APP.busy) {
      toast('先等当前回合结束，再删除战役', 'bad');
      return;
    }
    const game = APP.games.find((g) => saveKeyFor(g) === key) || (APP.game && saveKeyFor(APP.game) === key ? APP.game : null);
    const info = Store.info();
    if (info.fallback && !String(key).startsWith('idb:')) {
      toast('本地存档服务不可用，暂时不能删除存档目录；请恢复后重试', 'bad');
      return;
    }
    const target = info.fallback
      ? '浏览器恢复记录（不会删除存档目录）'
      : info.fileMode
        ? (String(key).startsWith('idb:') ? '浏览器恢复条目（不会删除存档目录）' : `存档目录 ${saveFileLabel(key)}`)
        : '浏览器存档';
    if (!confirm(`删除战役「${game?.title || key}」？这会移除${target}，无法撤销。建议先导出。`)) return;
    const wasCurrent = !!APP.game && saveKeyFor(APP.game) === key;
    try {
      await Store.remove(key);
    } catch (e) {
      toast(`删除失败：${e.message}`, 'bad');
      return;
    }
    if (wasCurrent) {
      APP.game = null;
      APP.activeId = null;
      Store.setActive('');
    }
    await refreshGames();
    closeAllModals();
    if (wasCurrent) {
      if (APP.games.length) await loadGameByKey(saveKeyFor(APP.games[0]));
      else {
        APP.game = null;
        renderStartScreen();
      }
    } else if (APP.game) {
      renderAll();
    } else {
      renderStartScreen();
    }
    toast('已删除战役');
  }


  const SAVE_ACTIONS = new Set(['open-save', 'open-about', 'start-seed', 'start-new', 'create-game', 'open-game', 'show-start', 'delete-game', 'import-save', 'save-now', 'save-refresh', 'reload-scenario-files', 'backup', 'restore-backup', 'delete-backup', 'export-save', 'export-cli', 'export-md', 'export-rolls', 'delete-current-game', 'export-diagnostics']);

  async function handleSaveAction(action, el, event) {
    switch (action) {
      case 'open-save':
        openSaveModal();
        return;
      case 'open-about':
        openAboutModal();
        return;
      case 'start-seed':
        await startSeedGame();
        return;
      case 'start-new':
        closeAllModals();
        openNewGameModal();
        return;
      case 'create-game':
        await createGameFromForm();
        return;
      case 'open-game':
        await loadGameByKey(el.dataset.path || el.dataset.id);
        return;
      case 'show-start':
        if (APP.busy) return toast('先等当前回合结束', 'bad');
        await saveGameNow();
        APP.game = null;
        APP.activeId = null;
        Store.setActive('');
        closeAllModals();
        renderStartScreen();
        return;
      case 'delete-game':
        await deleteGame(el.dataset.path || el.dataset.id);
        return;
      case 'import-save':
        triggerImport();
        return;
      case 'save-now': {
        const result = await saveGameNow({ reason: 'manual' });
        if (result.storage === 'indexedDB (fallback)') {
          toast('已保存到浏览器；未写入 saves/。本地服务恢复后请刷新本地存档。', 'bad');
        } else {
          toast('已保存');
        }
        return;
      }
      case 'save-refresh':
        try {
          await refreshGames();
          if (APP.game) openSaveModal();
          else renderStartScreen();
          toast('已刷新本地存档');
        } catch (e) {
          toast(`刷新本地存档失败：${e.message}`, 'bad');
        }
        return;
      case 'reload-scenario-files':
        await reloadScenarioFiles();
        return;
      case 'backup':
        await createBackup();
        return;
      case 'restore-backup':
        await restoreBackup(el.dataset.id);
        return;
      case 'delete-backup':
        deleteBackup(el.dataset.id);
        return;
      case 'export-save':
        exportSaveFile();
        return;
      case 'export-cli':
        exportCliFile();
        return;
      case 'export-md':
        exportMarkdownFile();
        return;
      case 'export-rolls':
        exportRollsFile();
        return;
      case 'delete-current-game':
        await deleteGame(saveKeyFor(APP.game));
        return;
      case 'export-diagnostics':
        exportDiagnostics();
        return;
    }
  }
