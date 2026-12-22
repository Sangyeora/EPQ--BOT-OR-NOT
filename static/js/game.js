import {mountStudy} from './study.js';
import {mountDrawer} from './drawer.js';
import {mountDesk} from './desk.js';
import {mountObservation} from './observation.js';
import {story, briefing, training, checkpoint, overtime, strings, achievementNames} from './copy.js';

const by = (selector, parent = document) => parent.querySelector(selector);
const app = by('#app');
const menu = by('#preferences');
const menuSheet = by('.pause-sheet', menu);
const toast = by('#achievement-toast');
const params = new URL(location.href).searchParams;
const mode = (params.get('mode') === 'research' || params.get('study') === '1') ? 'research' : 'immersive';
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const preferenceKey = 'author-unknown:preferences';
const featured = new Set(['ten_down', 'a_note_left_behind', 'shift_complete']);
const defaults = {lang: navigator.language.startsWith('zh') ? 'zh' : 'en', mute: true, master: .75, ambient: .45, dialogue: .8, skipAnimation: false, reduced: false};
let preferences = {...defaults};
try {
  const saved = JSON.parse(localStorage.getItem(preferenceKey));
  if (saved && typeof saved === 'object') preferences = {...preferences, ...saved, lang: saved.lang || (saved.language?.startsWith('zh') ? 'zh' : defaults.lang)};
} catch { /* A browser without persistent preferences can still play. */ }

let screen;
let state;
let desk;
let study;
let drawer;
let scene;
let busy = false;
let singleLine;
let narrativeIndex = 0;
let examiner = '';
const practiceKey = 'author-unknown:tutorial';
function rememberPractice(active) {
  try {
    if (active) localStorage.setItem(practiceKey, '1');
    else localStorage.removeItem(practiceKey);
  } catch { /* Game saves remain available through the session cookie. */ }
}
function practicePending() {
  try { return localStorage.getItem(practiceKey) === '1'; }
  catch { return false; }
}
let lesson;
let panel;
let draft;
let draftTimer;
let draftWrites = Promise.resolve();
let pendingVerdict;
let report;
let archiveIndex = 0;
let menuPage;
let toastTimer;
let toastQueue = [];
let achievementIds = new Set();

const localized = pair => pair[preferences.lang === 'zh' ? 1 : 0];
const t = (key, values = {}) => (strings[key] ? localized(strings[key]) : key).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const reduced = () => preferences.reduced || motion.matches;

function applyPreferences() {
  const root = document.documentElement;
  root.lang = preferences.lang === 'zh' ? 'zh-CN' : 'en';
  root.dataset.mode = mode;
  root.dataset.effects = preferences.disableEffects ? 'off' : 'on';
  root.dataset.print = (mode === 'research' ? preferences.studyLarge : preferences.largePrint) ? 'large' : 'normal';
  root.dataset.motion = reduced() ? 'off' : 'on';
  root.dataset.skipAnimation = preferences.skipAnimation ? 'on' : 'off';
  by('#settings').setAttribute('aria-label', t('settings'));
  by('#settings').title = t('settings');
  by('#home').setAttribute('aria-label', t(mode === 'research' ? 'studyHome' : 'home'));
  for (const [id, key] of [['skip-story', 'skip'], ['skip-tutorial', 'skipTutorial'], ['skip-verdict', 'skipVerdict']]) {
    by('#' + id).textContent = '▶ ' + t(key);
  }
  scene?.updatePreferences();
}

async function api(path, body) {
  let response;
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 13000);
  try {
    response = await fetch('/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body === undefined ? {} : {'Content-Type':'application/json'}),
        ...(mode === 'research' ? {'X-Author-Mode':'research'} : {})
      },
      body: JSON.stringify(body), keepalive: path === 'progress',
      cache: 'no-store', credentials: 'same-origin', signal: controller.signal
    });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.code === 'research_closed' ? t('researchClosed') : data.error || t('connection'));
      error.status = response.status;
      throw error;
    }
    return data;
  } catch (error) {
    if (error.status) throw error;
    throw new Error(t('connection'));
  } finally {
    clearTimeout(deadline);
  }
}

function notify(text) { by('.announcer').textContent = text; }

function remember(next, announce = true) {
  const gained = next.achievements.filter(id => !achievementIds.has(id));
  next.achievements.forEach(id => achievementIds.add(id));
  if (announce) {
    toastQueue.push(...gained.filter(id => featured.has(id)));
    if (!toastTimer) showToast();
  }
  state = next;
}

