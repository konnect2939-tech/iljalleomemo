// 양식 메모를 칸으로 보기 (앱 form.dart와 같은 규칙, design/v2/SPEC.md 7번). 저장하는 것은 언제나 md 원문이고, 칸은 보여 주는 방법일 뿐
// 칸 = `- 이름:`(뒤가 빔) · `- [ ] 글` · `## 이름:`(여러 줄) · 칸이 없고 비어 있는 `## 구역`(예전 내용 칸)
const Form = (() => {
  const SECTION = /^##+ +(.+)$/, TITLE = /^# /, CHECK = /^- \[([ xX])\] +(\S.*)$/, LABEL = /^- ([^:]+):(.*)$/;
  const BLANK = /^\s*((?:[-*+]|\d+\.)(?:\s+\[[ xX]\])?)?\s*$/, COLON = /\S:$/;
  const isOwn = line => SECTION.test(line) && COLON.test(line);
  // 구역 이름. 끝의 `:`는 빼고 비교 → `:`가 없던 때의 메모도 칸으로 읽힘
  function head(line) {
    const s = line.match(SECTION)?.[1].trim();
    return s && COLON.test(s) ? s.slice(0, -1).trim() : s;
  }

  // 양식에서 칸 찾기. 칸에 속하지 않는 글이 있으면 빈 목록 → 자유 메모로 여는 양식
  // head = 바로 앞에 구역 제목 줄이 있음, own = 구역 전체가 칸 하나, marker = 그 구역에 미리 넣어 둔 기호(`- ` 등)
  function cells(md) {
    const out = [];
    let section = null, kids = 0, own = false, marker = '';
    const close = () => {
      if (section != null && !kids) out.push({ section, label: section, check: false, head: true, own: true, marker });
      section = null; kids = 0; own = false; marker = '';
    };
    for (const [i, raw] of md.split('\n').entries()) {
      const line = raw.trimEnd(), h = head(line);
      if (h != null) { close(); section = h; own = isOwn(line); continue; }
      const check = line.match(CHECK), label = line.match(LABEL), blank = line.match(BLANK);
      if (check || (label && !label[2].trim())) {
        if (own) close();
        out.push({ section, label: (check ? check[2] : label[1]).trim(), check: !!check, head: section != null && kids++ === 0, own: false, marker: '' });
      } else if (blank) {
        if (!marker && blank[1]) marker = blank[1] + ' ';
      } else if (!(i === 0 && TITLE.test(line))) return [];
    }
    close();
    return out;
  }

  // 메모 안의 칸 하나. raw = md에서 이 칸 자리의 글 (고치기 전에는 원문 그대로), text = 화면에 보이는 글
  function field(cell, raw, encode, text) {
    return {
      cell, raw,
      get text() { return text; },
      set text(v) { if (v !== text) { text = v; this.raw = encode(v); } },
      get filled() { return cell.check ? this.raw !== ' ' : this.raw.split('\n').some(l => !BLANK.test(l)); },
      toggle() { this.raw = this.filled ? ' ' : 'x'; },
    };
  }

  // 메모를 양식의 칸에 맞춰 봄 → { title, fields, filled, md, titledMd }. 칸을 다 못 찾거나 칸 밖에 글이 있으면 null (자유 메모 → 글을 숨기지 않게)
  // name = 제목을 비웠을 때 쓸 양식 이름. 글이 양식 그대로면 아직 아무것도 안 적은 새 메모로 봄
  function open(form, md, name = '') {
    const list = cells(form);
    if (!list.length) return null;
    const starts = [0, ...[...md.matchAll(/\n/g)].map(m => m.index + 1)], n = starts.length;
    const end = i => (i + 1 < n ? starts[i + 1] - 1 : md.length); // 줄바꿈 앞
    const line = i => md.slice(starts[i], end(i)).trimEnd(), blank = i => BLANK.test(line(i));
    const gaps = [], fields = []; // gaps = 칸과 칸 사이의 글 (칸 수 + 1개) → 절대 안 바뀜
    let i = 0, at = 0, before = '', oldTitle = null;
    while (i < n && !line(i)) i++;
    if (i < n && TITLE.test(line(i))) {
      before = md.slice(0, starts[i]);
      oldTitle = line(i).slice(2);
      at = starts[i] + 2 + oldTitle.length;
      i++;
    }
    const add = (cell, from, to, encode, text) => {
      gaps.push(md.slice(at, from));
      fields.push(field(cell, md.slice(from, to), encode, text));
      at = to;
    };
    for (const [k, c] of list.entries()) {
      while (i < n && blank(i)) i++;
      if (c.head && (i >= n || head(line(i++)) !== c.section)) return null;
      if (c.own) {
        // 다음 제목 앞까지. 바로 아래에 다른 칸이 이어지는 양식이면 그 칸 앞까지
        const next = list[k + 1], first = i;
        const stop = s => SECTION.test(s) || (next && !next.head && (next.check ? s.match(CHECK)?.[2] : s.match(LABEL)?.[1])?.trim() === next.label);
        while (i < n && !stop(line(i))) i++;
        if (next ? i >= n || (next.head && head(line(i)) !== next.section) : i < n) return null;
        const [from, to, lead] = place(first, i), raw = md.slice(from, to);
        const empty = raw.split('\n').every(l => BLANK.test(l)), shown = empty ? '' : unlist(raw, c.marker);
        add(c, from, to, shown == null ? v => v : v => (v.trim() ? lead + relist(v, c.marker) : empty ? raw : c.marker), shown ?? raw);
        continue;
      }
      while (i < n && blank(i)) i++;
      if (i >= n) return null;
      const s = starts[i], text = line(i), m = text.match(c.check ? CHECK : LABEL);
      if (m?.[c.check ? 2 : 1].trim() !== c.label) return null;
      if (c.check) add(c, s + 3, s + 4, v => v, '');
      else {
        const colon = s + text.indexOf(':') + 1, value = m[2];
        if (value.trim()) add(c, colon + value.length - value.trimStart().length, s + text.length, v => v, value.trim());
        else {
          const raw = md.slice(colon, end(i)).replace(/\r/g, '');
          add(c, colon, colon + raw.length, v => (v.trim() ? ' ' + v : raw), '');
        }
      }
      i++;
    }
    while (i < n) if (!blank(i++)) return null;
    gaps.push(md.slice(at));

    // 구역 안에서 글이 들어갈 자리 [시작, 끝, 앞에 붙일 글]. 비어 있으면 미리 넣어 둔 기호 줄, 그것도 없으면 제목 바로 아랫줄
    function place(first, last) {
      const stop = x => starts[x] + md.slice(starts[x], end(x)).replace(/\r/g, '').length;
      if (first === last) return [stop(first - 1), stop(first - 1), '\n']; // 제목 바로 아래가 글의 끝이거나 다음 칸 → 줄을 바꾸고 씀
      const lines = Array.from({ length: last - first }, (_, x) => first + x), marked = lines.filter(line);
      if (!marked.length) return [starts[first], starts[first], ''];
      if (lines.every(blank)) return [starts[marked[0]], stop(marked[0]), ''];
      return [starts[marked[0]], starts[marked.at(-1)] + line(marked.at(-1)).length, ''];
    }

    const fresh = md === form;
    let title = oldTitle ?? '', titleEdited = false;
    // 고친 칸 자리만 원문과 다름. force = 아무것도 안 적었어도 제목을 붙임 (고정·이동·잠금을 눌러 저장할 때)
    function write(force) {
      const body = gaps[0] + fields.map((f, x) => f.raw + gaps[x + 1]).join('');
      const typed = title.replace(/\s+/g, ' ').trim();
      if (fresh && !force && !typed && !doc.filled) return md;
      if (oldTitle != null && !titleEdited) return `${before}# ${oldTitle}${body}`;
      const s = !typed && (fresh || oldTitle != null) ? name : typed;
      if (oldTitle != null) return `${before}# ${s}${body}`;
      return s ? `# ${s}\n\n${before}${body}` : before + body;
    }
    const doc = {
      fields,
      get title() { return title; },
      set title(v) { if (v !== title) { title = v; titleEdited = true; } },
      get filled() { return fields.filter(f => f.filled).length; },
      get md() { return write(false); },
      get titledMd() { return write(fresh); },
    };
    return doc;
  }
  const parse = (form, md) => open(form, md)?.fields ?? null;

  // 미리 넣어 둔 기호(`- `)는 화면에서 빼고, 저장할 때 줄마다 다시 붙임
  function relist(text, marker) {
    let n = 0;
    return text.split('\n').map(l => (l.trim() ? (marker === '1. ' ? `${++n}. ` : marker) + l : l)).join('\n');
  }
  // 뺐다가 다시 붙여 원문과 똑같을 때만 뺌. 아니면(체크한 줄·섞인 글) null → 기호까지 그대로 보여 줌
  function unlist(raw, marker) {
    if (!marker) return raw;
    const text = raw.split('\n').map(l => (marker === '1. ' ? l.replace(/^\d+\. /, '') : l.startsWith(marker) ? l.slice(marker.length) : l)).join('\n');
    return relist(text, marker) === raw ? text : null;
  }

  // 목록 둘째 줄에 보일 글: 구역에 쓴 글이 먼저, 없으면 `- 이름:` 칸의 글
  function preview(fields) {
    const texts = fields.filter(f => !f.cell.check && f.filled);
    return (texts.find(f => f.cell.own) ?? texts[0])?.raw ?? '';
  }

  // ---------- 양식 만들기 (앱 form.dart의 addCell · markOwn · EnterAfterName과 같은 규칙) ----------
  const MARK = { item: ['- ', ': '], check: ['- [ ] ', ''], text: ['## ', ':'] };
  // 칸 하나 넣기: 커서 줄 바로 아래, 빈 줄이면 그 줄에. 있던 글은 그대로. [start, end] = 골라 둘 이름
  function addCell(md, cursor, kind, name) {
    const lines = md.split('\n'), text = kind === 'text', empty = i => !lines[i].trim(), head = i => SECTION.test(lines[i].trimEnd());
    const cur = md.slice(0, cursor).split('\n').length - 1;
    let from = empty(cur) ? cur : cur + 1, to = cur + 1;
    if (text) {
      // 묶음 제목 바로 아래에 내용이 오면 제목이 묶음을 잃음 → 제목 위에
      let up = from - 1, down = to;
      while (up >= 0 && empty(up)) up--;
      while (down < lines.length && empty(down)) down++;
      if (up >= 0 && down < lines.length && head(up) && !isOwn(lines[up].trimEnd()) && !head(down)) from = to = up;
    }
    const [mark, end] = MARK[kind];
    // `##`의 위아래에는 빈 줄
    const gap = to >= lines.length ? text : !empty(to) && (text || head(to));
    const before = [...lines.slice(0, from), ...(text && from > 0 && !empty(from - 1) ? [''] : [])].map(s => s + '\n').join('');
    const after = [...(gap ? [''] : []), ...lines.slice(to)].map(s => '\n' + s).join('');
    const start = before.length + mark.length;
    return { text: before + mark + name + end + after, start, end: start + name.length };
  }

  // 예전 양식의 내용 칸(`## 이름`)에 `:`를 붙임 → 아래에 칸을 넣어도 안 사라짐 (고치기 화면을 열 때)
  function markOwn(md) {
    if (!cells(md).length) return md;
    const lines = md.split('\n');
    return lines.map((raw, i) => {
      const line = raw.trimEnd();
      if (!SECTION.test(line) || isOwn(line)) return raw;
      const next = lines.slice(i + 1).map(s => s.trimEnd()).find(s => !BLANK.test(s));
      return next == null || SECTION.test(next) ? line + ':' + raw.slice(line.length) : raw;
    }).join('\n');
  }

  // 이름을 적다가 엔터 = `:`는 그 줄에 두고 다음 줄로. 이름이 골라진 채 엔터를 쳐도 이름은 안 지움. null = 보통 엔터
  function enterAfterName(md, start, end) {
    const from = md.lastIndexOf('\n', start - 1) + 1, nl = md.indexOf('\n', end), stop = nl < 0 ? md.length : nl;
    const a = md.slice(from, start), b = md.slice(end, stop);
    const picked = /^(?:- \[[ xX]\] |- |##+ )$/.test(a) ? md.slice(start, end) : '', line = a + picked + b;
    const keep = !line.includes('\n') && ((picked && !b.trim()) || (/^(?:- |##+ )/.test(a) && b.includes(':') && /^(?:- (?!\[[ xX]\] )|##+ )[^:]*:\s*$/.test(line)));
    return keep ? { text: md.slice(0, start - a.length) + line + '\n' + md.slice(stop), at: start - a.length + line.length + 1 } : null;
  }

  // "점검 정보, 점검 항목": 구역 이름, 구역이 없으면 칸 이름
  const summary = list => [...new Set(list.map(c => c.section ?? c.label))].join(', ');

  return { cells, open, parse, preview, addCell, markOwn, enterAfterName, summary };
})();
