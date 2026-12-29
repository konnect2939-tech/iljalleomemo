// 동기화: 로그인한 사용자만. 브라우저에 먼저 저장 → "올릴 목록"에 넣고 → Supabase에 올림 (결정 0004)
// 로그인 안 했으면 아무것도 하지 않음 (Supabase 접속 없음, 결정 0002)
const Sync = (() => {
  const PENDING_KEY = 'memo.v1.pending';   // { memos: {id: 기록}, templates: {…}, folders: {…}, erase: {id: true} } 아직 못 올린 것
  const STATE_KEY = 'memo.v1.sync';        // { userId, pulled: { memos: 시각, templates: 시각 }, base: { id: 마지막으로 올렸거나 비교한 서버 글의 updated_at } }
  const COLS = {
    memos: ['id', 'content', 'title', 'tags', 'pinned', 'locked', 'source', 'external_id', 'template_id', 'folder_id', 'color', 'icon', 'created_at', 'updated_at', 'deleted_at'],
    templates: ['id', 'name', 'content', 'color', 'icon', 'position', 'created_at', 'updated_at', 'deleted_at'],
    folders: ['id', 'name', 'color', 'position', 'created_at', 'updated_at', 'deleted_at'],
  };
  const LOOK = ['color', 'icon', 'position']; // 2026-12-29에 받기 시작한 칸: 예전에 받은 글에는 없음(undefined) → 서버 값으로 채움
  // 서버가 비워 두지 못하게 하는 칸: 옛 메모에 없으면 채움 → 하나라도 비면 함께 올리는 메모가 모두 거절됨
  const FILL = { memos: { tags: [], pinned: false, locked: false, source: 'local' } };
  const TABLES = Object.keys(COLS);
  const PAGE = 1000;

  const readJson = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
  let pending = readJson(PENDING_KEY, {});
  for (const t of TABLES) pending[t] ||= {}; // 표가 늘어도(폴더) 예전에 저장된 목록과 호환
  pending.erase ||= {}; // 예전 버전에서 영구 삭제하고 못 올린 메모 id → 서버에서 행을 지움 (지금은 지운 기록을 올림, api.js erase)
  let state = readJson(STATE_KEY, { userId: null, pulled: {} });
  state.base ||= {}; // 예전에 저장된 상태와 호환
  if (!state.look) {
    // 색·아이콘·순서를 받으려고 한 번만 처음부터 다시 받음. 이미 다 올린 글은 서버와 같다고 적어 둠 → 그 뒤에 고쳐도 복사본이 안 생김
    for (const t of TABLES) for (const x of Api.all(t)) if (!pending[t][x.id]) state.base[x.id] = x.updated_at;
    state.pulled = {};
    state.look = 1;
    try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch { /* 다음에 열 때 다시 */ }
  }
  const savePending = () => localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  const saveState = () => localStorage.setItem(STATE_KEY, JSON.stringify(state));
  const pick = (table, rec) => Object.fromEntries(COLS[table].map(c => [c, rec[c] ?? FILL[table]?.[c] ?? null]));
  // 올릴 목록에 넣을 때: 아직 못 받은 칸은 빼 둠 → 비운 값으로 앱에서 정한 색을 덮지 않게
  const draft = (table, rec) => Object.fromEntries(Object.entries(pick(table, rec)).filter(([c]) => !LOOK.includes(c) || rec[c] !== undefined));
  const time = s => (s ? new Date(s).getTime() : 0);

  let sb = null, channel = null, pushing = null, pullTimer = null;
  let again = false; // 올리는 도중 새로 저장된 것이 있으면 끝나고 한 번 더 올림

  // 서버에서 받은 행을 브라우저 목록에 합침: updated_at이 더 최신인 쪽을 남김 (순수 함수 → 테스트)
  function merge(local, remote, table) {
    const byId = new Map(local.map(x => [x.id, x]));
    let changed = false;
    for (const r of remote) {
      const l = byId.get(r.id);
      if (l && time(l.updated_at) >= time(r.updated_at)) {
        const lack = LOOK.filter(c => COLS[table]?.includes(c) && l[c] === undefined);
        if (lack.length) { byId.set(r.id, { ...l, ...Object.fromEntries(lack.map(c => [c, r[c] ?? null])) }); changed = true; }
        continue;
      }
      byId.set(r.id, { ...l, ...pick(table, r) });
      changed = true;
    }
    return changed ? [...byId.values()] : null;
  }

  // 안 올린 내 글이 있는데 서버 글도 그 사이 바뀜 → 밀려나는 글을 새 메모·템플릿으로 (앱 db.dart applyRemote와 같음)
  function losers(local, remote, table) {
    if (table === 'folders') return [];
    const byId = new Map(local.map(x => [x.id, x]));
    return remote.flatMap(r => {
      const l = byId.get(r.id);
      if (!l || !pending[table][r.id] || time(state.base[r.id]) === time(r.updated_at) || l.content === r.content) return [];
      const lost = time(r.updated_at) > time(l.updated_at) ? l : r;
      if (lost.deleted_at || !lost.content.trim()) return [];
      return [{ ...pick(table, lost), id: crypto.randomUUID(), ...(table === 'memos' && { external_id: null }) }];
    });
  }

  // 받은 행을 브라우저에 반영
  function receive(table, data) {
    // 여기서 막 영구 삭제한 메모(목록에는 없고 올릴 목록에만 있음)가 옛 서버 글로 되살아나지 않게
    const rows = data.filter(r => !(time(pending[table][r.id]?.updated_at) >= time(r.updated_at) && !Api.all(table).some(x => x.id === r.id)));
    const local = Api.all(table), copies = losers(local, rows, table), merged = merge(local, rows, table);
    if (merged || copies.length) Api.replaceAll(table, [...(merged || local), ...copies]);
    for (const r of rows) {
      const mine = pending[table][r.id];
      if (!mine) continue;
      for (const c of LOOK) if (COLS[table].includes(c) && mine[c] === undefined) mine[c] = r[c] ?? null;
      state.base[r.id] = r.updated_at; // 비교했음 → 다시 받아도 또 복사하지 않음
      if (time(r.updated_at) > time(mine.updated_at)) delete pending[table][r.id];
    }
    for (const x of copies) pending[table][x.id] = x;
    savePending(); saveState();
  }

  // 저장할 때마다 불림 → 올릴 목록에 넣고 곧바로 올리기 시도
  function enqueue(table, rec) {
    pending[table][rec.id] = draft(table, rec);
    if (pushing) again = true;
    try { savePending(); } catch { /* 저장 공간 부족: 메모 자체는 이미 저장됨, 다음에 전체 비교로 복구 */ }
    push();
  }

  // 올릴 목록 전부 upsert. 실패하면 목록에 남겨 두고 다음에 다시 (온라인 복귀·다음 저장·탭 다시 보기)
  function push() {
    if (!sb || pushing) return pushing;
    pushing = (async () => {
      for (const table of TABLES) {
        if (!Object.keys(pending[table]).length || !navigator.onLine) continue;
        // 올리기 직전에 받아서 비교 → 그 사이 다른 기기에서 고친 글을 모르고 덮지 않게
        if (!await pullTable(table)) continue;
        const rows = Object.values(pending[table]).map(r => pick(table, r));
        if (!rows.length || !sb) continue;
        const { error } = await sb.from(table).upsert(rows);
        if (error) { console.warn('[sync] push', table, error.message); continue; }
        // 올리는 동안 다시 바뀐 것은 남겨 둠
        for (const r of rows) {
          state.base[r.id] = r.updated_at;
          if (pending[table][r.id]?.updated_at === r.updated_at) delete pending[table][r.id];
        }
        savePending(); saveState();
      }
      // 영구 삭제는 올리기 뒤에 (같은 메모를 막 올린 경우에도 결국 지워지게)
      const ids = Object.keys(pending.erase);
      if (ids.length && navigator.onLine) {
        const { error } = await sb.from('memos').delete().in('id', ids);
        if (error) console.warn('[sync] erase', error.message);
        else { for (const id of ids) delete pending.erase[id]; savePending(); }
      }
    })().finally(() => {
      pushing = null;
      if (again) { again = false; push(); }
    });
    return pushing;
  }

  // 마지막으로 받은 뒤(서버 시각 synced_at 기준) 바뀐 행만 받아오기.
  // 한 번에 올린 행들은 synced_at이 모두 같음 → 다음 쪽은 "같은 시각이면 id가 더 큰 것"까지, 받은 시각은 끝까지 받은 뒤에만 저장 (앱 sync.dart _pull과 같음)
  async function pull() {
    for (const table of TABLES) await pullTable(table);
  }

  // 끝까지 받았으면 true
  async function pullTable(table) {
    const from = sb;
    if (!from || !navigator.onLine) return false;
    let after = `synced_at.gt."${state.pulled[table] || '1970-01-01T00:00:00Z'}"`, at = null;
    for (;;) {
      const { data, error } = await from.from(table).select('*').or(after).order('synced_at').order('id').limit(PAGE);
      if (sb !== from) return false; // 받는 동안 로그아웃함
      if (error) { console.warn('[sync] pull', table, error.message); return false; }
      if (data.length) {
        receive(table, data);
        at = data[data.length - 1].synced_at;
      }
      if (data.length < PAGE) {
        if (at) { state.pulled[table] = at; saveState(); }
        return true;
      }
      after = `synced_at.gt."${at}",and(synced_at.eq."${at}",id.gt.${data[data.length - 1].id})`;
    }
  }

  const pullSoon = () => { clearTimeout(pullTimer); pullTimer = setTimeout(pull, 300); };

  // 실시간: 탭이 보일 때만 구독 (동시 접속 수 = 비용). 변경 알림이 오면 변경분만 받아오기
  function subscribe() {
    if (!sb || channel) return;
    channel = sb.channel('memo-sync');
    for (const table of TABLES) channel.on('postgres_changes', { event: '*', schema: 'public', table }, pullSoon);
    channel.subscribe();
  }
  function unsubscribe() {
    if (channel) { sb.removeChannel(channel); channel = null; }
  }

  async function onVisible() {
    if (document.visibilityState === 'visible') { subscribe(); await push(); await pull(); }
    else unsubscribe();
  }

  async function start(user) {
    sb = Auth.client();
    // 이 브라우저에서 이 계정으로 처음 로그인 → 브라우저의 메모·템플릿·폴더 전체를 올릴 목록에 넣음 (UUID라 중복 없음)
    if (state.userId !== user.id) {
      state = { userId: user.id, pulled: {}, base: {}, look: 1 };
      for (const table of TABLES) for (const rec of Api.all(table)) if (!Api.isUntouchedSeed(rec)) pending[table][rec.id] = draft(table, rec);
      savePending(); saveState();
    }
    Api.onWrite = enqueue;
    await onVisible();
  }

  function stop() {
    unsubscribe();
    Api.onWrite = null;
    sb = null;
  }

  const pendingCount = () => TABLES.reduce((n, t) => n + Object.keys(pending[t]).length, Object.keys(pending.erase).length);

  // 로그아웃 전: 못 올린 것이 있으면 막음 → 다 올렸으면 이 브라우저의 데이터 삭제 (같은 PC를 다른 사람이 쓰는 경우 대비)
  async function beforeSignOut() {
    await push();
    if (pendingCount()) throw Object.assign(new Error('pending'), { code: 'sync_pending' });
    wipeLocal();
  }

  // 동기화를 멈추고 이 브라우저의 메모·템플릿·폴더·올릴 목록 삭제 (로그아웃·계정 삭제)
  function wipeLocal() {
    stop();
    for (const k of ['memo.v1.memos', 'memo.v1.templates', 'memo.v1.folders', PENDING_KEY, STATE_KEY]) localStorage.removeItem(k);
    // 화면 설정(테마·글자 크기·언어)은 남기고 마지막 메모만 지움
    try { localStorage.setItem('memo.v1.ui', JSON.stringify({ ...readJson('memo.v1.ui', {}), currentId: null })); } catch { /* 무시 */ }
  }

  function init() {
    if (typeof Auth === 'undefined') return;
    Auth.beforeSignOut = beforeSignOut;
    Auth.wipeLocal = wipeLocal;
    Auth.onChange(user => (user ? start(user) : stop()));
    document.addEventListener('visibilitychange', () => { if (sb) onVisible(); });
    window.addEventListener('online', () => { if (sb) { push(); pull(); } });
  }

  return { init, merge, pendingCount };
})();
