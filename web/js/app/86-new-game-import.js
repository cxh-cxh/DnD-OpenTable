  /* ------------------------------------------------------------------ */
  /* New game                                                           */
  /* ------------------------------------------------------------------ */

  function openNewGameModal() {
    const seed = APP.content.seed;
    const library = DnD.Character.list();
    const sourceOptions = [
      '<option value="quick">快速新建一个角色（使用下面填写的内容）</option>',
      ...library.map((c) => `<option value="library:${attr(c.id)}">从角色库：${esc(c.name)} · ${esc(c.race)} ${esc(c.class)} ${c.level}</option>`),
      '<option value="none">稍后添加（创建一个不含角色的战役）</option>'
    ].join('');
    openModal({
      title: '新建战役',
      subtitle: '角色创建后可以继续编辑。AI 队友和 DM 同伴可以随时添加。',
      size: 'modal-lg',
      body: `
        <form id="newGameForm">
          <div class="section-title">战役</div>
          <div class="form-grid">
            <div class="field"><label>战役名</label><input class="input" name="campaignName" value="${seed ? 'A New Adventure' : 'A New Adventure'}" required></div>
            <div class="field"><label>基调 / 前提</label><input class="input" name="tone" value="Heroic fantasy, real stakes, no fudged dice."></div>
            <div class="field"><label>起始地点</label><input class="input" name="location" value="The Crossroads"></div>
            <div class="field"><label>区域</label><input class="input" name="region" value=""></div>
            <div class="field"><label>世界日期</label><input class="input" name="date" value="1st of Spring, 1147"></div>
            <div class="field"><label>时段 / 天气</label><div class="form-grid" style="grid-template-columns:1fr 1fr;gap:6px"><input class="input" name="time" value="morning"><input class="input" name="weather" value="clear"></div></div>
            ${seed ? `<label class="checkbox span-2"><input type="checkbox" id="useExample"> 使用示例冒险《${esc(seed.campaign?.campaign?.name || '示例')}》的开场设定（世界、地点、基调；不复制旧队伍和进度）</label>` : ''}
          </div>
          <div class="divider"></div>
          <div class="section-title">你的角色</div>
          <div class="form-grid">
            <div class="field span-2"><label>角色来源</label><select class="select" name="characterSource">${sourceOptions}</select><div class="hint">角色库中的卡是独立的；加入战役会复制一份。也可以先创建空战役，稍后从角色库添加。</div></div>
            <div class="field"><label>名字（快速新建时使用）</label><input class="input" name="charName" value="Torvald"></div>
            <div class="field"><label>种族</label><input class="input" name="race" value="Human" list="raceList2"><datalist id="raceList2"><option>Human</option><option>Elf</option><option>Dwarf</option><option>Halfling</option><option>Half-Elf</option><option>Half-Orc</option><option>Tiefling</option><option>Dragonborn</option><option>Gnome</option></datalist></div>
            <div class="field"><label>职业</label><input class="input" name="class" value="Fighter" list="classList2"><datalist id="classList2">${Object.keys(DnD.CLASS_HIT_DICE).map((c) => `<option>${c[0].toUpperCase() + c.slice(1)}</option>`).join('')}</datalist></div>
            <div class="field"><label>等级 / AC</label><div class="form-grid" style="grid-template-columns:1fr 1fr;gap:6px"><input class="input" type="number" name="level" value="1" min="1" max="20"><input class="input" type="number" name="ac" value="16" min="1" max="30"></div></div>
            <div class="field span-2"><label>属性（标准数组 15,14,13,12,10,8；可以改）</label><div class="form-grid" style="grid-template-columns:repeat(6,1fr);gap:6px">${DnD.ABILITY_KEYS.map((k, i) => `<input class="input" type="number" name="ab_${k}" value="${[15, 14, 13, 12, 10, 8][i]}" min="1" max="30" aria-label="${k}">`).join('')}</div></div>
            <div class="hint span-2">快速新建会生成基础升级路线（HP/熟练）；特性、法术和子职请创建后让角色专家补全。</div>
          </div>
        </form>`,
      footer: `<button class="btn btn-primary" type="button" data-action="create-game">开始战役</button><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">取消</button>`,
      onMount: (modal) => {
        modal.querySelector('#newGameForm').addEventListener('submit', (e) => {
          e.preventDefault();
          createGameFromForm();
        });
        const useExample = modal.querySelector('#useExample');
        if (useExample && seed) {
          useExample.addEventListener('change', () => {
            const form = modal.querySelector('#newGameForm');
            if (!form) return;
            if (useExample.checked) {
              form.elements.campaignName.value = seed.campaign?.campaign?.name || 'The Reptile God of Orlane';
              form.elements.tone.value = seed.campaign?.campaign?.tone || '';
              form.elements.location.value = 'Orlane — South Gate';
              form.elements.region.value = seed.campaign?.world?.region || 'The Gloomfen';
              form.elements.date.value = '3rd of Frost, 1147';
              form.elements.time.value = 'dusk';
              form.elements.weather.value = 'cold mist';
            }
          });
        }
      }
    });
  }

  async function createGameFromForm() {
    if (APP.busy) return toast('先等当前回合结束，再新建战役', 'bad');
    const form = $('#newGameForm');
    if (!form) return;
    const fd = new FormData(form);
    const name = String(fd.get('campaignName') || 'A New Adventure').trim();
    let state = DnD.createCampaign({
      name,
      tone: String(fd.get('tone') || ''),
      premise: '',
      currentLocation: String(fd.get('location') || 'The Crossroads'),
      region: String(fd.get('region') || ''),
      inWorldDate: String(fd.get('date') || '1st of Spring, 1147'),
      timeOfDay: String(fd.get('time') || 'morning'),
      weather: String(fd.get('weather') || 'clear')
    });
    const source = String(fd.get('characterSource') || 'quick');
    let ch = null;
    let libraryCard = null;
    if (source === 'quick') {
      const charName = String(fd.get('charName') || '').trim() || 'Adventurer';
      const abilities = {};
      for (const k of DnD.ABILITY_KEYS) abilities[k] = DnD.intOr(fd.get(`ab_${k}`), 10);
      ch = DnD.newCharacter('pc', {
        name: charName,
        race: fd.get('race'),
        class: fd.get('class'),
        level: fd.get('level'),
        abilities,
        ac: fd.get('ac'),
        progression: DnD.basicProgression(20),
        player: 'You'
      });
      const problem = DnD.Adapt.progressionProblem(ch);
      if (problem) return toast(problem, 'bad');
      state.party = ['pc'];
    } else if (source.startsWith('library:')) {
      libraryCard = await DnD.Character.get(source.slice('library:'.length));
      if (!libraryCard) return toast('找不到选中的角色卡', 'bad');
      const problem = DnD.Adapt.progressionProblem(libraryCard);
      if (problem) return toast(problem, 'bad');
    }
    const game = DnD.createGame({
      state,
      characters: ch ? [ch] : [],
      players: ch ? { pc: { controller: 'human', enabled: false, api: null } } : {},
      sessions: [{
        number: 1,
        title: state.session.title,
        file: '',
        content: `# Session 1 — ${state.session.title}\n\n**Campaign**: ${name}\n\n`
      }],
      meta: { source: 'new' }
    });
    if (ch) {
      try {
        await DnD.Character.save(DnD.Character.fromCharacter(ch, {
          mode: 'free',
          originKind: 'campaign',
          notes: '从新建战役表单创建；已保存为独立角色卡。'
        }), { asNew: true });
      } catch {
        /* the campaign copy still works if the library write fails */
      }
    } else if (libraryCard) {
      DnD.Character.attachToGame(game, libraryCard, { controller: 'human' });
      DnD.ensureThreads(game);
    }
    APP.game = game;
    APP.activeId = game.id;
    await saveGameNow();
    await refreshGames();
    closeModal();
    renderAll();
    toast(ch || libraryCard ? '战役已创建。配置 API 后让 DM 开场。' : '战役已创建；下一步从角色库添加角色。');
    if (!dmReady()) setTimeout(() => openApiScreen(), 300);
  }

  async function startSeedGame() {
    if (APP.busy) return toast('先等当前回合结束，再载入新战役', 'bad');
    const seed = APP.content.seed;
    if (!seed) return toast('这个构建没有示例战役', 'bad');
    if (APP.games.length && !confirm('创建一个示例战役的新副本？已有存档不会被覆盖。')) return;
    const game = DnD.createGameFromSeed(seed);
    game.id = `${DnD.slugify(game.title)}-${Date.now().toString(36)}`;
    game.title = seed.campaign?.campaign?.name || game.title;
    try {
      const scenarioPackage = await DnD.Scenario.get('reptile-god-of-orlane');
      if (scenarioPackage) {
        game.scenario = scenarioPackage;
        game.meta.scenarioId = scenarioPackage.id;
        game.meta.scenarioTitle = scenarioPackage.title;
        game.meta.scenarioOrigin = scenarioPackage.origin.kind;
      }
    } catch {
      /* the seed still works without a scenario package */
    }
    APP.game = game;
    APP.activeId = game.id;
    await saveGameNow();
    await refreshGames();
    renderAll();
    toast(`已载入《${game.title}》S${game.state.session.number}`);
  }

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

