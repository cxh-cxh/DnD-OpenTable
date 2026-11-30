  /* ------------------------------------------------------------------ */
  /* Import                                                             */
  /* ------------------------------------------------------------------ */

  function triggerImport() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.jsonl,.md,application/json,text/markdown';
    input.multiple = true;
    input.addEventListener('change', async () => {
      const files = Array.from(input.files || []);
      if (files.length) await importFiles(files);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  }

  async function importFiles(files) {
    if (APP.busy) return toast('先等当前回合结束，再导入存档', 'bad');
    const entries = [];
    for (const file of files) {
      try {
        entries.push({ name: file.name, text: await file.text() });
      } catch (e) {
        toast(`读取 ${file.name} 失败：${e.message}`, 'bad');
      }
    }
    if (!entries.length) return;
    // Single file: try the native save formats first.
    if (entries.length === 1) {
      let game = null;
      try {
        const data = JSON.parse(entries[0].text.replace(/^\uFEFF/, ''));
        game = DnD.importSave(data, { secrets: DnD.ApiConfig.secretValues() });
      } catch {
        // Fall through to multi-file/original handling, then report.
        if (entries[0].name.endsWith('.md')) {
          toast('单独导入 Markdown 需要同时选择 campaign.json；正在尝试原版文件夹导入。', 'bad');
        }
      }
      if (game) {
        // A copied save can carry stale path/recovery metadata; an import must
        // never write back over the file it came from.
        clearSavePath(game);
        APP.game = game;
        APP.activeId = game.id;
        try {
          await saveGameNow({ reason: 'import' });
        } catch (e) {
          // The save error is the actionable one; do not fall through to
          // folder import and hide it behind a “campaign.json” message.
          toast(`存档已读取，但保存失败：${e.message}`, 'bad');
          return;
        }
        await refreshGames();
        closeModal();
        renderAll();
        toast(`已导入《${game.title}》`);
        return;
      }
    }

    // Original project folder: campaign.json + characters/*.json + sessions/*.md
    const campaignEntry = entries.find((e) => /(^|\/)campaign\.json$/i.test(e.name) || e.name === 'campaign.json');
    if (!campaignEntry) {
      toast('没有找到 campaign.json。请选择完整存档 JSON，或同时选择 campaign.json 和角色卡。', 'bad');
      return;
    }
    let state;
    try {
      state = JSON.parse(campaignEntry.text.replace(/^\uFEFF/, ''));
    } catch (e) {
      return toast(`campaign.json 无效：${e.message}`, 'bad');
    }
    const characters = [];
    const sessions = [];
    let campaignNotes = '';
    let rolls = [];
    for (const entry of entries) {
      if (entry === campaignEntry) continue;
      if (entry.name.split('/').pop().startsWith('_')) continue;
      if (entry.name.endsWith('.md')) {
        if (/^000[-_]/.test(entry.name)) campaignNotes = entry.text;
        else if (/^#\s*Session/i.test(entry.text)) {
          const first = entry.text.split(/\r?\n/, 1)[0] || '';
          const m = /^#\s*Session\s+(\d+)\s*[—–-]\s*(.+)$/i.exec(first);
          const num = m ? Number(m[1]) : sessions.length + 1;
          sessions.push({ number: num, title: m ? m[2] : entry.name, file: entry.name, content: entry.text });
        }
        continue;
      }
      if (entry.name.endsWith('.json')) {
        try {
          const data = JSON.parse(entry.text.replace(/^\uFEFF/, ''));
          if (Array.isArray(data)) {
            for (const ch of data) if (ch && ch.abilities && ch.name) characters.push(ch);
          } else if (data.abilities && data.name) {
            characters.push(data);
          }
        } catch {
          /* skip */
        }
      }
      if (entry.name.endsWith('.jsonl')) {
        rolls = entry.text.split(/\r?\n/).filter(Boolean).map((l) => {
          try { return JSON.parse(l); } catch { return null; }
        }).filter(Boolean);
      }
    }
    try {
      const game = DnD.createGame({
        state,
        characters,
        rolls,
        sessions,
        campaignNotes,
        meta: { source: 'import-original' }
      });
      game.title = state.campaign?.name || state.campaign?.campaign?.name || game.title;
      clearSavePath(game);
      APP.game = game;
      APP.activeId = game.id;
      await saveGameNow({ reason: 'import' });
      await refreshGames();
      closeModal();
      renderAll();
      toast(`已导入原版存档：${characters.length} 张角色卡${sessions.length ? `，${sessions.length} 个 session` : ''}`);
    } catch (e) {
      toast(`导入失败：${e.message}`, 'bad');
    }
  }