function showToast() {
  const id = toastQueue.shift();
  if (!id) { toast.hidden = true; toastTimer = null; return; }
  toast.hidden = true;
  toast.innerHTML = '<small>' + t('unlocked') + '</small><strong>' + localized(achievementNames[id]) + '</strong>';
  toast.hidden = false;
  if (!preferences.mute && preferences.master > 0) {
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (Audio) {
        const context = new Audio();
        const tone = context.createOscillator();
        const gain = context.createGain();
        const now = context.currentTime;
        tone.frequency.setValueAtTime(754, now);
        gain.gain.setValueAtTime(.035 * preferences.master, now);
        gain.gain.exponentialRampToValueAtTime(.001, now + .35);
        tone.connect(gain).connect(context.destination);
        tone.start();
        tone.stop(now + .37);
        tone.onended = () => context.close().catch(() => {});
      }
    } catch { /* The unlock is still visible if audio is unavailable. */ }
  }
  toastTimer = setTimeout(showToast, 5000);
}

function resetAchievements() {
  achievementIds = new Set();
  clearTimeout(toastTimer);
  toastTimer = null;
  toastQueue = [];
  toast.hidden = true;
}

function display(name, html) {
  singleLine?.stop();
  singleLine = null;
  study?.dispose();
  drawer?.dispose();
  study = drawer = null;
  desk?.dispose();
  scene?.dispose();
  desk = scene = panel = null;
  for (const id of ['skip-story', 'skip-tutorial', 'skip-verdict']) by('#' + id).hidden = true;
  screen = name;
  document.body.dataset.screen = name;
  app.innerHTML = html;
  window.scrollTo(0, 0);
  applyPreferences();
}

const glyphs = {
  A:'M0 110 26 2 65 0 93 108 73 109 66 84 25 86 18 111ZM29 66 62 64 51 19 40 20Z',
  U:'M1 0 23 2 22 79 30 89 58 87 66 78 68 0 87 2 87 88 75 106 24 111 2 94Z',
  T:'M0 5 87 0 88 19 54 21 51 108 31 109 33 22 1 24Z',
  H:'M0 4 21 0 20 41 61 42 64 0 85 2 82 106 61 107 61 62 20 60 19 108 0 109Z',
  O:'M14 1 71 2 87 17 86 91 70 108 16 110 0 94 1 17ZM22 23 21 85 29 91 61 90 66 82 66 26 60 20 30 20Z',
  R:'M2 4 61 1 84 14 83 59 65 70 89 107 64 110 43 73 23 74 22 110 0 111ZM24 23 24 53 54 52 63 45 64 29 55 22Z',
  N:'M0 3 23 2 67 73 69 0 89 2 86 108 65 109 22 40 22 108 2 109Z',
  K:'M0 4 23 1 22 41 62 2 88 0 44 54 88 108 62 110 22 67 21 110 1 111Z',
  W:'M0 2 18 1 33 79 45 31 61 30 75 79 87 0 106 3 90 107 66 108 54 63 42 109 20 110Z'
};

function titleArt() {
  const row = (word, x, y, scale, offset) => [...word].map((letter, index) =>
    '<g transform="translate(' + (x + index * 96 * scale) + ' ' + y + ') scale(' + scale + ')">' +
    '<path class="title-letter" style="--period:' + (1.29 + (index + offset) * .19) + 's;--offset:-' + (index * .311 + offset * .17) + 's" d="' + glyphs[letter] + '"/></g>'
  ).join('');
  return '<svg class="title-art" viewBox="-4 -4 731 321" role="img" aria-label="AUTHOR UNKNOWN." fill="url(#cut-paper)" fill-rule="evenodd">' +
    '<defs><pattern id="cut-paper" width="15" height="19" patternUnits="userSpaceOnUse"><rect width="15" height="19" fill="#ede4cf"/>' +
    '<path d="M2 5h2m7 9h1" stroke="#ada089" opacity=".26"/></pattern></defs>' +
    row('AUTHOR', 83, 4, .95, 0) + row('UNKNOWN', 8, 126, 1.04, 6) +
    '<path class="title-letter" style="--period:2.5s;--offset:-.9s" fill="#a9362c" d="m681 254 19-3 1 18-19 3z"/></svg>';
}

function showStudy() {
  display('study','');
  study = mountStudy({app, api, preferences, savePreferences:writePreferences, onReport:showReport});
}

function showTitle() {
  if (mode === 'research') { showStudy(); return; }
  lesson = null;
  display('title', '<section class="title-screen"><button id="title-start" class="title-start" type="button">' +
    titleArt() + '<span class="front-instruction">' + t('title') + '</span></button></section>');
  by('#title-start').onclick = () => showStory(0);
}

function typeLine(button, output, value) {
  let index = 0;
  let timer;
  const chars = Array.from(value);
  let finished = reduced() || !chars.length;
  output.textContent = finished ? value : '';
  button.setAttribute('aria-label', value);
  if (!finished) button.dataset.typing = '';
  function reveal() {
    clearInterval(timer);
    output.textContent = value;
    delete button.dataset.typing;
    finished = true;
  }
  if (!finished) timer = setInterval(() => {
    if (menu.open) return;
    if (reduced()) { reveal(); return; }
    output.textContent += chars[index++];
    if (index === chars.length) reveal();
  }, preferences.lang === 'zh' ? 39 : 24);
  return {
    revealIfTyping() { if (finished) return false; reveal(); return true; },
    stop() { clearInterval(timer); }
  };
}

