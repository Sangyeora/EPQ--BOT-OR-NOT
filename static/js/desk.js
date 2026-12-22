const copy = {
  en: {
    practice: 'Practice sample', dossier: 'Case file', empty: 'No active file', evidence: 'Overall evidence', tone: 'Tone', impression: 'Overall impression', syntax: 'Grammar / sentence structure', whole: 'Whole passage', noCue: 'No specific linguistic cue',
    ai: 'AI', human: 'Human', unsure: 'Unsure', end: 'End review', window: 'Look up at the window', desk: 'Look down at the desk', review: 'Review filed document', previous: 'Previous', next: 'Next', leftBook: 'Open the sun ledger', rightBook: 'Open the moon book', close: 'Close', leftBookTitle: 'Shift ledger', leftBookText: 'The remaining entries are blank.', confirm: 'End review session and open report?', yes: 'Yes', no: 'No', failed: 'Could not save. Try again.', saved: 'Filed documents', bookFailed: 'The letter is here. Your discovery could not be saved.'
  },
  zh: {
    practice: '练习样本', dossier: '档案编号', empty: '暂无档案', evidence: '整体依据', tone: '语气', impression: '整体感觉', syntax: '语法／句式', whole: '整段文字', noCue: '没有明确的语言线索',
    ai: 'AI', human: '人类', unsure: '不确定', end: '结束审查', window: '抬头看向视窗', desk: '低头看向桌面', review: '查看已归档文件', previous: '上一份', next: '下一份', leftBook: '翻开日纹账簿', rightBook: '翻开月纹藏书', close: '合上', leftBookTitle: '值班记录', leftBookText: '后面的页还是空白。', confirm: '结束本轮审查并查看报告？', yes: '是', no: '否', failed: '保存失败，请再试一次。', saved: '已归档文件', bookFailed: '已找到这封信。暂时无法保存发现记录。'
  }
};

export const letter = [
  'HEY, YOU FOUND IT!!!',
  'Thank you for playing my little small tiny mini minute micro nano website game.',
  "I'm actually just an Y12 student doing my EPQ.",
  'Every document you reviewed and every word you underlined helps me with my research. It really means a lot to me that you spent some of your time here!!!',
  'I hope you had fun…!',
  'And I appreciate all your efforts…',
  'I like you. Take care of yourself! AND have a nice day!!',
  '——Sangyeora'
];

const categories = ['tone', 'impression', 'syntax', 'whole'];
// Use open, upright letterforms. A filed page keeps its author's hand.
const handwriting = ['Patrick Hand', 'Delius', 'Handlee'];

function useHandwriting(element, order) {
  const family = handwriting[(order - 1) % handwriting.length] || handwriting[0];
  element.style.setProperty('--case-font', '"' + family + '"');
  element.style.setProperty('--case-size', family === 'Patrick Hand' ? '1' : '.91');
}

