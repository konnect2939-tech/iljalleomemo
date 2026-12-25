// 동기화: 로그인한 사용자만. 브라우저에 먼저 저장 → "올릴 목록"에 넣고 → Supabase에 올림 (결정 0004)
// 로그인 안 했으면 아무것도 하지 않음 (Supabase 접속 없음, 결정 0002)
const Sync = (() => {
  const PENDING_KEY = 'memo.v1.pending';   // { memos: {id: 기록}, templates: {…}, folders: {…}, erase: {id: true} } 아직 못 올린 것
  const STATE_KEY = 'memo.v1.sync';        // { userId, pulled: { memos: 시각, templates: 시각 } }
  const COLS = {
    memos: ['id', 'content', 'title', 'tags', 'pinned', 'locked', 'source', 'external_id', 'template_id', 'folder_id', 'created_at', 'updated_at', 'deleted_at'],
    templates: ['id', 'name', 'content', 'created_at', 'updated_at', 'deleted_at'],
    folders: ['id', 'name', 'created_at', 'updated_at', 'deleted_at'],
  };
  const TABLES = Object.keys(COLS);
  const PAGE = 1000;

  const readJson = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
  let pending = readJson(PENDING_KEY, {});
  for (const t of TABLES) pending[t] ||= {}; // 표가 늘어도(폴더) 예전에 저장된 목록과 호환
  pending.erase ||= {}; // 예전 버전에서 영구 삭제하고 못 올린 메모 id → 서버에서 행을 지움 (지금은 지운 기록을 올림, api.js erase)
  let state = readJson(STATE_KEY, { userId: null, pulled: {} });
  const savePending = () => localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  const saveState = () => localStorage.setItem(STATE_KEY, JSON.stringify(state));
  const pick = (table, rec) => Object.fromEntries(COLS[table].map(c => [c, rec[c] ?? null]));
  const time = s => (s ? new Date(s).getTime() : 0);

  let sb = null, channel = null, pushing = null, pullTimer = null;
  let again = false; // 올리는 도중 새로 저장된 것이 있으면 끝나고 한 번 더 올림

  // 서버에서 받은 행을 브라우저 목록에 합침: updated_at이 더 최신인 쪽을 남김 (순수 함수 → 테스트)
  function merge(local, remote, table) {
    const byId = new Map(local.map(x => [x.id, x]));
    let changed = false;
    for (const r of remote) {
      const l = byId.get(r.id);
      if (l && time(l.updated_at) >= time(r.updated_at)) continue;
      byId.set(r.id, { ...l, ...pick(table, r) });
      changed = true;
    }
    return changed ? [...byId.values()] : null;
  }

  // 저장할 때마다 불림 → 올릴 목록에 넣고 곧바로 올리기 시도
  function enqueue(table, rec) {
    pending[table][rec.id] = pick(table, rec);
    if (pushing) again = true;
    try { savePending(); } catch { /* 저장 공간 부족: 메모 자체는 이미 저장됨, 다음에 전체 비교로 복구 */ }
    push();
  }

  // 올릴 목록 전부 upsert. 실패하면 목록에 남겨 두고 다음에 다시 (온라인 복귀·다음 저장·탭 다시 보기)
  function push() {
    if (!sb || pushing) return pushing;
    pushing = (async () => {
      for (const table of TABLES) {
        const rows = Object.values(pending[table]);
        if (!rows.length || !navigator.onLine) continue;
        const { error } = await sb.from(table).upsert(rows);
        if (error) { console.warn('[sync] push', table, error.message); continue; }
        // 올리는 동안 다시 바뀐 것은 남겨 둠
        for (const r of rows) if (pending[table][r.id]?.updated_at === r.updated_at) delete pending[table][r.id];
        savePending();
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
    if (!sb || !navigator.onLine) return;
    for (const table of TABLES) {
      let after = `synced_at.gt."${state.pulled[table] || '1970-01-01T00:00:00Z'}"`, at = null;
      for (;;) {
        const { data, error } = await sb.from(table).select('*').or(after).order('synced_at').order('id').limit(PAGE);
        if (error) { console.warn('[sync] pull', table, error.message); break; }
        if (data.length) {
          const merged = merge(Api.all(table), data, table);
          if (merged) Api.replaceAll(table, merged);
          at = data[data.length - 1].synced_at;
        }
        if (data.length < PAGE) {
          if (at) { state.pulled[table] = at; saveState(); }
          break;
        }
        after = `synced_at.gt."${at}",and(synced_at.eq."${at}",id.gt.${data[data.length - 1].id})`;
      }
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
      state = { userId: user.id, pulled: {} };
      for (const table of TABLES) for (const rec of Api.all(table)) if (!Api.isUntouchedSeed(rec)) pending[table][rec.id] = pick(table, rec);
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