function showStory(index) {
  narrativeIndex = index;
  if (index === story.length) { showAgreement(); return; }
  display('story', '<section class="story-screen"><button class="story-step" type="button"><span class="story-line" aria-hidden="true"></span></button></section>');
  const page = by('.story-step');
  singleLine = typeLine(page, by('.story-line'), localized(story[index]));
  by('#skip-story').hidden = false;
  by('#skip-story').onclick = showAgreement;
  page.onclick = () => {
    if (singleLine.revealIfTyping()) return;
    page.disabled = true;
    page.classList.add('leaving');
    setTimeout(() => { if (page.isConnected) showStory(index + 1); }, reduced() ? 0 : 200);
  };
  page.focus({preventScroll:true});
}

const fingerprint = '<svg class="contract-seal" id="contract-seal" viewBox="0 0 80 94" fill="none" stroke="currentColor" stroke-width="1.1" aria-hidden="true" hidden>' +
  '<path d="M18 59C4 20 37 7 55 19c17 11 17 37 8 56M19 64C9 34 19 21 36 20c27-1 32 32 23 56M23 66C12 26 32 20 46 25c17 6 16 31 10 48M27 75c-4-19-14-43 6-46 22-4 25 25 18 53M33 77c-7-18-13-39 1-42 20-3 19 25 13 49M36 78c-3-14-14-32 1-37 14-4 15 26 6 40M39 79c-2-11-9-22-6-28 7-15 15 2 9 16M38 51c-2 5 0 12 2 17"/><path d="M13 30c5-12 15-18 27-18m19 17c8 13 9 29 3 42M17 70l4 7m4-44c-6 13-3 26 2 38"/></svg>';

function syncResume() {
  const resume = by('#agreement-resume');
  if (resume) resume.hidden = !((state?.mode === 'immersive' && state.phase !== 'finished') || practicePending());
}

function showAgreement() {
  display('opening', '<section class="entry-screen"><form id="agreement-form" class="agreement">' +
    '<h1>' + t('agreement') + '</h1>' +
    '<button type="button" id="agreement-resume" hidden>' + t('resumeGame') + ' <span>→</span></button>' +
      '<p class="protocol">' + t('protocol') + '</p>' + [1,2,3,4].map(n => '<p>' + t('agree' + n) + '</p>').join('') +
      '<label class="form-label">' + t('alias') + '<input id="examiner-name" required maxlength="60" autocomplete="off"></label>' +
      '<div class="signature-area">' + t('signature') + '<canvas id="signature-pad" width="600" height="142"></canvas>' +
      '<button id="clear-mark" class="link-button" type="button">' + t('clear') + '</button>' + fingerprint + '</div>' +
    '<button id="agree" class="primary agree" type="submit">' + t('agree') + '<span aria-hidden="true">→</span></button>' +
    '<p class="error" role="alert"></p></form></section>');
  syncResume();
  by('#agreement-resume').onclick = async event => {
    if (busy) return;
    if (practicePending()) { showPractice(); return; }
    const button = event.currentTarget;
    button.disabled = busy = true;
    try {
      const saved = await api('state');
      if (saved.mode !== 'immersive') throw new Error(t('connection'));
      showShift(saved, false);
    } catch (error) {
      if (error.status === 404) { state = null; syncResume(); }
      by('.agreement .error').textContent = error.message;
    } finally { busy = button.disabled = false; }
  };
  const canvas = by('#signature-pad');
  const name = by('#examiner-name');
  if (canvas) {
    name.value = examiner;
    const context = canvas.getContext('2d');
    context.strokeStyle = '#563b29';
    context.fillStyle = '#563b29';
    context.lineWidth = 2.65;
    context.lineCap = 'round';
    let pointer;
    let last;
    const point = event => {
      const box = canvas.getBoundingClientRect();
      return [(event.clientX - box.left) * canvas.width / box.width, (event.clientY - box.top) * canvas.height / box.height];
    };
    canvas.onpointerdown = event => {
      if (pointer !== undefined || event.button !== 0) return;
      pointer = event.pointerId;
      canvas.setPointerCapture(pointer);
      last = point(event);
      context.beginPath();
      context.arc(last[0], last[1], 1.35, 0, Math.PI * 2);
      context.fill();
    };
    canvas.onpointermove = event => {
      if (pointer !== event.pointerId) return;
      const next = point(event);
      context.beginPath();
      context.moveTo(...last);
      context.lineTo(...next);
      context.stroke();
      last = next;
    };
    canvas.onlostpointercapture = () => { pointer = undefined; };
    by('#clear-mark').onclick = () => context.clearRect(0, 0, canvas.width, canvas.height);
  }
  by('#agreement-form').onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    if (name && !name.value.trim()) { name.value = ''; name.reportValidity(); return; }
    examiner = name?.value.trim() || '';
    busy = true;
    const button = by('#agree');
    button.disabled = true;
    try {
      if (canvas) {
        by('#contract-seal').removeAttribute('hidden');
        notify(t('sealed'));
        await new Promise(resolve => setTimeout(resolve, 680));
      }
      showPractice();
    } catch (error) {
      const errorNode = by('.agreement .error');
      if (errorNode) errorNode.textContent = error.message;
      button.disabled = false;
    } finally { busy = false; }
  };
}

