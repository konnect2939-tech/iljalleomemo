// 휴지통: 지운 메모를 30일 동안 보관 → 되살리기 · 영구 삭제 · 비우기 (목록 맨 아래 버튼으로 열기)
const Trash = (() => {
  const t = (k, v) => I18n.t(k, v);
  const $ = id => document.getElementById(id);
  let opts = { onChange() {}, isHidden: () => false, toast() {} };

  function el(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    Object.assign(e, props);
    e.append(...kids);
    return e;
  }
  const btn = (label, onclick, className = '') => el('button', { type: 'button', textContent: label, onclick, className });
  const actions = (...kids) => el('div', { className: 'tpl-actions' }, ...kids);

  function show(title, ...kids) {
    $('trash-title').textContent = title;
    $('trash-body').replaceChildren(...kids);
    if (!$('trash-dialog').open) $('trash-dialog').showModal();
  }

  // 자동 삭제까지 남은 날 (최소 1일)
  const daysLeft = m => Math.max(1, Math.ceil((new Date(m.deleted_at).getTime() + Api.trashDays * 864e5 - Date.now()) / 864e5));
  const changed = () => { opts.onChange(); open(); };
  // 잠긴 메모가 섞여 있으면 영구 삭제 전에 본인 확인
  const unlocked = async list => !list.some(opts.isHidden) || Lock.requestUnlock();

  // 되돌릴 수 없으니 한 번 더 묻기
  function confirmErase(list, message) {
    show(t('trashEraseTitle'),
      el('p', { textContent: message }),
      actions(btn(t('cancel'), open), btn(t('trashErase'), async () => {
        if (!(await unlocked(list))) return open();
        for (const m of list) Api.erase(m.id);
        opts.toast(t('trashErased'));
        changed();
      }, 'danger')));
  }

  function open() {
    const list = Api.trash();
    if (!list.length) return show(t('trash'), el('p', { textContent: t('trashInfo', { n: Api.trashDays }) }), el('p', { className: 'tpl-empty', textContent: t('trashEmpty') }));
    show(t('trash'),
      el('p', { textContent: t('trashInfo', { n: Api.trashDays }) }),
      el('ul', { className: 'tpl-list' }, ...list.map(m => el('li', { className: 'tpl-row' },
        el('span', { className: 'tpl-name', textContent: (m.locked ? '🔒 ' : '') + (m.title || t('untitled')) },
          el('small', { className: 'trash-days', textContent: t('trashDaysLeft', { n: daysLeft(m) }) })),
        btn(t('trashRestore'), () => { Api.restore(m.id); opts.toast(t('trashRestored')); changed(); }),
        btn(t('trashErase'), () => confirmErase([m], t('trashEraseOne', { name: m.title || t('untitled') })), 'danger')))),
      actions(btn(t('trashEmptyAll'), () => confirmErase(list, t('trashEraseAll', { n: list.length })), 'danger')));
  }

  function init(o) { opts = { ...opts, ...o }; }

  return { init, open };
})();
