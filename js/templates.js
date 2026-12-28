// 사용자 템플릿: 고르기 · 관리(만들기/고치기/지우기)
// 템플릿을 누르면 그 양식이 채워진 메모가 열림 → 내용만 채우면 되고 항목을 빠뜨리지 않음
const Templates = (() => {
  const t = (k, v) => I18n.t(k, v);
  const $ = id => document.getElementById(id);
  let onPick = null, view = null, watching = false;

  // 커서 = 둘째 줄 끝 (첫 줄은 제목, 그 아래 첫 항목부터 바로 채우게)
  function cursorPos(content) {
    const first = content.indexOf('\n');
    if (first < 0) return content.length;
    const second = content.indexOf('\n', first + 1);
    return second < 0 ? content.length : second;
  }

  // ---------- 공유 링크 ----------
  // 템플릿(이름+내용)을 주소의 # 뒤에 담음 → # 뒤는 서버로 가지 않아 서버·로그인 없이 공유 (받은 뒤엔 각자 복사본)
  const SHARE_PREFIX = '#tpl=';
  const SHARE_MAX = 30000; // 링크 글자 수 상한 (메신저·브라우저에서 잘리지 않게)
  function encodeShare(tpl) {
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, n: tpl.name, c: tpl.content }));
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // 깨졌거나 너무 길거나 내용이 없으면 null
  function decodeShare(code) {
    try {
      if (!code || code.length > SHARE_MAX || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
      const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
      const d = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, ch => ch.charCodeAt(0))));
      if (typeof d?.n !== 'string' || typeof d.c !== 'string' || !d.c.trim()) return null;
      return { name: (d.n.trim() || Search.titleOf(d.c)).slice(0, 60), content: d.c };
    } catch { return null; }
  }
  const shareUrl = tpl => location.origin + location.pathname + SHARE_PREFIX + encodeShare(tpl);

  function el(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    Object.assign(e, props);
    e.append(...kids);
    return e;
  }
  const btn = (label, onclick, className = '') => el('button', { type: 'button', textContent: label, onclick, className });
  const actions = (...kids) => el('div', { className: 'tpl-actions' }, ...kids);
  function show(fn, title, ...kids) {
    view = fn;
    $('tpl-title').textContent = title;
    $('tpl-body').replaceChildren(...kids);
  }
  const emptyMsg = () => el('p', { className: 'tpl-empty', textContent: t('tplEmpty') });

  function showPicker() {
    const list = Api.listTemplates();
    show(showPicker, t('tplPickTitle'),
      list.length ? el('div', { className: 'tpl-list' }, ...list.map(x => btn(x.name, () => {
        $('tpl-dialog').close();
        onPick?.(x);
      }, 'tpl-item'))) : emptyMsg(),
      actions(btn(t('tplManage'), showManage), btn(t('tplNew'), () => showEdit(null, showPicker), 'primary'))); // 새 템플릿은 첫 화면에서 바로
  }

  function showManage() {
    const list = Api.listTemplates();
    const msg = el('p', { className: 'tpl-status' });
    msg.setAttribute('aria-live', 'polite');
    show(showManage, t('tplManage'),
      list.length ? el('ul', { className: 'tpl-list' }, ...list.map(x => el('li', { className: 'tpl-row' },
        el('span', { className: 'tpl-name', textContent: x.name }),
        btn(t('tplShare'), () => share(x, msg)),
        btn(t('edit'), () => showEdit(x)),
        btn(t('delete'), () => showDelete(x), 'danger')))) : emptyMsg(),
      list.length ? el('p', { className: 'muted', textContent: t('tplShareNote') }) : '',
      msg,
      actions(btn(t('tplBack'), showPicker), btn(t('tplNew'), () => showEdit(null), 'primary')));
  }

  // 폰: 기기 공유 창(카톡·문자…) / PC: 링크 복사. 복사가 막히면 링크를 보여 줘서 직접 복사
  async function share(x, msg) {
    const url = shareUrl(x);
    if (url.length > SHARE_MAX) { msg.textContent = t('tplShareTooLong'); return; }
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title: x.name, text: t('tplShareText', { name: x.name }), url }); return; }
      catch (e) { if (e.name === 'AbortError') return; } // 사용자가 닫음
    }
    try {
      await navigator.clipboard.writeText(url);
      msg.textContent = t('tplShareCopied', { name: x.name });
    } catch {
      const box = el('input', { className: 'tpl-input', readOnly: true, value: url });
      msg.replaceChildren(t('tplShareManual'), box);
      box.select();
    }
  }

  // 받은 템플릿: 내용을 글자로만 보여 주고(실행 없음) 추가할지 묻기
  function showReceive(tpl, done) {
    const already = Api.listTemplates().some(x => x.name === tpl.name && x.content === tpl.content);
    show(showReceive, t('tplReceivedTitle'),
      el('p', { className: 'tpl-name', textContent: tpl.name }),
      el('pre', { className: 'tpl-preview', textContent: tpl.content }),
      already ? el('p', { className: 'muted', textContent: t('tplAlready') }) : '',
      actions(btn(t('cancel'), () => $('tpl-dialog').close()),
        already ? '' : btn(t('tplAdd'), () => {
          try { Api.createTemplate(tpl); } catch { done(t('storageFull')); return; }
          $('tpl-dialog').close();
          done(t('tplAdded', { name: tpl.name }));
        }, 'primary')));
  }

  // 앱을 열 때 주소에 #tpl= 이 있으면 받기 창. 주소에서는 바로 지움(새로고침해도 다시 안 뜨게)
  function receive(done) {
    if (!location.hash.startsWith(SHARE_PREFIX)) return false;
    const tpl = decodeShare(location.hash.slice(SHARE_PREFIX.length));
    history.replaceState(null, '', location.pathname + location.search);
    if (!tpl) { done(t('tplShareBroken')); return true; }
    showReceive(tpl, done);
    if (!$('tpl-dialog').open) $('tpl-dialog').showModal();
    return true;
  }

  // back: 저장·취소 뒤 돌아갈 화면 (고르기 창에서 만들면 고르기 창으로)
  function showEdit(x, back = showManage) {
    const name = el('input', { type: 'text', className: 'tpl-input', value: x?.name ?? '', maxLength: 60, placeholder: t('tplNamePh') });
    const content = el('textarea', { className: 'tpl-input tpl-content', value: x?.content ?? '', rows: 10, spellcheck: false, placeholder: t('tplContentPh') });
    const msg = el('p', { className: 'tpl-msg' });
    msg.setAttribute('aria-live', 'polite');
    const save = () => {
      const c = content.value;
      const n = name.value.trim() || Search.titleOf(c);
      if (!n && !c.trim()) return back();
      try { x ? Api.updateTemplate(x.id, { name: n, content: c }) : Api.createTemplate({ name: n, content: c }); }
      catch { msg.textContent = t('storageFull'); return; }
      back();
    };
    show(showEdit, x ? t('tplEditTitle') : t('tplNew'),
      el('label', { className: 'tpl-field' }, el('span', { textContent: t('tplName') }), name),
      el('label', { className: 'tpl-field' }, el('span', { textContent: t('tplContent') }), content),
      el('p', { className: 'muted', textContent: t('tplContentHint') }),
      msg,
      actions(btn(t('cancel'), back), btn(t('tplSave'), save, 'primary')));
    name.focus();
  }

  // window.confirm 대신 대화상자 안에서 한 번 더 확인
  function showDelete(x) {
    show(showDelete, t('tplDeleteTitle'),
      el('p', { textContent: t('tplDeleteAsk', { name: x.name }) }),
      actions(btn(t('cancel'), showManage), btn(t('delete'), () => { Api.removeTemplate(x.id); showManage(); }, 'danger')));
  }

  // 예시 템플릿 13개 (언어 파일의 이름·본문 키, 고정 id …01~13. 앱 templates.dart와 같은 id·문구)
  // + 사용 방법 안내 메모 (…101, 앱과 버튼이 달라 글도 다름). 앱을 열 때마다 없던 것은 넣고, 안 고친 것은 새 버전으로
  // 01~04의 본문은 바꾸지 않음 → 그 양식으로 쓴 예전 메모가 앱에서 칸으로 안 열림
  function seedExamples() {
    const ORDER = [4, 2, 11, 5, 12, 8, 10, 6, 7, 3, 9, 13, 1]; // 보이는 순서 (앞의 4개가 홈에, 사용자 결정 2026-12-28)
    const examples = [['tplExampleName', 'template'], ['tplMeetingName', 'tplMeeting'], ['tplCheckName', 'tplCheck'],
      ['tplDailyName', 'tplDaily'], ['tplGuideName', 'tplGuide'], ['tplTodoName', 'tplTodo'], ['tplMorningName', 'tplMorning'],
      ['tplExamName', 'tplExam'], ['tplMistakeName', 'tplMistake'], ['tplLectureName', 'tplLecture'],
      ['tplAssignmentName', 'tplAssignment'], ['tplRecipeName', 'tplRecipe'], ['tplShoppingName', 'tplShopping']]
      .map(([n, c], i) => ({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, name: t(n), content: t(c),
        position: Date.parse('2000-01-01T00:00:00Z') + 1 + ORDER.indexOf(i + 1) }));
    const guide = t('guideMemo');
    try {
      Api.seed('templates', examples);
      Api.seed('memos', [{ id: '00000000-0000-4000-8000-000000000101', content: guide, title: Search.titleOf(guide), tags: Search.extractTags(guide) }]);
    } catch { /* 저장 공간 부족이면 예시 없이 */ }
  }

  // cb(템플릿): 고른 템플릿으로 메모를 시작. 폰은 색종이를 펼친 화면(forms.js), 거기서 [빈 종이]를 고르면 onBlank
  function open(cb, onBlank) {
    if (matchMedia('(max-width: 720px)').matches) return Forms.open(cb, onBlank);
    onPick = cb;
    if (!watching) {
      watching = true;
      // 다른 탭에서 바뀌면 목록 화면만 새로 그림 (작성 중인 폼은 건드리지 않음)
      Api.onTemplatesChange(() => { if ($('tpl-dialog').open && (view === showPicker || view === showManage)) view(); });
    }
    showPicker();
    if (!$('tpl-dialog').open) $('tpl-dialog').showModal();
  }

  return { open, share, seedExamples, cursorPos, receive, encodeShare, decodeShare };
})();