const practiceText = 'Sometimes I feel like life is a journey filled with emotions, uncertainty, and reflection. In many ways, I believe that every human experience teaches us something important about ourselves.';
let practiceIndex = 0;
const practiceSegments = practiceText.split(/([A-Za-z]+)/).filter(Boolean).map(text =>
  /^[A-Za-z]+$/.test(text) ? {text, index: practiceIndex++} : {text});
const practiceDossier = {id:'PRACTICE',order:1,segments:practiceSegments};

function setBriefing(lines, after, startIndex = 0) {
  let index = startIndex;
  function draw() {
    singleLine?.stop();
    if (!lines[index] && !examiner) index++;
    const text = lines[index] ? localized(lines[index]) : t('nameLine', {name: examiner});
    panel.innerHTML = '<button id="briefing-next" type="button" class="briefing-step"><span class="briefing-caption" aria-hidden="true"></span></button>';
    const button = by('#briefing-next', panel);
    const line = typeLine(button, by('.briefing-caption', button), text);
    singleLine = line;
    scene?.say(text, {speaker:'supervisor',caption:false});
    button.onclick = () => {
      if (line.revealIfTyping()) return;
      if (index + 1 < lines.length) { index++; draw(); }
      else { line.stop(); after(); }
    };
    button.focus({preventScroll:true});
  }
  draw();
}

function setPrompt(key) {
  singleLine?.stop();
  panel.innerHTML = '<p class="tutorial-prompt" role="status">' + t(key) + '</p>';
  const prompt = panel.firstElementChild;
  const target = by(key === 'bell' ? '#dismiss-bell' : '.case-word[data-index="10"]');
  const movingDesk = by('#desk-surface').getAnimations();
  Promise.allSettled(movingDesk.map(animation => animation.finished)).then(() => {
    if (!prompt.isConnected || !target) return;
    const bounds = target.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom + 10 > prompt.getBoundingClientRect().top) {
      target.scrollIntoView({block: 'center', behavior: reduced() ? 'instant' : 'smooth'});
    }
  });
}

function setChoices(html, setup) {
  singleLine?.stop();
  panel.innerHTML = '<div class="actions">' + html + '</div><p class="tutorial-prompt error" role="alert"></p>';
  setup();
}

function practiceStep(step) {
  lesson = step;
  app.dataset.practice = step;
  desk.practiceStep?.(step);
}

function startFromPractice() {
  if (busy) return;
  busy = true;
  startShift().catch(error => {
    setChoices('<button class="primary" id="retry-start">' + t('retry') + '</button>', () => {
      by('#retry-start').onclick = startFromPractice;
    });
    by('.error', panel).textContent = error.message;
  }).finally(() => { busy = false; });
}

function showPractice() {
  rememberPractice(true);
  lesson = 'briefing';
  const practice = {practice:true, mode, current:practiceDossier, archived:[], phase:'review', total:1};
  mountRoom(practice);
  by('#skip-tutorial').hidden = false;
  by('#skip-tutorial').onclick = startFromPractice;
  desk.camera.show('window', {cinematic:true});
  scene?.show('supervisor');
  setBriefing(briefing, () => {
    practiceStep('mark');
    desk.camera.show('desk', {cinematic:true});
    setPrompt('mark');
  });
}

function practiceEvidence(payload) {
  if (lesson === 'mark' && payload.evidence.includes(10)) {
    practiceStep('explaining');
    setBriefing([training[0]], () => {
      practiceStep('erase');
      setPrompt('erase');
    });
  } else if (lesson === 'erase' && !payload.evidence.includes(10)) {
    practiceStep('explaining');
    desk.camera.show('window', {cinematic:true});
    setBriefing(training.slice(1,3), () => {
      practiceStep('bell');
      desk.camera.show('desk', {cinematic:true});
      setPrompt('bell');
    });
  }
}

