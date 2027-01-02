// 양식 펼치기 · 관리(순서 끌기) · 만들기/고치기 · 아이콘과 색 (앱 templates.dart와 같은 모양, design/v2/SPEC.md 02·14·15·16)
const Forms = (() => {
  const t = (k, v) => I18n.t(k, v);
  const $ = id => document.getElementById(id);
  const GUIDE = '00000000-0000-4000-8000-000000000005'; // 사용방법 안내 (칸이 없는 예시)
  let onPick = null, onBlank = null, manage = false;
  let list = [], rows = new Map(), drag = null, top = null; // rows = 양식 id → 종이, drag = 끄는 양식, top = layout의 top

  function el(tag, className = '', ...kids) {
    const e = document.createElement(tag);
    e.className = className;
    e.append(...kids);
    return e;
  }
  function button(className, onclick, label, ...kids) {
    const b = el('button', className, ...kids);
    b.type = 'button';
    b.onclick = onclick;
    if (label) { b.title = label; b.setAttribute('aria-label', label); }
    return b;
  }
  const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

  // ---------- 아래에서 올라오는 판 ----------
  function panel(title, ...kids) {
    $('panel-title').textContent = title;
    $('panel-body').replaceChildren(...kids);
    if (!$('panel').open) $('panel').showModal();
  }
  const closePanel = () => $('panel').close();
  const text = s => el('p', '', s);
  // 저장 공간이 부족하면 알림 (안내 문구는 큰 창 뒤에 가려져 판으로)
  function save(run) {
    try { run(); return true; }
    catch { panel(t('storageFull'), button('pill dark tall', closePanel, '', t('close'))); return false; }
  }

  // AI에게 보내기: 나갈 글을 먼저 보여 줌 (md 기호는 흐리게, 제목 줄은 굵게. 앱 memo.dart _pickSend와 같음). 글자로만 넣음
  const MARKS = /(^#{1,6} |^\s*(?:[-*+]|\d+\.) (?:\[[ xX]\] )?|^> ?|^---$|\*\*|~~|<\/?(?:mark|u)>|\[\[|\]\])/;
  function sendAi(md, onMd, onCopy) {
    const box = el('div', 'ai-md', ...md.split('\n').map(line => {
      const row = el('div', /^#{1,6} /.test(line) ? 'head' : '', ...line.split(MARKS).map((s, i) => (i % 2 ? el('i', '', s) : s)));
      if (!line) row.append(el('br'));
      return row;
    }));
    box.tabIndex = 0; // 긴 글을 키보드로도 스크롤
    panel(t('aiSend'), text(t('aiInfo')), box, el('div', 'panel-row',
      button('pill tall grow', () => { closePanel(); onMd(); }, '', t('aiMd')),
      button('pill dark tall grow', () => { closePanel(); onCopy(); }, '', Look.icon('copy', 21), t('aiCopy'))));
  }

  // 색과 아이콘. get() = 지금 모양, onChange(바꾼 것만) = 고를 때마다, onReset이 없으면 [되돌리기]도 없음
  function pickLook(get, onChange, onReset) {
    const names = Object.keys(Look.GLYPHS), words = t('iconNames').split(','), icons = el('div', 'icons');
    let all = false;
    const draw = () => {
      const look = get(), five = names.slice(0, 5);
      // 고른 아이콘이 앞 5개에 없으면 맨 앞에
      const shown = all ? names : five.includes(look.icon) ? five : [look.icon, ...five.slice(0, 4)];
      icons.replaceChildren(el('div', 'icons-grid', ...shown.map(n => {
        const on = n === look.icon, b = button('', () => { all = false; onChange({ icon: n }); draw(); icons.querySelector('[aria-pressed="true"]').focus(); }, words[names.indexOf(n)], Look.glyph(n, 28));
        b.setAttribute('aria-pressed', on);
        return on ? Look.paint(b, look) : b;
      })), button('icons-all', () => { all = !all; draw(); icons.lastChild.focus(); }, t(all ? 'iconsLess' : 'iconsAll'), Look.icon('down', 22)));
      icons.lastChild.setAttribute('aria-expanded', all);
    };
    draw();
    panel(t('lookTitle'), Look.swatches(Look.COLORS, get().color, color => { onChange({ color }); draw(); }), icons,
      el('div', 'panel-row', onReset ? button('pill tall', () => { onReset(); pickLook(get, onChange, onReset); }, '', t('lookReset')) : '',
        button('pill dark tall grow', closePanel, '', t('lookDone'))));
  }

  // ---------- 펼치기 · 관리 ----------
  function subOf(x) {
    const cells = Form.cells(x.content);
    return cells.length ? Form.summary(cells) : x.id === GUIDE ? t('formsGuideSub') : Home.previewOf(Search.plain(x.content));
  }
  function sheet(x) {
    const look = Look.ofTemplate(x), name = el('span', 'fs-text', el('b', '', x.name), el('small', '', subOf(x)));
    if (!manage) return Look.paint(el('li', 'fs', button('fs-main', () => pick(() => onPick(x)), '', name, Look.glyph(look.icon, 64))), look);
    const grip = el('span', 'fs-grip', Look.icon('grip'));
    grip.setAttribute('aria-hidden', 'true'); // 화면 읽기에서는 고치기 화면의 [위로]·[아래로]로
    const li = Look.paint(el('li', 'fs', button('fs-main', () => pick(() => onPick(x)), '', el('span', 'fs-no'), name),
      button('fs-act', () => edit(x), `${x.name} · ${t('edit')}`, Look.icon('pen', 22)),
      button('fs-act', () => askDelete(x), `${x.name} · ${t('delete')}`, Look.icon('trash', 22)), grip), look);
    grip.onpointerdown = e => { if (!drag && e.isPrimary) startDrag(e, x, li); };
    return li;
  }
  function draw() {
    if (drag || !$('forms').open) return;
    list = Api.listTemplates();
    rows = new Map(list.map(x => [x.id, sheet(x)]));
    $('forms').classList.toggle('manage', manage);
    $('forms-title').replaceChildren(t(manage ? 'formsManageTitle' : 'tplPickTitle'), manage ? el('small', '', t('formsManageSub')) : '');
    $('forms-manage').textContent = t(manage ? 'formsDone' : 'formsManage');
    $('forms-manage').classList.toggle('dark', manage);
    const line = el('li', 'fs-line', el('span', '', t('formsHomeLine')));
    $('forms-list').replaceChildren(...list.length ? [...rows.values(), line] : [el('li', 'fs-empty', t('formsEmpty'))]);
    place();
  }
  // 종이 자리: n = 양식 수, home = 홈에 보이는 수, area = 보이는 높이, r = 1rem, min = 가장 좁은 간격 (폰은 style.css --min-gap). top(i) = i번째 종이의 자리
  // 적으면 간격을 넓혀 아래로 붙이고, 많아서 좁아지면 min으로 두고 스크롤 (앱 templates.dart와 같은 계산)
  function layout(n, home, area, r, min = Math.max(72, 1.875 * r + 42)) {
    // 홈에 보이는 마지막 양식 아래에 점선. 펼치기·관리 둘 다 (사용자 결정, 테스트로 고정)
    const line = home > 0 && n > home ? 1.25 * r + 26 : 0;
    const gap = Math.max(min, Math.min(144, (area - line) / Math.max(1, n)));
    const height = Math.max(area, n * gap + line), first = height - n * gap - line;
    return { line, gap, height, lineTop: first + home * gap, top: i => first + i * gap + (i >= home ? line : 0) };
  }
  function place() {
    const r = rem(), home = Home.homeForms(), box = $('forms-list'), min = parseFloat(getComputedStyle(box).getPropertyValue('--min-gap')) || undefined;
    const at = layout(list.length, home, $('forms-scroll').clientHeight - 28, r, min), { line, gap, height } = at;
    top = at.top;
    box.style.height = `${height + 28}px`;
    box.style.setProperty('--gap', `${gap}px`);
    box.classList.toggle('tight', gap < 30 + 3.125 * r); // 둘째 줄이 다음 종이에 반쯤 가려지면 뺌
    list.forEach((x, i) => {
      const li = rows.get(x.id), no = li.querySelector('.fs-no');
      if (no) no.textContent = i + 1;
      if (x === drag) return;
      li.style.top = `${top(i)}px`;
      li.style.zIndex = 2 * i;
    });
    const mark = box.querySelector('.fs-line');
    if (mark) { mark.hidden = !line; mark.style.top = `${at.lineTop}px`; mark.style.height = `${line + 28}px`; mark.style.zIndex = 2 * home - 1; }
  }
  // 끄는 동안 가까운 자리로 순서를 바로 바꾸고, 놓으면 저장. 화면 끝까지 끌면 목록이 따라 움직임
  function startDrag(e, x, li) {
    const box = $('forms-scroll'), grip = e.currentTarget, from = list.indexOf(x), hold = e.clientY - li.getBoundingClientRect().top;
    let y = e.clientY, moved = false, frame = 0;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    drag = x;
    li.classList.add('drag');
    const step = () => {
      const b = box.getBoundingClientRect();
      if (moved) box.scrollTop += y < b.top + 40 ? -8 : y > b.bottom - 68 ? 8 : 0;
      const at = y - hold - b.top + box.scrollTop;
      li.style.top = `${at}px`;
      let to = 0;
      list.forEach((_, i) => { if (Math.abs(top(i) - at) < Math.abs(top(to) - at)) to = i; });
      if (list[to] !== x) { list = list.filter(o => o !== x); list.splice(to, 0, x); place(); }
      frame = requestAnimationFrame(step);
    };
    step();
    grip.onpointermove = m => { moved ||= Math.abs(m.clientY - e.clientY) > 4; y = m.clientY; };
    grip.onpointerup = grip.onpointercancel = () => {
      if (drag !== x) return;
      cancelAnimationFrame(frame);
      drag = null;
      const to = list.indexOf(x);
      if (to !== from) save(() => Api.moveTemplate(x.id, to));
      draw();
    };
  }
  function askDelete(x) {
    panel(t('formDeleteTitle'), text(t('formDeleteAsk', { name: x.name })), el('div', 'panel-row',
      button('pill tall grow', closePanel, '', t('cancel')),
      button('pill tall grow red', () => { closePanel(); save(() => Api.removeTemplate(x.id)); draw(); }, '', t('delete'))));
  }
  function pick(run) { $('forms').close(); run(); }

  // ---------- 만들기 · 고치기 (x가 없으면 새 양식). [저장]을 눌러야 저장, 순서는 누르는 즉시 ----------
  let editing = null; // { x, look, shown = 처음 보인 글, typed = 글 칸을 누른 적 있음 }
  function edit(x = null) {
    const content = $('fe-content');
    editing = { x, look: x ? Look.ofTemplate(x) : { color: 'sky', icon: 'bolt' }, typed: false };
    $('fe-name').value = x?.name ?? '';
    content.value = Form.markOwn(x?.content ?? '');
    editing.shown = content.value;
    $('fe-msg').textContent = '';
    $('fe-share').hidden = !x;
    paintEdit(); order(); grow();
    $('form-edit').showModal();
    $('form-edit').scrollTop = 0;
    if (!x) $('fe-name').focus();
  }
  function paintEdit() {
    const { look } = editing, page = Look.paint($('form-edit'), look);
    page.style.setProperty('--save-text', look.color === 'cobalt' ? '#12151C' : '#FFFFFF');
    $('fe-look').replaceChildren(Look.glyph(look.icon, 36));
    document.querySelector('meta[name="theme-color"]').content = Look.COLORS[look.color]; // 폰 맨 위 상태 표시줄
  }
  function order() {
    const all = Api.listTemplates(), at = all.findIndex(o => o.id === editing.x?.id);
    $('fe-order').hidden = at < 0 || all.length < 2;
    $('fe-pos').textContent = t('formOrder', { n: at + 1 });
    for (const [id, to] of [['fe-up', at - 1], ['fe-down', at + 1]]) {
      $(id).disabled = to < 0 || to >= all.length;
      $(id).onclick = () => { save(() => Api.moveTemplate(editing.x.id, to)); order(); };
    }
  }
  // 글만큼 칸이 늘어나게 같은 글을 뒤에 깔고(fe-mirror), 칸 수를 다시 셈
  function grow() {
    const md = $('fe-content').value;
    $('fe-mirror').textContent = md + ' ';
    $('fe-count').textContent = t('formFieldCount', { n: Form.cells(md).length });
  }
  // 커서가 키보드나 아래 버튼 줄에 가리면 보이게 올림
  function reveal() {
    const page = $('form-edit'), range = document.createRange(), at = $('fe-content').selectionEnd;
    range.setStart($('fe-mirror').firstChild, at);
    range.setEnd($('fe-mirror').firstChild, at + 1);
    const { bottom } = range.getBoundingClientRect(), limit = $('fe-bar').getBoundingClientRect().top;
    if (bottom + 12 > limit) page.scrollTop += bottom + 12 - limit;
  }
  function put(md, start, end) {
    const content = $('fe-content');
    content.value = md;
    grow();
    content.focus({ preventScroll: true });
    content.setSelectionRange(start, end);
    reveal();
  }
  function add(kind) {
    const content = $('fe-content');
    // 글 칸을 누른 적이 없으면 맨 끝에서 누른 것으로
    const v = Form.addCell(content.value, editing.typed ? content.selectionEnd : content.value.length, kind, t('cellName_' + kind));
    put(v.text, v.start, v.end);
  }
  // 이름이 비면 첫 줄을 이름으로. 둘 다 비었거나 바뀐 것이 없으면 저장 없이 닫기
  function saveEdit() {
    const { x, look, shown } = editing, close = () => $('form-edit').close();
    const content = x && $('fe-content').value === shown ? x.content : $('fe-content').value; // 화면에서 `:`만 붙은 것은 고친 것이 아님
    const name = $('fe-name').value.trim() || Search.titleOf(content);
    if (!name && !content.trim()) return close();
    try {
      if (x && Api.getTemplate(x.id)) {
        // 바꾼 것만 → 나중 버전에서 추가된 색·아이콘 이름을 덮어쓰지 않게
        const old = { name: x.name, content: x.content, ...Look.ofTemplate(x) };
        const patch = Object.fromEntries(Object.entries({ name, content, ...look }).filter(([k, v]) => v !== old[k]));
        if (Object.keys(patch).length) Api.updateTemplate(x.id, patch);
      } else Api.createTemplate({ name, content, ...look }); // 고치는 사이 다른 기기에서 지웠어도 적은 글은 남김
    } catch { $('fe-msg').textContent = t('storageFull'); return; }
    close();
  }
  function share() {
    const content = $('fe-content').value, name = $('fe-name').value.trim() || Search.titleOf(content), msg = el('p', 'tpl-status');
    msg.setAttribute('aria-live', 'polite');
    panel(t('tplShare'), text(t('tplShareNote')), msg, button('pill dark tall', () => Templates.share({ name, content }, msg), '', t('tplShare')));
  }

  // pick(양식) = 고른 양식으로 쓰기, blank() = 빈 종이, managing = 관리부터 (홈의 [양식 편집])
  function open(pickForm, blank, managing = false) {
    onPick = pickForm;
    onBlank = blank;
    manage = managing;
    if (!$('forms').open) $('forms').showModal();
    draw();
    $('forms-scroll').scrollTop = 0;
  }
  function init(tintBar) {
    const content = $('fe-content');
    $('forms-close').append(Look.icon('x'));
    $('forms-manage').onclick = () => { manage = !manage; draw(); };
    $('forms-blank').onclick = () => pick(onBlank);
    $('forms-new').onclick = () => edit();
    $('fe-back').append(Look.icon('back'));
    $('fe-back').onclick = () => $('form-edit').close();
    $('fe-save').onclick = saveEdit;
    $('fe-share').onclick = share;
    $('fe-look').onclick = () => pickLook(() => editing.look, v => { editing.look = { ...editing.look, ...v }; paintEdit(); });
    $('form-edit').addEventListener('close', () => { tintBar(); draw(); });
    $('panel').onclick = e => { if (Look.outside(e, $('panel'))) closePanel(); };
    content.onfocus = () => { editing.typed = true; };
    content.oninput = grow;
    content.addEventListener('beforeinput', e => {
      const v = e.inputType === 'insertLineBreak' && e.cancelable && Form.enterAfterName(content.value, content.selectionStart, content.selectionEnd);
      if (v) { e.preventDefault(); put(v.text, v.at, v.at); }
    });
    for (const b of $('fe-bar').querySelectorAll('[data-kind]')) {
      b.append(Look.icon('plus', 18), t('cell_' + b.dataset.kind));
      b.onmousedown = e => e.preventDefault(); // 누를 때 키보드가 내려갔다 올라오지 않게
      b.onclick = () => add(b.dataset.kind);
    }
    addEventListener('resize', () => { if ($('forms').open) place(); });
    window.visualViewport?.addEventListener('resize', () => { if (document.activeElement === content) reveal(); });
    Api.onTemplatesChange(draw);
  }

  return { init, open, pickLook, sendAi, layout };
})();
