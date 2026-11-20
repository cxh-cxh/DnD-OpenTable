  /* ------------------------------------------------------------------ */
  /* Shared expert workshop helpers                                     */
  /* ------------------------------------------------------------------ */

  function setJobStatus(selector, text, kind) {
    const el = $(selector);
    if (!el) return;
    el.className = `scenario-job-status ${kind || ''}`;
    el.textContent = text;
  }

  function agentChatMessageHtml(message, expertLabel) {
    const role = message.role === 'user' ? 'user' : message.role === 'error' ? 'error' : 'assistant';
    const label = role === 'user' ? '你' : role === 'error' ? '错误' : expertLabel;
    return `
      <div class="scenario-chat-msg ${role}">
        <div class="scenario-chat-role">${label}</div>
        <div class="scenario-chat-text">${esc(message.text || '')}</div>
      </div>`;
  }

  function agentChatHtml(messages, expertLabel, emptyText, limit) {
    const list = (messages || []).slice(-limit);
    return list.length
      ? list.map((m) => agentChatMessageHtml(m, expertLabel)).join('')
      : `<div class="empty">${esc(emptyText)}</div>`;
  }

  function appendAgentChatMessage(selector, expertLabel, role, text, extraClass) {
    const log = $(selector);
    if (!log) return null;
    const msg = document.createElement('div');
    msg.className = `scenario-chat-msg ${role} ${extraClass || ''}`.trim();
    const roleEl = document.createElement('div');
    roleEl.className = 'scenario-chat-role';
    roleEl.textContent = role === 'user' ? '你' : role === 'error' ? '错误' : expertLabel;
    const textEl = document.createElement('div');
    textEl.className = 'scenario-chat-text';
    textEl.textContent = text;
    msg.append(roleEl, textEl);
    log.appendChild(msg);
    log.scrollTop = log.scrollHeight;
    return { root: msg, textEl };
  }

  function pushBoundedVersion(list, item, max = 10) {
    list.push(item);
    if (list.length > max) list.shift();
  }

  async function requestParsed(call, messages, parse, correction) {
    const res = await call(messages);
    const text = res.content || '';
    try {
      return { text, value: parse(text), messages };
    } catch {
      const retryMessages = [
        ...messages,
        { role: 'assistant', content: text },
        { role: 'user', content: correction }
      ];
      const retry = await call(retryMessages);
      const retryText = retry.content || '';
      return { text: retryText, value: parse(retryText), messages: retryMessages };
    }
  }
