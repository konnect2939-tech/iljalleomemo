// 태그·링크 추출, 검색(전문·초성·필터), 비슷한 메모, 백링크
const Search = (() => {
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const stripCode = md => md.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');

  // 본문의 #태그 (코드 안 제외, "# 제목"은 공백 때문에 제외)
  function extractTags(content) {
    const tags = new Set();
    for (const m of stripCode(content).matchAll(/(^|\s)#([\p{L}\p{N}_\-/]+)/gu)) tags.add(m[2]);
    return [...tags];
  }

  // [[제목]] 링크
  const extractLinks = content => [...new Set([...stripCode(content).matchAll(/\[\[([^\]\n]+)\]\]/g)].map(m => m[1].trim()))];

  // 제목 = 첫 줄 (md 기호·#태그 제거 → [[제목]] 링크가 태그 때문에 어긋나지 않게)
  function titleOf(content) {
    const first = plain(content.split('\n').find(l => l.trim()) || '');
    const noTags = first.replace(/(^|\s)#[\p{L}\p{N}_\-/]+/gu, ' ').replace(/\s+/g, ' ').trim();
    return (noTags || first).slice(0, 80);
  }

  // 검색용 본문: md 기호 제거 (search_text)
  function plain(md) {
    return md
      .replace(/```\w*\n?/g, '')
      .replace(/<\/?(?:u|mark)>/gi, '') // 밑줄 · 형광펜
      .replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, '') // 구분선
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/^\s*(#+\s|>\s?|(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s*)?)/gm, '')
      .replace(/[*_`~]/g, '')
      .replace(/[ \t]+/g, ' ')
      .trim();
  }

  // 초성 변환 (search_chosung): "보고서" → "ㅂㄱㅅ"
  const chosung = text => text.replace(/[가-힣]/g, c => CHO[Math.floor((c.charCodeAt(0) - 0xAC00) / 588)]);
  const isChosung = q => /^[ㄱ-ㅎ]+$/.test(q);

  // 찾은 글자의 자리 [시작, 끝) — 형광 표시용. 겹치면 하나로 합침 (앱 text.dart hitRanges와 같음)
  function hitRanges(text, query) {
    const low = text.toLowerCase(), cho = chosung(low), all = [], out = [];
    if (low.length !== text.length) return []; // 소문자로 바꾸면 길이가 달라지는 드문 글자 → 자리가 어긋나니 표시 안 함
    for (const q of query.toLowerCase().split(/\s+/).filter(Boolean)) {
      const from = isChosung(q) ? cho : low;
      for (let i = from.indexOf(q); i >= 0; i = from.indexOf(q, i + q.length)) all.push([i, i + q.length]);
    }
    for (const r of all.sort((a, b) => a[0] - b[0])) {
      const last = out.at(-1);
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else out.push(r);
    }
    return out;
  }

  // 검색: 모든 단어 AND. "#태그"=태그, 초성만 입력=초성 검색
  // ponytail: 전체 메모 선형 검색(매번 plain/초성 계산), 수천 개 넘으면 서버 PGroonga로
  // folder: 폴더 id (null = 전체). 검색어가 있으면 폴더와 상관없이 전체에서 찾음 (넣어 둔 메모를 못 찾는 일 방지)
  function filter(memos, { query = '', tag = null, from = '', to = '', source = '', folder = null } = {}) {
    if (folder && !query.trim()) memos = memos.filter(m => m.folder_id === folder);
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const toEnd = to && new Date(to + 'T23:59:59.999');
    const fromStart = from && new Date(from + 'T00:00:00');
    return memos
      .filter(m => {
        if (tag && !m.tags.includes(tag)) return false;
        if (source && m.source !== source) return false;
        const created = new Date(m.created_at);
        if (fromStart && created < fromStart) return false;
        if (toEnd && created > toEnd) return false;
        if (!terms.length) return true;
        const text = plain(m.content).toLowerCase();
        let cho = null;
        return terms.every(q => {
          if (q.length > 1 && q.startsWith('#')) return m.tags.some(g => g.toLowerCase().startsWith(q.slice(1)));
          if (isChosung(q)) return (cho ??= chosung(text)).includes(q);
          return text.includes(q);
        });
      })
      .sort((a, b) => (b.pinned - a.pinned) || b.updated_at.localeCompare(a.updated_at));
  }

  // [[태그, 개수], ...] 많이 쓴 순
  function allTags(memos) {
    const count = new Map();
    for (const m of memos) for (const g of m.tags) count.set(g, (count.get(g) || 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }

  // 비슷한 메모: 글자 2-gram 겹침(코사인). 서버의 PGroonga &@* 유사 검색 대용
  function bigrams(md) {
    const s = plain(md).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ');
    const set = new Set();
    for (const w of s.split(' ')) for (let i = 0; i < w.length - 1; i++) set.add(w.slice(i, i + 2));
    return set;
  }
  function similar(target, memos, limit = 3, min = 0.2) {
    const a = bigrams(target.content);
    if (a.size < 3) return [];
    return memos
      .filter(m => m.id !== target.id)
      .map(m => {
        const b = bigrams(m.content);
        let shared = 0;
        for (const x of a) if (b.has(x)) shared++;
        return { memo: m, score: b.size ? shared / Math.sqrt(a.size * b.size) : 0 };
      })
      .filter(x => x.score >= min)
      .sort((x, y) => y.score - x.score)
      .slice(0, limit)
      .map(x => x.memo);
  }

  // 이 메모를 [[제목]]으로 링크한 메모들
  const backlinks = (target, memos) =>
    target.title ? memos.filter(m => m.id !== target.id && extractLinks(m.content).includes(target.title)) : [];

  return { extractTags, extractLinks, titleOf, plain, chosung, hitRanges, filter, allTags, similar, backlinks };
})();