async function startShift() {
  const next = await api('start', {mode:'immersive'});
  rememberPractice(false);
  const fade = lesson && !preferences.skipAnimation && !reduced();
  if (fade) {
    app.classList.add('shift-fade');
    await new Promise(resolve => setTimeout(resolve, 225));
    app.classList.remove('shift-fade');
  }
  resetAchievements();
  lesson = null;
  showShift(next, false);
  if (fade) app.animate([{opacity:0},{opacity:1}], {duration:325,easing:'ease-out'});
}

function rememberDraft(payload) {
  if (lesson) { practiceEvidence(payload); return; }
  draft = payload;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { flushDraft().catch(() => {}); }, 240);
}

async function flushDraft() {
  clearTimeout(draftTimer);
  if (draft) {
    const snapshot = draft;
    draft = null;
    draftWrites = draftWrites.catch(() => {}).then(() => api('progress', snapshot)).catch(error => {
      if (state?.current?.id === snapshot.id && !draft) draft = snapshot;
      throw error;
    });
  }
  await draftWrites;
}

function progressEvent(action) {
  if (lesson || state?.mode !== 'immersive') return;
  const before = state.current?.id || state.phase;
  api('shift', {action}).then(next => {
    if ((state?.current?.id || state?.phase) === before) remember(next);
  }).catch(() => {});
}

function mountRoom(info) {
  delete app.dataset.practice;
  display('desk', '<div id="stage"></div><aside class="briefing" aria-label="' + t('nextLine') + '"></aside>');
  panel = by('.briefing');
  desk = mountDesk(by('#stage'), {
    state: info, t, lang: preferences.lang, preferences: () => preferences,
    onDecision: fileDecision, onDraft: rememberDraft, onEvent: progressEvent,
    onBook: async () => {
      if (!lesson) remember(await api('shift', {action:'read_letter'}));
    },
    onEnd: finishShift
  });
  const windowFrame = info.mode === 'research' ? null : by('#observation');
  if (windowFrame) scene = mountObservation(windowFrame, {lang: preferences.lang, preferences: () => preferences});
  if (menu.open) scene?.pause(true);
}

function offerKey() {
  const save = async action => {
    const active = state;
    const next = await api('shift', {action});
    if (active === state) remember(next);
  };
  drawer = mountDrawer({app, lang:preferences.lang, onOpen:() => save('open_drawer'), onRead:() => save('read_note')});
}

function showShift(next, announce = true) {
  lesson = null;
  remember(next, announce);
  if (next.phase === 'finished') { showReport(); return; }
  mountRoom(next);
  if (next.phase === 'decision') {
    desk.camera.show('window', {cinematic:true});
    scene?.show('supervisor');
    const decisionLines = next.remaining ? checkpoint : [strings.finished];
    setBriefing(decisionLines, shiftChoices);
  } else {
    scene?.show(next.current.actor, {arrive:!preferences.skipAnimation});
    if (next.phase === 'overtime') offerKey();
  }
}

function shiftChoices() {
  offerKey();
  const button = (id, key, style = 'secondary') => '<button class="' + style + '" id="' + id + '">' + t(key) + '</button>';
  setChoices((state.remaining ? button('shift-continue', 'continue', 'primary') : '') +
    button('shift-finish', 'finish'), () => {
    by('#shift-finish').onclick = () => finishShift().catch(error => { by('.error', panel).textContent = error.message; });
    if (by('#shift-continue')) by('#shift-continue').onclick = async () => {
      if (busy) return;
      busy = true;
      try {
        const next = await api('shift', {action:'continue'});
        drawer.dispose();
        drawer = null;
        remember(next);
        setBriefing(overtime, () => showShift(next, false));
      } catch (error) { by('.error', panel).textContent = error.message; }
      finally { busy = false; }
    };
  });
}

async function finishShift() {
  if (busy) return;
  busy = true;
  try {
    clearTimeout(draftTimer);
    draft = null;
    await draftWrites.catch(() => {});
    remember(await api('shift', {action:'finish'}));
    await showReport();
  } finally { busy = false; }
}

function fileDecision(payload, stampPoint) {
  if (lesson) {
    if (lesson === 'bell' && payload.decision === 'Unsure') {
      practiceStep('farewell');
      desk.camera.show('window', {cinematic:true});
      setBriefing([training[3]], startFromPractice);
    }
    return;
  }
  if (busy) return;
  busy = true;
  const controller = new AbortController();
  const completion = submitVerdict(payload, stampPoint, controller.signal).finally(() => {
    pendingVerdict = null;
    busy = false;
  });
  pendingVerdict = {controller, completion};
  return completion;
}

