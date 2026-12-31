// 디자인 v2의 색 · 아이콘 (앱 look.dart · icon_paths.dart와 같음, 기준은 design/v2/SPEC.md)
const Look = (() => {
  // 저장 이름 → [진한 모양, 40%로 겹치는 모양] (32 기준, 채우기. design/v2/icons/glyphs.json)
  const GLYPHS = {
    lines: ['M4 8h24v5H4zM4 18h15v5H4z'],
    grid: ['M4 4h11v11H4zM17 4h11v11H17zM4 17h11v11H4z', 'M17 17h11v11H17z'],
    steps: ['M4 20h7v8H4zM12.5 12h7v16h-7zM21 4h7v24h-7z'],
    duo: ['M11 4a8 8 0 1 1 0 16a8 8 0 1 1 0-16z', 'M21 12a8 8 0 1 1 0 16a8 8 0 1 1 0-16z'],
    sun: ['M4 19a12 12 0 0 1 24 0z', 'M4 22h24v5H4z'],
    hash: ['M9 4h4v24H9zM19 4h4v24h-4z', 'M4 9h24v4H4zM4 19h24v4H4z'],
    heart: ['M16 28L5 17a7 7 0 0 1 11-8.5A7 7 0 0 1 27 17z'],
    bolt: ['M19 3L6 18h9l-2 11 13-15h-9z'],
    drop: ['M16 3c6 8 9 11 9 16a9 9 0 0 1-18 0c0-5 3-8 9-16z'],
    flag: ['M10 4h18l-6 7 6 7H10z', 'M5 4h4v25H5z'],
    house: ['M16 4L2.5 16h27z', 'M7 18h18v10H7z'],
    book: ['M4 6h11v21H4z', 'M17 6h11v21H17z'],
    bag: ['M5 12h22v16H5z', 'M10 11V9a6 6 0 0 1 12 0v2h-4V9a2 2 0 0 0-4 0v2z'],
    clock: ['M15 5a12 12 0 1 0 12 12H15z', 'M18 3a11 11 0 0 1 11 11H18z'],
    moon: ['M20 4a12.5 12.5 0 1 0 8 17A11 11 0 0 1 20 4z'],
    leaf: ['M5 27C3 12 12 4 28 4c0 16-8 25-23 23z'],
    nut: ['M16 3l11.3 6.5v13L16 29 4.7 22.5v-13zM16 11a5 5 0 1 0 0 10a5 5 0 1 0 0-10z'],
    peak: ['M2 27L12 8l10 19z', 'M24 27L18.5 16.5 21 12l9 15z'],
    cup: ['M4 8h18v12a7 7 0 0 1-7 7h-4a7 7 0 0 1-7-7z', 'M24 11h1a4.5 4.5 0 0 1 0 9h-1z'],
    clover: ['M10.5 5a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11zM21.5 16a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11z', 'M21.5 5a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11zM10.5 16a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11z'],
  };
  // 조작 아이콘 (26 기준, 선)
  const ICONS = {
    down: 'M5 9l8 8 8-8', x: 'M6 6l14 14M20 6L6 20', menu: 'M4 8h18M4 13h18M4 18h11', sort: 'M8 21V6M3.5 10.5L8 6l4.5 4.5M18 5v15M13.5 15.5L18 20l4.5-4.5',
    search: 'M18 18l5 5M11.5 5a6.5 6.5 0 1 1 0 13a6.5 6.5 0 1 1 0-13', up: 'M7 9l6-6 6 6M4 15h18M4 21h18',
    trash: 'M5 8h16M10 8V5h6v3M7 8l1 13h10l1-13', lock: 'M6 12h14v10H6zM9 12V8a4 4 0 0 1 8 0v4',
    folder: 'M3 7h7l2 3h11v11H3z', forms: 'M8 4h14v14M4 9h13v13H4z', user: 'M13 4a4.5 4.5 0 1 1 0 9a4.5 4.5 0 1 1 0-9M4 22c1-4 5-6 9-6s8 2 9 6',
    pen: 'M5 21l1-5L17 5l4 4L10 20z', grip: 'M5 9h16M5 17h16', back: 'M16 5l-8 8 8 8',
    check: 'M5 13.5l5 5L21 7', plus: 'M13 4v18M4 13h18', pin: 'M9 4h8l-1 7 4 4H6l4-4zM13 15v8',
    send: 'M13 16V4M8 8.5l5-5 5 5M5 14v7h16v-7', copy: 'M9 9h13v13H9zM17 9V4H4v13h5',
    gear: 'M13 9.5a3.5 3.5 0 1 1 0 7a3.5 3.5 0 1 1 0-7M13 3l2 3 3.5-.8 1 3.5L23 10.2 21.7 13l1.3 2.8-3.5 1.5-1 3.5L15 20l-2 3-2-3-3.5.8-1-3.5L3 15.8 4.3 13 3 10.2l3.5-1.5 1-3.5L11 6z',
  };
  // 창 바깥(어두운 곳)을 누른 것인지. 키보드로 누른 버튼(좌표 0, 0)은 target이 달라 걸러짐
  const outside = (e, dialog) => { const r = dialog.getBoundingClientRect(); return e.target === dialog && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right); };
  const FOLDER = 'M2 7a3 3 0 0 1 3-3h5.5l3 3.5H21a3 3 0 0 1 3 3V19a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3z';
  const COLORS = { yellow: '#FFCF3F', orange: '#FF7144', pink: '#FFA3C4', violet: '#B7A3FF', cobalt: '#2B46E3', sky: '#8CCBFF', mint: '#92E3C4', lime: '#C9E265' };
  const FOLDER_COLORS = ['yellow', 'orange', 'red', 'purple', 'blue', 'teal', 'green', 'gray']; // 색 값은 style.css의 --fd-…
  // 예시 양식의 모양 (id 01~13 순서). 행을 고치지 않고 코드에서 정함 → 안 고친 예시인지 계속 알아볼 수 있게
  const SEED_LOOKS = [['cobalt', 'steps'], ['orange', 'duo'], ['yellow', 'grid'], ['mint', 'moon'], ['violet', 'hash'], ['cobalt', 'bolt'],
    ['lime', 'sun'], ['pink', 'flag'], ['sky', 'peak'], ['violet', 'book'], ['pink', 'clock'], ['yellow', 'leaf'], ['lime', 'bag']];

  // 모르는 이름(나중 버전에서 추가된 것)은 비어 있는 것으로 봄
  const known = (map, k) => (k != null && Object.hasOwn(map, k) ? k : null);
  function ofTemplate(tpl) {
    const [color, icon] = (Api.isSeed(tpl.id) && SEED_LOOKS[+tpl.id.slice(-4) - 1]) || ['sky', 'lines'];
    return { color: known(COLORS, tpl.color) ?? color, icon: known(GLYPHS, tpl.icon) ?? icon };
  }
  // 메모에 정한 것 → 양식의 것 → 기본 (color가 null이면 색 없는 종이)
  function ofMemo(m, tpl) {
    const base = tpl ? ofTemplate(tpl) : { color: null, icon: 'lines' };
    return { color: known(COLORS, m.color) ?? base.color, icon: known(GLYPHS, m.icon) ?? base.icon };
  }
  // 종이 색과 그 위의 글자색 (다크 모드에서도 같음)
  function paint(el, look) {
    if (look.color) { el.style.background = COLORS[look.color]; el.style.color = look.color === 'cobalt' ? '#FFFFFF' : '#12151C'; }
    return el;
  }

  function svg(box, size, ...paths) {
    const make = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
    const s = make('svg', { viewBox: `0 0 ${box} ${box}`, width: size, height: size, 'aria-hidden': 'true' });
    s.append(...paths.map(p => make('path', p)));
    return s;
  }
  const glyph = (name, size) => svg(32, size, ...GLYPHS[name].map((d, i) => ({ d, fill: 'currentColor', 'fill-rule': 'evenodd', opacity: i ? 0.4 : 1 })));
  const icon = (name, size = 26) => name === 'more'
    ? svg(26, size, { d: 'M5 13h.01M13 13h.01M21 13h.01', stroke: 'currentColor', 'stroke-width': 4.8, 'stroke-linecap': 'round' })
    : svg(26, size, { d: ICONS[name], fill: 'none', stroke: 'currentColor', 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  // 폴더 모양. folder = null이면 "폴더 없음", bright = 두 모드 모두 밝은 색 (서랍)
  function folderIcon(folder, size, bright = false) {
    const color = FOLDER_COLORS.includes(folder?.color) ? folder.color : 'yellow';
    const s = svg(26, size, { d: FOLDER, fill: 'currentColor' });
    s.style.color = folder ? `var(--fd-${color}${bright ? '-bright' : ''})` : 'var(--h-sub)';
    return s;
  }

  // 색 동그라미 8개 한 줄 (양식·메모·폴더). colors = { 이름: css 색 }
  function swatches(colors, value, onPick) {
    const row = document.createElement('div');
    row.className = 'swatches';
    const mark = () => [...row.children].forEach(b => b.setAttribute('aria-pressed', b.dataset.color === value));
    for (const [name, css] of Object.entries(colors)) {
      const b = document.createElement('button'), dot = document.createElement('i');
      b.type = 'button';
      b.dataset.color = name;
      b.title = I18n.t('color_' + name);
      b.setAttribute('aria-label', b.title);
      dot.style.background = css;
      dot.append(icon('check', 18));
      b.append(dot);
      b.onclick = () => { value = name; mark(); onPick(name); };
      row.append(b);
    }
    mark();
    return row;
  }
  const folderSwatches = (value, onPick) => swatches(Object.fromEntries(FOLDER_COLORS.map(c => [c, `var(--fd-${c}-bright)`])), value, onPick);

  return { GLYPHS, COLORS, FOLDER_COLORS, swatches, folderSwatches, ofTemplate, ofMemo, paint, glyph, icon, folderIcon, outside };
})();
