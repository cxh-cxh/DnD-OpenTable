// Slice: 安全 Markdown. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  /* ------------------------------------------------------------------ */
  /* Markdown (safe, dependency-free)                                   */
  /* ------------------------------------------------------------------ */

  function renderInline(raw) {
    let s = escapeHtml(raw);
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^_])_([^_\n]+)_(?!_)/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, text, url) => {
      return `<a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
    });
    return s;
  }

  function isSpecialLine(line) {
    return /^\s*$/.test(line)
      || /^#{1,6}\s+/.test(line)
      || /^\s*([-*+]|\d+\.)\s+/.test(line)
      || /^\s*>/.test(line)
      || /^\s*(---+|\*\*\*+)\s*$/.test(line)
      || /^```/.test(line);
  }

  function isAsciiArtLine(line) {
    if (/[│┃┌┍┎┏┐┑┒┓└┕┖┗┘┙┚┛├┝┞┟┠┡┢┣┤┥┦┧┨┩┪┫┬┭┮┯┰┱┲┳┴┵┶┷┸┹┺┻┼┽┾┿╀╁╂╃╄╅╆╇╈╉╊╋═║╒╓╔╕╖╗╘╙╚╛╜╝╞╟╠╡╢╣╤╥╦╧╨╩╪╫╬]/.test(line)) return true;
    if (/^\s*\+[-+]{3,}/.test(line) || /[-+]{3,}\+\s*$/.test(line)) return true;
    if (/^\s{6,}\S/.test(line)) return true;
    return false;
  }

  function asciiArtEnd(lines, start) {
    let end = start;
    let strong = 0;
    while (end < lines.length) {
      const line = lines[end];
      if (!line.trim()) {
        let next = end + 1;
        while (next < lines.length && !lines[next].trim()) next++;
        if (next < lines.length && isAsciiArtLine(lines[next])) {
          end = next;
          continue;
        }
        break;
      }
      if (!isAsciiArtLine(line)) break;
      if (/[│┃┌┍┎┏┐┑┒┓└┕┖┗┘┙┚┛├┝┞┟┠┡┢┣┤┥┦┧┨┩┪┫┬┭┮┯┰┱┲┳┴┵┶┷┸┹┺┻┼┽┾┿╀╁╂╃╄╅╆╇╈╉╊╋═║╒╓╔╕╖╗╘╙╚╛╜╝╞╟╠╡╢╣╤╥╦╧╨╩╪╫╬]/.test(line) || /[-+]{3,}/.test(line)) strong++;
      end++;
    }
    return strong >= 1 && end - start >= 2 ? end : 0;
  }

  function renderMarkdown(input) {
    let text = String(input == null ? '' : input).replace(/\r\n?/g, '\n');
    const codeBlocks = [];
    text = text.replace(/```([\w-]*)\n([\s\S]*?)```/g, (m, lang, code) => {
      const idx = codeBlocks.length;
      const label = lang ? `<span class="code-lang">${escapeHtml(lang)}</span>` : '';
      codeBlocks.push(`<pre class="code">${label}<code>${escapeHtml(code.replace(/\n$/, ''))}</code></pre>`);
      return `\u0000CODE${idx}\u0000`;
    });

    const lines = text.split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (/^\s*$/.test(line)) {
        i++;
        continue;
      }

      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        const level = heading[1].length;
        out.push(`<h${level}>${renderInline(heading[2].trim())}</h${level}>`);
        i++;
        continue;
      }

      if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) {
        out.push('<hr>');
        i++;
        continue;
      }

      if (/^\s*>/.test(line)) {
        const quote = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) {
          quote.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        out.push(`<blockquote>${quote.map(renderInline).join('<br>')}</blockquote>`);
        continue;
      }

      // Table: header row followed by a separator row.
      if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) {
        const splitRow = (row) => {
          let s = row.trim();
          if (s.startsWith('|')) s = s.slice(1);
          if (s.endsWith('|')) s = s.slice(0, -1);
          return s.split('|').map((c) => c.trim());
        };
        const header = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes('|') && !/^\s*$/.test(lines[i])) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        out.push('<div class="table-wrap"><table><thead><tr>' + header.map((c) => `<th>${renderInline(c)}</th>`).join('') + '</tr></thead><tbody>'
          + rows.map((r) => `<tr>${header.map((_, idx) => `<td>${renderInline(r[idx] || '')}</td>`).join('')}</tr>`).join('')
          + '</tbody></table></div>');
        continue;
      }

      if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
        const ordered = /^\s*\d+\./.test(line);
        const items = [];
        while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*([-*+]|\d+\.)\s+/, ''));
          i++;
        }
        const tag = ordered ? 'ol' : 'ul';
        out.push(`<${tag}>${items.map((it) => `<li>${renderInline(it)}</li>`).join('')}</${tag}>`);
        continue;
      }

      const artEnd = asciiArtEnd(lines, i);
      if (artEnd) {
        const block = lines.slice(i, artEnd).join('\n').replace(/^\n+|\n+$/g, '');
        out.push(`<pre class="code ascii-art"><code>${escapeHtml(block)}</code></pre>`);
        i = artEnd;
        continue;
      }

      const para = [line];
      i++;
      while (i < lines.length && !isSpecialLine(lines[i]) && !(lines[i].includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1]))) {
        para.push(lines[i]);
        i++;
      }
      out.push(`<p>${para.map((p) => renderInline(p.trim())).filter(Boolean).join('<br>')}</p>`);
    }

    let html = out.join('\n');
    html = html.replace(/\u0000CODE(\d+)\u0000/g, (m, idx) => codeBlocks[Number(idx)] || '');
    return html;
  }
