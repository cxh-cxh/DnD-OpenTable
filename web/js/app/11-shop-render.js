// Slice: shop catalog card renderer. Part of the concatenated app bundle; shared IIFE scope.
  function shopMessageHtml(m) {
    const meta = m.meta || {};
    const items = (Array.isArray(meta.items) ? meta.items : []).filter((item) => item && item.name);
    const label = typeof DnD.shopKindLabel === 'function' ? DnD.shopKindLabel(meta.kind) : '出售';
    const title = typeof DnD.shopDisplayName === 'function'
      ? DnD.shopDisplayName(meta)
      : (meta.store || meta.vendor || '商店');
    const location = String(meta.location || '').trim();
    const rows = items.map((item) => `
        <div class="shop-item">
          <div class="shop-item-main">
            <div class="shop-item-name">${esc(item.name)}</div>
            ${item.description ? `<div class="shop-item-desc">${esc(item.description)}</div>` : ''}
          </div>
          <div class="shop-item-price">${esc(item.price || '—')}</div>
        </div>`).join('');
    return `
      <div class="msg msg-shop" data-msg-id="${attr(m.id)}">
        <div class="msg-avatar">🛒</div>
        <div class="msg-main">
          <div class="msg-head"><span class="msg-author">商品目录 · ${esc(label)}</span><span class="msg-time">${formatMsgTime(m.ts)}</span></div>
          <div class="shop-card">
            <div class="shop-head">
              <div class="shop-heading">
                <div class="shop-title">${esc(title)}</div>
                ${location ? `<div class="shop-sub">${esc(location)}</div>` : ''}
              </div>
              <div class="shop-count">${items.length} 项</div>
            </div>
            <div class="shop-items">${rows || `<div class="shop-item"><div class="shop-item-main"><div class="shop-item-name">${esc(m.text || '暂无商品')}</div></div></div>`}</div>
            ${meta.note ? `<div class="shop-note">${esc(meta.note)}</div>` : ''}
          </div>
        </div>
      </div>`;
  }
