// 쓰는 곳에서 바로 꾸며지는 글 (앱 live_md.dart와 같은 규칙). 원문 md는 그대로이고 보이는 모양만 바꿈
// 한글 조합이 안 깨지게: 커서가 있는 줄은 다시 그리지 않고, 커서가 떠날 때만 그림
// (아이폰 한글 키보드는 조합 중이라고 알려 주지 않아서, 쓰는 도중에는 고쳐도 되는 때를 알 수 없음)
const LiveMd = (() => {
  const FENCE = /^\s*```/, HEAD = /^(#{1,6}) +(?=\S)/, RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
  const TASK = /^(\s*)([-*+] )(\[[ xX]\])( )/, BULLET = /^(\s*)([-*+])(?= )/, QUOTE = /^> ?(?=.)/;
  // 앞 글자를 보는 (?<!)는 iOS 16.3까지 파일 전체를 못 읽게 만듦 → inline()에서 직접 봄
  const INLINE = new RegExp('`([^`]+)`|\\*\\*(?=\\S)(.+?)\\*\\*|~~(.+?)~~|<u>(.+?)</u>|<mark>(.+?)</mark>|\\*(?=[^\\s*])([^*]*[^\\s*])\\*(?![*\\w])'
    + '|\\[\\[(.+?)\\]\\](?!\\])|\\[([^\\[\\]]+)\\]\\([^)\\s]*\\)|((?:https?://|www\\.)[^\\s<>]*[^\\s<>()\\[\\].,!?:;\'*~`])', 'gi');
  // 괄호 순서대로 [모양, 앞쪽 기호의 글자 수, 안에도 꾸밈이 있을 수 있나]
  const KINDS = [null, ['code', 1], ['b', 2, true], ['s', 2, true], ['u', 3, true], ['mark', 6, true], ['i', 1, true], ['link', 2], ['link', 1, true], ['link', 0]];

  // 한 줄의 꾸밈을 차례로: 기호까지 [start, end), 기호 안쪽 [a, b)
  function* marks(text) {
    const re = new RegExp(INLINE);
    let m;
    while ((m = re.exec(text))) {
      const g = KINDS.findIndex((k, i) => k && m[i] != null), prev = text[m.index - 1] || '';
      if ((g === 6 && /[*\w]/.test(prev)) || (g === 8 && prev === '!')) { re.lastIndex = m.index + 1; continue; }
      const [kind, skip, nest] = KINDS[g], a = m.index + skip;
      yield { kind, nest, start: m.index, a, b: a + m[g].length, end: re.lastIndex };
    }
  }

  // 조각 = [모양, 글]. 이어 붙이면 늘 원문과 같음. 'm' = 커서가 없는 줄에서 숨기는 기호
  function inline(text, cls = '') {
    const out = [], put = (c, s) => { if (s) out.push([c, s]); };
    let at = 0;
    for (const { kind, nest, start, a, b, end } of marks(text)) {
      const c = `${cls} ${kind}`.trim();
      put(cls, text.slice(at, start));
      put('m', text.slice(start, a));
      if (nest) out.push(...inline(text.slice(a, b), c)); else put(c, text.slice(a, b));
      put('m', text.slice(b, end));
      at = end;
    }
    put(cls, text.slice(at));
    return out;
  }

  // 한 줄 → { cls: 줄 모양, parts: 조각들 }. code = ``` 안쪽
  function parse(line, code) {
    let m;
    if (code || FENCE.test(line)) return { cls: 'fence', parts: line ? [['', line]] : [] };
    if ((m = HEAD.exec(line))) return { cls: 'h' + Math.min(m[1].length, 3), parts: [['m', m[0]], ...inline(line.slice(m[0].length))] };
    if (RULE.test(line)) return { cls: 'rule', parts: [['m', line]] };
    if ((m = TASK.exec(line))) {
      return { cls: 'task', parts: [['', m[1]], ['m', m[2]], [m[3] === '[ ]' ? 'm box' : 'm box done', m[3]], ['m', m[4]], ...inline(line.slice(m[0].length))].filter(p => p[1]) };
    }
    if ((m = QUOTE.exec(line))) return { cls: 'quote', parts: [['m', m[0]], ...inline(line.slice(m[0].length))] };
    if ((m = BULLET.exec(line))) return { cls: '', parts: [['', m[1]], ['m bullet', m[2]], ...inline(line.slice(m[0].length))].filter(p => p[1]) };
    return { cls: '', parts: inline(line) };
  }

  // 꾸민 글 안에서 줄을 나눌 때 (앱 live_md.dart splitMarks와 같은 규칙): 짝이 두 줄로 갈라지면 기호가 글자로 보임
  // 끝·처음이면 기호 밖에서, 가운데면 앞줄에서 닫고 다음 줄에서 다시 엶 → [앞줄 끝, 다음 줄 시작, 닫는 기호, 여는 기호]
  function splitMarks(line, at) {
    for (const [o, c] of [['**', '**'], ['~~', '~~'], ['<u>', '</u>'], ['<mark>', '</mark>']]) {
      if (line.slice(0, at).endsWith(o) && line.slice(at).startsWith(c)) return [at - o.length, at + c.length, '', '']; // 안이 빈 기호는 지움
    }
    const around = [];
    for (let from = 0, to = line.length, x; (x = [...marks(line.slice(from, to))].find(k => from + k.start < at && at < from + k.end));) {
      around.unshift({ kind: x.kind, start: from + x.start, a: from + x.a, b: from + x.b, end: from + x.end });
      if (!x.nest) break;
      to = from + x.b; from += x.a;
    }
    let pos = at, close = '', open = '';
    for (const x of around) { // 안쪽부터
      if (!close && !line.slice(x.a, pos).trim()) pos = x.start;
      else if (!close && !line.slice(pos, x.b).trim()) pos = x.end;
      else if (x.kind === 'link') return [at, at, '', '']; // 링크는 둘로 나눌 수 없음
      else { close += line.slice(x.b, x.end); open = line.slice(x.start, x.a) + open; }
    }
    if (!close) return [pos, pos, '', ''];
    return [line.slice(0, pos).trimEnd().length, line.length - line.slice(pos).trimStart().length, close, open]; // `**글 **`은 굵게가 아님
  }

  // 엔터 ([s, e) = 고른 글): 목록이면 다음 항목, 빈 항목이면 목록 끝 → [바꿀 시작 자리, 넣을 글, 바꿀 끝 자리]. 커서는 넣은 글 뒤
  function enter(text, s, e = s, list = s === e) {
    const ls = s ? text.lastIndexOf('\n', s - 1) + 1 : 0, le = (text + '\n').indexOf('\n', e);
    const before = text.slice(ls, s), line = before + text.slice(e, le), at = s - ls;
    const m = list && before.match(/^(\s*)([-*+]|\d+\.)\s(\[[ xX]\]\s)?/);
    if (m && before.trim() === m[0].trim()) return [ls, '', e];
    const next = m ? `${m[1]}${/^\d/.test(m[2]) ? `${parseInt(m[2], 10) + 1}.` : m[2]} ${m[3] ? '[ ] ' : ''}` : '';
    const code = text.slice(0, ls).split('\n').filter(l => FENCE.test(l)).length % 2;
    const [a, b, close, open] = code ? [at, at, '', ''] : splitMarks(line, at);
    // 바꿀 자리는 늘 커서를 품게 (커서가 기호 밖으로 옮겨 가도)
    const from = Math.min(a, at), to = Math.max(b, at);
    return [ls + from, `${line.slice(from, a)}${close}\n${next}${open}${line.slice(b, to)}`, e + to - at];
  }

  // 줄의 at번째 자리에 놓인 링크 (앱 text.dart linkAt과 같은 규칙) → { memo } 또는 { url, name }, 없으면 null
  const LINKS = /`[^`]+`|\[\[(.+?)\]\](?!\])|\[[^\[\]]+\]\(([^)\s]*)\)|((?:https?:\/\/|www\.)[^\s<>]*[^\s<>()\[\].,!?:;'*~`])/gi;
  function linkAt(line, at) {
    for (const m of line.matchAll(LINKS)) {
      if (at < m.index || at > m.index + m[0].length || (m[2] != null && line[m.index - 1] === '!')) continue;
      if (m[1]?.trim()) return { memo: m[1].trim(), name: m[1].trim() };
      const to = m[2] ?? m[3] ?? '';
      try {
        const url = new URL(to.includes(':') ? to : 'https://' + to);
        // 받은 글에 든 주소가 코드를 실행하거나 다른 앱을 부르지 못하게 웹·메일·전화만
        if (/^(https?|mailto|tel):$/.test(url.protocol)) return { url: url.href, name: url.hostname || url.pathname };
      } catch { /* 주소가 아님 */ }
      return null;
    }
    return null;
  }

  // el(div)을 textarea처럼 쓰게 함: value · selectionStart/End · setSelectionRange · setRangeText · focus · input 이벤트
  // onLink(링크 또는 null) = 커서가 놓인 링크가 바뀔 때
  function attach(el, onLink) {
    let composing = false, sel = [0, 0], active = [], link = null;
    let past = [], future = [], now = { text: '', sel: [0, 0] }, typedAt = 0; // 되돌리기
    try { el.contentEditable = 'plaintext-only'; } catch { el.contentEditable = 'true'; }
    const rows = () => [...el.children], textOf = row => row.textContent;
    const read = () => rows().map(textOf).join('\n');
    const focused = () => document.activeElement === el;
    const changed = () => el.dispatchEvent(new Event('input', { bubbles: true }));

    function draw(row, { cls, parts }, key) {
      row.replaceChildren(...(parts.length ? parts.map(([c, s]) => {
        const x = document.createElement('span');
        x.className = c; x.textContent = s;
        if (c.includes('box')) { x.setAttribute('role', 'checkbox'); x.setAttribute('aria-checked', c.includes('done')); }
        return x;
      }) : [document.createElement('br')]));
      row.key = key;
    }
    // 바뀐 줄만 다시 그림. 커서가 있는 줄은 줄 모양(제목 크기 등)만 바꾸고 안은 그대로 둠
    function refresh() {
      let code = false;
      for (const row of rows()) {
        const text = textOf(row), fence = FENCE.test(text), key = (code ? 1 : 0) + text, on = active.includes(row);
        if (row.key !== key || on || row.classList.contains('on')) {
          const p = parse(text, code);
          if (!on && row.key !== key) draw(row, p, key);
          const cls = `ln ${p.cls}${on ? ' on' : ''}`;
          if (row.className !== cls) row.className = cls;
        }
        if (fence) code = !code;
      }
    }

    // 화면의 자리 ↔ 원문의 글자 자리
    function offsetOf(node, off) {
      const all = rows(), len = n => all.slice(0, n).reduce((sum, r) => sum + textOf(r).length + 1, 0);
      if (node === el) return Math.min(len(off), read().length);
      const i = all.findIndex(r => r.contains(node));
      if (i < 0) return 0;
      const r = document.createRange();
      r.setStart(all[i], 0); r.setEnd(node, off);
      return len(i) + r.toString().length;
    }
    function place(at) {
      for (const row of rows()) {
        const n = textOf(row).length;
        if (at <= n) {
          const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
          for (let t; (t = walk.nextNode()); at -= t.length) if (at <= t.length) return [t, at];
          return [row, 0];
        }
        at -= n + 1;
      }
      return [el, el.childNodes.length];
    }
    function readSel() {
      const s = getSelection();
      if (!focused() || !s.rangeCount || !el.contains(s.anchorNode)) return;
      const r = s.getRangeAt(0);
      sel = [offsetOf(r.startContainer, r.startOffset), offsetOf(r.endContainer, r.endOffset)];
    }
    function rowsIn([s, e]) {
      let at = 0;
      return rows().filter(row => { const from = at, to = at + textOf(row).length; at = to + 1; return s <= to && e >= from; });
    }
    function track() {
      readSel();
      if (composing) return; // 조합이 끝나면 다시 불림
      const on = focused() ? rowsIn(sel) : [];
      if (on.length !== active.length || on.some((r, i) => r !== active[i])) { active = on; refresh(); }
      showLink();
    }
    function showLink() {
      const row = sel[0] === sel[1] && active[0];
      const to = row ? linkAt(textOf(row), sel[0] - rows().slice(0, rows().indexOf(row)).reduce((sum, r) => sum + textOf(r).length + 1, 0)) : null;
      if (JSON.stringify(to) !== JSON.stringify(link)) onLink?.(link = to);
    }
    function select(s, e) {
      const max = read().length;
      sel = [Math.min(s, max), Math.min(e, max)];
      if (!focused()) return;
      getSelection().setBaseAndExtent(...place(sel[0]), ...place(sel[1]));
      track();
      active[0]?.scrollIntoView({ block: 'nearest' }); // 코드로 옮긴 커서는 브라우저가 따라가 주지 않음
    }

    // 글 전체를 바꾸되 앞뒤로 같은 줄은 그대로 둠
    function write(text) {
      const next = text.replace(/\r\n?/g, '\n').split('\n'), old = rows(), was = old.map(textOf);
      let p = 0, q = 0;
      while (p < next.length && p < was.length && next[p] === was[p]) p++;
      while (q < next.length - p && q < was.length - p && next[next.length - 1 - q] === was[was.length - 1 - q]) q++;
      const fresh = next.slice(p, next.length - q).map(line => { const d = document.createElement('div'); d.textContent = line; return d; });
      el.replaceChildren(...old.slice(0, p), ...fresh, ...old.slice(old.length - q));
      active = [];
      refresh();
    }
    function splice(from, to, str) {
      const text = read();
      write(text.slice(0, from) + str + text.slice(to));
      select(from + str.length, from + str.length);
    }

    // 되돌리기: 줄을 직접 바꾸면 브라우저의 되돌리기가 어긋나서 따로 기억함. 이어서 친 글자(1초 안)는 한 번에
    function remember() {
      const text = read();
      if (text === now.text) return;
      const at = Date.now(), typing = Math.abs(text.length - now.text.length) < 3 && at - typedAt < 1000;
      if (!typing || !past.length) past.push(now);
      if (past.length > (text.length > 1e5 ? 10 : 100)) past.shift();
      future = [];
      typedAt = at;
      now = { text, sel: [...sel] };
    }
    function travel(from, to) {
      if (!from.length) return;
      to.push(now);
      now = from.pop();
      typedAt = 0;
      write(now.text);
      select(...now.sel);
      changed();
    }

    el.addEventListener('beforeinput', e => {
      if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
        e.preventDefault();
        return e.inputType === 'historyUndo' ? travel(past, future) : travel(future, past);
      }
      if (!e.cancelable) return;
      if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
        e.preventDefault();
        readSel();
        const [from, str, to] = enter(read(), ...sel);
        splice(from, to, str);
        changed();
      } else if (e.inputType.startsWith('delete')) {
        // 줄을 넘는 지우기만 직접 함 (브라우저가 줄을 합치며 엉뚱한 모양을 남김). 줄 안의 지우기는 한글 조합 때문에 맡김
        const r = e.getTargetRanges()[0];
        if (!r) return;
        const a = offsetOf(r.startContainer, r.startOffset), b = offsetOf(r.endContainer, r.endOffset);
        if (a === b ? !read() : read().slice(a, b).includes('\n')) {
          e.preventDefault();
          if (a !== b) { splice(a, b, ''); changed(); }
        }
      }
    });
    el.addEventListener('keydown', e => { // 브라우저가 되돌릴 것이 없다고 보면 historyUndo를 안 보냄
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !['KeyZ', 'KeyY'].includes(e.code)) return;
      e.preventDefault();
      if (e.code === 'KeyZ' && !e.shiftKey) travel(past, future); else travel(future, past);
    });
    el.addEventListener('input', () => { if (!composing) settle(); });
    // 브라우저가 줄 구조를 바꿔 놓았으면 (여러 줄 붙여넣기 등) 바로잡음
    function settle() {
      if (!el.childNodes.length || [...el.childNodes].some(n => n.nodeName !== 'DIV' || n.querySelector('div') || n.textContent.includes('\n'))) {
        const own = [...el.childNodes].map(n => n.nodeName === 'BR' ? '' : n.textContent).join('\n');
        readSel();
        el.replaceChildren();
        write(own);
        select(...sel);
      }
      active.forEach(r => { r.key = null; });
      track();
      refresh();
      showLink();
      remember();
    }
    el.addEventListener('compositionstart', () => { composing = true; });
    el.addEventListener('compositionend', () => { composing = false; settle(); });
    document.addEventListener('selectionchange', track);
    el.addEventListener('focus', track);
    el.addEventListener('blur', () => { composing = false; active = []; refresh(); showLink(); });

    // 복사·붙여넣기는 늘 md 원문으로
    for (const type of ['copy', 'cut']) {
      el.addEventListener(type, e => {
        readSel();
        if (sel[0] === sel[1]) return;
        e.preventDefault();
        e.clipboardData.setData('text/plain', read().slice(...sel));
        if (type === 'cut') { splice(...sel, ''); changed(); }
      });
    }
    el.addEventListener('paste', e => {
      const str = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
      e.preventDefault();
      if (!str) return;
      readSel();
      splice(...sel, str);
      changed();
    });

    // 체크박스: 커서가 없는 줄에서 누르면 켜고 끔 (키보드는 안 뜸)
    const boxAt = e => { const b = e.target.closest?.('.box'); return b && !b.closest('.on') ? b : null; };
    el.addEventListener('mousedown', e => { if (boxAt(e)) e.preventDefault(); });
    el.addEventListener('click', e => {
      const b = boxAt(e);
      if (!b) return;
      b.textContent = b.textContent === '[ ]' ? '[x]' : '[ ]';
      refresh();
      changed();
    });

    const focus = el.focus.bind(el);
    Object.defineProperties(el, {
      value: { get: read, set: v => { write(v); const n = read().length; sel = [n, n]; past = []; future = []; now = { text: read(), sel: [...sel] }; } },
      selectionStart: { get: () => { readSel(); return sel[0]; } },
      selectionEnd: { get: () => { readSel(); return sel[1]; } },
      setSelectionRange: { value: select },
      setRangeText: { value: (str, s = el.selectionStart, e = el.selectionEnd) => splice(s, e, str) },
      focus: { value: () => { const at = sel; focus(); select(...at); } },
    });
    write('');
    return el;
  }

  return { parse, enter, linkAt, attach };
})();
