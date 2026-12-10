  /* ------------------------------------------------------------------ */
  /* Scenario authoring workflow — stage 5 summary and revision         */
  /* ------------------------------------------------------------------ */

  // Stage 5 has no authored data of its own. It renders the deterministic
  // player/DM summary, gates final save/export, and lets the full-authority
  // chat edit any earlier stage through the shared runWorkflowTurn path.

  // Review versions are whole-draft snapshots, so "unchanged" means none of the
  // four authored stages changed data or status. Audit entries and timestamps do
  // not count: a failed review run often only annotates validation.
  function workflowDraftContentSignature(draft) {
    const stages = draft?.stages || {};
    return JSON.stringify(['outline', 'world', 'details', 'stats'].map((stage) => [
      stages[stage]?.data || null,
      stages[stage]?.status || ''
    ]));
  }

  function dropWorkflowReviewVersionIfUnchanged(draft) {
    const versions = workflowVersions(draft, 'review');
    const last = versions[versions.length - 1];
    if (!last) return;
    if (workflowDraftContentSignature(last) !== workflowDraftContentSignature(draft)) return;
    versions.pop();
  }

  async function undoScenarioWorkflowReview(draft) {
    const versions = workflowVersions(draft, 'review');
    const previous = versions.pop();
    if (!previous) {
      toast('没有可撤销的整稿快照');
      return;
    }
    const restored = DnD.ScenarioWorkflow.normalizeDraft(previous);
    restored.id = draft.id;
    restored.currentStage = 'review';
    // Preserve the remaining flat history so multi-step undo keeps working
    // without nesting whole-draft snapshots inside each other.
    restored.versions.review = DnD.deepClone(versions);
    restored.updatedAt = DnD.nowIso();
    workflowChat(restored, 'review').push({
      role: 'assistant',
      text: '已撤销整稿的上一次修订。',
      at: DnD.nowIso()
    });
    trimWorkflowChat(restored, 'review');
    APP.scenarioWorkflow = restored;
    APP.scenarioWorkflowStage = 'review';
    APP.scenarioWorkflowNotice = { kind: '', text: '已撤销整稿的上一次修订。' };
    await saveScenarioWorkflowDraft(false);
    renderScenarioWorkflow();
    toast('已撤销整稿的上一次修订');
  }

  function scenarioWorkflowFinalGate(draft) {
    const validation = DnD.ScenarioWorkflow.validateDraft(draft);
    const playerSummary = DnD.ScenarioWorkflow.buildSummary(draft, 'player');
    const problems = [
      ...(Array.isArray(validation.problems) ? validation.problems : []),
      ...(Array.isArray(playerSummary.secretProblems) ? playerSummary.secretProblems : [])
    ];
    return {
      validation,
      playerSummary,
      problems: [...new Set(problems)]
    };
  }

  function scenarioWorkflowCanFinalize(draft) {
    if (!draft) return false;
    try {
      return scenarioWorkflowFinalGate(draft).problems.length === 0;
    } catch {
      return false;
    }
  }

  function scenarioWorkflowSummaryToggleHtml(summaryMode, disabled) {
    const player = summaryMode !== 'dm';
    return `
      <div class="scenario-workflow-summary-toggle" role="group" aria-label="摘要视图">
        <button class="btn btn-sm ${player ? 'active' : ''}" type="button" data-action="scenario-workflow-summary-player" aria-pressed="${player ? 'true' : 'false'}" ${disabled ? 'disabled' : ''}>玩家摘要</button>
        <button class="btn btn-sm ${player ? '' : 'active'}" type="button" data-action="scenario-workflow-summary-dm" aria-pressed="${player ? 'false' : 'true'}" ${disabled ? 'disabled' : ''}>显示 DM 秘密</button>
      </div>`;
  }

  function scenarioWorkflowSecretBannerHtml(secretProblems) {
    if (!Array.isArray(secretProblems) || !secretProblems.length) return '';
    return `
      <div class="notice bad scenario-workflow-secret-banner" role="alert">
        <b>玩家摘要安全检查未通过</b>
        <div>玩家可见内容可能暴露 DM 秘密；修复这些问题前不能保存、导出或复制。</div>
        <ul>${secretProblems.map((problem) => `<li>${esc(problem)}</li>`).join('')}</ul>
      </div>`;
  }

  function renderReviewStage(draft) {
    const validation = DnD.ScenarioWorkflow.validateDraft(draft);
    const playerSummary = DnD.ScenarioWorkflow.buildSummary(draft, 'player');
    const summaryMode = APP.scenarioWorkflowSummaryMode === 'dm' ? 'dm' : 'player';
    const summary = summaryMode === 'dm'
      ? DnD.ScenarioWorkflow.buildSummary(draft, 'dm')
      : playerSummary;
    const problems = Array.isArray(validation.problems) ? validation.problems : [];
    const secretProblems = Array.isArray(playerSummary.secretProblems) ? playerSummary.secretProblems : [];
    const entry = workflowStageEntry(draft, 'review');
    const running = !!(APP.scenarioWorkflowJob && APP.scenarioWorkflowJob.running);
    const canFinalize = validation.ok && secretProblems.length === 0 && !running;
    // Hard validation problems block save/export only; player-summary secret
    // problems also block copying, because copy always copies the player view.
    const blockedHint = problems.length || secretProblems.length
      ? `<div class="tiny faint scenario-workflow-review-blocked">${
          problems.length ? '解决上方硬性问题后才能保存或导出' : ''
        }${problems.length && secretProblems.length ? '；' : ''}${
          secretProblems.length ? '修复玩家摘要的暴露问题后才能保存、导出或复制' : ''
        }；右侧对话可以继续修改任意阶段。</div>`
      : '';
    return `
      <div class="scenario-preview-head">
        <div>
          <div class="badge-row">
            <span class="badge">阶段 5 · ${esc(workflowStageLabel('review'))}</span>
            ${workflowBadgeHtml(entry.status)}
          </div>
          <h2 class="scenario-title">${esc(workflowDraftTitle(draft))}</h2>
          <div class="scenario-subtitle">核对全稿与玩家摘要，然后保存到剧本库或导出 JSON。右侧对话拥有全部阶段的修改权限。</div>
        </div>
        <div class="scenario-actions">
          <button class="btn btn-sm btn-ghost" type="button" data-action="scenario-workflow-back" ${running ? 'disabled' : ''}>← 返回阶段修改</button>
          <button class="btn btn-primary" type="button" data-action="scenario-workflow-save" ${canFinalize ? '' : 'disabled'}>保存到剧本库</button>
          <button class="btn" type="button" data-action="scenario-workflow-export" ${canFinalize ? '' : 'disabled'}>导出 JSON</button>
        </div>
      </div>
      ${workflowValidationOnlyHtml(validation)}
      ${blockedHint}
      ${scenarioWorkflowSecretBannerHtml(secretProblems)}
      <section class="scenario-workflow-section scenario-workflow-summary">
        <div class="scenario-workflow-summary-head">
          <div>
            <h3>${summaryMode === 'dm' ? 'DM 摘要' : '玩家摘要'}</h3>
            <div class="tiny faint">${summaryMode === 'dm'
              ? '完整剧透，仅供 DM 核对。'
              : '玩家可见内容；复制按钮始终复制这一版。'}</div>
          </div>
          <div class="scenario-workflow-summary-actions">
            ${summaryMode === 'dm' ? '<span class="badge badge-danger scenario-workflow-spoiler">含剧透</span>' : ''}
            ${scenarioWorkflowSummaryToggleHtml(summaryMode, running)}
            <button class="btn btn-sm" type="button" data-action="scenario-workflow-copy-summary" ${running || secretProblems.length > 0 ? 'disabled' : ''}>复制玩家摘要</button>
          </div>
        </div>
        ${summaryMode === 'dm'
          ? '<div class="scenario-workflow-spoiler-warning">DM 摘要包含剧透和秘密。复制按钮仍然只复制玩家摘要，不会泄露 DM 内容。</div>'
          : ''}
        <div class="scenario-workflow-summary-body">${DnD.renderMarkdown(summary.markdown || '')}</div>
      </section>`;
  }

  function setScenarioWorkflowSummaryMode(mode) {
    const next = mode === 'dm' ? 'dm' : 'player';
    if (next === 'dm' && APP.scenarioWorkflowSummaryMode !== 'dm') {
      if (!confirm('DM 摘要包含剧透和秘密，确定显示？')) return;
    }
    APP.scenarioWorkflowSummaryMode = next;
    if (APP.scenarioWorkflow) APP.scenarioWorkflow.summaryMode = next;
    renderScenarioWorkflow({ preserveInput: true });
  }

  async function copyScenarioWorkflowSummary() {
    const draft = APP.scenarioWorkflow;
    if (!draft) return toast('没有正在编辑的剧本草稿', 'bad');
    let summary = null;
    try {
      summary = DnD.ScenarioWorkflow.buildSummary(draft, 'player');
    } catch (e) {
      return toast(`生成玩家摘要失败：${e.message}`, 'bad');
    }
    const secretProblems = Array.isArray(summary.secretProblems) ? summary.secretProblems : [];
    if (secretProblems.length) {
      return toast(`玩家摘要安全检查未通过，不能复制：${secretProblems[0]}`, 'bad');
    }
    const markdown = summary.markdown || '';
    // Copy is always the player view, even while the DM view is on screen.
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('当前浏览器不支持剪贴板写入');
      }
      await navigator.clipboard.writeText(markdown);
      toast('玩家摘要已复制');
    } catch (e) {
      toast(`复制失败：${e.message}`, 'bad');
    }
  }

  async function saveScenarioWorkflowFinal() {
    const draft = APP.scenarioWorkflow;
    if (!draft) return toast('没有正在编辑的剧本草稿', 'bad');
    if (APP.scenarioWorkflowJob?.running) {
      return toast('当前阶段正在写入，先停止或等它结束', 'bad');
    }
    let gate = null;
    try {
      gate = scenarioWorkflowFinalGate(draft);
    } catch (e) {
      return toast(`最终校验失败：${e.message}`, 'bad');
    }
    if (gate.problems.length) return toast(gate.problems[0], 'bad');
    let scenario = null;
    try {
      scenario = DnD.ScenarioWorkflow.assembleScenario(draft);
      scenario.worldviewId = draft.worldviewId || APP.settings.worldview;
    } catch (e) {
      return toast(`无法合并剧本：${e.message}`, 'bad');
    }
    // A continued draft asks overwrite vs copy. Cancel is the safe default, so
    // the original package is never replaced without an explicit confirmation.
    const baseScenarioId = String(draft.baseScenarioId || '').trim();
    if (baseScenarioId) {
      if (confirm(`覆盖原剧本《${scenario.title}》？取消将保存为副本。`)) {
        scenario.id = baseScenarioId;
      } else {
        const suffix = `-copy-${Date.now().toString(36)}`;
        scenario.id = `${baseScenarioId.slice(0, Math.max(1, 121 - suffix.length))}${suffix}`;
        scenario.title = `${scenario.title}（副本）`;
        scenario.origin = { ...scenario.origin, kind: 'duplicate' };
      }
    }
    let saved = null;
    try {
      saved = await DnD.Scenario.save(scenario);
    } catch (e) {
      return toast(`保存到剧本库失败：${e.message}`, 'bad');
    }
    const title = saved?.title || scenario.title || workflowDraftTitle(draft);
    if (baseScenarioId && saved?.id !== baseScenarioId) {
      // A copy becomes the draft's new base. Updating the draft title keeps a
      // later overwrite of that copy from renaming it back to the original.
      const outline = draft.stages.outline.data;
      if (outline && outline.meta) outline.meta.title = title;
      draft.brief.title = title;
      draft.origin.kind = 'duplicate';
    }
    draft.baseScenarioId = saved.id;
    const entry = workflowStageEntry(draft, 'review');
    entry.status = 'approved';
    entry.updatedAt = DnD.nowIso();
    draft.updatedAt = DnD.nowIso();
    workflowChat(draft, 'review').push({
      role: 'assistant',
      text: `已保存到剧本库《${title}》。`,
      at: DnD.nowIso()
    });
    trimWorkflowChat(draft, 'review');
    APP.scenarioWorkflowNotice = { kind: 'ok', text: `已保存到剧本库《${title}》` };
    await saveScenarioWorkflowDraft(false);
    renderScenarioWorkflow();
    toast(`已保存到剧本库《${title}》`);
  }

  // “继续完善” from a saved scenario. A draft already based on this scenario
  // is resumed instead of mapping a second one, so repeated clicks do not
  // scatter parallel drafts for the same package. The handler lives here (not
  // in 41-scenario-workflow.js) because it feeds the review save flow above.
  async function continueScenarioWorkflow(el) {
    const id = String(el?.dataset?.id || APP.scenarioSelectedId || '');
    if (!id) return toast('没有选择剧本', 'bad');
    if (APP.scenarioWorkflowJob?.running) return toast('先停止当前生成或等它结束', 'bad');
    let scenario = null;
    try {
      scenario = await DnD.Scenario.get(id);
    } catch (e) {
      return toast(`读取剧本失败：${e.message}`, 'bad');
    }
    if (!scenario) return toast('剧本不存在或已被删除', 'bad');
    let existing = null;
    try {
      existing = (await workflowStore().list())
        .find((d) => d.baseScenarioId === scenario.id && d.status === 'active') || null;
    } catch (e) {
      return toast(`读取草稿失败：${e.message}`, 'bad');
    }
    if (existing) {
      closeAllModals();
      openScenarioWorkflow(existing);
      toast('已恢复未完成草稿');
      return;
    }
    let draft = null;
    try {
      draft = await workflowStore().save(DnD.ScenarioWorkflow.draftFromScenario(scenario));
    } catch (e) {
      return toast(`载入剧本失败：${e.message}`, 'bad');
    }
    closeAllModals();
    openScenarioWorkflow(draft);
    toast(`已载入《${workflowDraftTitle(draft)}》`);
  }

  function exportScenarioWorkflowFinal() {
    const draft = APP.scenarioWorkflow;
    if (!draft) return toast('没有正在编辑的剧本草稿', 'bad');
    if (APP.scenarioWorkflowJob?.running) {
      return toast('当前阶段正在写入，先停止或等它结束', 'bad');
    }
    let gate = null;
    try {
      gate = scenarioWorkflowFinalGate(draft);
    } catch (e) {
      return toast(`最终校验失败：${e.message}`, 'bad');
    }
    if (gate.problems.length) return toast(gate.problems[0], 'bad');
    let scenario = null;
    try {
      scenario = DnD.ScenarioWorkflow.assembleScenario(draft);
      scenario.worldviewId = draft.worldviewId || APP.settings.worldview;
    } catch (e) {
      return toast(`无法合并剧本：${e.message}`, 'bad');
    }
    download(`scenario-${safeFilename(scenario.id)}.json`, DnD.Scenario.exportJson(scenario));
    toast('剧本已导出');
  }
