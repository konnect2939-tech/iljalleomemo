// 로그인: 구글 · 카카오 · 이메일+비밀번호 (Supabase Auth)
// 익명 = 로컬 전용 (docs/decisions/0002): 로그인한 적 없는 사용자는 Supabase에 요청을 한 번도 보내지 않는다.
// 클라이언트는 ① 사용자가 로그인 창에서 실제로 버튼을 누를 때 ② 저장된 세션이 있을 때
// ③ 주소에 로그인 콜백(OAuth·메일 인증·비밀번호 재설정 링크)이 있을 때만 만든다.
// flowType은 기본값 implicit → 메일 링크를 다른 브라우저에서 열어도 동작 (PKCE는 같은 브라우저 필요)
const Auth = (() => {
  const $ = id => document.getElementById(id);
  const t = (k, v) => I18n.t(k, v);
  const SESSION_KEY = `sb-${new URL(Config.SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
  const NUDGE_KEY = 'memo.v1.authNudged';
  const NUDGE_AT = 10;
  // user = 로그인하고 필수 동의도 한 사용자. pending = 로그인했지만 동의 전 → 동의할 때까지 메모를 서버에 올리지 않음
  // 동의는 브라우저가 아니라 계정(user_metadata.agreed_at)에 기록 → 같은 브라우저의 새 계정도 물어봄
  let sb = null, user = null, pending = null, mode = 'signin', view = 'main';
  let fresh = null; // 서버에서 방금 읽은 계정 (로그인 연결은 다른 기기에서도 바뀜)
  let unlinking = null; // 끊을지 묻고 있는 로그인 방법
  const listeners = [];

  const hasStoredSession = () => !!localStorage.getItem(SESSION_KEY);
  const urlParams = () => new URLSearchParams(location.hash.slice(1) + '&' + location.search.slice(1));
  const hasCallback = () => ['access_token', 'code', 'error', 'error_description'].some(k => urlParams().has(k));
  // 주소에 로그인 정보가 든 링크는 누구나 만들 수 있음 (남의 계정으로 로그인되면 이 브라우저의 메모가 그 계정에 올라감)
  // → 이 탭에서 방금 시작한 로그인이나 이미 로그인한 계정이 아니면 먼저 묻고, 그 전에는 주소의 로그인 정보를 쓰지 않음
  const STARTED_KEY = 'memo.v1.authStarted';
  let urlTrusted = false;
  function startedHere() {
    const at = Number(sessionStorage.getItem(STARTED_KEY));
    sessionStorage.removeItem(STARTED_KEY);
    return Date.now() - at < 600e3;
  }
  function tokenUser(token) { // 표시용. 진짜인지는 로그인할 때 서버가 확인
    try {
      const b = atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
      const c = JSON.parse(new TextDecoder().decode(Uint8Array.from(b, x => x.charCodeAt(0))));
      return c.sub ? { id: c.sub, email: c.email || c.sub } : null;
    } catch { return null; }
  }
  const storedUserId = () => { try { return JSON.parse(localStorage.getItem(SESSION_KEY)).user.id; } catch { return null; } };
  function askLink(email) {
    open('link');
    $('auth-link-info').textContent = t('authLinkInfo', { email });
    return new Promise(done => {
      $('auth-link-go').onclick = () => { done(true); $('auth-dialog').close(); };
      $('auth-link-no').onclick = () => $('auth-dialog').close();
      $('auth-dialog').addEventListener('close', () => done(false), { once: true });
    });
  }
  const redirectTo = () => location.origin + location.pathname;

  function emit(u) { listeners.forEach(cb => { try { cb(u); } catch (e) { console.error(e); } }); }

  function client() {
    if (sb) return sb;
    sb = supabase.createClient(Config.SUPABASE_URL, Config.SUPABASE_KEY, { auth: { detectSessionInUrl: urlTrusted } });
    // 콜백 안에서 다른 supabase 함수를 await 하지 않는다 (공식 문서: 교착 위험)
    sb.auth.onAuthStateChange((event, session) => {
      const prev = user?.id, asked = pending?.id, u = session?.user ?? null;
      pending = u && !u.user_metadata?.agreed_at ? u : null;
      user = pending ? null : u;
      if (pending && pending.id !== asked) {
        $('auth-agree').checked = false; // 계정마다 새로 체크
        setTimeout(() => { if (view !== 'newpw') open(); }, 0);
      }
      if (event === 'PASSWORD_RECOVERY') setTimeout(() => open('newpw'), 0);
      if (event === 'INITIAL_SESSION' || prev !== user?.id) emit(user);
      if ($('auth-dialog').open && view !== 'newpw') render();
    });
    return sb;
  }

  // ---------- 화면 ----------
  const msg = s => { $('auth-msg').textContent = s || ''; };

  const agreedNow = () => ({ agreed_at: new Date().toISOString() });

  // 방금 가입된 계정: 첫 로그인이고 만든 지 1시간 안. 동의를 거절하면 이런 계정만 지운다 (앱 isNewAccount와 같음)
  function isNewAccount(u, now) {
    const created = Date.parse(u.created_at), last = Date.parse(u.last_sign_in_at);
    return Math.abs(last - created) < 60e3 && Math.abs(now - created) < 3600e3;
  }

  function errorText(e) {
    const map = {
      invalid_credentials: 'authErrCredentials', email_not_confirmed: 'authErrNotConfirmed',
      weak_password: 'authErrWeak', same_password: 'authErrSame',
      user_already_exists: 'authErrExists', email_exists: 'authErrExists',
      email_address_invalid: 'authErrEmail',
      over_email_send_rate_limit: 'authErrRate', over_request_rate_limit: 'authErrRate',
      sync_pending: 'authErrPending', identity_already_exists: 'authErrTaken', single_identity_not_deletable: 'authErrLastMethod',
    };
    if (map[e?.code]) return t(map[e.code]);
    if (e?.name === 'AuthRetryableFetchError' || !navigator.onLine) return t('authErrNetwork');
    return t('authErrGeneric');
  }

  function render() {
    if (!pending && view === 'consent') view = 'main';
    if (user && view === 'main') view = 'account';
    if (!user && ['account', 'delete', 'unlink'].includes(view)) view = 'main';
    if (pending && view === 'main') view = 'consent';
    const isNew = view === 'consent' && isNewAccount(pending, Date.now());
    $('auth-title').textContent = t({ main: 'authTitle', account: 'authAccountTitle', newpw: 'authNewPasswordTitle', delete: 'authDelete', link: 'authLinkTitle', unlink: 'authDisconnectTitle', consent: isNew ? 'consentTitleNew' : 'consentTitle' }[view], { name: unlinking ? methodName(unlinking.provider) : '' });
    $('auth-main').hidden = view !== 'main';
    $('auth-consent').hidden = view !== 'consent';
    $('auth-consent-no').textContent = t(isNew ? 'consentNo' : 'authSignOut');
    $('auth-link').hidden = view !== 'link';
    $('auth-account').hidden = view !== 'account';
    $('auth-newpw').hidden = view !== 'newpw';
    $('auth-delete-view').hidden = view !== 'delete';
    $('auth-unlink').hidden = view !== 'unlink';
    if (view === 'account') renderAccount();
    document.querySelectorAll('#auth-tabs .tab').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    const pw = $('auth-password');
    $('auth-pw-row').hidden = mode === 'reset';
    pw.required = mode !== 'reset';
    pw.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    $('auth-submit').textContent = t({ signin: 'authSignIn', signup: 'authSignUp', reset: 'authSendReset' }[mode]);
    // 필수 동의: 이메일은 가입할 때, 구글·카카오는 첫 로그인이 곧 가입이라 로그인 직후에
    $('auth-agree-row').hidden = view !== 'consent' && !(view === 'main' && mode === 'signup');
    $('auth-consent-go').disabled = !$('auth-agree').checked;
    $('auth-submit').disabled = mode === 'signup' && !$('auth-agree').checked;
  }

  const methodName = p => t(p === 'kakao' ? 'authNameKakao' : 'authNameGoogle');

  function renderAccount() {
    if (fresh?.id !== user.id) { fresh = user; setTimeout(readAccount, 0); }
    const all = fresh.identities;
    $('auth-user').textContent = fresh.email || '';
    $('auth-pw').disabled = !fresh.email;
    $('auth-pw').firstElementChild.textContent = t(fresh.user_metadata?.has_password || all?.some(i => i.provider === 'email') ? 'authPwChange' : 'authPwCreate');
    document.querySelectorAll('[data-link]').forEach(b => {
      const mine = all?.find(i => i.provider === b.dataset.link), state = b.lastElementChild;
      state.textContent = !all ? '' : mine ? '✓ ' + t('authConnected') : t('authConnect');
      state.classList.toggle('on', !!mine); // 색만으로 알리지 않게 글자도
      b.disabled = !all;
      b.onclick = () => {
        if (!mine) return run(b, async () => ok(await sb.auth.linkIdentity({ provider: b.dataset.link, options: { redirectTo: redirectTo(), queryParams: { prompt: 'select_account' } } })));
        if (all.length < 2) return msg(t('authErrLastMethod'));
        unlinking = mine; view = 'unlink'; msg(''); render();
      };
    });
  }

  async function readAccount() {
    const { data } = await sb.auth.getUser(); // 오프라인이면 저장된 것을 그대로 보여 줌
    if (!data?.user || data.user.id !== user?.id) return;
    fresh = data.user;
    if ($('auth-dialog').open) render();
  }

  async function disconnect() {
    ok(await sb.auth.unlinkIdentity(unlinking));
    await readAccount();
    view = 'account'; render();
  }

  function open(v = 'main') {
    view = v;
    fresh = null;
    msg('');
    render();
    const dlg = $('auth-dialog');
    if (!dlg.open) dlg.showModal();
  }

  // 요청 중에는 버튼을 막고, 실패하면 사람이 읽을 수 있는 문구만 보여 준다
  async function run(btn, fn) {
    btn.disabled = true;
    msg('');
    try { await fn(); }
    catch (e) { msg(errorText(e)); }
    finally { btn.disabled = false; }
  }
  const ok = ({ data, error }) => { if (error) throw error; return data; };

  function socialSignIn(b) {
    sessionStorage.setItem(STARTED_KEY, Date.now());
    run(b, async () => ok(await client().auth.signInWithOAuth({ provider: b.dataset.provider, options: { redirectTo: redirectTo(), queryParams: { prompt: 'select_account' } } })));
  }

  async function submitMain(e) {
    e.preventDefault();
    const email = $('auth-email').value.trim(), password = $('auth-password').value;
    await run($('auth-submit'), async () => {
      const auth = client().auth;
      if (mode === 'signin') {
        ok(await auth.signInWithPassword({ email, password }));
        $('auth-password').value = '';
        if (user) msg(t('authSignedIn'));
      } else if (mode === 'signup') {
        const data = ok(await auth.signUp({ email, password, options: { emailRedirectTo: redirectTo(), data: agreedNow() } }));
        $('auth-password').value = '';
        msg(t(data.session ? 'authSignedIn' : 'authCheckEmail'));
      } else {
        ok(await auth.resetPasswordForEmail(email, { redirectTo: redirectTo() }));
        msg(t('authResetSent'));
      }
    });
  }

  async function submitNewPassword(e) {
    e.preventDefault();
    await run($('auth-newpw-submit'), async () => {
      ok(await client().auth.updateUser({ password: $('auth-newpw-input').value, data: { has_password: true } })); // 구글·카카오로 가입한 계정은 비밀번호가 있는지 따로 알 수 없어서 적어 둠
      $('auth-newpw-input').value = '';
      view = 'account';
      render();
      msg(t('authPasswordChanged'));
    });
  }

  // 동의 거절: 방금 가입된 계정이면 지우고, 원래 있던 계정이면 로그아웃만. 이 브라우저의 메모는 그대로 둠
  async function refuseConsent() {
    if (isNewAccount(pending, Date.now())) ok(await sb.rpc('delete_my_account'));
    await sb.auth.signOut({ scope: 'local' });
  }

  // 로그아웃 전에 동기화 코드가 할 일(남은 변경 올리기 등)을 먼저 끝낸다
  async function signOut() {
    if (!sb) return;
    if (api.beforeSignOut) await api.beforeSignOut();
    ok(await sb.auth.signOut());
  }

  // 계정 삭제: DB 함수가 본인 계정만 지움 (메모·템플릿·폴더 같이 삭제) → 이 브라우저 데이터도 지우고 로그아웃
  // 공식 문서: 계정을 지워도 로그인 토큰은 만료 전까지 남음 → 이 브라우저에서 직접 로그아웃 (서버 계정은 이미 없으니 local)
  async function deleteAccount() {
    if (!sb) return;
    ok(await sb.rpc('delete_my_account'));
    if (api.wipeLocal) api.wipeLocal();
    await sb.auth.signOut({ scope: 'local' });
  }

  // 메모가 10개 이상 쌓였는데 로그인 안 했으면 한 번만 부드럽게 안내
  function nudge(count, show) {
    if (count < NUDGE_AT || user || hasStoredSession() || localStorage.getItem(NUDGE_KEY)) return;
    localStorage.setItem(NUDGE_KEY, '1');
    show(t('authNudge'), { label: t('authNudgeAction'), run: () => open() });
  }

  async function init() {
    $('btn-auth').onclick = () => open();
    $('auth-tabs').addEventListener('click', e => {
      const b = e.target.closest('.tab');
      if (b) { mode = b.dataset.mode; msg(''); render(); }
    });
    document.querySelectorAll('#auth-main [data-provider]').forEach(b => {
      b.onclick = () => socialSignIn(b);
    });
    $('auth-form').addEventListener('submit', submitMain);
    $('auth-agree').addEventListener('change', render);
    $('auth-consent-go').onclick = () => run($('auth-consent-go'), async () => ok(await sb.auth.updateUser({ data: agreedNow() })));
    $('auth-consent-no').onclick = () => run($('auth-consent-no'), refuseConsent);
    $('auth-newpw').addEventListener('submit', submitNewPassword);
    $('auth-signout').onclick = () => run($('auth-signout'), async () => { await signOut(); location.reload(); }); // 새로 읽어서 이 브라우저의 메모 목록을 비움
    // 이미 로그인한 사람도 메일의 링크로 바꿈 → 잠깐 빌린 기기로 남의 비밀번호를 못 바꿈
    $('auth-pw').onclick = () => run($('auth-pw'), async () => {
      ok(await sb.auth.resetPasswordForEmail(fresh.email, { redirectTo: redirectTo() }));
      msg(t('authPwSent', { email: fresh.email }));
    });
    $('auth-unlink-no').onclick = () => { view = 'account'; msg(''); render(); };
    $('auth-unlink-go').onclick = () => run($('auth-unlink-go'), disconnect);
    $('auth-delete').onclick = () => { view = 'delete'; msg(''); render(); };
    $('auth-delete-cancel').onclick = () => { view = 'account'; msg(''); render(); };
    $('auth-delete-export').onclick = () => $('btn-export-all').click();
    $('auth-delete-confirm').onclick = () => run($('auth-delete-confirm'), async () => { await deleteAccount(); location.reload(); });

    const started = startedHere();
    if (!hasStoredSession() && !hasCallback()) { emit(null); return; } // 익명: 네트워크 요청 0
    const callbackError = urlParams().get('error_description') || urlParams().get('error');
    const params = urlParams();
    let linked = false; // 로그인한 채 구글·카카오를 연결하고 돌아옴
    if (hasCallback()) history.replaceState(null, '', location.pathname); // 토큰·코드가 주소에 남지 않게
    if (params.has('access_token')) {
      const who = tokenUser(params.get('access_token'));
      linked = !!who && who.id === storedUserId() && params.has('provider_token');
      urlTrusted = !!who && (started || who.id === storedUserId() || await askLink(who.email));
      // 물어본 그 로그인 정보만 주소에 되돌려 라이브러리가 읽게 함 (같은 이름이 두 번 든 주소로 속이지 못하게)
      if (urlTrusted) history.replaceState(null, '', location.pathname + '#' + new URLSearchParams([...new Set(params.keys())].filter(k => k).map(k => [k, params.get(k)])));
      else if (!who) { open(); msg(t('authErrLink')); }
      if (!urlTrusted && !hasStoredSession()) { emit(null); return; }
    }
    await client().auth.initialize();
    if (urlTrusted) history.replaceState(null, '', location.pathname);
    if (linked) open();
    if (callbackError) { open(); msg(params.get('error_code') === 'identity_already_exists' ? t('authErrTaken') : t('authErrLink')); } // 만료된 메일 링크, 로그인 취소, 공급자 설정 안 됨 등
  }

  const api = {
    init, open, signOut, nudge,
    client: () => sb,
    user: () => user,
    onChange: cb => { listeners.push(cb); },
    beforeSignOut: null, // async () => {} — 동기화 코드가 설정
    wipeLocal: null, // () => {} — 동기화를 멈추고 이 브라우저 데이터 삭제 (동기화 코드가 설정)
  };
  return api;
})();