function markup(words, overtime) {
  return `
    <section id="desk-screen" class="desk-screen" data-view="desk">
      <div class="inspection-wall" aria-hidden="true"></div>
      <div class="inspection-window" id="inspection-window"><div id="observation" class="observation"></div></div>
      <div class="camera-gesture" aria-hidden="true"></div>
      <button class="camera-position" id="look-window" type="button">${words.window}</button>
      <button class="camera-position" id="look-desk" type="button" hidden>${words.desk}</button>
      <div class="desk-surface" id="desk-surface">
        <div class="desk-edge" aria-hidden="true"></div>
        <div class="desk-layout">
          <div class="desk-tools" id="desk-tools">
            ${overtime ? `<button id="end-bell" class="desk-tool desk-bell end-bell" type="button"><i></i><span>${words.end}</span></button>` : ''}
            <button id="file-ai" class="desk-tool desk-stamp" type="button" data-verdict="AI"><i></i><span>${words.ai}</span></button>
            <button id="dismiss-bell" class="desk-tool desk-bell" type="button" data-verdict="Unsure"><i></i><span>${words.unsure}</span></button>
            <button id="file-human" class="desk-tool desk-stamp human-stamp" type="button" data-verdict="Human"><i></i><span>${words.human}</span></button>
          </div>
          <button id="desk-ledger" class="desk-book left-book" type="button" aria-label="${words.leftBook}"><i></i></button>
          <button id="letter-book" class="desk-book right-book" type="button" aria-label="${words.rightBook}"><i></i></button>
          <article id="dossier" class="dossier"><header class="dossier-header"><h1></h1></header><div id="case-text" class="case-text" lang="en"></div><div id="case-evidence" class="case-evidence"></div><p id="case-error" class="case-error" role="alert"></p></article>
          <div class="file-tray filed-ai" id="filed-ai"></div><div class="file-tray filed-human" id="filed-human"></div>
        </div>
      </div>
      <dialog class="desk-dialog" id="book-letter" aria-labelledby="book-title">
        <article class="book-pages" id="book-pages"><h2 id="book-title"></h2><div id="book-text"></div></article>
        <p id="book-error" class="case-error" role="status"></p>
        <form method="dialog"><button type="submit" id="close-book-letter">${words.close}</button></form>
      </dialog>
      <dialog class="desk-dialog" id="filed-dialog" aria-labelledby="filed-title">
        <article class="filed-pages"><h2 id="filed-title"></h2><div id="filed-text" lang="en"></div></article>
        <nav class="filed-navigation"><button id="filed-prev" type="button">← ${words.previous}</button><button id="filed-next" type="button">${words.next} →</button></nav>
        <form method="dialog"><button type="submit">${words.close}</button></form>
      </dialog>
      ${overtime ? `<dialog class="desk-dialog" id="confirm-end" aria-labelledby="end-question"><h2 id="end-question">${words.confirm}</h2><p id="end-error" class="case-error" role="alert"></p><div class="end-options"><button id="end-yes" type="button">${words.yes}</button><form method="dialog"><button type="submit" autofocus>${words.no}</button></form></div></dialog>` : ''}
    </section>`;
}

function appendPassage(container, segments, marked, editable) {
  // Keep punctuation with the word, while leaving the indexed evidence unchanged.
  let group;
  function appendUnit(content) {
    if (!group) {
      group = document.createElement('span');
      group.className = 'case-token';
      container.append(group);
    }
    group.append(content);
  }
  for (const segment of segments || []) {
    if (!Number.isInteger(segment.index)) {
      for (const part of segment.text.match(/\s+|\S+/g) || []) {
        if (/^\s/.test(part)) {
          group = null;
          container.append(part);
        } else appendUnit(part);
      }
      continue;
    }
    const word = document.createElement(editable ? 'button' : 'span');
    const checked = marked.has(segment.index);
    word.className = 'case-word';
    word.textContent = segment.text;
    if (editable) {
      word.type = 'button';
      word.dataset.index = String(segment.index);
      word.setAttribute('aria-pressed', String(checked));
    } else if (checked) {
      word.classList.add('marked');
    }
    appendUnit(word);
  }
}

function setBook(title, text, titleText, lines, language) {
  title.textContent = titleText;
  text.replaceChildren();
  text.parentElement.lang = language;
  for (const line of lines) {
    const paragraph = document.createElement('p');
    paragraph.textContent = line;
    text.append(paragraph);
  }
}

// The plunger excites two decaying partials. The stamp has a shorter wooden knock.
let deskAudio;
function playToolSound(bell, {mute, master, ambient}) {
  const volume = master * ambient;
  if (mute || !volume || !window.AudioContext) return;
  try {
    deskAudio ??= new AudioContext();
    if (deskAudio.state === 'suspended') deskAudio.resume().catch(() => {});
    const start = deskAudio.currentTime;
    const partials = bell ? [[1175, .95], [3020, .38]] : [[136, .12], [330, .05]];
    for (const [frequency, decay] of partials) {
      const tone = deskAudio.createOscillator();
      const gain = deskAudio.createGain();
      tone.frequency.value = frequency;
      tone.type = bell ? 'sine' : 'triangle';
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime((bell ? .12 : .32) * volume, start + .003);
      gain.gain.exponentialRampToValueAtTime(.0001, start + decay);
      tone.connect(gain).connect(deskAudio.destination);
      tone.start(start);
      tone.stop(start + decay);
    }
  } catch { /* The desk remains usable without audio output. */ }
}

