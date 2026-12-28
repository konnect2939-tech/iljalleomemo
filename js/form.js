// 양식 메모를 칸으로 보기 (앱 form.dart와 같은 규칙, design/v2/SPEC.md 7번). 저장하는 것은 언제나 md 원문이고 여기서는 읽기만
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
  function cells(md) {
    const out = [];
    let section = null, kids = 0, own = false;
    const close = () => {
      if (section != null && !kids) out.push({ section, label: section, check: false, head: true, own: true });
      section = null; kids = 0; own = false;
    };
    for (const [i, raw] of md.split('\n').entries()) {
      const line = raw.trimEnd(), h = head(line);
      if (h != null) { close(); section = h; own = isOwn(line); continue; }
      const check = line.match(CHECK), label = line.match(LABEL);
      if (check || (label && !label[2].trim())) {
        if (own) close();
        out.push({ section, label: (check ? check[2] : label[1]).trim(), check: !!check, head: section != null && kids++ === 0, own: false });
      } else if (!BLANK.test(line) && !(i === 0 && TITLE.test(line))) return [];
    }
    close();
    return out;
  }

  // 메모를 양식의 칸에 맞춰 봄 → [{ cell, raw, filled }]. 칸을 다 못 찾거나 칸 밖에 글이 있으면 null (자유 메모)
  function parse(form, md) {
    const list = cells(form);
    if (!list.length) return null;
    const lines = md.split('\n').map(s => s.trimEnd()), n = lines.length, fields = [];
    let i = 0;
    const skip = () => { while (i < n && BLANK.test(lines[i])) i++; };
    const add = (cell, raw) => fields.push({ cell, raw, filled: cell.check ? raw !== ' ' : raw.split('\n').some(l => !BLANK.test(l)) });
    while (i < n && !lines[i]) i++;
    if (i < n && TITLE.test(lines[i])) i++;
    for (const [k, c] of list.entries()) {
      skip();
      if (c.head && (i >= n || head(lines[i++]) !== c.section)) return null;
      if (c.own) {
        // 다음 제목 앞까지. 바로 아래에 다른 칸이 이어지는 양식이면 그 칸 앞까지
        const next = list[k + 1], from = i;
        const stop = s => SECTION.test(s) || (next && !next.head && (next.check ? s.match(CHECK)?.[2] : s.match(LABEL)?.[1])?.trim() === next.label);
        while (i < n && !stop(lines[i])) i++;
        if (next ? i >= n || (next.head && head(lines[i]) !== next.section) : i < n) return null;
        add(c, lines.slice(from, i).join('\n'));
        continue;
      }
      skip();
      if (i >= n) return null;
      const m = lines[i++].match(c.check ? CHECK : LABEL);
      if (m?.[c.check ? 2 : 1].trim() !== c.label) return null;
      add(c, c.check ? m[1] : m[2].trim());
    }
    skip();
    return i < n ? null : fields;
  }

  // 목록 둘째 줄에 보일 글: 구역에 쓴 글이 먼저, 없으면 `- 이름:` 칸의 글
  function preview(fields) {
    const texts = fields.filter(f => !f.cell.check && f.filled);
    return (texts.find(f => f.cell.own) ?? texts[0])?.raw ?? '';
  }

  return { cells, parse, preview };
})();
