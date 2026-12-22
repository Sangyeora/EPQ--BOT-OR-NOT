import {letter} from './desk.js';

// A single engraved key, used both on its peg and in the lock.
const key = `<svg aria-hidden="true" viewBox="0 0 141 55">
  <defs>
    <linearGradient id="key-brass" x2="0" y2="1">
      <stop stop-color="#f2da96"/><stop offset=".28" stop-color="#a76b29"/>
      <stop offset=".48" stop-color="#f8da8b"/><stop offset=".54" stop-color="#bc8d49"/>
      <stop offset="1" stop-color="#704823"/>
    </linearGradient>
    <g id="office-key" stroke="#482811">
      <path fill="url(#key-brass)" d="M44 21H133L137 25V32H133V46H126V40H121V45H113V33H109V37H103V31H44Z"/>
      <path d="M46 22H133M46 27H136M105 32H130" fill="none" stroke-width="1.3" stroke="#f8d893"/>
      <path d="M60 19H68V33H60ZM53 20H58V32H53Z" fill="url(#key-brass)"/>
      <path fill-rule="evenodd" fill="url(#key-brass)" d="M50 26C50 13 37 6 29 6Q25 1 21 6C4 7 -4 25 7 38Q13 46 21 46Q25 51 29 46C39 45 50 38 50 26ZM39 26Q38 16 26 16C7 16 7 36 26 36Q38 36 39 26Z"/>
      <ellipse cx="26" cy="26" rx="18.5" ry="14.7" stroke="#76501f" stroke-width="1.4" fill="none"/>
      <path d="M7 18Q14 7 26 8T45 18M13 29Q21 45 37 33" stroke="#f7dd98" stroke-width="1.8" fill="none"/>
    </g>
  </defs>
  <use href="#office-key"/>
</svg>`;

export function mountDrawer({app, lang, onOpen, onRead}) {
  const zh = lang.startsWith('zh');
  const look = zh ? '拿起钥匙，低头查看' : 'Take the key and look down';
  const unlock = zh ? '用钥匙打开抽屉' : 'Use the key to open the drawer';
  const read = zh ? '打开信封' : 'Open the envelope';
  const back = zh ? '收起并返回' : 'Put away and return';
  const events = new AbortController();
  const signal = events.signal;
  const peg = document.createElement('button');
  peg.type = 'button';
  peg.className = 'secret-key';
  peg.setAttribute('aria-label', look);
  peg.title = look;
  peg.innerHTML = key;
  const view = document.createElement('dialog');
  view.id = 'secret-drawer';
  view.setAttribute('aria-label', zh ? '桌下' : 'Under the desk');
  view.innerHTML = `
    <div class="secret-cabinet">
      <div class="secret-tray">
        <button type="button" id="secret-note" aria-label="${read}" disabled><span aria-hidden="true">A</span></button>
      </div>
      <button type="button" id="secret-lock" aria-label="${unlock}" autofocus>
        <i class="secret-pull"></i>
        <i class="secret-plate"><b></b><svg viewBox="0 0 141 55" aria-hidden="true"><use href="#office-key"/></svg></i>
        <i class="secret-pull"></i>
      </button>
    </div>
    <article class="secret-letter" tabindex="-1" lang="en" hidden></article>
    <p class="secret-message" role="status"></p>
    <button type="button" class="secret-back" aria-label="${back}" title="${back}">×</button>`;
  app.append(peg, view);
  const face = view.querySelector('#secret-lock');
  const note = view.querySelector('#secret-note');
  const sheet = view.querySelector('article');
  // Native modal dialogs sit above the rest of the page, including the toast.
  const toast = document.querySelector('#achievement-toast');
  function restoreToast() {
    if (toast?.parentElement === view) document.body.append(toast);
  }
  for (const [i, line] of letter.entries()) {
    const p = document.createElement(i ? 'p' : 'h2');
    p.textContent = line;
    sheet.append(p);
  }
  // The note stays accessible even if the save service is temporarily unavailable.
  let saving = Promise.resolve();
  function save(action) {
    saving = saving.then(action).catch(() => {
      view.querySelector('.secret-message').textContent = zh ? '此发现暂未保存。' : 'Discovery not saved.';
    });
  }
  function lookDown() {
    if (document.querySelector('dialog[open], .desk-dragging, #skip-verdict:not([hidden])')) return;
    view.showModal();
    if (toast) view.append(toast);
    if (view.classList.contains('unlocked')) note.focus({preventScroll:true});
  }
  peg.onclick = lookDown;
  view.querySelector('.secret-back').onclick = () => view.close();
  view.onclick = e => { if (e.target === view) view.close(); };
  view.onclose = () => {
    restoreToast();
    sheet.hidden = true;
    view.scrollTop = 0;
    view.querySelector('.secret-cabinet').inert = false;
  };
  face.onclick = () => {
    face.disabled = true;
    view.classList.add('unlocked');
    save(onOpen);
    note.disabled = false;
    note.focus({preventScroll:true});
  };
  note.onclick = () => {
    view.querySelector('.secret-cabinet').inert = true;
    sheet.hidden = false;
    sheet.focus({preventScroll:true});
    save(onRead);
  };

  // Only empty wood at the bottom of the scene admits a further downward look.
  function edge(target) {
    return target.matches('.desk-edge, .desk-surface, .desk-layout') &&
      innerHeight + scrollY >= document.documentElement.scrollHeight - 2 &&
      target.closest('[data-view="desk"]:not(.desk-locked)');
  }
  app.addEventListener('wheel', e => {
    if (!e.ctrlKey && e.deltaY > 32 && e.deltaY > Math.abs(e.deltaX) && edge(e.target)) lookDown();
  }, {signal, passive:true});
  let start;
  app.addEventListener('pointerdown', e => {
    start = e.isPrimary && edge(e.target) ? e : null;
  }, {signal});
  app.addEventListener('pointerup', e => {
    if (e.pointerId === start?.pointerId && e.clientY - start.clientY > Math.max(42, Math.abs(e.clientX - start.clientX))) lookDown();
    start = null;
  }, {signal});
  return {dispose() {
    events.abort();
    restoreToast();
    view.close();
    view.remove();
    peg.remove();
  }};
}
