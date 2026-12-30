// 폰 홈: 색 타일 목록 · 아래에 겹친 양식 종이 · 왼쪽 서랍 · 정렬 · 검색 (앱 home.dart와 같은 규칙, 기준은 design/v2/SPEC.md 5번)
// 720px보다 넓은 화면(PC)은 memo.js의 카드 목록 그대로
const Home = (() => {
  const t = (k, v) => I18n.t(k, v);
  const $ = id => document.getElementById(id);
  const SORTS = { updated: 'sortUpdated', folder: 'sortFolder', created: 'sortCreated' };
  const HOME_FORMS = 4; // 홈에 보이는 양식 수 (사용자 결정 2026-12-28)
  let d = null, searching = false; // d = memo.js가 넘겨준 것들
  let folded = false, travel = 0; // 목록을 내려서 잠깐 접힘 · 한쪽으로 이어서 움직인 거리. 버튼으로 접은 것은 ui.formsClosed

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
      : new Intl.DateTimeFormat(I18n.lang, { year: 'numeric', month: 'long' }).format(x);
  }
  // 줄 오른쪽: 오늘·어제는 시각 (검색은 묶음 제목이 없어 "오늘"·"어제"), 그 전은 날짜
  function when(date, inSearch, now = new Date()) {
    if (isSeedTime(date)) return '';
    const x = new Date(date);
    if (daysAgo(x, now) <= 1) return inSearch ? dayLabel(date, now) : new Intl.DateTimeFormat(I18n.lang, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(x);
    return new Intl.DateTimeFormat(I18n.lang, x.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { dateStyle: 'short' }).format(x);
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
    const { ui } = d, hidden = d.isHidden(m), look = Look.ofMemo(m, tpl);
    const fields = tpl && !searching && !hidden ? Form.parse(tpl.content, m.content) : null;
    const tile = Look.paint(el('span', 'tile', Look.glyph(look.icon, 24)), look);
    const title = el('span', 'h-title', marked(el('span', 'h-clip'), d.displayTitle(m), query));
    if (showPin && m.pinned) title.append(named(el('span', 'h-mini', Look.icon('pin', 15)), t('pin')));

    const line = el('span', 'h-line');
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

    const side = el('span', 'h-side', el('span', '', when(ui.sort === 'created' && !searching ? m.created_at : m.updated_at, searching)));
    if (folder) side.append(el('span', 'h-folder', Look.folderIcon(folder, 14), el('span', 'h-clip', folder.name)));
    const b = el('button', 'memo-item home-row', tile, el('span', 'h-main', title, line), side);
    b.dataset.id = m.id;
    return b;
  }

  function renderList() {
    const { ui, filters } = d, all = d.visible(), folders = Api.listFolders(), query = searching ? filters.query.trim() : '';
    const tpls = new Map(Api.all('templates').map(x => [x.id, x])); // 지운 양식도 포함 (그 양식으로 쓴 메모의 색을 계속 보여 줌)
    const grouped = !searching && ui.sort === 'folder' && !filters.folder && folders.length > 0;
    // 검색은 폴더와 상관없이 전체에서 (넣어 둔 메모를 못 찾는 일 방지). 아무것도 안 골랐으면 빈 화면
    const asked = query || filters.tag || filters.from || filters.to || filters.source;
    let memos = searching ? (asked ? Search.filter(all, { ...filters, folder: null }) : []) : Search.filter(all, { folder: filters.folder });
    if (!searching && ui.sort !== 'updated') memos = memos.sort((a, b) => (b.pinned - a.pinned) || b.created_at.localeCompare(a.created_at));

    const make = m => d.swipeRow(m, row(m, tpls.get(m.template_id), !filters.folder && !grouped && !searching && folders.find(f => f.id === m.folder_id), query, grouped || searching));
    const out = [];
    if (grouped) {
      const closed = new Set(ui.closedFolders);
      for (const g of byFolder(memos, folders)) {
        const id = g.folder?.id ?? '', open = !closed.has(id);
        const b = button('h-group', () => { closed.delete(id) || closed.add(id); ui.closedFolders = [...closed]; d.saveUi(); d.renderList(); }, '',
          Look.folderIcon(g.folder, 20), el('span', 'h-clip', g.folder?.name ?? t('folderNone')), el('small', '', g.memos.length), Look.icon('down', 18));
        b.setAttribute('aria-expanded', open);
        out.push(el('li', '', b), ...(open ? g.memos.map(make) : []));
      }
    } else {
      let last = null;
      for (const m of memos) {
        const label = searching ? null : m.pinned ? t('pin') : dayLabel(ui.sort === 'created' ? m.created_at : m.updated_at);
        if (label !== last) out.push(el('li', 'h-day', last = label));
        out.push(make(m));
      }
    }
    $('memo-list').replaceChildren(...out);
    $('empty-list').hidden = memos.length > 0 || (searching && !asked);
    $('empty-list').textContent = searching ? t('emptySearch') : all.length ? t('emptyFolderPhone') : t('emptyList');
    $('home-title').textContent = Api.getFolder(filters.folder)?.name ?? t('folderAll');
    renderSheets();
    if ($('drawer').open) renderDrawer();
  }

  // ---------- 아래에 겹친 양식 종이 (맨 앞 흰 종이 = 양식 없이 쓰기). 첫 양식이 맨 위 ----------
  // 홈에 보이는 양식 수. 낮은 화면이나 큰 글자에서는 목록이 화면 절반은 남게 줄임
  function homeForms() {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return Math.max(0, Math.min(HOME_FORMS, Math.floor((innerHeight / 2 - 5.5 * rem) / (3 * rem))));
  }
  function renderSheets() {
    const list = Api.listTemplates().slice(0, homeForms());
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
    fold(folded && $('memo-list').childElementCount > 0);
  }
  // 동그라미 + 아래 이름. 이름은 fold가 채움
  const act = (className, icon, onclick) => button(`sheet-act ${className}`, onclick, '', el('i', '', Look.icon(icon, 22)), el('span'));
  function fold(on) {
    folded = on;
    const box = $('sheets'), forms = box.querySelectorAll('button.sheet'), shut = on || !!d.ui.formsClosed;
    const edit = box.querySelector('.sheet-edit'), toggle = box.querySelector('.sheet-fold'), clip = box.querySelector('.sheet-write .h-clip');
    box.classList.toggle('folded', shut);
    document.body.classList.toggle('forms-closed', !!d.ui.formsClosed);
    forms.forEach(b => { b.inert = shut; });
    edit.hidden = shut && forms.length > 0; // 홈에 보일 양식이 없으면 편집만
    toggle.hidden = !forms.length;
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
    d.ui.formsClosed = !(folded || d.ui.formsClosed);
    d.saveUi();
    travel = 0;
    fold(false);
  }
  // 목록을 내리면 양식 종이를 접고, 올리면 다시 펼침. 끝에서 튕기는 것(아이폰)과 조금 흔들리는 것은 무시
  function watchScroll(box) {
    let last = 0;
    box.addEventListener('scroll', () => {
      const at = Math.max(0, Math.min(box.scrollTop, box.scrollHeight - box.clientHeight)), dy = at - last;
      last = at;
      if (!dy || !d.narrow.matches || d.ui.formsClosed) return;
      travel = Math.sign(dy) === Math.sign(travel) ? travel + dy : dy;
      if (Math.abs(travel) >= 24 && folded !== travel > 0) fold(travel > 0);
    }, { passive: true });
  }

  // ---------- 왼쪽 서랍: 전체 → 폴더들 → 새 폴더, 맨 아래 휴지통 · 로그인 · 설정 ----------
  function show(folder) {
    d.filters.folder = folder;
    $('drawer').close();
    $('sidebar').scrollTop = 0;
    fold(false);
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
  function setSearching(on) {
    searching = on;
    document.body.classList.toggle('searching', on);
    $('search').value = d.filters.query = '';
    if (!on) { d.filters.tag = null; $('f-reset').click(); }
    fold(false);
    d.renderTags(); d.renderList();
    if (on) $('search').focus();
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
    const steps = backSteps(history, () => (d.narrow.matches ? searching + editing() + open.length : 0), () => {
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

  // 폭이나 언어가 바뀌면: 메뉴(⋯)는 폰에서 서랍 안 ⚙로, 검색 안내 글도 폰용으로
  function layout() {
    const phone = d.narrow.matches;
    if (!phone) {
      $('topbar').append($('menu'));
      if ($('drawer').open) $('drawer').close();
      if (searching) setSearching(false);
    } else renderDrawer();
    $('search').placeholder = t(phone ? 'searchHint' : 'searchPlaceholder');
    renderSort();
  }

  function init(deps) {
    d = deps;
    if (!SORTS[d.ui.sort]) d.ui.sort = 'updated';
    for (const [id, icon] of [['btn-drawer', 'menu'], ['btn-search', 'search'], ['btn-search-close', 'x']]) $(id).append(Look.icon(icon));
    $('sort').firstElementChild.append(Look.icon('sort'));
    $('menu').firstElementChild.append(Look.icon('gear'));
    $('btn-drawer').onclick = () => { renderDrawer(); $('drawer').showModal(); };
    $('drawer').onclick = e => { if (e.target === $('drawer')) $('drawer').close(); }; // 바깥(어두운 곳)
    $('drawer').addEventListener('close', () => { $('menu').open = false; });
    // ⚙ 안에서 고르면 서랍도 닫힘 (여러 번 누르는 글자 크기만 빼고)
    $('menu').addEventListener('click', e => { if ($('drawer').open && e.target.closest('.menu-panel button:not(#btn-font-down):not(#btn-font-up)')) $('drawer').close(); });
    $('btn-search').onclick = () => setSearching(true);
    $('btn-search-close').onclick = () => setSearching(false);
    document.addEventListener('click', e => { if (!$('sort').contains(e.target)) $('sort').open = false; });
    $('tpl-dialog').addEventListener('close', () => { if (d.narrow.matches) renderSheets(); }); // 양식을 만들거나 고쳤을 수 있음
    $('forms').addEventListener('close', () => { if (d.narrow.matches) d.renderList(); });
    Api.onTemplatesChange(() => { if (d.narrow.matches) d.renderList(); });
    addEventListener('resize', () => { if (d.narrow.matches) renderSheets(); });
    d.narrow.addEventListener('change', () => { layout(); d.renderList(); });
    watchScroll($('sidebar'));
    watchBack();
    layout();
  }

  return { init, renderList, layout, setSearching, get searching() { return searching; }, dayLabel, when, byFolder, previewOf, homeForms, backSteps };
})();