// Only the presentation is cancellable. A save must wait for the server's
// acknowledgement even if the player leaves while the request is in flight.
async function submitVerdict(payload, stampPoint, signal) {
  desk.lock(true);
  scene?.silenceVisitor();
  clearTimeout(draftTimer);
  draft = null;
  let next;
  try {
    await draftWrites.catch(() => {});
    next = await api('response', payload);
  } catch (error) {
    desk.lock(false);
    scene?.show(state.current.actor);
    scene?.pause(menu.open);
    rememberDraft(desk.selection());
    throw error;
  }
  remember(next);
  try {
    if (signal.aborted) return;
    const paper = desk.fileDecision(payload.decision, stampPoint, signal);
    if (payload.decision === 'Unsure') {
      // The bell releases the visitor in place. Never raise the camera for this.
      await Promise.all([paper, scene?.verdict('Unsure', next.reviewed, signal)]);
      return;
    }
    await paper;
    if (scene && !preferences.skipAnimation && !signal.aborted) {
      by('#skip-verdict').hidden = false;
      by('#skip-verdict').onclick = () => pendingVerdict?.controller.abort();
      desk.camera.show('window', {cinematic:true});
      await scene.verdict(payload.decision, next.reviewed, signal);
    }
  } finally {
    showShift(next, false);
  }
}

const label = value => t(value === 'AI' ? 'ai' : value === 'Human' ? 'human' : 'unsure');

async function showReport() {
  display('report', '<section class="report-screen"><article class="report"><h1>' + t('loading') + '</h1></article></section>');
  const target = by('.report');
  try {
    const next = await api('report');
    if (!target.isConnected) return;
    report = next;
    renderReport();
  }
  catch (error) {
    if (!target.isConnected) return;
    target.innerHTML = '<p class="error">' + escape(error.message) + '</p><button id="report-retry" class="primary">' + t('retry') + '</button>';
    by('#report-retry').onclick = showReport;
  }
}

function renderReport() {
  const sources = report.archive.filter(item => item.actual === 'Human' && item.source?.url);
  const accuracy = report.judged ? Math.round(report.correct * 100 / report.judged) + '%' : '—';
  const figures = [['reviewed',report.reviewed],['accuracy',accuracy]];
  const choices = ['AI','Human'];
  if (mode === 'immersive') {
    figures.push(['unsure',report.unsure]);
    choices.push('Unsure');
  }
  const counts = ['AI','Human'].map(actual =>
    '<tr><th scope="row">' + label(actual) + '</th>' + choices.map(choice => {
      const count = report.archive.filter(row => row.actual === actual && row.decision === choice).length;
      return '<td data-actual="' + actual + '" data-decision="' + choice + '">' + count + '</td>';
    }).join('') + '</tr>'
  ).join('');
  const breakdown = '<table class="outcomes"><caption>' + t('bySource') + '</caption><thead><tr><th scope="col">' +
    t('actual') + '</th><th scope="col">' + t('asAI') + '</th><th scope="col">' + t('asHuman') + '</th>' +
    (choices.length === 3 ? '<th scope="col">' + t('unsure') + '</th>' : '') +
    '</tr></thead><tbody>' + counts + '</tbody></table>';
  display('report', '<section class="report-screen"><article class="report report-summary"><h1>' + t('report') + '</h1><p><strong>' +
    (report.judged ? t('correctCount', {correct:report.correct,total:report.judged}) : t('noScored')) + '</strong></p><ul class="figures">' +
    figures.map(([key,value]) => '<li><span>' + t(key) + '</span><strong>' + value + '</strong></li>').join('') + '</ul>' +
    breakdown + '<p class="report-limits">' + t('limits') + '</p>' +
    '<div class="actions"><button class="primary" id="archive">' + t('archive') + '</button><button class="secondary" id="end">' + t('next') + '</button></div>' +
    (sources.length ? '<details id="report-sources"><summary>' + t('sources') + '</summary><ul>' +
      sources.map(item => '<li><a target="_blank" rel="noopener noreferrer" href="' + escape(item.source.url) + '">' +
        escape(item.source.title) + '</a></li>').join('') + '</ul></details>' : '') + '</article></section>');
  by('#archive').onclick = () => showArchive(0);
  by('#end').onclick = showEnding;
}

