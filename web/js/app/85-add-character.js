  /* ------------------------------------------------------------------ */
  /* Add character                                                      */
  /* ------------------------------------------------------------------ */

  function openAddCharacterModal() {
    if (!APP.game) return;
    if (rosterLocked()) return toast('角色与控制器在开局时确定，不能在局内添加新角色', 'bad');
    const count = DnD.Character.list().length;
    openModal({
      title: '添加角色',
      subtitle: '角色卡独立保存；加入战役的是副本，可在任何剧本中使用。',
      size: 'modal-lg',
      body: `
        <div class="notice">当前战役：<b>${esc(APP.game.title)}</b>${APP.game.scenario ? ` · 剧本《${esc(APP.game.scenario.title)}》` : ' · 未加载剧本'} · 角色库 ${count} 张</div>
        <div class="character-choices mt-12">
          <button class="character-choice" type="button" data-action="character-add-library">
            <b>🗂 从角色库选择</b>
            <span>${count ? '选择一张已有角色卡，决定人类 / AI / DM 控制。' : '角色库还是空的；可以先用下面的方式创建。'}</span>
          </button>
          <button class="character-choice" type="button" data-action="character-add-expert">
            <b>✦ 角色专家创建</b>
            <span>${APP.game.scenario ? `从《${esc(APP.game.scenario.title)}》的玩家可见背景出发，互动创建。` : '自由模式互动创建；每轮给出选项，也可随机决定。'}</span>
          </button>
          <button class="character-choice" type="button" data-action="character-add-manual">
            <b>📝 手填角色卡</b>
            <span>直接填写，保存前可让角色专家校验并自动修正。</span>
          </button>
          <button class="character-choice" type="button" data-action="import-character">
            <b>📥 导入 JSON</b>
            <span>导入单张卡、角色数组或包含角色的战役存档。</span>
          </button>
        </div>
      `,
      footer: `<button class="btn btn-ghost" type="button" data-action="modal-close">取消</button>`
    });
  }

  function triggerCharacterImport() {
    if (!APP.game) return;
    if (rosterLocked()) return toast('角色与控制器在开局时确定，不能在局内导入新角色', 'bad');
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.multiple = true;
    input.addEventListener('change', async () => {
      const files = Array.from(input.files || []);
      let added = 0;
      let rejected = 0;
      for (const file of files) {
        try {
          const items = DnD.Character.importJson(await file.text());
          for (const card of items) {
            const problem = DnD.Adapt.progressionProblem(card);
            if (problem) {
              rejected += 1;
              toast(problem, 'bad');
              continue;
            }
            const controller = DnD.activeHumans(APP.game).length ? 'ai' : 'human';
            DnD.Character.attachToGame(APP.game, card, { controller });
            try {
              await DnD.Character.save(card, { asNew: true });
            } catch {
              /* the campaign copy is still usable if the library write fails */
            }
            added++;
          }
        } catch (e) {
          toast(`${file.name}: ${e.message}`, 'bad');
        }
      }
      if (added) {
        DnD.ensureThreads(APP.game);
        ensureActiveCharacter();
        await saveGameNow();
        renderAll();
        toast(`已导入 ${added} 张角色卡，并存入角色库`);
      } else if (!rejected) {
        toast('没有找到可导入的角色 JSON', 'bad');
      }
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  }

  async function createCharacterFromForm() {
    if (rosterLocked()) return toast('角色与控制器在开局时确定，不能在局内创建新角色', 'bad');
    const form = $('#newCharForm');
    if (!form || !APP.game) return;
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    if (!name) return toast('名字不能为空', 'bad');
    const abilities = {};
    for (const k of DnD.ABILITY_KEYS) abilities[k] = DnD.intOr(fd.get(`ab_${k}`), 10);
    let id = DnD.slugify(name);
    if (!id || id === 'untitled') id = `char-${Date.now().toString(36)}`;
    if (APP.game.characters[id]) id = `${id}-${Date.now().toString(36).slice(-4)}`;
    const controller = ['human', 'ai', 'dm'].includes(fd.get('controller')) ? fd.get('controller') : 'dm';
    if (controller === 'human' && DnD.activeHumans(APP.game).length) {
      return toast('当前战役已经有玩家角色；新角色只能设为 AI 或 DM 同伴', 'bad');
    }
    const ch = DnD.newCharacter(id, {
      name,
      race: fd.get('race'),
      class: fd.get('class'),
      level: fd.get('level'),
      abilities,
      ac: fd.get('ac'),
      // A hand-filled level-1 character still needs a route. The expert can
      // replace this basic HP/proficiency-only route later.
      progression: DnD.basicProgression(20),
      player: controller === 'ai' ? 'subagent' : controller === 'human' ? 'You' : ''
    });
    const problem = DnD.Adapt.progressionProblem(ch);
    if (problem) return toast(problem, 'bad');
    APP.game.characters[id] = ch;
    if (!APP.game.state.party.includes(id)) APP.game.state.party.push(id);
    APP.game.players[id] = { controller, enabled: controller === 'ai', api: null };
    if (controller === 'human' && !APP.game.activeCharacterId) APP.game.activeCharacterId = id;
    await saveGameNow();
    closeModal();
    renderAll();
    toast(`已添加 ${ch.name}`);
    openSheet(id);
  }


  const ADD_CHARACTER_ACTIONS = new Set(['add-character', 'create-new-character', 'import-character']);

  async function handleAddCharacterAction(action, el, event) {
    switch (action) {
      case 'add-character':
        if (APP.game && DnD.campaignHasStarted(APP.game)) {
          return toast('角色与控制器在开局时确定，不能在局内添加新角色', 'bad');
        }
        closeModal();
        openAddCharacterModal();
        return;
      case 'create-new-character':
        await createCharacterFromForm();
        return;
      case 'import-character':
        closeModal();
        triggerCharacterImport();
        return;
    }
  }
