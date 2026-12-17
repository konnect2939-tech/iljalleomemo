// 저장소 계층: 브라우저(localStorage)에 먼저 저장. 로그인하면 sync.js가 바뀐 것을 서버에 올림 (Api.onWrite)
const Api = (() => {
  const KEY = 'memo.v1.memos';
  const TPL_KEY = 'memo.v1.templates';
  const FOLDER_KEY = 'memo.v1.folders';
  const UI_KEY = 'memo.v1.ui'; // memo.js가 마지막으로 연 메모 id(currentId)를 저장하는 곳
  const TRASH_DAYS = 30;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const read = key => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } };
  let memos = read(KEY), templates = read(TPL_KEY), folders = read(FOLDER_KEY);
  // 용량 초과 시 throw → 호출 쪽에서 사용자에게 알림 (메모 유실 방지)
  const persist = () => localStorage.setItem(KEY, JSON.stringify(memos));
  const persistTpl = () => localStorage.setItem(TPL_KEY, JSON.stringify(templates));
  const persistFolders = () => localStorage.setItem(FOLDER_KEY, JSON.stringify(folders));
  const now = () => new Date().toISOString();
  // 처음부터 UUID → 나중에 계정 연결 시 업로드해도 id 충돌 없음
  const newId = () => crypto.randomUUID();
  const find = id => memos.find(m => m.id === id);
  const findTpl = id => templates.find(x => x.id === id);
  const findFolder = id => folders.find(x => x.id === id);
  const keep = limit => x => !x.deleted_at || new Date(x.deleted_at).getTime() > limit;
  // 저장할 때마다 sync.js에 알림 (로그인 안 했으면 아무것도 안 함)
  const wrote = (table, rec) => api.onWrite && api.onWrite(table, { ...rec });

  // 시제품 초기 데이터의 짧은 id → UUID로 한 번 변환 ([[링크]]는 제목 기준이라 영향 없음)
  const renamed = {};
  for (const m of memos) if (!UUID_RE.test(m.id)) { renamed[m.id] = newId(); m.id = renamed[m.id]; }
  if (Object.keys(renamed).length) {
    try {
      persist();
      const ui = JSON.parse(localStorage.getItem(UI_KEY) || 'null');
      if (ui && renamed[ui.currentId]) localStorage.setItem(UI_KEY, JSON.stringify({ ...ui, currentId: renamed[ui.currentId] }));
    } catch { /* 저장 실패 시 다음 실행 때 다시 변환 */ }
  }

  // 다른 탭에서 바뀌면 다시 읽고 알려줌 (실시간 동기화 흉내)
  const listeners = { [KEY]: [], [TPL_KEY]: [], [FOLDER_KEY]: [] };
  if (typeof window !== 'undefined') window.addEventListener('storage', e => {
    if (e.key === KEY) memos = read(KEY);
    else if (e.key === TPL_KEY) templates = read(TPL_KEY);
    else if (e.key === FOLDER_KEY) folders = read(FOLDER_KEY);
    else return;
    listeners[e.key].forEach(cb => cb());
  });

  const api = {
    onWrite: null, // (table, record) => {} — sync.js가 설정
    onErase: null, // (table, id) => {} — 영구 삭제를 서버에도 알림 (sync.js가 설정)
    trashDays: TRASH_DAYS,
    // 삭제(deleted_at)된 메모는 목록·검색에서 제외
    list: () => memos.filter(m => !m.deleted_at),
    get: id => { const m = find(id); return m && !m.deleted_at ? m : undefined; },
    findByExternal: (source, externalId) => memos.find(m => m.source === source && m.external_id === externalId),
    create(fields = {}) {
      const t = now();
      const m = { id: newId(), content: '', title: '', tags: [], pinned: false, locked: false,
        source: 'local', external_id: null, folder_id: null, created_at: t, updated_at: t, deleted_at: null, ...fields };
      memos.push(m);
      persist();
      wrote('memos', m);
      return m;
    },
    update(id, patch) {
      const m = find(id);
      if (!m) return null;
      Object.assign(m, patch, { updated_at: now() });
      persist();
      wrote('memos', m);
      return m;
    },
    // 소프트 삭제 → 30일 뒤 purge()에서 실제 삭제
    remove(id) { const m = find(id); if (m) { m.deleted_at = m.updated_at = now(); persist(); wrote('memos', m); } },
    // 휴지통: 지운 메모 (최근에 지운 것이 위). 30일이 지나면 purge()가 실제로 지움
    trash: () => memos.filter(m => m.deleted_at).sort((a, b) => b.deleted_at.localeCompare(a.deleted_at)),
    // 영구 삭제(휴지통에서): 브라우저에서 빼고, 로그인했으면 서버 행도 지움 → 되돌릴 수 없음
    erase(id) {
      if (!find(id)) return;
      memos = memos.filter(x => x.id !== id);
      persist();
      if (api.onErase) api.onErase('memos', id);
    },
    restore(id) { const m = find(id); if (m) { m.deleted_at = null; m.updated_at = now(); persist(); wrote('memos', m); } },
    // 빈 메모처럼 남길 이유가 없는 것은 바로 삭제 (서버에 올라간 적 있으면 서버에는 삭제 표시)
    destroy(id) {
      const m = find(id);
      memos = memos.filter(x => x.id !== id);
      persist();
      if (m) wrote('memos', { ...m, deleted_at: now(), updated_at: now() });
    },
    purge() {
      const limit = Date.now() - TRASH_DAYS * 864e5;
      const before = memos.length, tplBefore = templates.length, folderBefore = folders.length;
      memos = memos.filter(keep(limit));
      templates = templates.filter(keep(limit));
      folders = folders.filter(keep(limit));
      if (memos.length !== before) persist();
      if (templates.length !== tplBefore) persistTpl();
      if (folders.length !== folderBefore) persistFolders();
    },
    onChange(cb) { listeners[KEY].push(cb); },

    // ---------- 사용자 템플릿 ----------
    listTemplates: () => templates.filter(x => !x.deleted_at).sort((a, b) => a.name.localeCompare(b.name)),
    getTemplate: id => { const x = findTpl(id); return x && !x.deleted_at ? x : undefined; },
    createTemplate(fields = {}) {
      const t = now();
      const x = { id: newId(), name: '', content: '', created_at: t, updated_at: t, deleted_at: null, ...fields };
      templates.push(x);
      persistTpl();
      wrote('templates', x);
      return x;
    },
    updateTemplate(id, patch) {
      const x = findTpl(id);
      if (!x) return null;
      Object.assign(x, patch, { updated_at: now() });
      persistTpl();
      wrote('templates', x);
      return x;
    },
    removeTemplate(id) { const x = findTpl(id); if (x) { x.deleted_at = x.updated_at = now(); persistTpl(); wrote('templates', x); } },
    // 예시 템플릿은 처음 한 번만 (저장소 키가 한 번도 없었을 때) → 지워도 다시 생기지 않음
    // shortcut: 새 브라우저에서 로그인 전에 템플릿 창을 열면 예시가 만들어지고, 로그인 시 업로드돼 계정의 예시와 겹칠 수 있음 (사용자가 늘면 업로드 전 안 고친 예시 제외)
    seedTemplates(list) {
      if (localStorage.getItem(TPL_KEY) !== null) return;
      for (const fields of list) this.createTemplate(fields);
    },
    onTemplatesChange(cb) { listeners[TPL_KEY].push(cb); },

    // ---------- 폴더 (선택 기능, 결정 0006) ----------
    listFolders: () => folders.filter(x => !x.deleted_at).sort((a, b) => a.created_at.localeCompare(b.created_at)),
    getFolder: id => { const x = findFolder(id); return x && !x.deleted_at ? x : undefined; },
    createFolder(name) {
      const t = now();
      const x = { id: newId(), name, created_at: t, updated_at: t, deleted_at: null };
      folders.push(x);
      persistFolders();
      wrote('folders', x);
      return x;
    },
    renameFolder(id, name) {
      const x = findFolder(id);
      if (!x) return null;
      Object.assign(x, { name, updated_at: now() });
      persistFolders();
      wrote('folders', x);
      return x;
    },
    // 폴더만 지움: 안의 메모는 지우지 않고 "폴더 없음"으로 (전체에 그대로 남음)
    removeFolder(id) {
      const x = findFolder(id);
      if (!x) return;
      for (const m of memos) if (m.folder_id === id) this.update(m.id, { folder_id: null });
      x.deleted_at = x.updated_at = now();
      persistFolders();
      wrote('folders', x);
    },
    onFoldersChange(cb) { listeners[FOLDER_KEY].push(cb); },

    // ---------- 동기화용 (sync.js) ----------
    // 삭제 표시된 것까지 전부
    all: table => ({ memos, templates, folders })[table].map(x => ({ ...x })),
    // 서버에서 받은 행으로 바꾼 목록을 저장하고 화면에 알림 (onWrite는 부르지 않음 → 다시 올리지 않음)
    replaceAll(table, list) {
      if (table === 'memos') { memos = list; persist(); listeners[KEY].forEach(cb => cb()); }
      else if (table === 'templates') { templates = list; persistTpl(); listeners[TPL_KEY].forEach(cb => cb()); }
      else { folders = list; persistFolders(); listeners[FOLDER_KEY].forEach(cb => cb()); }
    },
  };
  return api;
})();
