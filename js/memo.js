// 메인 화면: 목록 · 편집기 · 단축키 · 화면 상태 복원
(() => {
  const $ = id => document.getElementById(id);
  const t = (k, v) => I18n.t(k, v);
  const UI_KEY = 'memo.v1.ui';
  const TASK_RE = /^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\])/gm;
  const THEMES = ['system', 'light', 'dark'];
  const narrow = matchMedia('(max-width: 720px), (max-height: 500px) and (pointer: coarse)');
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
  const ui = { currentId: null, lang: null, sort: 'updated', closedFolders: [], formsClosed: false, theme: 'system', fontScale: 1, fontFamily: 'system', ...readJson(UI_KEY) };
  const saveUi = () => localStorage.setItem(UI_KEY, JSON.stringify(ui));
  const current = () => (ui.currentId && Api.get(ui.currentId)) || null;
  const filters = { query: '', tag: null, from: '', to: '', source: '', folder: null };
  let saveTimer = null, dirty = false, toastTimer = null, mode = 'edit'; // mode = 지금 화면 ('edit' · 'view'). 메모를 열면 늘 편집부터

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
  // 폰 상단 상태 표시줄 색 = 지금 보이는 윗줄 색 (홈과 편집 화면, 라이트/다크가 다름). PC는 늘 왼쪽 목록 색. 목록 윗줄은 바탕이 없어 body 색
  const tintBar = () => { document.querySelector('meta[name="theme-color"]').content = getComputedStyle(narrow.matches && document.body.classList.contains('form-open') ? $('memo-pane') : document.body).backgroundColor; };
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

  // ---------- 스와이프 (터치): 오른쪽 → 🔒 잠금 · 📁 이동 · 🗑 삭제 버튼, 왼쪽 → 바로 고정 켜기/끄기 ----------
  // 마우스는 편집 화면의 버튼으로
  const TRIGGER = 72, REVEAL = 222;
  let openRow = null;
  function closeRow() {
    if (!openRow) return;
    openRow.querySelector('.memo-item').style.transform = '';
    openRow.classList.remove('open');
    delete openRow.dataset.dir;
    openRow = null;
  }
  function bindSwipe(li, item, m) {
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

  // 메모 한 줄 = 앞의 버튼(b) + 밀었을 때 뒤에서 보이는 버튼들 (키보드·스크린리더는 편집 화면의 버튼 사용)
  function swipeRow(m, b) {
    const make = (tag, cls, ...kids) => { const e = document.createElement(tag); e.className = cls; e.append(...kids); return e; };
    const act = (cls, icon, label, run) => { const x = make('button', cls, Look.icon(icon, 22), label); x.tabIndex = -1; x.onclick = () => { closeRow(); run(); }; return x; };
    const acts = make('div', 'swipe-actions',
      act('swipe-lock', 'lock', m.locked ? t('lockOff') : t('lockOn'), () => lockToggle(m.id)),
      act('swipe-move', 'folder', t('moveShort'), () => moveToFolder(m.id)),
      act('swipe-del', 'trash', t('delete'), () => removeMemo(m.id)));
    const pin = make('div', 'swipe-pin', Look.icon('pin', 22), m.pinned ? t('unpin') : t('pin'));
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
    if (filters.folder && !Api.getFolder(filters.folder)) filters.folder = null; // 지운 폴더를 보고 있었으면 전체로
    closeRow();
    Home.renderList();
  }

  // ---------- 고정 · 잠금 · 폴더 이동 (스와이프와 편집 화면의 버튼이 같이 씀) ----------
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
    setMode(mode, false);
    renderMeta();
  }

  function renderMeta() {
    const m = current();
    if (!m) return;
    const folder = m.folder_id && Api.getFolder(m.folder_id);
    $('meta-folder').textContent = folder ? '📁 ' + folder.name : '';
    $('meta-tags').textContent = m.tags.map(g => '#' + g).join(' ');
    $('meta-time').textContent = t('updated', { date: fmtDate(m.updated_at) });
    face('btn-pin', 'pin', m.pinned ? t('unpin') : t('pin'));
    face('btn-lock', 'lock', m.locked ? t('lockOff') : t('lockOn'));
    fit();
    renderRelated(m);
  }

  // 편집 화면 버튼의 그림과 이름 (좁아서 이름을 숨겨도 읽히게 title도)
  function face(id, icon, label) {
    const b = $(id);
    if (b.title === label) return;
    b.replaceChildren(Look.icon(icon, 22), Object.assign(document.createElement('span'), { textContent: label }));
    b.title = label;
    b.setAttribute('aria-label', label);
  }
  // 메모 버튼은 ⋯ 안에, PC는 [AI에게 보내기]만 밖에. 꾸미기 12개는 폰은 [Aa] 안에, PC는 밖에 (자리가 모자라면 [Aa] 안으로)
  function fit() {
    const pc = !narrow.matches, head = document.querySelector('.editor-head'), tools = $('form-tools'), panel = $('tool-font').lastElementChild;
    const grid = tools.querySelector('.fmt-grid');
    // 양식 · 목록 · 메모 3칸: 메모 칸이 40rem은 남을 때 (글자를 키우면 더 넓어야 함)
    document.body.classList.toggle('cols3', pc && innerWidth >= 77.5 * parseFloat(getComputedStyle(document.documentElement).fontSize));
    Home.fitColumns(ui);
    const put = (parent, kid, before) => { if (kid.parentElement !== parent) parent.insertBefore(kid, before); };
    face('btn-ai', 'send', t('aiSend'));
    face('form-other', 'forms', t(pc ? 'otherFormShort' : 'otherForm'));
    face('form-look', 'pen', t('lookTitle')); // 그림은 FormView.paint가 메모의 아이콘으로 바꿈
    face('btn-move', 'folder', t('moveToFolder'));
    face('btn-delete', 'trash', t('delete'));
    if (pc) put(head, $('btn-ai'), $('tool-more')); else put($('acts'), $('btn-ai'), $('acts').firstChild);
    if (pc) put(tools, $('form-other'), $('form-next')); else put($('acts'), $('form-other'), $('form-look'));
    const spread = on => {
      document.body.classList.toggle('spread', on);
      if (on) put($('toolbar'), grid, $('tool-font')); else put(panel, grid, panel.firstChild);
    };
    // PC는 크게 → 자리가 모자라면 작게 → 그래도 모자라면 [Aa] 안으로 (그때는 다시 크게)
    const big = on => document.body.classList.toggle('big', on), full = () => tools.scrollWidth > tools.clientWidth;
    big(pc);
    spread(pc);
    if (pc && full()) { big(false); if (full()) { spread(false); big(true); } }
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

  // 지금 글을 양식의 칸으로 볼 수 있으면 그 칸들, 아니면 null (지운 양식으로 쓴 메모도 칸으로)
  const formOf = m => (m?.template_id && Api.all('templates').find(x => x.id === m.template_id)) || null;
  function openDoc() {
    const tpl = formOf(current());
    return tpl && Form.open(tpl.content, $('content').value, tpl.name);
  }
  function hideForm() {
    FormView.hide();
    $('memo-pane').removeAttribute('style');
    document.body.classList.remove('form-open', 'live-open', 'viewing');
    tintBar();
  }

  // 자유 메모: 쓰는 곳에서 바로 꾸며짐 (live-md.js). 저장은 늘 $('content')의 글로
  const liveOn = () => document.body.classList.contains('live-open');
  let liveId = null; // live에 담긴 메모
  function showLive(m) {
    const live = $('live');
    $('form-next').textContent = t('formDone');
    if (liveId === m.id && live.value === $('content').value) return; // 그대로면 커서·되돌리기를 지킴
    if (liveId !== m.id) $('memo-pane').scrollTop = 0;
    liveId = m.id;
    live.value = $('content').value;
  }

  // 'edit' = 칸이나 바로 꾸며지는 글, 'view' = 표·그림까지 보이는 읽기 화면 (Ctrl+E, 돌아올 때는 [편집])
  function setMode(next, focus = true) {
    mode = next;
    const m = current(), edit = mode === 'edit', doc = edit ? openDoc() : null, free = edit && !doc, body = document.body.classList;
    body.add('form-open');
    body.toggle('live-open', free);
    body.toggle('viewing', !edit);
    if (doc) FormView.show(doc, Look.ofMemo(m, formOf(m)), md => { $('content').value = md; $('btn-ai').disabled = false; scheduleSave(); });
    else { FormView.hide(); FormView.paint(Look.ofMemo(m, formOf(m))); }
    if (free) showLive(m);
    body.toggle('no-look', !$('memo-pane').style.background);
    $('btn-ai').disabled = !doc && !$('content').value.trim();
    $('preview').hidden = edit;
    $('btn-edit').hidden = edit;
    tintBar();
    fit();
    if (!edit) renderPreview();
    else if (focus && free) $('live').focus();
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
    mode = 'edit';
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
    mode = 'edit';
    saveUi();
    renderTags(); renderList(); renderEditor();
    showEditor(true);
    if (templateId) return m; // 커서는 useTemplate이
    const ta = $('live');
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
    const ta = FormView.doc ? FormView.target : $('live');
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
    if (narrow.matches) return; // 폰은 키보드 없이 전체부터 (앱과 같음)
    if (FormView.doc) return FormView.target?.focus({ preventScroll: true });
    const ta = $('live'), p = Templates.cursorPos(ta.value);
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
      FormView.paint(look()); document.body.classList.toggle('no-look', !look().color); tintBar(); renderList();
    };
    Forms.pickLook(look, set, () => set({ color: null, icon: null }));
  }

  // AI에게 보내기: 메모 전체를 md 글로 복사하거나 .md 파일로. 어떤 메모든 언제나 (양식 메모는 아직 비운 제목 대신 양식 이름)
  function sendAi() {
    flushSave();
    const m = current(); if (!m) return;
    const content = FormView.doc?.titledMd ?? $('content').value;
    Forms.sendAi(content,
      () => download(new Blob([Importer.toMarkdown({ ...m, content })], { type: 'text/markdown' }), Importer.fileName(Search.titleOf(content) || t('untitled')) + '.md'),
      () => navigator.clipboard.writeText(content).then(() => toast(t('aiCopied')), () => toast(t('aiCopyFailed'))));
  }

  // 아이폰 홈 화면 앱은 내려받기 화면에서 못 돌아옴 (WebKit 236943) → 공유 창으로 (파일에 저장 · 다른 앱으로). 공유가 거절되면 내려받기
  async function download(blob, name) {
    const files = [new File([blob], name, { type: blob.type })];
    if (navigator.standalone && navigator.canShare?.({ files })) {
      try { await navigator.share({ files }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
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
    const font = d => { ui.fontScale = Math.min(1.6, Math.max(0.8, Math.round((ui.fontScale + d) * 10) / 10)); saveUi(); applyPrefs(); fit(); renderList(); };
    $('btn-back').onclick = goBack;
    $('search').oninput = e => { filters.query = e.target.value; renderList(); };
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

    LiveMd.attach($('live'), link => {
      $('live-link').hidden = !link;
      $('live-link').onclick = () => (link.memo ? openTitled(link.memo) : window.open(link.url, '_blank', 'noopener'));
      if (link) $('live-link').textContent = t('linkOpen', { name: [...link.name].length > 24 ? [...link.name].slice(0, 24).join('') + '…' : link.name });
    });
    $('live').addEventListener('input', () => { $('content').value = $('live').value; $('btn-ai').disabled = !$('live').value.trim(); scheduleSave(); });
    document.querySelector('.form-bar').addEventListener('mousedown', e => { if (liveOn()) e.preventDefault(); }); // 도구·링크 버튼을 눌러도 커서와 키보드가 그대로
    // [Aa]와 ⋯: 하나를 열면 다른 하나는 닫힘, 바깥을 누르면 닫힘
    const tools = [$('tool-font'), $('tool-more')];
    $('acts').addEventListener('click', e => { if (e.target.closest('button')) $('tool-more').open = false; });
    tools.forEach(d => d.addEventListener('toggle', () => {
      if (!d.open) return;
      tools.forEach(o => { if (o !== d) o.open = false; });
      if (d.id === 'tool-font' && document.body.classList.contains('spread')) Object.keys(FONTS).forEach(loadFont); // 폰트 이름을 그 폰트 모양으로 미리 보여 줌
    }));
    document.addEventListener('click', e => tools.forEach(d => { if (!d.contains(e.target)) d.open = false; }));
    $('toolbar').onclick = e => {
      const more = e.target.closest('#tool-more-font');
      if (more) { // 글꼴과 크기는 펼칠 때만 (글꼴 파일도 그때 받음)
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
    const toggleMode = () => { flushSave(); setMode(mode === 'edit' ? 'view' : 'edit'); };
    $('btn-edit').onclick = toggleMode;
    $('btn-back').append(Look.icon('down'));
    $('tool-more').firstElementChild.append(Look.icon('more'));
    $('btn-ai').onclick = sendAi;
    $('form-other').onclick = () => Forms.open(useTemplate, () => newMemo());
    $('form-look').onclick = pickLook;
    FormView.init(goBack);
    Forms.init(tintBar);
    narrow.addEventListener('change', () => { flushSave(); if (current()) showEditor(true); fit(); tintBar(); });
    addEventListener('resize', fit);
    fit();
    $('btn-pin').onclick = () => { if (current()) togglePin(ui.currentId); };
    $('btn-move').onclick = () => { if (current()) moveToFolder(ui.currentId); };
    // 밀어서 열린 버튼 줄은 다른 곳을 누르면 닫힘
    document.addEventListener('pointerdown', e => { if (openRow && !openRow.contains(e.target)) closeRow(); });
    Folders.init();
    Trash.init({ onChange: () => { renderList(); renderTags(); }, isHidden, toast });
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
    $('btn-guide').onclick = () => window.open('https://pinnate-shift-676.notion.site/448a95f8b3df80818ccffa0afbae2ff4', '_blank', 'noopener'); // 사용설명서 (노션)
    $('btn-font-down').onclick = () => font(-0.1);
    $('btn-font-up').onclick = () => font(0.1);
    $('btn-lang').onclick = async () => {
      ui.lang = I18n.lang === 'ko' ? 'en' : 'ko';
      saveUi();
      await I18n.load(ui.lang);
      document.querySelectorAll('.editor [title]').forEach(b => { if (!b.dataset.i18nTitle) b.title = ''; }); // 버튼 이름을 새 언어로 다시
      applyPrefs(); fit(); Home.layout(); renderTags(); renderList(); renderEditor();
    };

    // 파일 끌어다 놓기로 가져오기
    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files); });

    // 단축키 (e.code 사용 → 한글 자판 상태에서도 동작)
    document.addEventListener('keydown', e => {
      const mod = e.ctrlKey || e.metaKey;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
      if ((mod && e.code === 'KeyK') || (e.key === '/' && !typing)) { e.preventDefault(); if (!narrow.matches || !document.body.classList.contains('show-editor')) Home.setSearching(true); }
      else if (e.altKey && e.code === 'KeyN') { e.preventDefault(); newMemo(); }
      else if (mod && e.code === 'KeyE' && current() && !isHidden(current())) { e.preventDefault(); toggleMode(); }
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
      if (current()?.locked) { $('panel').close(); renderEditor(); } // AI에게 보내기 창에도 글이 보임. 잠기지 않은 메모는 커서 위치 유지
    });

    // 다른 탭에서 변경 → 반영 (입력 중인 칸은 덮어쓰지 않음)
    Api.onChange(() => {
      const m = current();
      // 칸 화면은 글이 같거나 곧 저장될 글이 있으면 그대로 둠 (다시 그리면 커서와 한글 조합이 끊김)
      const keep = FormView.doc ? dirty || m?.content.replace(/\r\n?/g, '\n') === $('content').value
        : liveOn() && (dirty || document.activeElement === $('live'));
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
    if (liveOn()) $('live').focus();
  }

  init();
})();
