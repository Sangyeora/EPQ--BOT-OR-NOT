import {dialogue} from './dialogue.js';
import {getVoiceClip} from './voice-lines.js';
import {portrait} from './portraits.js';

export {dialogue};

const roleNames = {'visitor': 0, 'guard-left': 1, 'guard-right': 2, 'supervisor': 3};
const localeFor = value => String(value).toLowerCase().startsWith('zh') ? 'zh' : 'en';
const speechVolume = options => options.mute ? 0 : Math.max(0, Math.min(.9, (options.master ?? .7) * (options.dialogue ?? .75)));

export function mountObservation(root, {
  lang = 'en',
  preferences = () => ({}),
  getEvidence = () => Boolean(root.closest('#desk-screen')?.querySelector('.case-word[aria-pressed="true"]'))
} = {}) {
  let locale = localeFor(lang);
  let lines = dialogue[locale];
  const getPrefs = typeof preferences === 'function' ? preferences : () => preferences;
  const lifecycle = new AbortController();
  const suspension = new EventTarget();
  let paused = false;
  let subject = 'supervisor';
  let audio;
  let captionRevision = 0;
  let eyeFrame;
  let latestPointer;
  let latestJob;
  let idleJob;

  root.classList.add('observation-feed');
  root.innerHTML = '<div class="window observation-frame"><div class="inspection-glass">' +
    '<div class="viewfinder" aria-hidden="true"><span class="viewfinder-battery"><i></i><i></i><i></i></span>' +
    '<span class="viewfinder-rec">REC</span></div><div class="window-stage"></div></div></div>' +
    '<div class="window-caption" hidden><span class="caption-speaker"></span><p class="caption-phrase" aria-hidden="true"></p></div>' +
    '<span class="observation-announcement" role="status"></span>';
  const stage = root.querySelector('.window-stage');
  const caption = root.querySelector('.window-caption');
  const label = root.querySelector('.caption-speaker');
  const phrase = root.querySelector('.caption-phrase');
  const announcement = root.querySelector('.observation-announcement');

  function haltSpeech() {
    if (audio) {
      audio.pause();
      audio = undefined;
    }
  }

  function clearCaption() {
    captionRevision++;
    caption.hidden = true;
    delete caption.dataset.speaker;
    label.textContent = '';
    phrase.replaceChildren();
    announcement.textContent = '';
  }

  function show(person, {arrive = false} = {}) {
    latestJob?.abort();
    idleJob?.abort();
    haltSpeech();
    clearCaption();
    subject = person === 'supervisor' ? person : Math.min(6, Math.max(1, Math.trunc(Number(person)) || 1));
    stage.dataset.actor = String(subject);
    root.dataset.phase = arrive && !getPrefs().skipAnimation ? 'arriving' : 'ready';
    root.dataset.person = subject === 'supervisor' ? 'supervisor' : 'visitor';
    stage.innerHTML = portrait(root.dataset.person, subject);
    if (root.dataset.person === 'visitor') {
      idleJob = new AbortController();
      speakWhileWaiting(idleJob.signal);
    }
  }

  function writeCaption(text) {
    let index = 0;
    const groups = locale === 'zh' ? [text] : text.split(/(\s+)/);
    for (const word of groups) {
      if (/^\s*$/.test(word)) {
        phrase.append(word);
        continue;
      }
      const fragment = document.createElement('span');
      fragment.className = 'caption-word';
      for (const character of word) {
        const glyph = document.createElement('span');
        glyph.className = 'caption-letter';
        glyph.style.setProperty('--caption-index', index++);
        glyph.textContent = character;
        fragment.append(glyph);
      }
      phrase.append(fragment);
    }
  }

  function say(text, {speaker = subject === 'supervisor' ? 'supervisor' : 'visitor', caption: visible = true} = {}) {
    haltSpeech();
    clearCaption();
    if (!text) return 0;
    if (visible) {
      const speakerName = lines.names[roleNames[speaker]];
      caption.hidden = false;
      caption.dataset.speaker = speaker;
      label.textContent = speakerName || '';
      phrase.setAttribute('lang', locale === 'zh' ? 'zh-Hans' : 'en');
      announcement.textContent = [speakerName, text].filter(Boolean).join(' ');
      writeCaption(text);
    }

    const voice = speaker === 'visitor' ? (subject % 2 === 0 ? 'female' : 'male') : speaker;
    const clip = getVoiceClip(locale, voice, text);
    const volume = speechVolume(getPrefs());
    if (!volume || paused) return clip?.duration || 0;
    if (clip) {
      const playback = new Audio(new URL(clip.file, import.meta.url));
      playback.volume = volume;
      audio = playback;
      playback.play().catch(() => {});
      return clip.duration;
    }
    return 0;
  }

  function wait(milliseconds, signal) {
    return new Promise(resolve => {
      let timer;
      let started;
      let remaining = milliseconds;
      const finish = () => {
        clearTimeout(timer);
        suspension.removeEventListener('change', sync);
        signal.removeEventListener('abort', finish);
        resolve(!signal.aborted);
      };
      function sync() {
        if (timer !== undefined) {
          clearTimeout(timer);
          remaining -= performance.now() - started;
          timer = undefined;
        }
        if (paused) return;
        started = performance.now();
        timer = setTimeout(finish, Math.max(0, remaining));
      }
      if (signal.aborted) {
        resolve(false);
        return;
      }
      signal.addEventListener('abort', finish, {once: true});
      suspension.addEventListener('change', sync);
      sync();
    });
  }

  async function line(text, speaker, signal) {
    if (!text || signal.aborted) return !signal.aborted;
    const audioLength = say(text, {speaker}) * 1000;
    const reading = (locale === 'zh' ? 91 : 44) * Array.from(text).length + 300;
    const revision = captionRevision;
    const complete = await wait(Math.max(950, audioLength + 100, reading), signal);
    if (revision === captionRevision) clearCaption();
    return complete;
  }

  async function speakWhileWaiting(signal) {
    for (let turn = 0; turn < 2; turn++) {
      const delay = turn === 0 ? 7800 : 15500;
      if (!await wait(delay + Math.random() * 2700, signal)) return;
      while (document.hidden || document.querySelector('dialog[open]')) {
        if (!await wait(1600, signal)) return;
      }
      const evidence = getEvidence();
      const marked = Array.isArray(evidence) ? evidence.length > 0 : Boolean(evidence);
      const ambient = lines.ambient[Math.floor(Math.random() * lines.ambient.length)];
      if (!await line(marked ? lines.evidence : ambient, 'visitor', signal)) return;
    }
  }

  function silenceVisitor() {
    idleJob?.abort();
    haltSpeech();
    clearCaption();
  }

  async function verdict(decision, order = 1, signal) {
    silenceVisitor();
    if (getPrefs().skipAnimation || signal?.aborted) {
      return;
    }
    latestJob?.abort();
    const controller = new AbortController();
    latestJob = controller;
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, {once: true});
    const scene = controller.signal;
    try {
      if (decision === 'Unsure') {
        root.dataset.phase = 'released';
        if (document.documentElement.dataset.motion !== 'off') await wait(660, scene);
        return;
      }
      root.dataset.phase = 'framing';
      if (!await wait(430, scene)) return;
      if (decision.toLowerCase() === 'ai') {
        root.dataset.phase = 'escort';
        stage.insertAdjacentHTML('beforeend', portrait('guard-left', order) + portrait('guard-right', order));
        const index = Math.floor(Math.random() * lines.guards.length);
        const guard = index % 2 ? 'guard-right' : 'guard-left';
        const objection = lines.objections[Math.floor(Math.random() * lines.objections.length)];
        if (!await wait(400, scene)) return;
        if (index < 3 && !await line(lines.guards[index], guard, scene)) return;
        if (!await line(objection, 'visitor', scene)) return;
        if (index >= 3 && !await line(lines.guards[index], guard, scene)) return;
        root.dataset.phase = 'escorted';
      } else {
        const release = lines.release[Math.floor(Math.random() * lines.release.length)];
        if (!await line(release, 'visitor', scene)) return;
        root.dataset.phase = 'released';
      }
      await wait(root.dataset.phase === 'escorted' ? 770 : 610, scene);
    } finally {
      signal?.removeEventListener('abort', abort);
      if (latestJob === controller) {
        latestJob = undefined;
        haltSpeech();
        clearCaption();
      }
    }
  }

  function pause(active) {
    if (Boolean(active) === paused) return;
    paused = Boolean(active);
    root.dataset.paused = String(paused);
    if (audio) {
      if (paused) audio.pause();
      else if (!audio.ended && speechVolume(getPrefs())) audio.play().catch(() => {});
    }
    suspension.dispatchEvent(new Event('change'));
  }

  function updatePreferences() {
    const options = getPrefs();
    if (options.lang && locale !== localeFor(options.lang)) {
      locale = localeFor(options.lang);
      lines = dialogue[locale];
      haltSpeech();
      clearCaption();
    }
    const volume = speechVolume(options);
    if (!volume) haltSpeech();
    else if (audio) audio.volume = volume;
    if (options.skipAnimation) {
      if (root.dataset.phase === 'arriving') root.dataset.phase = 'ready';
      latestJob?.abort();
    }
  }

  function moveEyes() {
    eyeFrame = undefined;
    if (!latestPointer || paused) return;
    const bounds = stage.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, (latestPointer.clientX - (bounds.left + bounds.width / 2)) / Math.max(1, bounds.width / 2)));
    const y = Math.max(-1, Math.min(1, (latestPointer.clientY - (bounds.top + bounds.height / 2)) / Math.max(1, bounds.height / 2)));
    root.style.setProperty('--look-x', (x * 4.8).toFixed(1) + 'px');
    root.style.setProperty('--look-mirror', (-x * 4.8).toFixed(1) + 'px');
    root.style.setProperty('--look-y', (y * 1.55).toFixed(1) + 'px');
  }

  window.addEventListener('pointermove', event => {
    latestPointer = event;
    if (eyeFrame === undefined) eyeFrame = requestAnimationFrame(moveEyes);
  }, {signal: lifecycle.signal, passive: true});
  document.addEventListener('animation-preference', updatePreferences, {signal: lifecycle.signal});
  updatePreferences();

  return {
    show, say, verdict, pause, updatePreferences, clearCaption, silenceVisitor,
    dispose() {
      latestJob?.abort();
      idleJob?.abort();
      lifecycle.abort();
      cancelAnimationFrame(eyeFrame);
      haltSpeech();
    }
  };
}