function showArchive(index) {
  archiveIndex = index;
  const row = report.archive[index];
  const selected = new Set(row.evidence || []);
  const content = row.segments.map(part => selected.has(part.index) ?
    '<mark class="marked" data-index="' + part.index + '">' + escape(part.text) + '</mark>' : escape(part.text)).join('');
  const names = {'tone':'evidenceTone','impression':'evidenceImpression','syntax':'evidenceSyntax','whole':'evidenceWhole'};
  const evidence = [...row.segments.filter(part => selected.has(part.index)).map(part => part.text), ...row.evidenceKinds.map(kind => t(names[kind] || kind))];
  display('archive', '<section class="report-screen"><article class="report"><h1>' + t('archive') + '</h1>' +
    '<div class="archive-nav"><button class="secondary" id="archive-prev"' + (index === 0 ? ' disabled' : '') + '>← ' + t('previous') + '</button>' +
    '<select id="documents" aria-label="' + t('archive') + '">' + report.archive.map((item,i) => '<option value="' + i + '"' + (i === index ? ' selected' : '') +
      '>' + String(i + 1).padStart(2,'0') + ' / ' + escape(item.id) + '</option>').join('') + '</select>' +
    '<button class="secondary" id="archive-next"' + (index + 1 === report.archive.length ? ' disabled' : '') + '>' + t('nextFile') + ' →</button></div>' +
    '<ul class="figures"><li>' + t('actual') + '<b>' + label(row.actual) + '</b></li><li>' + t('yourDecision') + '<b>' + label(row.decision) + '</b></li></ul>' +
    '<p lang="en" class="archive-passage">' + content + '</p>' +
    (row.source?.url ? '<p>' + t('source') + ' · <a target="_blank" rel="noopener noreferrer" href="' + escape(row.source.url) + '">' + escape(row.source.title) + '</a></p>' : '') +
    '<p>' + t('reportEvidence') + ' · ' + escape(row.noSpecificCue ? t('noCue') : evidence.join(', ') || '—') + '</p><button class="primary" id="back-report">' + t('back') + '</button></article></section>');
  by('#archive-prev').onclick = () => showArchive(index - 1);
  by('#archive-next').onclick = () => showArchive(index + 1);
  by('#documents').onchange = event => showArchive(Number(event.target.value));
  by('#back-report').onclick = renderReport;
}

function showEnding() {
  display('ending', '<section class="end-screen"><h1>' + t(mode === 'research' ? 'studyEnd' : 'thankYou') + '</h1>' +
    (report?.letterOpened ? '<p>' + t('warmEnd') + '</p>' : '') + '<button class="secondary" id="ending-menu">' + t(mode === 'research' ? 'studyHome' : 'titleReturn') + '</button></section>');
  by('#ending-menu').onclick = showTitle;
}

function writePreferences() {
  try { localStorage.setItem(preferenceKey, JSON.stringify(preferences)); }
  catch { /* Preference changes still apply to this page. */ }
  applyPreferences();
}

function goSettings(page) { menuPage = page; renderSettings(); }
const menuButton = (id, key) => '<button class="menu-row" id="' + id + '">' + t(key) + '</button>';

function settingsAsync(selector, work) {
  const button = by(selector, menuSheet);
  if (!button) return;
  button.onclick = async () => {
    if (button.disabled) return;
    button.disabled = true;
    try { await work(); }
    catch (error) {
      const slot = by('.error', menuSheet);
      if (slot) slot.textContent = error.message;
    } finally { button.disabled = false; }
  };
}

