// 폴더 (선택 기능, 결정 0006): 만들기 · 이름 바꾸기/지우기 · 메모를 옮길 폴더 고르기
// 쓸 때는 절대 묻지 않음 → 정리하고 싶은 사람만 나중에 옮김
const Folders = (() => {
  const t = (k, v) => I18n.t(k, v);
  const $ = id => document.getElementById(id);
  let resolve = null;

  function el(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    Object.assign(e, props);
    e.append(...kids);
    return e;
  }
  const btn = (label, onclick, className = '') => el('button', { type: 'button', textContent: label, onclick, className });
  const actions = (...kids) => el('div', { className: 'tpl-actions' }, ...kids);

  function show(title, ...kids) {
    $('folder-title').textContent = title;
    $('folder-body').replaceChildren(...kids);
    if (!$('folder-dialog').open) $('folder-dialog').showModal();
  }
  // 결과를 돌려주고 닫기 (✕·Esc로 닫으면 undefined)
  function finish(value) {
    const r = resolve;
    resolve = null;
    $('folder-dialog').close();
    r?.(value);
  }
  const ask = draw => new Promise(r => {
    resolve?.(undefined);
    resolve = r;
    $('folder-dialog').classList.toggle('panel', matchMedia('(max-width: 720px)').matches); // 폰은 아래에서 올라오는 판
    draw();
  });

  const isPanel = () => $('folder-dialog').classList.contains('panel');
  // 폰: 색 고르기, 있는 폴더(f)는 [위로]·[아래로]·[폴더 삭제]도 (앱 folders.dart와 같은 판). onMoved = 순서를 바꾼 뒤
  function lookForm(f, onSave, onDelete, onMoved) {
    let color = Look.FOLDER_COLORS.includes(f?.color) ? f.color : 'yellow';
    const input = el('input', { type: 'text', className: 'folder-name', value: f?.name ?? '', maxLength: 40, placeholder: t('folderNamePh'), autocomplete: 'off' });
    input.setAttribute('aria-label', t('folderNamePh'));
    const icon = el('span', { className: 'folder-now' }), paint = () => icon.replaceChildren(Look.folderIcon({ color }, 46, true));
    const up = btn(t('moveUp'), () => move(-1), 'pill'), down = btn(t('moveDown'), () => move(1), 'pill');
    const at = () => Api.listFolders().findIndex(x => x.id === f.id);
    const ends = () => { up.disabled = at() <= 0; down.disabled = at() >= Api.listFolders().length - 1; };
    const move = by => { Api.moveFolder(f.id, at() + by); ends(); onMoved(); }; // 순서는 누르는 즉시 바뀜
    const form = el('form', { className: 'tpl-body' }, el('div', { className: 'panel-row' }, icon, input),
      Look.folderSwatches(color, c => { color = c; paint(); }),
      f ? el('div', { className: 'panel-row' }, up, down, btn(t('folderDelete'), onDelete, 'pill danger')) : '',
      el('button', { type: 'submit', className: 'pill dark tall', textContent: t('save') }));
    // 색을 안 바꿨으면 저장된 값 그대로 (나중 버전에서 추가된 색을 덮어쓰지 않게)
    form.onsubmit = e => { e.preventDefault(); const n = input.value.trim(); if (n) onSave(n, color === 'yellow' && !Look.FOLDER_COLORS.includes(f?.color) ? f?.color ?? null : color); else input.focus(); };
    paint();
    if (f) ends(); else setTimeout(() => input.focus()); // 색만 바꿀 때 키보드가 가리지 않게
    return form;
  }

  // 이름 입력 → 이름(문자열) 또는 undefined
  function nameForm(value, onSave, extra = '') {
    const input = el('input', { type: 'text', className: 'tpl-input', value, maxLength: 40, placeholder: t('folderNamePh') });
    const form = el('form', { className: 'auth-view' }, input, extra,
      actions(btn(t('cancel'), () => finish(undefined)), el('button', { type: 'submit', className: 'primary', textContent: t('save') })));
    form.onsubmit = e => { e.preventDefault(); const n = input.value.trim(); if (n) onSave(n); else input.focus(); };
    setTimeout(() => input.focus());
    return form;
  }

  // 새 폴더 → 만든 폴더 또는 undefined
  const showNew = done => show(t('folderNew'), isPanel() ? lookForm(null, (n, color) => done(Api.createFolder(n, color))) : nameForm('', n => done(Api.createFolder(n))));
  const create = () => ask(() => showNew(finish));

  // 폴더 관리: 이름(폰은 색·순서도) 바꾸기 · 지우기(안의 메모는 남음)
  const manage = (f, onMoved) => ask(() => {
    const confirmDelete = () => show(t('folderDelete'),
      el('p', { textContent: t('folderDeleteAsk', { name: f.name }) }),
      isPanel()
        ? el('div', { className: 'panel-row' }, btn(t('cancel'), () => finish(undefined), 'pill tall grow'), btn(t('delete'), remove, 'pill tall grow red'))
        : actions(btn(t('cancel'), () => finish(undefined)), btn(t('delete'), remove, 'danger')));
    const remove = () => { Api.removeFolder(f.id); finish('deleted'); };
    if (isPanel()) return show(t('folderEdit'), lookForm(f, (name, color) => { Api.updateFolder(f.id, { name, color }); finish('renamed'); }, confirmDelete, onMoved));
    show(t('folderManage'), nameForm(f.name, name => { Api.updateFolder(f.id, { name }); finish('renamed'); },
      el('p', {}, btn(t('folderDelete'), confirmDelete, 'danger'))));
  });

  // 옮길 폴더 고르기 → 폴더 id, null(폴더 없음), undefined(취소)
  const pick = currentId => ask(() => {
    const item = (name, folder) => {
      const id = folder?.id ?? null, on = (currentId ?? null) === id;
      const b = btn(folder && !isPanel() ? '📁 ' + name : name, () => finish(id), 'tpl-item');
      if (isPanel()) { b.prepend(Look.folderIcon(folder, 28, true)); if (on) b.append(Look.icon('check', 22)); }
      if (on) b.setAttribute('aria-current', 'true');
      return b;
    };
    show(t('folderPickTitle'),
      el('div', { className: 'tpl-list' },
        item(t('folderNone'), null),
        ...Api.listFolders().map(f => item(f.name, f))),
      // 같은 창에서 새 폴더를 만들고 바로 그 폴더로 옮김
      actions(btn(t('folderNew'), () => showNew(f => finish(f.id)), isPanel() ? 'pill dark tall grow' : '')));
  });

  function init() {
    const dialog = $('folder-dialog');
    dialog.onclick = e => { if (isPanel() && e.target === dialog && e.clientY < dialog.getBoundingClientRect().top) dialog.close(); }; // 바깥(어두운 곳)
    $('folder-dialog').addEventListener('close', () => { if (resolve) { const r = resolve; resolve = null; r(undefined); } });
  }

  return { init, create, manage, pick };
})();
