  /* ------------------------------------------------------------------ */
  /* Character action handlers (library + form + wizard)               */
  /* ------------------------------------------------------------------ */

  const CHARACTER_ACTIONS = new Set(['open-character', 'character-back', 'character-select', 'character-free', 'character-story', 'character-story-pick', 'character-manual', 'character-import', 'character-export-all', 'character-export', 'character-duplicate', 'character-delete', 'character-use', 'character-join-current', 'character-join-game', 'character-join-new', 'character-add-library', 'character-add-expert', 'character-add-manual', 'character-pick', 'character-edit', 'character-save-form', 'character-review-form', 'character-review', 'character-apply-review', 'character-cancel-review', 'character-refine', 'character-start', 'character-start-random', 'character-option', 'character-random', 'character-finalize', 'character-send', 'character-suggest', 'character-undo', 'character-cancel-job', 'character-save-draft', 'character-resume-draft', 'character-discard-draft', 'character-open-api', 'character-refresh', 'sheet-to-library']);

  async function handleCharacterAction(action, el, event) {
    switch (action) {
      case 'open-character':
        await openCharacterScreen(el.dataset.id || '');
        return;
      case 'character-back':
        closeCharacterScreen();
        return;
      case 'character-select':
        await selectCharacter(el.dataset.id || '');
        return;
      case 'character-free':
        openCharacterMode('free', { after: el.dataset.after || '' });
        return;
      case 'character-story':
        openCharacterMode('scenario', { after: el.dataset.after || '' });
        return;
      case 'character-story-pick':
        await pickCharacterStoryScenario(el.dataset.id || '');
        return;
      case 'character-manual':
        openCharacterForm(null, { after: el.dataset.after || '' });
        return;
      case 'character-import':
        triggerCharacterLibraryImport();
        return;
      case 'character-refresh': {
        const info = await DnD.Character.reload();
        await reloadCharacterLibrary();
        if (info.readOnly) toast(`刷新失败：${info.warning}`, 'bad');
        else toast('已刷新文件库');
        return;
      }
      case 'character-export-all':
        await exportCharacterLibrary();
        return;
      case 'character-export':
        await exportCharacterFileToLibrary(el.dataset.id || APP.characterSelectedId);
        return;
      case 'character-duplicate':
        await duplicateCharacterLibrary(el.dataset.id || APP.characterSelectedId);
        return;
      case 'character-delete':
        await deleteCharacterLibrary(el.dataset.id || APP.characterSelectedId);
        return;
      case 'character-use':
        openCharacterJoinModal(el.dataset.id || APP.characterSelectedId);
        return;
      case 'character-join-current':
        await joinCharacterToCurrentCampaign(el.dataset.id || APP.characterSelectedId);
        return;
      case 'character-join-game':
        await joinCharacterToOtherGame(el.dataset.id || APP.characterSelectedId, el.dataset.gameId || '');
        return;
      case 'character-join-new':
        await joinCharacterToNewGame(el.dataset.id || APP.characterSelectedId);
        return;
      case 'character-add-library':
        if (rosterLocked()) return toast('角色与控制器在开局时确定，不能在局内加入新角色', 'bad');
        openCharacterPicker();
        return;
      case 'character-add-expert':
        if (rosterLocked()) return toast('角色与控制器在开局时确定，不能在局内创建新角色', 'bad');
        if (APP.game?.scenario) openCharacterMode('scenario', { scenario: APP.game.scenario, after: 'campaign' });
        else openCharacterMode('free', { after: 'campaign' });
        return;
      case 'character-add-manual':
        if (rosterLocked()) return toast('角色与控制器在开局时确定，不能在局内创建新角色', 'bad');
        openCharacterForm(null, { after: 'campaign' });
        return;
      case 'character-pick':
        await addCharacterFromLibrary(el.dataset.id || '');
        return;
      case 'character-edit':
        {
          const card = await DnD.Character.get(el.dataset.id || APP.characterSelectedId);
          if (card) openCharacterForm(card);
        }
        return;
      case 'character-save-form':
        await saveCharacterForm();
        return;
      case 'character-review-form':
        await reviewCharacterForm();
        return;
      case 'character-review':
        {
          const card = await DnD.Character.get(el.dataset.id || APP.characterSelectedId);
          if (card) await runCharacterReview(card, { source: 'library' });
        }
        return;
      case 'character-apply-review':
        await applyCharacterReview();
        return;
      case 'character-cancel-review':
        if (APP.characterReview?.controller) APP.characterReview.controller.abort();
        APP.characterReview = null;
        closeAllModals();
        refreshScenarioAfterModalClose();
        return;
      case 'character-refine':
        await openCharacterRefine(el.dataset.id || APP.characterSelectedId);
        return;
      case 'character-start':
        await startCharacterCreation({ randomAll: false });
        return;
      case 'character-start-random':
        await startCharacterCreation({ randomAll: true });
        return;
      case 'character-option':
        {
          const option = APP.characterSession?.options?.[DnD.intOr(el.dataset.index, -1)];
          if (option) await runCharacterInterview({ answer: option.value || option.label });
        }
        return;
      case 'character-random':
        await runCharacterInterview({ random: true });
        return;
      case 'character-finalize':
        await runCharacterFinalize();
        return;
      case 'character-send':
        await runCharacterChatFromInput();
        return;
      case 'character-suggest':
        {
          const input = $('#characterChatInput');
          if (input) {
            input.value = el.dataset.text || '';
            input.focus();
            input.setSelectionRange(input.value.length, input.value.length);
          }
        }
        return;
      case 'character-undo':
        undoCharacterRevision();
        return;
      case 'character-cancel-job':
        cancelCharacterJob();
        return;
      case 'character-save-draft':
        await saveCharacterDraft();
        return;
      case 'character-resume-draft':
        if (APP.characterDraft || APP.characterSession) openCharacterWorkshop();
        return;
      case 'character-discard-draft':
        discardCharacterDraft();
        return;
      case 'character-open-api':
        openApiScreen();
        return;
      case 'sheet-to-library':
        await saveCampaignCharacterToLibrary(el.dataset.id || '');
        return;
    }
  }