function renderSettings() {
  const heading = {main:'paused',sound:'volume',animation:'animation',language:'language',achievement:'achievements',tools:'management',bug:'bug'}[menuPage];
  const back = menuButton('menu-back','back');
  let content;
  if (menuPage === 'main' && mode === 'research') {
    content = menuButton('resume-game','resumeReport') + menuButton('menu-language','language') +
      option('studyLarge','larger') + menuButton('withdraw-study','withdraw') + menuButton('save-exit','studyHome');
  } else if (menuPage === 'main') {
    content = '<div class="menu-main">' + menuButton('resume-game','resume') + menuButton('menu-sound','volume') +
      menuButton('menu-display','animation') + menuButton('menu-language','language') + menuButton('menu-achievements','achievements') +
      menuButton('menu-tools','management') + menuButton('save-exit','saveExit') + '</div>';
  } else if (menuPage === 'language') {
    content = '<label class="menu-field">' + t('language') + '<select id="ui-language"><option value="en">English</option><option value="zh">简体中文</option></select></label>' + back;
  } else if (menuPage === 'sound') {
    content = ['master','ambient','dialogue'].map(key =>
      '<label class="menu-field">' + t(key) + '<input type="range" min="0" max="1" step=".05" data-setting="' + key + '" value="' + preferences[key] + '"></label>'
    ).join('') + option('mute','mute') + back;
  } else if (menuPage === 'animation') {
    content = option('skipAnimation','skipAnimation') + option('reduced','reduce') + option('disableEffects','disableEffects') + option('largePrint','larger') + back;
  } else if (menuPage === 'achievement') {
    const names = [...achievementIds].filter(id => achievementNames[id]);
    content = (names.length ? '<ul class="achievement-list">' + names.map(id => '<li>' + localized(achievementNames[id]) + '</li>').join('') + '</ul>' :
      '<p>' + t('noAchievements') + '</p>') + back;
  } else if (menuPage === 'tools') {
    content = (state && state.mode === mode && !desk ? menuButton('resume-investigation',state.phase === 'finished' ? 'reopen' : 'resumeSaved') : '') +
      menuButton('reset-game','reset') + menuButton('report-bug','bug') + back;
  } else {
    content = '<label class="form-label">' + t('bugField') + '<textarea id="bug-description" maxlength="500"></textarea></label>' +
      menuButton('send-bug','send') + back;
  }
  menuSheet.innerHTML = '<h2 id="paused-title">' + t(heading) + '</h2>' + content + '<p class="error" role="status"></p>';
  const connect = (id, fn) => { const button = by(id, menuSheet); if (button) button.onclick = fn; };
  connect('#menu-back', () => goSettings(menuPage === 'bug' ? 'tools' : 'main'));
  connect('#resume-game', () => menu.close());
  for (const [id, page] of [['sound','sound'],['display','animation'],['language','language'],['achievements','achievement'],['tools','tools']]) {
    connect('#menu-' + id, () => goSettings(page));
  }
  connect('#report-bug', () => goSettings('bug'));
  const language = by('#ui-language', menuSheet);
  if (language) {
    language.value = preferences.lang;
    language.onchange = () => {
      preferences.lang = language.value;
      writePreferences();
      if (screen === 'title') showTitle();
      if (screen === 'opening' && !busy) {
        const oldCanvas = by('#signature-pad');
        examiner = by('#examiner-name').value;
        showAgreement();
        by('#signature-pad').getContext('2d').drawImage(oldCanvas, 0, 0);
      }
      if (screen === 'story') showStory(narrativeIndex);
      if (screen === 'desk' && !lesson && !busy && state?.current && !by('#briefing-next')) {
        const view = desk.camera.view;
        // Rebuild tool labels from the existing selection without resubmitting the file.
        const currentDraft = desk.selection();
        mountRoom({...state, draft:currentDraft});
        scene.show(state.current.actor);
        scene.pause(true);
        if (view === 'window') desk.camera.show('window', {cinematic:true});
        if (state.phase === 'overtime') offerKey();
      }
      if (screen === 'report' && report) renderReport();
      if (screen === 'archive' && report) showArchive(archiveIndex);
      if (screen === 'ending') showEnding();
      renderSettings();
    };
  }
  for (const input of menuSheet.querySelectorAll('[data-setting]')) {
    input.oninput = () => {
      preferences[input.dataset.setting] = input.type === 'checkbox' ? input.checked : Number(input.value);
      writePreferences();
      if (preferences.skipAnimation) pendingVerdict?.controller.abort();
    };
  }
  settingsAsync('#withdraw-study', async () => {
    if (!confirm(t('confirmWithdraw'))) return;
    await api('withdraw', {confirm:true});
    report = state = null;
    menu.close();
    showStudy();
  });
  settingsAsync('#save-exit', async () => {
    if (pendingVerdict) {
      pendingVerdict.controller.abort();
      await pendingVerdict.completion;
    }
    if (busy) throw new Error(t('saving'));
    await flushDraft();
    menu.close();
    showTitle();
  });
  settingsAsync('#resume-investigation', async () => {
    if (busy) return;
    const next = await api('state');
    menu.close();
    remember(next,false);
    showShift(next,false);
  });
  settingsAsync('#reset-game', async () => {
    if (busy || !confirm(t('resetQuestion'))) return;
    clearTimeout(draftTimer);
    draft = null;
    await draftWrites.catch(() => {});
    await api('reset', {});
    state = null;
    examiner = '';
    rememberPractice(false);
    resetAchievements();
    menu.close();
    showTitle();
  });
  settingsAsync('#send-bug', async () => {
    const field = by('#bug-description');
    if (!field.value.trim()) { field.focus(); return; }
    await api('bug', {description:field.value});
    goSettings('tools');
    notify(t('sent'));
  });
}

function option(key, caption) {
  return '<label class="menu-field">' + t(caption) + '<input type="checkbox" data-setting="' + key + '"' +
    (preferences[key] ? ' checked' : '') + '></label>';
}

function openSettings() {
  if (menu.open || document.querySelector('dialog[open]')) return;
  goSettings('main');
  menu.showModal();
  document.documentElement.dataset.paused = 'true';
  scene?.pause(true);
}

by('#settings').onclick = openSettings;
by('#home').onclick = async () => {
  if (busy) return;
  try { await flushDraft(); showTitle(); }
  catch (error) { notify(error.message); }
};
menu.addEventListener('close', () => {
  delete document.documentElement.dataset.paused;
  scene?.pause(false);
});
document.addEventListener('keydown', event => {
  if (screen !== 'study' && event.key === 'Escape' && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    openSettings();
  }
});
motion.addEventListener('change', applyPreferences);
function saveBackground() {
  if (draft && !busy && screen === 'desk') flushDraft().catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (document.hidden) saveBackground(); });
window.addEventListener('pagehide', saveBackground);
if (mode === 'immersive') api('state').then(saved => {
  if (!state && saved.mode === mode) remember(saved,false);
  syncResume();
  if (menu.open && (menuPage === 'tools' || menuPage === 'achievement')) renderSettings();
}).catch(() => {});
showTitle();
