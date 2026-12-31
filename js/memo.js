// 메인 화면: 목록 · 편집기 · 단축키 · 화면 상태 복원
(() => {
  const $ = id => document.getElementById(id);
  const t = (k, v) => I18n.t(k, v);
  const UI_KEY = 'memo.v1.ui';
  const TASK_RE = /^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\])/gm;
  const THEMES = ['system', 'light', 'dark'];
  const narrow = matchMedia('(max-width: 720px)');
  // 메모 본문 폰트: 기본 = 기기 글꼴(내려받기 없음), 나머지는 고를 때만 받음 (오프라인이면 기본 글꼴로 보임)
  const SYSTEM_FONT = 'system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  const FONTS = {
    system: { css: SYSTEM_FONT },
    gangwon: { css: '"GangwonEduAll", ' + SYSTEM_FONT }, // 앱에 포함된 파일, 고를 때만 받음 (style.css @font-face)
    gothic: { css: '"Nanum Gothic", ' + SYSTEM_FONT, url: 'Nanum+Gothic:wght@400;700' },
    myeongjo: { css: '"Nanum Myeongjo", serif', url: 'Nanum+Myeongjo:wght@400;700' },
    round: { css: '"Gowun Dodum", ' + SYSTEM_FONT, url: 'Gowun+Dodum' },
    pen: { css: '"Nanum Pen Script", cursive', url: 'Nanum+Pen+Script' },
  };
  const loadedFonts = new Set();
  function loadFont(key) {
    const f = FONTS[key];
    if (!f?.url || loadedFonts.has(key)) return;
    loadedFonts.add(key);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${f.url}&display=swap`;
    document.head.append(link);
  }

  const readJson = key => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } };
  const ui = { currentId: null, mode: 'edit', lang: null, sort: 'updated', closedFolders: [], formsClosed: false, theme: 'system', fontScale: 1, fontFamily: 'system', ...readJson(UI_KEY) };
  const saveUi = () => localStorage.setItem(UI_KEY, JSON.stringify(ui));
  const current = () => (ui.currentId && Api.get(ui.currentId)) || null;
  const filters = { query: '', tag: null, from: '', to: '', source: '', folder: null };
  let saveTimer = null, dirty = false, toastTimer = null, mode = ui.mode; // mode = 지금 화면. 칸으로 쓰는 메모는 늘 편집부터라 ui.mode와 다를 수 있음

  // 보기 화면에 허용하는 것: md가 만드는 것 + <u>·<mark> 등 글자 꾸밈. 입력창·버튼·style은 막음 (받은 글이 가짜 로그인 창을 그리지 못하게)
  const SAFE_HTML = {
    ALLOWED_TAGS: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'a', 'img', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'mark', 'sub', 'sup', 'kbd', 'code', 'pre',
      'blockquote', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'details', 'summary', 'input'],
    ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'align', 'start', 'type', 'checked', 'disabled'],
    ALLOW_DATA_ATTR: false,
  };
  DOMPurify.addHook('afterSanitizeAttributes', n => {
    if (n.tagName === 'INPUT' && n.getAttribute('type') !== 'checkbox') { n.remove(); return; }
    if (n.tagName === 'A' && !n.getAttribute('href')?.startsWith('#memo:')) { n.target = '_blank'; n.rel = 'noopener noreferrer'; }
  });

  // ---------- 잠금 ----------
  // 잠긴 메모는 풀기 전까지 제목만 노출 (본문·태그는 목록·검색·추천에서 가림)
  const isHidden = m => m.locked && !Lock.isUnlocked();
  const visible = () => Api.list().map(m => (isHidden(m) ? { ...m, content: m.title, tags: [] } : m));
  const lockedCount = () => Api.list().filter(m => m.locked).length;

  // ---------- 표시용 ----------
  const displayTitle = m => m.title || t('untitled');
  function snippet(m) {
    const rest = m.content.split('\n').filter(l => l.trim()).slice(1).join('\n');
    return Search.plain(rest).replace(/\s+/g, ' ').slice(0, 120);
  }
  // 안 고친 안내 메모의 날짜(2000년, 목록 맨 아래로 보내는 용도)는 안 보여 줌
  const fmtDate = iso => iso.startsWith('2000-01-01') ? '' : new Intl.DateTimeFormat(I18n.lang, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
  const lineStart = (v, s) => (s ? v.lastIndexOf('\n', s - 1) + 1 : 0);

  function toast(msg, action) {
    const el = $('toast'), btn = $('toast-action');
    $('toast-msg').textContent = msg;
    btn.hidden = !action;
    if (action) {
      btn.textContent = action.label;
      btn.onclick = () => { el.classList.remove('show'); action.run(); };
    }
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), action ? 6000 : 2500);
  }

  function applyPrefs() {
    document.documentElement.dataset.theme = ui.theme;
    document.documentElement.style.setProperty('--font-scale', ui.fontScale);
    if (!FONTS[ui.fontFamily]) ui.fontFamily = 'system';
    loadFont(ui.fontFamily);
    document.documentElement.style.setProperty('--memo-font', FONTS[ui.fontFamily].css);
    document.querySelectorAll('[data-font]').forEach(b => b.setAttribute('aria-pressed', b.dataset.font === ui.fontFamily));
    $('btn-theme').textContent = `${t('theme')}: ${t('theme_' + ui.theme)}`;
    tintBar();
  }
  // 폰 상단 상태 표시줄 색 = 지금 보이는 윗줄 색 (홈과 편집 화면, 라이트/다크가 다름)
  const tintBar = () => { document.querySelector('meta[name="theme-color"]').content = getComputedStyle($(document.body.classList.contains('form-open') ? 'memo-pane' : 'topbar')).backgroundColor; };
  function showEditor(on) { document.body.classList.toggle('show-editor', on); tintBar(); }

  // ---------- 렌더링 ----------
  function renderTags() {
    const bar = $('tag-bar');
    const tags = Search.allTags(visible());
    bar.replaceChildren();
    bar.hidden = !tags.length;
    if (filters.tag && !tags.some(([g]) => g === filters.tag)) filters.tag = null;
    const chip = (label, value) => {
      const b = document.createElement('button');
      b.className = 'chip' + (filters.tag === value ? ' active' : '');
      b.textContent = label;
      b.setAttribute('aria-pressed', filters.tag === value);
      b.onclick = () => { filters.tag = filters.tag === value ? null : value; renderTags(); renderList(); };
      bar.append(b);
    };
    chip(t('allTags'), null);
    for (const [g, n] of tags) chip(`#${g} ${n}`, g);
  }

  // 폴더 줄: [전체 N] [📁 회사 N] … [✎](고른 폴더 관리) [＋](이 폴더에 새 메모) [+ 폴더]. 폴더는 선택 기능 (결정 0006)
  function renderFolders() {
    const bar = $('folder-bar');
    const all = visible();
    const folders = Api.listFolders();
    if (filters.folder && !folders.some(f => f.id === filters.folder)) filters.folder = null;
    const chip = (label, onclick, active = false, title = '') => {
      const b = document.createElement('button');
      b.className = 'chip' + (active ? ' active' : '');
      b.textContent = label;
      if (title) { b.title = title; b.setAttribute('aria-label', title); }
      if (active) b.setAttribute('aria-pressed', 'true');
      b.onclick = onclick;
      return b;
    };
    const pickFolder = id => () => { filters.folder = id; renderList(); };
    // 폴더 줄 모양: [아이콘] 이름 ……… 개수 (아이콘 색은 순서대로 번갈아)
    const folderChip = (f, i, active) => {
      const c = chip('', pickFolder(f.id), active);
      c.insertAdjacentHTML('afterbegin', `<svg class="folder-ico fc-${i % 5}" viewBox="0 0 25 24" aria-hidden="true"><g class="back" transform="translate(1.6 1.6)"><path d="${FOLDER_D[0]}"/><path d="${FOLDER_D[1]}"/></g><path class="front" d="${FOLDER_D[0]}"/><path class="front" d="${FOLDER_D[1]}"/></svg>`);
      const count = document.createElement('span');
      count.className = 'count';
      count.textContent = all.filter(m => m.folder_id === f.id).length;
      c.append(f.name, count);
      return c;
    };
    const add = chip(t('folderAdd'), async () => { const f = await Folders.create(); if (f) { filters.folder = f.id; renderList(); } });
    add.classList.add('add');
    bar.replaceChildren(
      chip(`${t('folderAll')} ${all.length}`, pickFolder(null), !filters.folder),
      ...folders.flatMap((f, i) => {
        const active = filters.folder === f.id;
        const c = folderChip(f, i, active);
        if (!active) return [c];
        // 고른 폴더는 같은 줄 오른쪽에 ✎ 관리 · ＋ 이 폴더에 새 메모 (newMemo가 고른 폴더에 넣음)
        const row = document.createElement('div');
        row.className = 'folder-row';
        row.append(c,
          chip('✎', async () => { await Folders.manage(f); renderList(); renderMeta(); }, false, t('folderManage')),
          chip('＋', () => newMemo(), false, t('folderNewMemo', { name: f.name })));
        return [row];
      }),
      add);
  }
  // 폴더 아이콘 모양 (뒷판 · 앞판) — 디자인 시안의 그림
  const FOLDER_D = [
    'M2.5 6.5a1.5 1.5 0 0 1 1.5-1.5h5l2 2h9a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5Z',
    'M2.5 10H21.5V18.5A1.5 1.5 0 0 1 20 20H4A1.5 1.5 0 0 1 2.5 18.5Z',
  ];

  // ---------- 스와이프 (터치): 오른쪽 → 🔒 잠금 · 📁 이동 · 🗑 삭제 버튼, 왼쪽 → 바로 고정 켜기/끄기 ----------
  // PC(마우스)는 편집 화면 ⋯ 메뉴에 같은 기능
  const TRIGGER = 72, reveal = () => (narrow.matches ? 222 : 206);
  let openRow = null;
  function closeRow() {
    if (!openRow) return;
    openRow.querySelector('.memo-item').style.transform = '';
    openRow.classList.remove('open');
    delete openRow.dataset.dir;
    openRow = null;
  }
  function bindSwipe(li, item, m) {
    const REVEAL = reveal();
    let x0 = 0, y0 = 0, dx = 0, id = null, dragging = false;
    item.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      x0 = e.clientX; y0 = e.clientY; dx = 0; id = e.pointerId; dragging = false;
    });
    item.addEventListener('pointermove', e => {
      if (e.pointerId !== id) return;
      const mx = e.clientX - x0, my = e.clientY - y0;
      if (!dragging) {
        if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { id = null; return; } // 세로 = 목록 스크롤
        if (Math.abs(mx) < 10) return;
        dragging = true;
        try { item.setPointerCapture(id); } catch { /* 이미 끝난 터치 */ }
        if (openRow && openRow !== li) closeRow();
        item.style.transition = 'none';
      }
      dx = Math.max(-REVEAL, Math.min(REVEAL, (li.classList.contains('open') ? REVEAL : 0) + mx));
      li.dataset.dir = dx < 0 ? 'left' : 'right';
      item.style.transform = `translateX(${dx}px)`;
    });
    const end = e => {
      if (e.pointerId !== id) return;
      id = null;
      if (!dragging) return;
      item.style.transition = '';
      item.swipedAt = Date.now(); // 손을 뗄 때 생기는 click은 무시
      if (dx <= -TRIGGER) { li.classList.remove('open'); item.style.transform = ''; togglePin(m.id); }
      else if (dx >= TRIGGER) { li.classList.add('open'); item.style.transform = `translateX(${REVEAL}px)`; openRow = li; }
      else { if (openRow === li) openRow = null; li.classList.remove('open'); item.style.transform = ''; delete li.dataset.dir; }
    };
    item.addEventListener('pointerup', end);
    item.addEventListener('pointercancel', end);
  }

  // 메모 한 줄 = 앞의 버튼(b) + 밀었을 때 뒤에서 보이는 버튼들 (키보드·스크린리더는 ⋯ 메뉴 사용)
  function swipeRow(m, b) {
    const make = (tag, cls, ...kids) => { const e = document.createElement(tag); e.className = cls; e.append(...kids); return e; };
    const face = (icon, emoji, label) => (narrow.matches ? [Look.icon(icon, 22), label] : [`${emoji}\n${label}`]);
    const act = (cls, kids, run) => { const x = make('button', cls, ...kids); x.tabIndex = -1; x.onclick = () => { closeRow(); run(); }; return x; };
    const acts = make('div', 'swipe-actions',
      act('swipe-lock', face('lock', '🔒', m.locked ? t('lockOff') : t('lockOn')), () => lockToggle(m.id)),
      act('swipe-move', face('folder', '📁', t('moveShort')), () => moveToFolder(m.id)),
      act('swipe-del', face('trash', '🗑', t('delete')), () => removeMemo(m.id)));
    const label = m.pinned ? t('unpin') : t('pin');
    const pin = make('div', 'swipe-pin', ...(narrow.matches ? [Look.icon('pin', 22), label] : ['📌 ' + label]));
    acts.setAttribute('aria-hidden', 'true');
    pin.setAttribute('aria-hidden', 'true');
    const li = make('li', 'swipe-row', acts, pin, b);
    b.onclick = () => {
      if (Date.now() - (b.swipedAt || 0) < 400) return;
      if (li.classList.contains('open')) return closeRow();
      openMemo(m.id);
    };
    bindSwipe(li, b, m);
    return li;
  }

  function renderList() {
    renderFolders();
    openRow = null;
    if (narrow.matches) return Home.renderList();
    const all = visible();
    const memos = Search.filter(all, filters);
    const make = (tag, cls, text) => { const s = document.createElement(tag); s.className = cls; if (text != null) s.textContent = text; return s; };
    const folderIds = Api.listFolders().map(f => f.id);
    const pinnedN = memos.filter(m => m.pinned).length; // Search.filter가 고정 메모를 맨 위로 정렬
    $('memo-list').replaceChildren(...memos.flatMap((m, i) => {
      // 고정 메모가 있으면 "고정됨" · "메모" 묶음 제목
      const head = pinnedN && (i === 0 ? t('pinnedGroup') : i === pinnedN ? t('notesGroup') : null);
      const b = make('button', 'memo-item');
      b.dataset.id = m.id;
      if (m.id === ui.currentId) b.setAttribute('aria-current', 'true');
      const folder = !filters.folder && m.folder_id && Api.getFolder(m.folder_id);
      const title = make('span', 'title');
      const fi = folderIds.indexOf(m.folder_id);
      if (fi >= 0) title.append(make('span', `dot fc-${fi % 5}`)); // 폴더 색 (왼쪽 폴더 줄 아이콘과 같은 색)
      title.append(make('span', 'title-text', (m.pinned ? '📌 ' : '') + (m.locked ? '🔒 ' : '') + displayTitle(m)));
      if (m.id === ui.currentId) title.append(make('span', 'badge', t('memoOpenBadge')));
      b.append(
        title,
        make('span', 'snippet', isHidden(m) ? t('lockedSnippet') : snippet(m)),
        make('span', 'date', fmtDate(m.updated_at) + (folder ? ` · 📁 ${folder.name}` : '')));
      const li = swipeRow(m, b);
      return head ? [make('li', 'group-name', head), li] : [li];
    }));
    $('empty-list').hidden = memos.length > 0;
    $('empty-list').textContent = !all.length ? t('emptyList') : filters.folder && !filters.query.trim() ? t('emptyFolder') : t('emptySearch');
    const n = Api.trash().length;
    $('btn-trash').textContent = '🗑 ' + t('trash') + (n ? ` (${n})` : '');
  }

  // ---------- 고정 · 잠금 · 폴더 이동 (스와이프와 ⋯ 메뉴가 같이 씀) ----------
  // 열어 둔 메모면 먼저 저장. 아무것도 안 적은 양식 메모도 이제 남으므로 양식 이름을 제목으로
  function settle(id) {
    if (id !== ui.currentId) return;
    const md = FormView.doc?.titledMd;
    if (md != null && md !== $('content').value) { $('content').value = md; dirty = true; }
    flushSave();
  }
  function togglePin(id) {
    const m = Api.get(id); if (!m) return;
    settle(id);
    Api.update(id, { pinned: !m.pinned });
    toast(m.pinned ? t('pinnedOn') : t('pinnedOff'));
    renderMeta(); renderList();
  }
  // 잠금: 처음 잠글 때 잠금 방법이 없으면 설정부터. 목록에서 잠긴 메모를 풀 때는 본인 확인 먼저
  async function lockToggle(id) {
    let m = Api.get(id); if (!m) return;
    settle(id);
    if (m.locked) {
      if (isHidden(m) && !(await Lock.requestUnlock())) return;
      Api.update(id, { locked: false });
      toast(t('lockRemoved'));
    } else {
      if (!Lock.hasMethod() && !(await Lock.openSettings({ lockedCount, intro: t('lockNeedMethod') }))) return;
      Api.update(id, { locked: true });
      toast(t('lockDone'));
    }
    renderMeta(); renderList(); renderTags();
  }
  async function moveToFolder(id) {
    const m = Api.get(id); if (!m) return;
    settle(id);
    const to = await Folders.pick(m.folder_id);
    if (to === undefined || to === (m.folder_id ?? null)) return;
    Api.update(id, { folder_id: to });
    toast(to ? t('folderMoved', { name: Api.getFolder(to)?.name ?? '' }) : t('folderMovedNone'));
    renderMeta(); renderList();
  }

  function renderEditor() {
    const m = current();
    const hidden = !!m && isHidden(m);
    $('no-memo').hidden = !!m;
    $('locked-pane').hidden = !hidden;
    $('memo-pane').hidden = !m || hidden;
    if (!m || hidden) hideForm();
    if (!m) { showEditor(false); return; }
    if (hidden) return;
    $('content').value = m.content;
    setMode(openDoc() ? 'edit' : ui.mode, false);
    renderMeta();
  }

  function renderMeta() {
    const m = current();
    if (!m) return;
    const folder = m.folder_id && Api.getFolder(m.folder_id);
    $('meta-folder').textContent = folder ? '📁 ' + folder.name : '';
    $('meta-tags').textContent = m.tags.map(g => '#' + g).join(' ');
    $('meta-time').textContent = t('updated', { date: fmtDate(m.updated_at) });
    $('btn-pin').textContent = m.pinned ? t('unpin') : t('pin');
    $('btn-pin').setAttribute('aria-pressed', m.pinned);
    $('btn-lock').textContent = m.locked ? t('lockOff') : t('lockOn');
    $('btn-lock').setAttribute('aria-pressed', !!m.locked);
    renderRelated(m);
  }

  // 작성 중 비슷한 메모 + 이 메모를 링크한 메모(백링크)
  function renderRelated(m) {
    const all = visible();
    const fill = (box, list, memos) => {
      $(box).hidden = !memos.length;
      $(list).replaceChildren(...memos.map(x => {
        const b = document.createElement('button');
        b.className = 'chip';
        b.textContent = displayTitle(x);
        b.onclick = () => openMemo(x.id);
        return b;
      }));
      return memos.length;
    };
    const shown = fill('similar-box', 'similar-list', Search.similar(m, all))
      + fill('backlink-box', 'backlink-list', Search.backlinks(m, all));
    $('related').hidden = !shown;
  }

  // 폰에서 지금 글을 양식의 칸으로 볼 수 있으면 그 칸들, 아니면 null (지운 양식으로 쓴 메모도 칸으로)
  const formOf = m => (narrow.matches && m?.template_id && Api.all('templates').find(x => x.id === m.template_id)) || null;
  function openDoc() {
    const tpl = formOf(current());
    return tpl && Form.open(tpl.content, $('content').value, tpl.name);
  }
  function hideForm() {
    FormView.hide();
    $('memo-pane').removeAttribute('style');
    document.querySelector('.editor-head').prepend($('form-back'), $('toolbar'));
    document.body.classList.remove('form-open', 'live-open');
    tintBar();
  }

  // 폰의 자유 메모: 쓰는 곳에서 바로 꾸며짐 (live-md.js). 저장은 늘 $('content')의 글로
  const liveOn = () => document.body.classList.contains('live-open');
  let liveId = null; // live에 담긴 메모
  function showLive(m) {
    const live = $('live');
    FormView.hide();
    FormView.paint(Look.ofMemo(m, formOf(m)));
    $('form-next').textContent = t('formDone');
    if (liveId === m.id && live.value === $('content').value) return; // 그대로면 커서·되돌리기를 지킴
    if (liveId !== m.id) $('memo-pane').scrollTop = 0;
    liveId = m.id;
    live.value = $('content').value;
  }

  function setMode(next, focus = true) {
    const doc = openDoc(), free = narrow.matches && !doc;
    mode = free ? 'edit' : next; // 폰의 자유 메모는 [보기]가 없음
    const edit = mode === 'edit';
    if (!doc && !free) { ui.mode = mode; saveUi(); }
    if (edit && (doc || free)) {
      const m = current();
      document.body.classList.toggle('live-open', free);
      if (free) showLive(m);
      else FormView.show(doc, Look.ofMemo(m, formOf(m)), md => { $('content').value = md; scheduleSave(); });
      $('form-tools').prepend($('toolbar')); // 글꼴·서식 도구는 아래 줄로
      document.body.classList.add('form-open');
      tintBar();
    } else hideForm();
    $('content').hidden = !edit || !!doc || free;
    $('btn-mode').hidden = free;
    $('toolbar').hidden = !edit;
    $('preview').hidden = edit;
    $('btn-mode').textContent = edit ? t('view') : t('edit');
    if (!edit) renderPreview();
    else if (focus && !doc) $(free ? 'live' : 'content').focus();
  }

  function renderPreview() {
    const p = $('preview');
    const md = $('content').value;
    if (!md.trim()) { p.replaceChildren(); const e = document.createElement('p'); e.className = 'empty'; e.textContent = t('emptyMemo'); p.append(e); return; }
    // [[제목]] → 메모 링크
    const linked = md.replace(/\[\[([^\]\n]+)\]\]/g, (_, x) => `[${x}](#memo:${encodeURIComponent(x.trim())})`);
    p.innerHTML = DOMPurify.sanitize(marked.parse(linked, { gfm: true, breaks: true }), SAFE_HTML);
    // ponytail: n번째 체크박스 = 본문의 n번째 "- [ ]" 가정, 코드블록 안의 "- [ ]"가 있으면 순서가 어긋남
    p.querySelectorAll('input[type=checkbox]').forEach((cb, i) => { cb.disabled = false; cb.dataset.idx = i; });
  }

  // ---------- 동작 ----------
  function scheduleSave() {
    dirty = true;
    $('save-state').textContent = t('saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 400);
  }

  function flushSave() {
    clearTimeout(saveTimer);
    if (!dirty) return;
    if (!current()) { dirty = false; return; }
    const content = $('content').value;
    try {
      Api.update(ui.currentId, { content, title: Search.titleOf(content), tags: Search.extractTags(content) });
      dirty = false;
      $('save-state').textContent = t('saved');
    } catch {
      toast(t('storageFull')); // dirty 유지 → 다음 입력 때 다시 저장 시도
      return;
    }
    renderMeta(); renderList(); renderTags();
    Auth.nudge(Api.list().filter(m => m.content.trim()).length, toast);
  }

  // 빈 메모, 템플릿만 넣고 손대지 않은 메모는 남기지 않음 (글·고정·잠금·이동은 updated_at이 바뀌므로 남음)
  function dropIfEmpty(id) {
    const m = id && Api.get(id);
    const bare = m && ui.bareTpl?.id === id && ui.bareTpl.at === m.updated_at;
    if (m && (bare || !m.content.trim())) Api.destroy(id);
  }

  async function openMemo(id) {
    const target = Api.get(id);
    if (target && isHidden(target) && !(await Lock.requestUnlock())) return;
    flushSave();
    if (ui.currentId !== id) dropIfEmpty(ui.currentId);
    ui.currentId = id;
    saveUi();
    renderEditor(); renderList(); renderTags();
    showEditor(true);
  }

  // [[메모 제목]] → 그 메모로, 없으면 그 제목의 새 메모
  function openTitled(title) {
    flushSave(); // 방금 고친 제목까지 보고 찾음
    const target = Api.list().find(m => m.title === title);
    if (target?.id === ui.currentId) return;
    if (target) openMemo(target.id);
    else newMemo(`# ${title}\n\n`);
  }

  function newMemo(content = '', templateId = null) {
    flushSave();
    dropIfEmpty(ui.currentId);
    if (Home.searching) Home.setSearching(false);
    Object.assign(filters, { query: '', tag: null });
    $('search').value = '';
    let m;
    // 폴더를 보고 있으면 그 폴더에 (묻지 않음), 아니면 폴더 없이
    try { m = Api.create({ content, title: Search.titleOf(content), tags: Search.extractTags(content), folder_id: filters.folder, template_id: templateId }); }
    catch { toast(t('storageFull')); return; }
    ui.currentId = m.id;
    ui.mode = 'edit';
    saveUi();
    renderTags(); renderList(); renderEditor();
    showEditor(true);
    if (narrow.matches && templateId) return m; // 양식으로 만든 메모는 키보드 없이 전체부터 (앱과 같음)
    const ta = $(liveOn() ? 'live' : 'content');
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    return m;
  }

  function goBack() {
    flushSave();
    dropIfEmpty(ui.currentId);
    ui.currentId = null;
    saveUi();
    renderEditor(); renderList(); renderTags();
  }

  // 삭제 = 휴지통으로 (소프트 삭제, 30일 뒤 실제 삭제). 되살리기는 목록 맨 아래 휴지통에서
  // 잠긴 메모는 본인 확인 먼저 (밀어서 지울 때도 잠금을 건너뛰지 못하게)
  async function removeMemo(id) {
    const m = Api.get(id); if (!m) return;
    if (isHidden(m) && !(await Lock.requestUnlock())) return;
    if (id === ui.currentId) {
      flushSave(); // 마지막 입력까지 저장한 뒤 휴지통으로 → 되살려도 내용 그대로
      ui.currentId = null;
      saveUi();
      renderEditor();
    }
    Api.remove(id);
    renderList(); renderTags();
    toast(t('deleted'));
  }
  const deleteMemo = () => { if (current()) removeMemo(ui.currentId); };

  function applyFormat(kind) {
    const ta = FormView.doc ? FormView.target : $(liveOn() ? 'live' : 'content');
    if (!ta) return; // 체크 칸만 있는 양식
    const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e);
    const wrap = (a, b, ph) => {
      if (sel.includes('\n')) { // 여러 줄: 줄마다 감쌈 (짝이 다른 줄에 있으면 기호가 글자로 보임). 줄 앞 기호(제목·목록·인용)와 빈 줄은 빼고
        const out = sel.split('\n').map((l, i) => {
          const cut = i || s === lineStart(ta.value, s) ? l.match(/^\s*(?:#{1,6} +|> ?|(?:[-*+]|\d+\.) +(?:\[[ xX]\] +)?)?/)[0].length : 0;
          const text = l.slice(cut).trimEnd();
          return text ? l.slice(0, cut) + a + text + b : l;
        }).join('\n');
        ta.setRangeText(out, s, e);
        ta.setSelectionRange(s, s + out.length);
        return;
      }
      const inner = sel || ph;
      ta.setRangeText(a + inner + b, s, e);
      ta.setSelectionRange(s + a.length, s + a.length + inner.length);
    };
    // 줄 앞 기호: 이미 붙은 같은 종류 기호(제목 #, 목록 - / 1., 인용 >)는 바꿔 끼움
    const prefix = (p, old) => {
      const ls = lineStart(ta.value, s);
      const cut = (ta.value.slice(ls).match(old) || [''])[0].length;
      ta.setRangeText(p, ls, ls + cut);
      const d = p.length - cut;
      ta.setSelectionRange(Math.max(ls, s + d), Math.max(ls, e + d));
    };
    const HEAD = /^#{1,6} /, LIST = /^(?:[-*+]|\d+\.) (?:\[[ xX]\] )?/;
    // 구분선: 바로 윗줄에 글자가 있으면 md 규칙상 제목으로 바뀌므로 앞에 빈 줄을 둠
    const rule = () => {
      const before = ta.value.slice(0, s), after = ta.value.slice(e);
      const pre = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
      ta.setRangeText(pre + '---\n' + (after && !after.startsWith('\n') ? '\n' : ''), s, e);
      const p = s + pre.length + 4;
      ta.setSelectionRange(p, p);
    };
    ({
      h1: () => prefix('# ', HEAD),
      h2: () => prefix('## ', HEAD),
      h3: () => prefix('### ', HEAD),
      bold: () => wrap('**', '**', t('fmtBold')),
      underline: () => wrap('<u>', '</u>', t('fmtUnderline')),
      strike: () => wrap('~~', '~~', t('fmtStrike')),
      mark: () => wrap('<mark>', '</mark>', t('fmtMark')),
      ul: () => prefix('- ', LIST),
      ol: () => prefix('1. ', LIST),
      // `- `나 `[ ] `만 적은 줄도 체크박스로. 이미 체크한 줄은 그대로
      task: () => { if (!/^[-*+] \[[xX]\] /.test(ta.value.slice(lineStart(ta.value, s)))) prefix('- [ ] ', /^(?:(?:[-*+]|\d+\.) )?(?:\[ ?\] ?)?/); },
      quote: () => prefix('> ', /^> ?/),
      hr: rule,
      link: () => wrap('[', '](https://)', t('fmtLink')),
      memoLink: () => wrap('[[', ']]', t('fmtMemoLinkPh')),
    })[kind]();
    ta.focus();
    ta.dispatchEvent(new Event('input')); // 저장 (양식의 칸이면 그 칸에도)
  }

  // 템플릿 적용: 지금 메모가 비어 있으면 채우고, 아니면 새 메모로
  // 어떤 템플릿으로 썼는지도 저장 → 목록의 색과 채운 칸, 앱에서 칸으로 열기
  function useTemplate({ id, content }) {
    const m = current();
    if (m && !isHidden(m) && !$('content').value.trim()) {
      $('content').value = content;
      dirty = true;
      flushSave();
      Api.update(m.id, { template_id: id });
      setMode('edit', false);
      showEditor(true);
    } else if (!newMemo(content, id)) return;
    ui.bareTpl = { id: ui.currentId, at: current().updated_at };
    saveUi();
    if (narrow.matches) return;
    const ta = $('content'), p = Templates.cursorPos(ta.value);
    ta.focus();
    ta.setSelectionRange(p, p);
  }

  // 메모의 아이콘과 색: 고르는 동안 바로 보임. 누른 쪽만 바꿈 → 나머지는 계속 양식을 따름
  function pickLook() {
    const id = ui.currentId, look = () => { const m = Api.get(id); return Look.ofMemo(m, formOf(m)); };
    const set = patch => {
      flushSave();
      const bare = ui.bareTpl?.id === id && ui.bareTpl.at === Api.get(id).updated_at;
      try { Api.update(id, patch); } catch { return toast(t('storageFull')); }
      if (bare) { ui.bareTpl.at = Api.get(id).updated_at; saveUi(); } // 색만 고르고 아무것도 안 적은 새 메모는 여전히 안 남김
      FormView.paint(look()); tintBar(); renderList();
    };
    Forms.pickLook(look, set, () => set({ color: null, icon: null }));
  }

  // 목록에서 Enter → 다음 항목 자동, 빈 항목에서 Enter → 목록 끝. 꾸민 글 안에서는 기호의 짝을 줄마다 맞춤
  function continueList(e) {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    const ta = e.target;
    const [from, str, to] = LiveMd.enter(ta.value, ta.selectionStart, ta.selectionEnd);
    if (str === '\n') return; // 보통 엔터는 브라우저가 (되돌리기가 안 끊기게)
    e.preventDefault();
    ta.setRangeText(str, from, to, 'end');
    scheduleSave();
  }

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function importFiles(files) {
    flushSave();
    try { toast(t('importDone', await Importer.importFiles([...files]))); }
    catch { toast(t('storageFull')); }
    renderTags(); renderList();
  }

  // ---------- 이벤트 ----------
  function bind() {
    const font = d => { ui.fontScale = Math.min(1.6, Math.max(0.8, Math.round((ui.fontScale + d) * 10) / 10)); saveUi(); applyPrefs(); };
    $('btn-new').onclick = () => newMemo();
    $('btn-back').onclick = goBack;
    // 검색은 폴더와 상관없이 전체에서 → 검색어를 치면 [전체]로
    $('search').oninput = e => { filters.query = e.target.value; if (filters.query.trim() && !narrow.matches) filters.folder = null; renderList(); };
    $('search').onkeydown = e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      const first = $('memo-list').querySelector('.memo-item');
      if (first) openMemo(first.dataset.id);
    };

    // 필터: 날짜 범위, 출처
    const readFilters = () => {
      filters.from = $('f-from').value;
      filters.to = $('f-to').value;
      filters.source = $('f-source').value;
      renderList();
    };
    for (const id of ['f-from', 'f-to', 'f-source']) $(id).onchange = readFilters;
    $('f-reset').onclick = () => { $('f-from').value = ''; $('f-to').value = ''; $('f-source').value = ''; readFilters(); };

    $('content').oninput = scheduleSave;
    $('content').addEventListener('keydown', continueList);
    LiveMd.attach($('live'), link => {
      $('live-link').hidden = !link;
      $('live-link').onclick = () => (link.memo ? openTitled(link.memo) : window.open(link.url, '_blank', 'noopener'));
      if (link) $('live-link').textContent = t('linkOpen', { name: [...link.name].length > 24 ? [...link.name].slice(0, 24).join('') + '…' : link.name });
    });
    $('live').addEventListener('input', () => { $('content').value = $('live').value; scheduleSave(); });
    document.querySelector('.form-bar').addEventListener('mousedown', e => { if (liveOn()) e.preventDefault(); }); // 도구·링크 버튼을 눌러도 커서와 키보드가 그대로
    // 도구함(글꼴 · 서식): 하나를 열면 다른 하나는 닫힘, 바깥을 누르면 닫힘
    const tools = [$('tool-font'), $('tool-md'), $('tool-more')];
    $('tool-more').querySelector('.menu-panel').addEventListener('click', e => { if (e.target.closest('button')) $('tool-more').open = false; });
    tools.forEach(d => d.addEventListener('toggle', () => {
      if (!d.open) return;
      tools.forEach(o => { if (o !== d) o.open = false; });
      if (d.id === 'tool-font' && !narrow.matches) Object.keys(FONTS).forEach(loadFont); // 폰트 이름을 그 폰트 모양으로 미리 보여 줌
    }));
    document.addEventListener('click', e => tools.forEach(d => { if (!d.contains(e.target)) d.open = false; }));
    $('toolbar').onclick = e => {
      const more = e.target.closest('#tool-more-font');
      if (more) { // 폰: 글꼴과 크기는 펼칠 때만 (글꼴 파일도 그때 받음)
        more.setAttribute('aria-expanded', $('tool-font').classList.toggle('more'));
        return Object.keys(FONTS).forEach(loadFont);
      }
      const step = e.target.closest('[data-font-step]');
      if (step) return font(+step.dataset.fontStep); // 크기는 여러 번 누르므로 열어 둠
      const f = e.target.closest('[data-font]');
      if (f) { ui.fontFamily = f.dataset.font; saveUi(); applyPrefs(); return; }
      const b = e.target.closest('[data-fmt]');
      if (!b) return;
      tools.forEach(d => { d.open = false; });
      applyFormat(b.dataset.fmt);
    };
    const openForms = () => Templates.open(useTemplate, () => newMemo());
    $('btn-tpl').onclick = openForms;

    $('btn-mode').onclick = () => { flushSave(); setMode(mode === 'edit' ? 'view' : 'edit'); };
    FormView.init({ onDone: goBack, onOther: openForms, onLook: pickLook });
    Forms.init(tintBar);
    narrow.addEventListener('change', () => { flushSave(); if (current()) renderEditor(); }); // 칸 화면은 폰에서만
    $('btn-pin').onclick = () => { if (current()) togglePin(ui.currentId); };
    $('btn-move').onclick = () => { if (current()) moveToFolder(ui.currentId); };
    // 밀어서 열린 버튼 줄은 다른 곳을 누르면 닫힘
    document.addEventListener('pointerdown', e => { if (openRow && !openRow.contains(e.target)) closeRow(); });
    Folders.init();
    Trash.init({ onChange: () => { renderList(); renderTags(); }, isHidden, toast });
    $('btn-trash').onclick = () => Trash.open();
    Home.init({ ui, saveUi, filters, narrow, visible, isHidden, displayTitle, swipeRow, renderList, renderTags, newMemo: () => newMemo(), useTemplate, goBack,
      editForms: () => Forms.open(useTemplate, () => newMemo(), true) });
    Api.onFoldersChange(() => { renderList(); renderMeta(); });
    $('btn-delete').onclick = deleteMemo;

    // 잠금: 처음 잠글 때 잠금 방법이 없으면 설정부터
    $('btn-lock').onclick = () => { if (current()) lockToggle(ui.currentId); };

    $('btn-unlock').onclick = async () => {
      if (await Lock.requestUnlock()) { renderEditor(); renderList(); renderTags(); }
    };
    $('btn-lock-settings').onclick = async () => {
      await Lock.openSettings({ lockedCount });
      renderEditor(); renderList(); renderTags();
    };
    $('btn-export').onclick = () => {
      flushSave();
      const m = current(); if (!m) return;
      download(new Blob([Importer.toMarkdown(m)], { type: 'text/markdown' }), Importer.fileName(displayTitle(m)) + '.md');
    };

    // 보기 모드: 체크박스 토글, [[메모 링크]] 이동(없으면 새로 만듦)
    $('preview').addEventListener('change', e => {
      if (e.target.type !== 'checkbox') return;
      const idx = +e.target.dataset.idx;
      let n = -1;
      $('content').value = $('content').value.replace(TASK_RE, (all, pre, mark, post) =>
        (++n === idx ? pre + (mark === ' ' ? 'x' : ' ') + post : all));
      dirty = true;
      flushSave();
      renderPreview();
    });
    $('preview').addEventListener('click', e => {
      const a = e.target.closest('a[href^="#memo:"]');
      if (!a) return;
      e.preventDefault();
      openTitled(decodeURIComponent(a.getAttribute('href').slice(6)));
    });

    // 메뉴
    const menu = $('menu');
    document.addEventListener('click', e => { if (!menu.contains(e.target)) menu.open = false; });
    menu.querySelector('.menu-panel').addEventListener('click', e => { if (e.target.closest('button:not(#btn-font-down):not(#btn-font-up)')) menu.open = false; });
    $('btn-import').onclick = () => $('file-input').click();
    $('file-input').onchange = async e => { await importFiles(e.target.files); e.target.value = ''; };
    // 내보내기: 폴더가 있으면 고르는 창 (전체 / 원하는 폴더만). zip 안에서 폴더 메모는 폴더 이름의 하위 폴더로
    const exportZip = async folderIds => {
      const folders = new Map(Api.listFolders().map(f => [f.id, f.name]));
      const pick = m => !folderIds || folderIds.has(folders.has(m.folder_id) ? m.folder_id : '');
      const memos = Api.list().filter(m => m.content.trim() && pick(m));
      if (!memos.length) return toast(t('nothingToExport'));
      // 잠긴 메모 원문도 들어가므로 먼저 본인 확인
      if (memos.some(isHidden) && !(await Lock.requestUnlock())) return;
      const files = memos.map(m => {
        const dir = folders.has(m.folder_id) ? Importer.fileName(folders.get(m.folder_id)) + '/' : '';
        return { name: dir + Importer.fileName(displayTitle(m)) + '.md', text: Importer.toMarkdown(m) };
      });
      download(Importer.makeZip(files), `memos-${new Date().toISOString().slice(0, 10)}.zip`);
    };
    $('btn-export-all').onclick = () => {
      flushSave();
      const folders = Api.listFolders();
      if (!folders.length) return exportZip(null);
      const box = (id, label) => {
        const l = document.createElement('label'), c = document.createElement('input');
        l.className = 'tpl-row export-row';
        c.type = 'checkbox'; c.checked = true; c.value = id;
        l.append(c, label);
        return l;
      };
      const all = box('all', t('folderAll'));
      const rows = [...folders.map(f => box(f.id, f.name)), box('', t('folderNone'))];
      const checks = rows.map(r => r.firstChild);
      all.firstChild.onchange = () => checks.forEach(c => { c.checked = all.firstChild.checked; });
      checks.forEach(c => { c.onchange = () => { all.firstChild.checked = checks.every(x => x.checked); }; });
      const go = document.createElement('button');
      go.type = 'button'; go.className = 'primary'; go.textContent = t('exportGo');
      go.onclick = () => {
        $('export-dialog').close();
        exportZip(all.firstChild.checked ? null : new Set(checks.filter(c => c.checked).map(c => c.value)));
      };
      const list = document.createElement('div');
      list.className = 'tpl-list';
      list.append(all, ...rows);
      const acts = document.createElement('div');
      acts.className = 'tpl-actions';
      acts.append(go);
      $('export-body').replaceChildren(list, acts);
      $('export-dialog').showModal();
    };
    $('btn-theme').onclick = () => { ui.theme = THEMES[(THEMES.indexOf(ui.theme) + 1) % THEMES.length]; saveUi(); applyPrefs(); };
    $('btn-font-down').onclick = () => font(-0.1);
    $('btn-font-up').onclick = () => font(0.1);
    $('btn-lang').onclick = async () => {
      ui.lang = I18n.lang === 'ko' ? 'en' : 'ko';
      saveUi();
      await I18n.load(ui.lang);
      applyPrefs(); Home.layout(); renderTags(); renderList(); renderEditor();
    };

    // 파일 끌어다 놓기로 가져오기
    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files); });

    // 단축키 (e.code 사용 → 한글 자판 상태에서도 동작)
    document.addEventListener('keydown', e => {
      const mod = e.ctrlKey || e.metaKey;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
      if (narrow.matches && ((mod && e.code === 'KeyK') || (e.key === '/' && !typing))) { e.preventDefault(); if (!document.body.classList.contains('show-editor')) Home.setSearching(true); }
      else if (e.altKey && e.code === 'KeyN') { e.preventDefault(); newMemo(); }
      else if ((mod && e.code === 'KeyK') || (e.key === '/' && !typing)) { e.preventDefault(); $('search').focus(); $('search').select(); }
      else if (mod && e.code === 'KeyE' && current() && !isHidden(current())) { e.preventDefault(); flushSave(); setMode(mode === 'edit' ? 'view' : 'edit'); }
      else if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { // 대화상자 닫기용 Esc는 대화상자만 닫음
        if (document.activeElement === $('search') && $('search').value) { $('search').value = ''; filters.query = ''; renderList(); }
        else if (Home.searching) Home.setSearching(false);
        else if (narrow.matches && current()) goBack();
      }
    });

    // 창 닫기/숨김 직전 저장 + 앱을 벗어나면 다시 잠금
    addEventListener('pagehide', flushSave);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      flushSave();
      if (!Lock.isUnlocked()) return;
      Lock.relock();
      renderList(); renderTags();
      if (current()?.locked) renderEditor(); // 잠기지 않은 메모는 커서 위치 유지
    });

    // 다른 탭에서 변경 → 반영 (입력 중인 칸은 덮어쓰지 않음)
    Api.onChange(() => {
      const m = current();
      // 칸 화면은 글이 같거나 곧 저장될 글이 있으면 그대로 둠 (다시 그리면 커서와 한글 조합이 끊김)
      const keep = FormView.doc ? dirty || m?.content.replace(/\r\n?/g, '\n') === $('content').value
        : liveOn() ? dirty || document.activeElement === $('live') : document.activeElement === $('content');
      if (m && keep) renderMeta(); else renderEditor();
      renderList(); renderTags();
    });
  }

  async function init() {
    document.documentElement.dataset.theme = ui.theme;
    const lang = ui.lang || (navigator.language.startsWith('ko') ? 'ko' : 'en');
    try { await I18n.load(lang); }
    catch {
      $('banner').textContent = 'start.bat 으로 실행해 주세요 (index.html 을 직접 열면 동작하지 않아요). / Please run start.bat.';
      $('banner').hidden = false;
      return;
    }
    Api.purge();
    Templates.seedExamples();
    applyPrefs();
    bind();
    Sync.init(); // 로그인 상태 알림을 받기 위해 Auth.init보다 먼저
    Auth.init().catch(console.error); // 기다리지 않음 → 로그인 확인이 메모 입력을 막지 않게
    renderTags(); renderList(); renderEditor();
    // 공유 링크(#tpl=)로 들어왔으면 템플릿 받기 창 (앱이 열려 있을 때 링크를 다시 눌러도)
    Templates.receive(toast);
    addEventListener('hashchange', () => Templates.receive(toast));
    Pwa.init(); // 오프라인용 저장 + 폰 첫 방문 "홈 화면에 추가" 안내
    // 폰은 앱과 같이 목록부터 (2026-12-29). 비워 둔 메모는 여기서 정리됨
    if (narrow.matches) return goBack();
    // PC: 마지막 작성 중 메모 복원, 없거나 잠긴 메모면 바로 빈 메모 커서
    if (!current() || current().locked) return newMemo();
    showEditor(true);
    if (ui.mode === 'edit') $('content').focus();
  }

  init();
})();
