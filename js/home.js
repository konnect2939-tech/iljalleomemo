// 목록: 색 타일 목록 · 아래에 겹친 양식 종이 · 왼쪽 서랍 · 정렬 · 검색 (앱 home.dart와 같은 규칙, 기준은 design/v2/SPEC.md 5번)
// PC는 같은 목록이 왼쪽 칸에 늘 보임 (사용자 결정 2026-12-31). 다른 점은 검색창이 늘 보이는 것과 폰의 뒤로 가기뿐
const Home = (() => {
  const t = (k, v) => I18n.t(k, v);
  const $ = id => document.getElementById(id);
  const SORTS = { updated: 'sortUpdated', folder: 'sortFolder', created: 'sortCreated' };
  const HOME_FORMS = 4; // 홈에 보이는 양식 수 (사용자 결정 2026-12-28)
  let d = null, on = false, finding = false; // d = memo.js가 넘겨준 것들, on = 검색 화면, finding = 목록이 검색 결과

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
  const named = (e, label) => { e.setAttribute('role', 'img'); e.setAttribute('aria-label', label); return e; };

  // ---------- 순수 규칙 (테스트) ----------
  const formats = new Map(); // 날짜 형식은 만드는 데 오래 걸려서 다시 씀 (메모가 많을 때)
  function format(options, x) {
    const key = I18n.lang + JSON.stringify(options);
    if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat(I18n.lang, options));
    return formats.get(key).format(x);
  }
  const isSeedTime = date => date.startsWith('2000-01-01');
  const day = x => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const daysAgo = (x, now) => Math.round((day(now) - day(x)) / 864e5); // 달력 날짜 기준 (서머타임에도 맞게)
  // 묶음 제목: 오늘 / 어제 / 이번 달 / 2026년 11월. 안 고친 예시의 가짜 시각(2000년)은 "예시"
  function dayLabel(date, now = new Date()) {
    if (isSeedTime(date)) return t('dayExample');
    const x = new Date(date), n = daysAgo(x, now);
    if (n <= 0) return t('dayToday');
    if (n === 1) return t('dayYesterday');
    return x.getFullYear() === now.getFullYear() && x.getMonth() === now.getMonth() ? t('dayThisMonth')
      : format({ year: 'numeric', month: 'long' }, x);
  }
  // 줄 오른쪽: 오늘·어제는 시각 (검색은 묶음 제목이 없어 "오늘"·"어제"), 그 전은 날짜
  function when(date, inSearch, now = new Date()) {
    if (isSeedTime(date)) return '';
    const x = new Date(date);
    if (daysAgo(x, now) <= 1) return inSearch ? dayLabel(date, now) : format({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, x);
    return format(x.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { dateStyle: 'short' }, x);
  }
  // 폴더별 묶음: 서랍 순서대로, 폴더 없는 메모(지웠거나 못 받은 폴더 포함)는 맨 아래. 빈 폴더는 뺌
  function byFolder(memos, folders) {
    const ids = new Set(folders.map(f => f.id));
    return [...folders.map(f => ({ folder: f, memos: memos.filter(m => m.folder_id === f.id) })),
      { folder: null, memos: memos.filter(m => !ids.has(m.folder_id)) }].filter(g => g.memos.length);
  }
  const bodyLines = plain => plain.split('\n').map(l => l.trim()).filter(Boolean).slice(1);
  // 둘째 줄: 제목 다음 첫 줄. #태그는 따로 보여 주므로 뺌
  const previewOf = plain => bodyLines(plain).map(l => l.replace(/(^|\s)#[\p{L}\p{N}_\-/]+/gu, '').trim()).find(Boolean) ?? '';

  // ---------- 목록 ----------
  function marked(e, text, query) {
    let at = 0;
    for (const [s, end] of query ? Search.hitRanges(text, query) : []) {
      e.append(text.slice(at, s), el('mark', '', text.slice(s, at = end)));
    }
    e.append(text.slice(at));
    return e;
  }

  function row(m, tpl, folder, query, showPin) {
    const { ui } = d, searching = finding, hidden = d.isHidden(m), look = Look.ofMemo(m, tpl);
    const date = when(ui.sort === 'created' && !searching ? m.created_at : m.updated_at, searching);
    const inFolder = () => el('span', 'h-folder', Look.folderIcon(folder, 14), el('span', 'h-clip', folder.name));
    const fields = tpl && !searching && !hidden ? Form.parse(tpl.content, m.content) : null;
    const tile = Look.paint(el('span', 'tile', Look.glyph(look.icon, 24)), look);
    const title = el('span', 'h-title', marked(el('span', 'h-clip'), d.displayTitle(m), query));
    if (showPin && m.pinned) title.append(named(el('span', 'h-mini', Look.icon('pin', 15)), t('pin')));

    const line = el('span', 'h-line');
    const done = (...side) => {
      const b = el('button', 'memo-item home-row', tile, el('span', 'h-main', title, line), ...side);
      b.dataset.id = m.id;
      return b;
    };
    // 폰: 제목 아래에 날짜 · 폴더 · 태그만, 늘 한 줄 (사용자 결정 2027-01-02). 검색은 찾은 글이 보여야 해서 아래처럼
    if (d.narrow.matches && !searching) {
      if (m.locked) title.append(named(el('span', 'h-mini', Look.icon('lock', 15)), t('lockOn')));
      if (date) line.append(el('span', 'h-date', date));
      if (folder) line.append(inFolder());
      if (!hidden && m.tags.length) line.append(el('span', 'h-clip', m.tags.map(x => '#' + x).join(' ')));
      return done();
    }
    if (m.locked) line.append(named(el('span', 'h-mini', Look.icon('lock', 16)), t('lockOn')));
    const filled = fields?.filter(f => f.filled).length;
    if (fields && filled < fields.length) { // 다 채우면 숨김
      const n = fields.length;
      line.append(named(el('span', 'bars', ...fields.slice(0, 12).map((_, i) => el('i', i < filled ? 'on' : ''))),
        filled ? t('formSome', { n, m: filled }) : t('formNone', { n })));
    }
    if (!hidden && !searching && m.tags[0]) line.append(el('span', 'h-tag', '#' + m.tags[0]));
    const plain = hidden ? '' : Search.plain(m.content);
    const second = hidden ? t('lockedSnippet')
      : fields ? Search.plain(Form.preview(fields)).replace(/\n/g, ' ')
      : (query && bodyLines(plain).find(l => Search.hitRanges(l, query).length)) || previewOf(plain);
    if (second) line.append(marked(el('span', 'h-second'), second, query));

    const side = el('span', 'h-side', el('span', '', date));
    if (folder) side.append(inFolder());
    return done(side);
  }

  // 바뀐 것만 갈아 끼움: 그대로인 줄은 화면에서 건드리지 않음 (사용자 결정 2027-01-01)
  function swap(box, next) {
    const keep = new Set(next);
    [...box.children].forEach(e => { if (!keep.has(e)) e.remove(); });
    next.forEach((e, i) => { if (box.children[i] !== e) box.insertBefore(e, box.children[i] ?? null); });
  }
  let drawn = new Map(); // 목록에 그려 둔 줄. 열쇠 = 그 줄에 보이는 것을 정하는 값 모두

  function renderList() {
    const { ui, filters } = d, all = d.visible(), folders = Api.listFolders();
    // PC는 검색창만 누르고 아직 안 골랐으면 목록이 그대로 보임
    const asked = filters.query.trim() || filters.tag || filters.from || filters.to || filters.source;
    const searching = finding = on && (d.narrow.matches || !!asked), query = searching ? filters.query.trim() : '';
    const tpls = new Map(Api.all('templates').map(x => [x.id, x])); // 지운 양식도 포함 (그 양식으로 쓴 메모의 색을 계속 보여 줌)
    const grouped = !searching && ui.sort === 'folder' && !filters.folder && folders.length > 0;
    // 검색은 폴더와 상관없이 전체에서 (넣어 둔 메모를 못 찾는 일 방지). 아무것도 안 골랐으면 빈 화면
    let memos = searching ? (asked ? Search.filter(all, { ...filters, folder: null }) : []) : Search.filter(all, { folder: filters.folder });
    if (!searching && ui.sort !== 'updated') memos = memos.sort((a, b) => (b.pinned - a.pinned) || b.created_at.localeCompare(a.created_at));

    const next = new Map(), today = new Date().toDateString();
    const reuse = (key, make) => {
      key = JSON.stringify([key, I18n.lang, today]);
      const e = (!next.has(key) && drawn.get(key)) || make();
      next.set(key, e);
      return e;
    };
    const make = m => {
      const tpl = tpls.get(m.template_id), folder = !filters.folder && !grouped && !searching && folders.find(f => f.id === m.folder_id), showPin = grouped || searching;
      return reuse([m, d.isHidden(m), tpl, folder, query, showPin, searching, ui.sort, d.narrow.matches], () => d.swipeRow(m, row(m, tpl, folder, query, showPin)));
    };
    const out = [];
    if (grouped) {
      const closed = new Set(ui.closedFolders);
      for (const g of byFolder(memos, folders)) {
        const id = g.folder?.id ?? '', open = !closed.has(id);
        out.push(reuse([g.folder, g.memos.length, open], () => {
          const b = button('h-group', () => { const now = new Set(ui.closedFolders); now.delete(id) || now.add(id); ui.closedFolders = [...now]; d.saveUi(); d.renderList(); }, '',
            Look.folderIcon(g.folder, 20), el('span', 'h-clip', g.folder?.name ?? t('folderNone')), el('small', '', g.memos.length), Look.icon('down', 18));
          b.setAttribute('aria-expanded', open);
          return el('li', '', b);
        }), ...(open ? g.memos.map(make) : []));
      }
    } else {
      let last = null;
      for (const m of memos) {
        const label = searching ? null : m.pinned ? t('pin') : dayLabel(ui.sort === 'created' ? m.created_at : m.updated_at);
        if (label !== last) out.push(reuse(last = label, () => el('li', 'h-day', label)));
        out.push(make(m));
      }
    }
    swap($('memo-list'), out);
    drawn = next;
    // PC: 오른쪽에 열린 메모. 표시만 옮김
    const was = $('memo-list').querySelector('[aria-current]'), now = ui.currentId && $('memo-list').querySelector(`[data-id="${CSS.escape(ui.currentId)}"]`);
    if (was !== now) { was?.removeAttribute('aria-current'); now?.setAttribute('aria-current', 'true'); }
    $('empty-list').hidden = memos.length > 0 || (searching && !asked);
    $('empty-list').textContent = searching ? t('emptySearch') : all.length ? t('emptyFolderPhone') : t('emptyList');
    $('home-title').title = $('home-title').textContent = Api.getFolder(filters.folder)?.name ?? t('folderAll');
    renderSheets();
    if ($('drawer').open) renderDrawer();
  }

  // ---------- 3칸 화면의 너비 (rem). 끌어서 바꾼 너비는 이 기기에만 저장 ----------
  const COL = 25, COL_MIN = 17; // 양식 칸, 목록 칸: 기본 400px, 최소 272px (더 좁으면 윗줄의 "전체"가 잘림)
  const MEMO = 40, MEMO_MIN = 30; // 메모 칸에 남길 너비: 기본 640px, 직접 끌면 480px까지
  // 지금 창에 맞는 두 칸의 너비. 모자라면 두 칸을 같은 비율로 줄임 (저장한 값은 그대로라 창을 키우면 돌아옴)
  function columns(win, saved) {
    const { forms, list } = saved ?? { forms: COL, list: COL };
    const room = win - (saved ? MEMO_MIN : MEMO) - 2 * COL_MIN, over = forms + list - 2 * COL_MIN;
    const k = over > room ? room / over : 1;
    return { forms: COL_MIN + (forms - COL_MIN) * k, list: COL_MIN + (list - COL_MIN) * k };
  }
  // 선 하나를 옮긴 뒤의 두 칸. 양식을 넓히다 자리가 모자라면 목록이 줄어듦
  function resizeColumn(win, from, key, to) {
    const both = win - MEMO_MIN, max = both - (key === 'forms' ? COL_MIN : from.forms);
    const size = Math.min(max, Math.max(COL_MIN, to));
    return key === 'forms' ? { forms: size, list: Math.min(from.list, both - size) } : { forms: from.forms, list: size };
  }
  const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
  function fitColumns(ui) {
    if (!wide()) return;
    const now = columns(innerWidth / rem(), ui.cols);
    for (const key of ['forms', 'list']) {
      document.body.style.setProperty(`--col-${key}`, `${now[key]}rem`);
      const grip = $(`grip-${key}`), max = resizeColumn(innerWidth / rem(), now, key, Infinity)[key];
      for (const [name, v] of [['min', COL_MIN], ['max', max], ['now', now[key]]]) grip.setAttribute(`aria-value${name}`, Math.round(v * rem()));
    }
  }
  function initGrip(key) {
    const grip = $(`grip-${key}`);
    const now = () => columns(innerWidth / rem(), d.ui.cols);
    const set = cols => { d.ui.cols = cols; dispatchEvent(new Event('resize')); }; // 창 크기가 바뀐 것과 같이 다시 맞춤
    let start = null;
    grip.onpointerdown = e => {
      if (e.button) return;
      e.preventDefault(); // 글자가 선택되지 않게
      grip.setPointerCapture(e.pointerId);
      start = { x: e.clientX, cols: now() };
    };
    grip.onpointermove = e => { if (start && e.clientX !== start.x) set(resizeColumn(innerWidth / rem(), start.cols, key, start.cols[key] + (e.clientX - start.x) / rem())); };
    grip.onlostpointercapture = () => { start = null; d.saveUi(); };
    const reset = () => { set(null); d.saveUi(); };
    grip.ondblclick = reset;
    grip.onkeydown = e => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!step && e.key !== 'Enter') return;
      e.preventDefault();
      if (!step) return reset();
      set(resizeColumn(innerWidth / rem(), now(), key, now()[key] + step));
      d.saveUi();
    };
  }

  // ---------- 아래에 겹친 양식 종이 (맨 앞 흰 종이 = 양식 없이 쓰기). 첫 양식이 맨 위 ----------
  // 홈에 보이는 양식 수. 낮은 화면이나 큰 글자에서는 목록이 화면 절반은 남게 줄임
  function homeForms() {
    return Math.max(0, Math.min(HOME_FORMS, Math.floor((innerHeight / 2 - 5.5 * rem()) / (3 * rem()))));
  }
  const wide = () => document.body.classList.contains('cols3'); // 3칸 화면 (memo.js fit). 양식 칸이 따로 있어 모두 보이고 접지 않음
  let sheetsKey = '';
  function renderSheets() {
    const list = Api.listTemplates().slice(0, wide() ? undefined : homeForms());
    const key = JSON.stringify([list, wide(), I18n.lang, d.ui.fontScale, innerWidth, innerHeight]);
    if (key === sheetsKey) return; // 그대로면 건드리지 않음
    sheetsKey = key;
    const front = el('div', 'sheet sheet-front',
      button('sheet-write', () => d.newMemo(), '', el('span', 'h-clip', t('homeHint'))),
      el('div', 'sheet-acts', act('sheet-edit', 'pen', d.editForms), act('sheet-fold', 'down', toggleForms)));
    $('sheets').replaceChildren(...list.map((x, i) => {
      const look = Look.ofTemplate(x);
      const b = Look.paint(button('sheet', () => d.useTemplate(x), '', el('span', 'h-clip', x.name), Look.glyph(look.icon, 26)), look);
      b.style.setProperty('--i', i);
      return b;
    }), front);
    document.body.style.setProperty('--forms', list.length);
    fold();
  }
  // 동그라미 + 아래 이름. 이름은 fold가 채움
  const act = (className, icon, onclick) => button(`sheet-act ${className}`, onclick, '', el('i', '', Look.icon(icon, 22)), el('span'));
  function fold() {
    const box = $('sheets'), forms = box.querySelectorAll('button.sheet'), shut = !!d.ui.formsClosed && !wide();
    const edit = box.querySelector('.sheet-edit'), toggle = box.querySelector('.sheet-fold'), clip = box.querySelector('.sheet-write .h-clip');
    box.classList.toggle('folded', shut);
    document.body.classList.toggle('forms-closed', shut);
    forms.forEach(b => { b.inert = shut; });
    edit.hidden = shut && forms.length > 0; // 홈에 보일 양식이 없으면 편집만
    toggle.hidden = !forms.length || wide();
    // 이름이 길어 "메모 작성"이 잘리면 짧은 이름으로, 그래도 좁으면 두 줄로
    for (const short of ['', 'Short']) {
      edit.closest('.sheet-front').classList.toggle('short', !!short);
      for (const [b, key] of [[edit, 'formsEdit'], [toggle, shut ? 'formsShow' : 'formsHide']]) {
        b.lastChild.textContent = t(key + short);
        b.setAttribute('aria-label', t(key));
      }
      if (clip.scrollWidth <= clip.clientWidth) break;
    }
  }
  // 버튼으로 접고 펴기. 접으면 다시 펼 때까지 접힌 채로 (이 기기에만 저장)
  function toggleForms() {
    d.ui.formsClosed = !d.ui.formsClosed;
    d.saveUi();
    fold();
  }

  // ---------- 왼쪽 서랍: 전체 → 폴더들 → 새 폴더, 맨 아래 휴지통 · 로그인 · 설정 ----------
  function show(folder) {
    d.filters.folder = folder;
    $('drawer').close();
    $('sidebar').scrollTop = 0;
    d.renderList();
  }
  function renderDrawer() {
    const all = d.visible(), now = d.filters.folder ?? null;
    const pick = (e, on) => { if (on) e.setAttribute('aria-current', 'true'); return e; };
    $('drawer-list').replaceChildren(
      pick(button('drawer-all', () => show(null), '', el('span', 'h-clip', t('folderAll')), el('span', '', all.length)), !now),
      ...Api.listFolders().map(f => el('div', 'drawer-row',
        pick(button('drawer-folder', () => show(f.id), '', Look.folderIcon(f, 42, true), el('span', 'h-clip', f.name),
          el('span', 'drawer-count', all.filter(m => m.folder_id === f.id).length)), now === f.id),
        button('drawer-more', async () => { await Folders.manage(f, d.renderList); d.renderList(); }, `${f.name} · ${t('folderManage')}`, Look.icon('more', 22)))),
      button('drawer-folder', async () => { const f = await Folders.create(); if (f) show(f.id); }, '',
        el('span', 'drawer-plus', Look.icon('plus', 20)), el('span', 'h-clip', t('folderNew'))));
    const go = (icon, label, run) => button('drawer-pill', () => { $('drawer').close(); run(); }, '', Look.icon(icon, 22), el('span', 'h-clip', label));
    $('drawer-foot').replaceChildren(go('trash', t('trash'), () => Trash.open()),
      go('user', Auth.user() ? t('authAccountTitle') : t('authTitle'), () => $('btn-auth').click()), $('menu'));
  }

  // ---------- 윗줄: 정렬 · 검색 ----------
  function setSearching(next) {
    if (next && on) return $('search').select();
    on = next;
    document.body.classList.toggle('searching', on);
    $('search').value = d.filters.query = '';
    if (!on) { d.filters.tag = null; $('f-reset').click(); }
    d.renderTags(); d.renderList();
    if (on) $('search').focus(); else $('search').blur();
  }
  function renderSort() {
    $('sort-panel').replaceChildren(...Object.entries(SORTS).map(([key, label]) => {
      const on = d.ui.sort === key;
      const b = button('', () => { d.ui.sort = key; d.saveUi(); $('sort').open = false; renderSort(); d.renderList(); }, '', t(label), on ? Look.icon('check', 20) : '');
      b.setAttribute('aria-pressed', on);
      return b;
    }));
  }

  // ---------- 폰의 뒤로 가기: 열린 화면(검색 · 메모 · 창) 하나마다 방문 기록 한 칸 → 맨 위 하나만 닫힘 ----------
  function backSteps(history, count, closeTop) {
    let moving = false; // 화면의 버튼으로 닫아서 남은 칸을 되돌리는 중
    const depth = () => history.state?.layers ?? 0;
    function sync() {
      if (moving) return;
      const n = count(), extra = depth() - n;
      if (extra > 0) { moving = true; history.go(-extra); }
      for (let i = depth() + 1; i <= n; i++) history.pushState({ layers: i }, '');
    }
    function onPop() {
      if (!moving) for (let i = count() - depth(); i > 0; i--) closeTop();
      moving = false;
      sync();
    }
    return { sync, onPop };
  }
  function watchBack() {
    const dialogs = [...document.querySelectorAll('dialog')], editing = () => document.body.classList.contains('show-editor');
    let open = []; // 열린 창, 나중에 연 것이 뒤
    const steps = backSteps(history, () => (d.narrow.matches ? on + editing() + open.length : 0), () => {
      if (open.length) open.pop().close();
      else if (editing()) d.goBack();
      else setSearching(false);
    });
    // 어디서 열고 닫든 여기서 알아챔
    const watch = new MutationObserver(() => {
      open = [...open.filter(x => x.open), ...dialogs.filter(x => x.open && !open.includes(x))];
      steps.sync();
    });
    watch.observe(document.body, { attributeFilter: ['class'] });
    dialogs.forEach(x => watch.observe(x, { attributeFilter: ['open'] }));
    d.narrow.addEventListener('change', steps.sync);
    // 열어 둔 채 받은 공유 링크도 popstate가 옴 → 뒤로 가기가 아님
    addEventListener('popstate', () => { if (!location.hash.startsWith('#tpl=')) steps.onPop(); });
    steps.sync(); // 창을 연 채 새로 고친 경우
  }

  // 언어가 바뀌면 다시 그림. 메뉴(⚙)는 서랍 안에
  function layout() {
    renderDrawer();
    renderSort();
    $('search').placeholder = t(d.narrow.matches ? 'searchHint' : 'searchPlaceholder');
  }

  function init(deps) {
    d = deps;
    if (!SORTS[d.ui.sort]) d.ui.sort = 'updated';
    for (const [id, icon] of [['btn-drawer', 'menu'], ['btn-search', 'search'], ['btn-search-close', 'x']]) $(id).append(Look.icon(icon));
    $('sort').firstElementChild.append(Look.icon('sort'));
    $('menu').firstElementChild.prepend(Look.icon('gear'));
    $('btn-new').prepend(Look.icon('pen', 20));
    $('btn-new').onclick = () => d.newMemo();
    $('btn-drawer').onclick = () => { renderDrawer(); $('drawer').showModal(); };
    // 폰: 손으로 연 창은 showModal()이 첫 버튼에 :focus-visible을 켜도 테두리를 안 보임 (style.css .by-touch). 키보드를 쓰면 다시 보임
    for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => document.documentElement.classList.toggle('by-touch', type === 'pointerdown'), true);
    $('drawer').onclick = e => { if (e.target === $('drawer')) $('drawer').close(); }; // 바깥(어두운 곳)
    $('drawer').addEventListener('close', () => { $('menu').open = false; });
    // ⚙ 안에서 고르면 서랍도 닫힘 (여러 번 누르는 글자 크기만 빼고)
    $('menu').addEventListener('click', e => { if ($('drawer').open && e.target.closest('.menu-panel button:not(#btn-font-down):not(#btn-font-up)')) $('drawer').close(); });
    $('btn-search').onclick = () => setSearching(true);
    $('btn-search-close').onclick = () => setSearching(false);
    $('search').onfocus = () => { if (!on) setSearching(true); }; // PC: 늘 보이는 검색창
    // PC: 아무것도 안 찾고 다른 곳을 누르면 검색을 닫음 (폰은 뒤로 가기)
    document.addEventListener('click', e => { if (on && !finding && !d.narrow.matches && e.target.isConnected && !e.target.closest('#topbar, .filters, .tag-bar, dialog')) setSearching(false); });
    document.addEventListener('click', e => { if (!$('sort').contains(e.target)) $('sort').open = false; });
    $('tpl-dialog').addEventListener('close', renderSheets); // 양식을 받았을 수 있음
    $('forms').addEventListener('close', () => d.renderList());
    Api.onTemplatesChange(() => d.renderList());
    addEventListener('resize', renderSheets);
    d.narrow.addEventListener('change', () => { layout(); d.renderList(); });
    initGrip('forms');
    initGrip('list');
    watchBack();
    layout();
  }

  return { init, renderList, layout, setSearching, get searching() { return on; }, dayLabel, when, byFolder, previewOf, homeForms, backSteps, swap, fitColumns, columns, resizeColumn };
})();
