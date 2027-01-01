// 양식 메모를 칸으로 쓰는 화면 (앱 form_view.dart와 같은 모양, design/v2/SPEC.md 03·04). 글의 원문은 Form.open이 지킴
const FormView = (() => {
  const t = (k, v) => I18n.t(k, v);
  const $ = id => document.getElementById(id);
  let doc = null, rows = [], last = null, done = null; // rows = 칸마다 { field, box, input }, last = 마지막으로 쓴 글 칸 (글자 꾸미기용)

  function el(tag, className = '', ...kids) {
    const e = document.createElement(tag);
    e.className = className;
    e.append(...kids);
    return e;
  }

  // 채운 칸 수에 따라 바뀌는 것만 고침 (입력칸은 다시 안 만듦 → 한글 조합이 안 끊김)
  function refresh() {
    const n = rows.length, m = doc.filled, all = m === n;
    for (const { field, box, input } of rows) {
      box.classList.toggle('filled', field.filled);
      if (field.cell.check) input.setAttribute('aria-checked', field.filled);
    }
    $('form-bars').classList.toggle('all', all);
    [...$('form-bars').children].forEach((b, i) => b.classList.toggle('on', i < m));
    const text = all ? t('formAll') : m ? t('formSome', { n, m }) : t('formNone', { n });
    if ($('form-count').textContent !== text) $('form-count').textContent = text; // 같은 말을 스크린리더가 되풀이하지 않게
    $('form-next').textContent = t(all ? 'formDone' : 'formNext');
  }

  function textCell(field, changed) {
    const { cell } = field, input = el('textarea'), grow = el('span', 'cell-grow', input);
    input.rows = 1;
    input.placeholder = t('formHint');
    input.enterKeyHint = cell.own ? 'enter' : 'next';
    input.spellcheck = false;
    input.value = grow.dataset.text = field.text;
    input.onfocus = () => { last = input; };
    input.oninput = () => {
      // `- 이름:` 칸은 md에서 한 줄 → 붙여 넣은 줄바꿈은 빈칸으로
      if (!cell.own && input.value.includes('\n')) input.value = input.value.replace(/\n+/g, ' ');
      field.text = grow.dataset.text = input.value; // data-text = 글만큼 칸이 늘어나게 (css)
      changed();
    };
    input.addEventListener('beforeinput', e => {
      if (e.inputType !== 'insertLineBreak') return;
      if (!cell.own) { e.preventDefault(); return nextText(input); }
      const [from, str, to] = LiveMd.enter(input.value, input.selectionStart, input.selectionEnd, false);
      if (str === '\n') return;
      e.preventDefault();
      input.setRangeText(str, from, to, 'end');
      input.oninput();
    });
    return { field, input, box: el('label', 'cell ' + (cell.own ? 'own' : 'item'), el('span', 'cell-name', cell.label), grow) };
  }
  function checkCell(field, changed) {
    const input = el('button', 'cell-check', el('i', '', Look.icon('check', 20)), el('span', '', field.cell.label));
    input.type = 'button';
    input.setAttribute('role', 'checkbox');
    input.onclick = () => { field.toggle(); changed(); };
    return { field, input, box: el('div', 'cell check', input) };
  }
  // 엔터 = 다음 글 칸으로, 없으면 키보드를 내림
  function nextText(from) {
    const texts = [$('form-title'), ...rows.filter(r => !r.field.cell.check).map(r => r.input)];
    const to = texts[texts.indexOf(from) + 1];
    to ? to.focus() : from.blur();
  }

  function paint(look) {
    const pane = $('memo-pane');
    pane.style.background = pane.style.color = ''; // 색을 되돌린 자유 메모
    Look.paint(pane, look);
    pane.style.setProperty('--look', pane.style.background);
    pane.style.setProperty('--on', pane.style.color);
    $('form-look').firstChild?.replaceWith(Look.glyph(look.icon, 22));
  }
  // look = { color, icon }, onChange(md) = 고칠 때마다
  function show(d, look, onChange) {
    doc = d;
    last = null;
    paint(look);
    const pane = $('memo-pane');
    const changed = () => { refresh(); onChange(doc.md); };
    rows = doc.fields.map(f => (f.cell.check ? checkCell : textCell)(f, changed));
    $('form-title').value = doc.title;
    $('form-title').oninput = e => { doc.title = e.target.value; changed(); };
    $('form-bars').replaceChildren(...rows.map(() => el('i')));
    $('form-cells').replaceChildren(...rows.flatMap(({ field: { cell }, box }) => (cell.head && !cell.own ? [el('h3', '', cell.section), box] : [box])));
    refresh();
    pane.scrollTop = 0;
  }
  function hide() {
    if (!doc) return;
    doc = last = null;
    rows = [];
    $('form-cells').replaceChildren();
  }

  // 첫 빈칸으로 스크롤하고 커서를 둠 (체크 칸은 스크롤만). 화면 위쪽 30% 자리 → 키보드에 안 가림. 가로로 돌린 폰은 자리가 좁아 맨 위로
  function next() {
    const row = rows.find(r => !r.field.filled);
    if (!row) return done();
    if (row.field.cell.check) document.activeElement.blur(); else row.input.focus({ preventScroll: true });
    const pane = $('memo-pane'), low = pane.clientHeight <= 500, top = (low && row.input || row.box).getBoundingClientRect().top - pane.getBoundingClientRect().top;
    pane.scrollBy({ top: top - (low ? 4 : pane.clientHeight * 0.3), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  // onDone = [다 썼어요]
  function init(onDone) {
    done = onDone;
    $('form-back').append(Look.icon('down'));
    $('form-back').onclick = onDone;
    $('form-next').onclick = next;
    $('form-title').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); nextText(e.target); } };
    // 폰 브라우저는 키보드가 떠도 화면 높이가 그대로 → 가려진 만큼(--kb) 아래 줄을 올림. 두 손가락으로 키운 화면은 빼고
    // 아이폰은 키보드를 닫은 뒤에도 조금(24~82px) 가려졌다고 할 때가 있음 → 커서가 없으면 키보드만큼 클 때만
    const typing = () => document.activeElement.isContentEditable || document.activeElement.matches('input, textarea');
    const vv = window.visualViewport;
    const fit = () => {
      const hidden = vv.scale > 1.01 ? 0 : document.body.getBoundingClientRect().bottom - vv.offsetTop - vv.height;
      document.body.style.setProperty('--kb', `${hidden > (typing() ? 0 : 100) ? Math.round(hidden) : 0}px`);
    };
    vv?.addEventListener('resize', fit);
    vv?.addEventListener('scroll', fit);
    if (vv) addEventListener('focusout', () => setTimeout(fit));
  }

  return {
    init, show, hide, paint,
    get doc() { return doc; },
    // 글자 꾸미기를 넣을 칸: 마지막으로 쓴 칸, 없으면 첫 글 칸
    get target() { return last ?? rows.find(r => !r.field.cell.check)?.input; },
  };
})();
