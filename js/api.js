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
  // 예시 템플릿·안내 메모: 고정 id + 오래된 시각 → 기기마다 같은 행, 목록 맨 아래, 지운 기록은 남겨서 다시 안 생김 (서버 purge_trash도 같은 규칙)
  const SEED_TIME = '2000-01-01T00:00:00.000Z';
  const isSeed = id => id.startsWith('00000000-0000-4000-8000-');
  // 순서: 정한 순서(position), 없으면 만든 순. 순서가 없는 예시는 id 순 (앱 db.dart _order와 같음)
  const order = x => x.position ?? Date.parse(x.created_at) + (isSeed(x.id) ? +x.id.slice(-3) : 0);
  const byOrder = (a, b) => order(a) - order(b) || a.created_at.localeCompare(b.created_at);
  // 순서 바꾸기 (to = 옮긴 뒤의 자리): 앞뒤 것의 중간 값을 줌 → 옮긴 것 하나만 바뀌어 동기화가 덜 부딪힘 (앱 db.dart _move와 같음)
  function move(all, id, to, update) {
    const others = all.filter(x => x.id !== id);
    if (!others.length) return;
    to = Math.min(to, others.length);
    const before = to > 0 ? order(others[to - 1]) : null, after = to < others.length ? order(others[to]) : null;
    const position = before == null ? after - 1000 : after == null ? before + 1000 : (before + after) / 2;
    if (position !== before && position !== after) return update(id, { position });
    // 앞뒤 값이 같아 사이에 못 넣음 (드묾) → 전체에 새 번호
    const first = order(all[0]);
    others.splice(to, 0, { id });
    others.forEach((x, i) => update(x.id, { position: first + i }));
  }
  const keep = limit => x => !x.deleted_at || isSeed(x.id) || new Date(x.deleted_at).getTime() > limit;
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
    trashDays: TRASH_DAYS,
    isSeed,
    // 처음 넣은 그대로인 예시 (첫 로그인 업로드에서 빼서, 다른 기기에서 지운 기록을 덮어쓰지 않게)
    isUntouchedSeed: x => isSeed(x.id) && x.updated_at === SEED_TIME,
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
    trash: () => memos.filter(m => m.deleted_at && new Date(m.deleted_at).getTime() > Date.now() - TRASH_DAYS * 864e5).sort((a, b) => b.deleted_at.localeCompare(a.deleted_at)),
    // 영구 삭제(휴지통에서): 내용을 비운 "지운 기록"을 올림 → 다른 기기도 받아서 지움 (서버 행은 30일 뒤 purge_trash가 삭제)
    // 되돌릴 수 없음. 안내 메모는 지운 기록을 브라우저에도 남김 → 다시 생기지 않음
    erase(id) {
      const m = find(id);
      if (!m) return;
      Object.assign(m, { content: '', title: '', tags: [], deleted_at: SEED_TIME, updated_at: now() });
      if (!isSeed(id)) memos = memos.filter(x => x.id !== id);
      persist();
      wrote('memos', m);
    },
    restore(id) { const m = find(id); if (m) { m.deleted_at = null; m.updated_at = now(); persist(); wrote('memos', m); } },
    // 빈 메모처럼 남길 이유가 없는 것은 바로 삭제 (서버에 올라간 적 있으면 서버에는 삭제 표시)
    destroy(id) {
      if (isSeed(id)) return this.remove(id);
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
    listTemplates: () => templates.filter(x => !x.deleted_at).sort(byOrder),
    getTemplate: id => { const x = findTpl(id); return x && !x.deleted_at ? x : undefined; },
    createTemplate(fields = {}) {
      const t = now();
      // 새 양식은 내 양식들 뒤, 손대지 않은 예시들 앞 (앱 createTemplate과 같음). 뒤에 예시가 없으면 비워 둠 = 맨 뒤
      const all = api.listTemplates(), at = all.findLastIndex(x => !api.isUntouchedSeed(x)) + 1;
      let position = null;
      if (at < all.length) {
        const next = order(all[at]);
        // 1e9 = 예시들과 넉넉히 떨어뜨림 → 뒤에 새 양식이 계속 들어갈 자리
        position = at ? Math.min(order(all[at - 1]) + 1000, (order(all[at - 1]) + next) / 2) : next - 1e9;
      }
      const x = { id: newId(), name: '', content: '', position, created_at: t, updated_at: t, deleted_at: null, ...fields };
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
    moveTemplate: (id, to) => move(api.listTemplates(), id, to, api.updateTemplate),
    removeTemplate(id) { const x = findTpl(id); if (x) { x.deleted_at = x.updated_at = now(); persistTpl(); wrote('templates', x); } },
    // 예시: 그 id가 한 번도 없었으면 넣음 (쓰던 사람도 받음). 지운 기록이 있으면 안 넣음.
    // 예전 버전에서 받은 같은 이름의 예시가 있으면(지운 것 포함) 겹치지 않게 지운 기록으로만 넣음
    // 이미 있으면 안 고친 것만 새 버전으로 (템플릿은 본문이 같을 때만 이름을). updated_at은 그대로 → 서버에 안 올림
    seed(table, list) {
      const rows = table === 'memos' ? memos : templates;
      const base = table === 'memos'
        ? { content: '', title: '', tags: [], pinned: false, locked: false, source: 'local', external_id: null, folder_id: null }
        : { name: '', content: '' };
      let changed = false;
      for (const fields of list) {
        const old = rows.find(x => x.id === fields.id);
        if (old) {
          // 본문이 'tplTodo' 같은 문구 키 그대로면 = 1b7e56f 배포 직후 옛 언어 파일로 잘못 들어간 것 → 바르게 고침
          // 05 사용방법 안내는 칸이 없는 양식이라 본문이 달라도 바꿈
          const broken = /^tpl[A-Z][A-Za-z]+$/.test(old.content);
          if (!api.isUntouchedSeed(old) || old.deleted_at || (table === 'templates' && old.content !== fields.content && !broken && old.id !== '00000000-0000-4000-8000-000000000005')) continue;
          if (Object.keys(fields).every(k => JSON.stringify(old[k]) === JSON.stringify(fields[k]))) continue;
          Object.assign(old, fields);
          changed = true;
          continue;
        }
        const dup = table === 'templates' && rows.some(x => x.name === fields.name);
        rows.push({ ...base, ...fields, created_at: SEED_TIME, updated_at: SEED_TIME, deleted_at: dup ? SEED_TIME : null });
        changed = true;
      }
      if (changed) (table === 'memos' ? persist : persistTpl)();
    },
    onTemplatesChange(cb) { listeners[TPL_KEY].push(cb); },

    // ---------- 폴더 (선택 기능, 결정 0006) ----------
    listFolders: () => folders.filter(x => !x.deleted_at).sort(byOrder),
    getFolder: id => { const x = findFolder(id); return x && !x.deleted_at ? x : undefined; },
    createFolder(name, color = null) {
      const t = now();
      const x = { id: newId(), name, color, created_at: t, updated_at: t, deleted_at: null };
      folders.push(x);
      persistFolders();
      wrote('folders', x);
      return x;
    },
    updateFolder(id, patch) {
      const x = findFolder(id);
      if (!x) return null;
      Object.assign(x, patch, { updated_at: now() });
      persistFolders();
      wrote('folders', x);
      return x;
    },
    moveFolder: (id, to) => move(api.listFolders(), id, to, api.updateFolder),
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