export function mountDesk(root, {state, lang = 'en', preferences = () => ({}), onDecision, onEvent, onDraft, onBook, onEnd}) {
  const words = copy[lang.startsWith('zh') ? 'zh' : 'en'];
  const immersive = state.mode !== 'research';
  const overtime = immersive && state.phase === 'overtime';
  const dossier = state.current;
  const draft = state.draft || {};
  const chosen = new Set(draft.evidence || []);
  const kinds = new Set(draft.evidenceKinds || []);
  let noSpecificCue = Boolean(draft.noSpecificCue);
  let locked = !dossier;
  let view = 'desk';
  let deskScroll = 0;
  let practice = state.practice ? 'briefing' : null;
  let drag = null;
  let dragFrame = 0;
  let swipe = null;
  let ignorePaperClick = false;
  const events = new AbortController();
  const options = {signal: events.signal};
  root.innerHTML = markup(words, overtime);
  const get = selector => root.querySelector(selector);
  const room = get('#desk-screen');
  const desk = get('#desk-surface');
  const paper = get('#dossier');
  const passage = get('#case-text');
  const evidence = get('#case-evidence');
  const lookWindow = get('#look-window');
  const lookDesk = get('#look-desk');
  const scene = get('#inspection-window');
  const reduced = () => document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!immersive) room.classList.add('research-desk');
  if (state.practice) room.classList.add('practice-desk');
  if (dossier) {
    const heading = get('.dossier-header h1');
    heading.textContent = state.practice ? words.practice : words.dossier + ' ';
    if (!state.practice) {
      const identifier = document.createElement('span');
      identifier.textContent = dossier.id;
      heading.append(identifier);
    }
    if (immersive) useHandwriting(passage, dossier.order);
    appendPassage(passage, dossier.segments, chosen, true);
    if (!state.practice) {
      const heading = document.createElement('h2');
      heading.textContent = words.evidence;
      const group = document.createElement('div');
      group.className = 'evidence-options';
      for (const key of categories) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.dataset.evidenceKind = key;
        chip.setAttribute('aria-pressed', String(kinds.has(key)));
        chip.textContent = words[key];
        group.append(chip);
      }
      evidence.append(heading, group);
      if (!immersive) {
        const label = document.createElement('label');
        label.className = 'no-cue';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = noSpecificCue;
        label.append(checkbox, document.createTextNode(words.noCue));
        evidence.append(label);
        checkbox.addEventListener('change', () => {
          noSpecificCue = checkbox.checked;
          if (noSpecificCue) {
            chosen.clear();
            kinds.clear();
            paper.querySelectorAll('[aria-pressed]').forEach(element => element.setAttribute('aria-pressed', 'false'));
          }
          updateDraft();
        }, options);
      }
    }
  } else {
    get('.dossier-header h1').textContent = words.empty;
    paper.classList.add('empty-dossier');
  }
  get('#desk-ledger').disabled = Boolean(state.practice || !immersive);
  get('#letter-book').disabled = Boolean(state.practice || !immersive);

  function emitEvent(action) {
    if (onEvent) Promise.resolve(onEvent(action)).catch(() => {});
  }

  function payload() {
    return {id: dossier.id, evidence: [...chosen].sort((a, b) => a - b), evidenceKinds: [...kinds], noSpecificCue};
  }

  function updateDraft() {
    if (onDraft) Promise.resolve(onDraft(payload())).catch(() => {});
  }

  function syncControls() {
    room.classList.toggle('desk-locked', locked);
    room.querySelectorAll('[data-verdict], button.case-word, [data-evidence-kind], .no-cue input').forEach(element => {
      if (!practice) element.disabled = locked;
      else if (element.dataset.index !== undefined) element.disabled = locked || !['mark', 'erase'].includes(practice);
      else element.disabled = locked || practice !== 'bell' || element.dataset.verdict !== 'Unsure';
    });
  }
  function lock(value) {
    locked = value;
    syncControls();
  }
  lock(locked);

  function practiceStep(step) {
    if (!state.practice) return;
    practice = step;
    syncControls();
  }

  function show(next, {cinematic = false} = {}) {
    if (!immersive || view === next || (next !== 'window' && next !== 'desk')) return false;
    if ((locked || practice) && !cinematic) return false;
    if (next === 'window') {
      deskScroll = window.scrollY;
      window.scrollTo(0, 0);
    }
    view = next;
    room.dataset.view = view;
    desk.inert = next === 'window';
    scene.inert = next === 'desk';
    lookWindow.hidden = next === 'window';
    lookDesk.hidden = next === 'desk';
    if (next === 'desk' && deskScroll && !practice) window.scrollTo(0, deskScroll);
    if (next === 'window' && !cinematic && !state.practice) emitEvent('look_up');
    room.dispatchEvent(new CustomEvent('camera-view', {detail: {view: next, cinematic}}));
    return true;
  }
  scene.inert = true;
  lookWindow.addEventListener('click', () => { if (show('window')) lookDesk.focus({preventScroll: true}); }, options);
  lookDesk.addEventListener('click', () => { if (show('desk')) lookWindow.focus({preventScroll: true}); }, options);
  document.addEventListener('keydown', event => {
    if (!event.altKey || document.querySelector('dialog[open]') || event.target.matches('input, textarea, select')) return;
    const next = event.key === 'ArrowUp' ? 'window' : event.key === 'ArrowDown' ? 'desk' : null;
    if (next && show(next)) event.preventDefault();
  }, options);
  room.addEventListener('wheel', event => {
    if (Math.abs(event.deltaY) < 11 || Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.ctrlKey || drag) return;
    if (view === 'desk' && window.scrollY > 1 && event.target.closest('.dossier, .desk-surface')) return;
    const next = event.deltaY < 0 ? 'window' : 'desk';
    if (show(next) || view === 'window') event.preventDefault();
  }, {passive: false, signal: events.signal});

  function ring(bell) {
    if (!immersive) return;
    playToolSound(true, preferences());
    if (reduced() || preferences().skipAnimation) return;
    bell.classList.add('is-ringing');
    bell.addEventListener('animationend', () => bell.classList.remove('is-ringing'), {once: true, ...options});
  }

  function submit(decision, point) {
    if (locked || !dossier || !onDecision || (practice && (practice !== 'bell' || decision !== 'Unsure'))) return;
    get('#case-error').textContent = '';
    lock(true);
    if (decision === 'Unsure') ring(get('#dismiss-bell'));
    Promise.resolve().then(() => onDecision({...payload(), decision}, point)).catch(error => {
      if (!room.isConnected) return;
      get('#case-error').textContent = error?.message || words.failed;
      lock(false);
    });
  }

  function withCueCleared() {
    noSpecificCue = false;
    const checkbox = get('.no-cue input');
    if (checkbox) checkbox.checked = false;
  }

  paper.addEventListener('click', event => {
    if (ignorePaperClick) {
      event.preventDefault();
      return;
    }
    if (locked || (practice && practice !== 'mark' && practice !== 'erase')) return;
    const word = event.target.closest('.case-word[data-index]');
    if (!word) return;
    const index = Number(word.dataset.index);
    const remove = chosen.has(index);
    if (remove) chosen.delete(index);
    else {
      chosen.add(index);
      withCueCleared();
    }
    word.setAttribute('aria-pressed', String(!remove));
    emitEvent(remove ? 'remove_evidence' : 'mark_evidence');
    if (practice === 'erase' && index === 10 && remove && !reduced()) {
      // Finish the pen stroke before the instructor raises the camera.
      practiceStep('explaining');
      setTimeout(() => { if (!events.signal.aborted) updateDraft(); }, 270);
    } else updateDraft();
  }, options);
  evidence.addEventListener('click', event => {
    const button = event.target.closest('[data-evidence-kind]');
    if (locked || !button) return;
    const kind = button.dataset.evidenceKind;
    const remove = kinds.has(kind);
    if (remove) kinds.delete(kind);
    else {
      kinds.add(kind);
      withCueCleared();
    }
    button.setAttribute('aria-pressed', String(!remove));
    if (!remove) emitEvent('mark_evidence');
    updateDraft();
  }, options);

  function startDrag(event) {
    if (!immersive || practice || locked || drag || !event.isPrimary || event.button !== 0 || view !== 'desk') return;
    const tool = event.target.closest('.desk-stamp');
    const sheet = event.target.closest('.dossier');
    if (!tool && (!sheet || event.target.closest('.case-evidence'))) return;
    drag = {target: tool || sheet, bounds: paper.getBoundingClientRect(), x: event.clientX, y: event.clientY, id: event.pointerId, tool, moved: false};
  }

  function moveDrag(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved) {
      if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
      if (!drag.tool && Math.abs(dx) < Math.abs(dy)) {
        drag = null;
        return;
      }
      drag.moved = true;
      drag.target.setPointerCapture(event.pointerId);
      drag.target.classList.add('desk-dragging');
    }
    drag.dx = dx;
    drag.dy = dy;
    if (!dragFrame) dragFrame = requestAnimationFrame(paintDrag);
  }

  // Sample geometry once per pickup. Compositor properties carry each move.
  function paintDrag() {
    dragFrame = 0;
    const {tool, target, bounds, dx, dy, x, y} = drag;
    target.style.translate = `${dx}px ${tool ? dy : 0}px`;
    if (tool) {
      paper.classList.toggle('stamp-target', x + dx >= bounds.left && x + dx <= bounds.right && y + dy >= bounds.top && y + dy <= bounds.bottom);
    } else {
      const distance = Math.max(-1, Math.min(1, dx / Math.min(150, bounds.width / 3)));
      paper.style.rotate = `${distance * 5}deg`;
      desk.style.setProperty('--lit-left', Math.max(0, -distance));
      desk.style.setProperty('--lit-right', Math.max(0, distance));
    }
  }

  function stopDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const {target, x, tool, moved} = drag;
    drag = null;
    if (!moved) return;
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
    desk.style.removeProperty('--lit-left');
    desk.style.removeProperty('--lit-right');
    target.classList.remove('desk-dragging');
    target.style.translate = '';
    target.style.rotate = '';
    paper.classList.remove('stamp-target');
    ignorePaperClick = true;
    setTimeout(() => { ignorePaperClick = false; }, 0);
    if (event.type === 'pointercancel') return;
    if (tool) {
      const rect = paper.getBoundingClientRect();
      if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) {
        submit(tool.dataset.verdict, {x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height});
      }
    } else if (Math.abs(event.clientX - x) >= Math.min(150, paper.offsetWidth / 3)) {
      submit(event.clientX < x ? 'AI' : 'Human');
    }
  }
  room.addEventListener('pointerdown', startDrag, options);
  window.addEventListener('pointermove', moveDrag, options);
  window.addEventListener('pointerup', stopDrag, options);
  window.addEventListener('pointercancel', stopDrag, options);
  room.addEventListener('pointerdown', event => {
    if (!immersive || practice || locked || !event.isPrimary || event.button !== 0 || event.target.closest('.dossier, button, dialog, .file-tray')) return;
    swipe = {id: event.pointerId, x: event.clientX, y: event.clientY};
  }, options);
  window.addEventListener('pointerup', event => {
    if (!swipe || swipe.id !== event.pointerId) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dy) > Math.max(38, Math.abs(dx))) show(dy < 0 ? 'window' : 'desk');
  }, options);
  window.addEventListener('pointercancel', () => { swipe = null; }, options);
  room.querySelectorAll('[data-verdict]').forEach(tool => tool.addEventListener('click', () => {
    if (!ignorePaperClick) submit(tool.dataset.verdict);
  }, options));

  function showFiled(entries, index) {
    const entry = entries[index];
    const dialog = get('#filed-dialog');
    const previous = get('#filed-prev');
    const next = get('#filed-next');
    get('.filed-navigation').hidden = entries.length < 2;
    previous.disabled = index === 0;
    next.disabled = index === entries.length - 1;
    previous.onclick = () => showFiled(entries, index - 1);
    next.onclick = () => showFiled(entries, index + 1);
    get('#filed-title').textContent = `${words.dossier} ${entry.id} · ${entry.decision === 'AI' ? 'AI-GENERATED' : 'HUMAN'}`;
    const text = get('#filed-text');
    text.replaceChildren();
    useHandwriting(text, entry.order);
    appendPassage(text, entry.segments, new Set(entry.evidence || []), false);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }

  function imprint(decision) {
    const stamp = document.createElement('strong');
    stamp.className = 'paper-verdict';
    stamp.textContent = decision === 'AI' ? 'AI-GENERATED' : 'HUMAN';
    stamp.classList.toggle('human-verdict', decision === 'Human');
    return stamp;
  }

  function paintFiled() {
    for (const outcome of ['AI', 'Human']) {
      const tray = get(`#filed-${outcome.toLowerCase()}`);
      tray.replaceChildren();
      const entries = (state.archived || []).filter(entry => entry.decision === outcome);
      if (!entries.length) continue;
      // Only the top sheet needs interactive text. The exposed edges underneath
      // reflect the stack depth, and the viewer can leaf through every original.
      const entry = entries.at(-1);
      const filed = document.createElement('button');
      filed.className = 'filed-slip';
      filed.type = 'button';
      filed.setAttribute('aria-label', `${words.review} ${entry.id}`);
      const header = document.createElement('span');
      header.className = 'dossier-header';
      const heading = document.createElement('span');
      heading.textContent = words.dossier + ' ';
      const identifier = document.createElement('span');
      identifier.textContent = entry.id;
      heading.append(identifier);
      header.append(heading);
      const writing = document.createElement('span');
      writing.className = 'case-text';
      writing.lang = 'en';
      useHandwriting(writing, entry.order);
      appendPassage(writing, entry.segments, new Set(entry.evidence || []), false);
      filed.append(header, imprint(outcome), writing);
      filed.addEventListener('click', () => showFiled(entries, entries.length - 1), options);
      for (let layer = Math.min(4, entries.length - 1); layer > 0; layer--) {
        const sheet = document.createElement('i');
        sheet.style.setProperty('--depth', layer);
        tray.append(sheet);
      }
      tray.append(filed);
    }
  }
  paintFiled();

  const bookDialog = get('#book-letter');
  function openBook(right) {
    if (bookDialog.open) return;
    get('#book-error').textContent = '';
    const title = get('#book-title');
    const text = get('#book-text');
    bookDialog.classList.toggle('secret-pages', right);
    setBook(title, text, right ? letter[0] : words.leftBookTitle, right ? letter.slice(1) : [words.leftBookText], right ? 'en' : lang);
    bookDialog.showModal();
    if (right && onBook) Promise.resolve().then(onBook).catch(() => { get('#book-error').textContent = words.bookFailed; });
  }
  get('#desk-ledger').addEventListener('click', () => openBook(false), options);
  get('#letter-book').addEventListener('click', () => openBook(true), options);
  if (overtime) {
    const dialog = get('#confirm-end');
    const yes = get('#end-yes');
    get('#end-bell').addEventListener('click', event => {
      ring(event.currentTarget);
      if (!dialog.open) dialog.showModal();
    }, options);
    yes.addEventListener('click', async () => {
      if (yes.disabled) return;
      yes.disabled = true;
      try {
        await onEnd?.();
        dialog.close();
      } catch (error) {
        get('#end-error').textContent = error?.message || words.failed;
      } finally {
        yes.disabled = false;
      }
    }, options);
  }

  async function fileDecision(decision, point, signal) {
    if (signal?.aborted || !dossier || !immersive || reduced() || preferences().skipAnimation) return;
    const animation = decision === 'Unsure' ? 'paper-dismissed' : decision === 'AI' ? 'paper-file-ai' : 'paper-file-human';
    if (decision !== 'Unsure') {
      const stamp = get(decision === 'AI' ? '#file-ai' : '#file-human');
      const tool = document.createElement('i');
      tool.className = 'stamp-impression';
      tool.style.setProperty('--stamp-image', getComputedStyle(stamp).getPropertyValue('--sprite'));
      const verdict = imprint(decision);
      paper.append(verdict, tool);
      const edge = (verdict.offsetWidth / 2 + 12) / paper.clientWidth;
      const x = Math.max(edge, Math.min(1 - edge, point?.x ?? .67));
      const y = Math.max(.12, Math.min(.9, point?.y ?? .67));
      tool.style.left = verdict.style.left = (x * 100) + '%';
      tool.style.top = verdict.style.top = (y * 100) + '%';
      stamp.classList.add('is-pressing');
      tool.addEventListener('animationend', () => stamp.classList.remove('is-pressing'), options);
      setTimeout(() => {
        if (!signal?.aborted && paper.isConnected) playToolSound(false, preferences());
      }, 150);
    }
    await new Promise(resolve => {
      const timeout = setTimeout(finish, 920);
      function finish(event) {
        if (event?.type === 'animationend' && event.target !== paper) return;
        clearTimeout(timeout);
        paper.removeEventListener('animationend', finish);
        signal?.removeEventListener('abort', finish);
        resolve();
      }
      paper.addEventListener('animationend', finish, options);
      signal?.addEventListener('abort', finish, {once:true});
      paper.classList.add(animation);
    });
  }

  return {selection: payload, camera: {show, get view() { return view; }}, lock, practiceStep, fileDecision, dispose() { events.abort(); cancelAnimationFrame(dragFrame); }};
}
