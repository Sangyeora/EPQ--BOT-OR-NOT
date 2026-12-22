// The study never mounts the story desk, actors, sounds or achievements.
export function mountStudy({app, api, preferences, savePreferences, onReport}) {
  const lifecycle = new AbortController();
  const {signal} = lifecycle;
  const local = (en, zh) => preferences.lang === 'zh' ? zh : en;
  const find = selector => app.querySelector(selector);
  const withdrawText = () => local('Withdraw', '撤回参与');
  let state, study, active = false, submitting = false;
  let marked, noCue, choice, elapsed, startedAt = null;
  let timer, pending = Promise.resolve();

  app.innerHTML = `<section class="study-screen">
    <header><span class="study-name">AUTHOR UNKNOWN.</span>
      <button class="study-pause" type="button"></button>
    </header>
    <article class="study-sheet"></article>
    <dialog class="study-options" aria-labelledby="study-heading"></dialog>
  </section>`;
  const root = find('.study-screen');
  const sheet = find('.study-sheet');
  const options = find('.study-options');
  const pauseControl = find('.study-pause');

  function localise() {
    root.classList.toggle('study-large', !!preferences.studyLarge);
    pauseControl.textContent = active ? local('Pause & settings', '暂停与设置') : local('Settings', '设置');
    pauseControl.setAttribute('aria-haspopup', 'dialog');
  }

  // Count only visible, interactive time. Never include loading, consent or pauses.
  function stopClock() {
    if (startedAt === null) return;
    elapsed += performance.now() - startedAt;
    startedAt = null;
  }
  function resumeClock() {
    if (startedAt === null && active && !options.open && !document.hidden && !submitting && !signal.aborted)
      startedAt = performance.now();
  }
  function payload() {
    const time = elapsed + (startedAt === null ? 0 : performance.now() - startedAt);
    return {
      id:state.current.id, decision:choice, evidence:[...marked].sort((a,b) => a-b),
      noSpecificCue:noCue, responseTimeMs:Math.round(time)
    };
  }
  function save() {
    clearTimeout(timer);
    if (!active || submitting || signal.aborted) return pending;
    const draft = payload();
    pending = pending.catch(() => {}).then(() => api('progress', draft));
    return pending;
  }
  function background() {
    if (startedAt === null) return;
    stopClock();
    save().catch(() => {});
  }
  document.addEventListener('visibilitychange', () => document.hidden ? background() : resumeClock(), {signal});
  window.addEventListener('pagehide', background, {signal});
  window.addEventListener('pageshow', resumeClock, {signal});

  function button(action, name, emphasis = false) {
    return `<button type="button" class="study-btn${emphasis ? ' study-primary' : ''}" data-click="${action}">${name}</button>`;
  }
  function action(name, fn) {
    const target = find(`[data-click="${name}"]`);
    if (target) target.onclick = fn;
  }
  const notice = '<p class="study-message" role="alert"></p>';
  function warn(error, target = sheet) {
    const message = target.querySelector('.study-message');
    if (message) message.textContent = [404,409].includes(error.status)
      ? local('This session changed. Reload to get the latest version.', '此会话已变化。请刷新页面查看当前进度。')
      : local('Could not save. Check your connection and try again.', '暂时无法保存，请检查网络后重试。');
  }
  const modeName = () => ({
    research:local('Study', '正式研究'), pilot:local('Pilot study', '预实验'), demo:local('Practice', '练习')
  })[state?.dataset || study?.dataset];

  function introduction() {
    active = false;
    localise();
    const done = state?.phase === 'finished';
    const total = state?.total ?? study.length;
    const intro = local(
      `Read ${total} English passages. For each one, decide whether a person wrote it or AI generated it. Mark the words that informed your choice, or indicate that you found no specific clue.`,
      `请阅读 ${total} 段英文，判断每段是人写的还是由 AI 生成的。请标出影响你判断的词句。如果没有具体线索，可以直接说明。`
    );
    const caption = state
      ? local(`${state.reviewed} of ${total} responses saved`, `已保存 ${state.reviewed} 份回答，共 ${total} 份`)
      : local('Participant information', '参与须知');
    const next = done ? local('View report','查看报告') : state ? local('Resume', '继续参与') : local('Begin', '开始');
    sheet.innerHTML = `
      <div class="study-kicker">${modeName()}</div>
      <h1>${local('Identifying authorship', '判断文本作者')}</h1>
      <p>${intro}</p>
      <h2>${caption}</h2>
      <p class="study-information"></p>
      <p>${local('We store an anonymous session ID, passage order, responses, selected words and their positions, and active response times. This browser uses a cookie to resume your session.', '我们记录匿名会话编号、材料顺序、回答、标记词及其位置和有效作答时间。此浏览器通过 Cookie 保存进度。')}</p>
      <p>${local('Participation is voluntary. You can pause, leave or withdraw at any time. Withdrawing excludes your responses from future exports.', '参与完全自愿。你可以随时暂停、离开或撤回参与。撤回后，你的回答将从后续数据导出中排除。')}</p>
      <form>
        ${state ? '' : `<label class="study-check"><input type="checkbox" id="consent" required> ${local('I have read this information and freely agree to take part.', '我已阅读以上说明，并自愿同意参与。')}</label>`}
        <div class="study-buttons">
          <button class="study-btn study-primary" id="study-start">${next}</button>
          ${state ? button('withdraw',withdrawText()) : ''}
        </div>
        ${notice}
      </form>`;
    find('.study-information').textContent = (state?.dataset || study.dataset) === 'demo'
      ? local('This practice session uses example texts. Its results stay separate from research data.', '本次练习使用示例文本，结果与研究数据分开保存。')
      : state?.information ?? (state && state.version !== study.version ? '' : study.information);
    action('withdraw', confirmWithdrawal);
    find('form').onsubmit = async event => {
      event.preventDefault();
      if (submitting) return;
      if (done) { onReport(); return; }
      submitting = true;
      find('#study-start').disabled = true;
      try {
        state = state ? await api('state') : await api('start', {
          mode:'research', dataset:study.dataset, version:study.version, consent:true, restart:false
        });
        if (!signal.aborted) openTrial();
      } catch (error) {
        warn(error);
        const control = find('#study-start');
        if (control) control.disabled = false;
      } finally {
        submitting = false;
        resumeClock();
      }
    };
  }

  function openTrial() {
    if (state.phase === 'finished') { active = false; onReport(); return; }
    active = true;
    const draft = state.draft;
    marked = new Set(draft?.evidence);
    noCue = draft?.noSpecificCue || false;
    choice = draft?.decision ?? null;
    elapsed = draft?.responseTimeMs || 0;
    drawTrial();
    window.scrollTo(0,0);
    find('#study-title').focus({preventScroll:true});
  }

  function drawTrial() {
    localise();
    const {order,segments} = state.current;
    const title = local(`Passage ${order} of ${state.total}`, `第 ${order} 段，共 ${state.total} 段`);
    sheet.innerHTML = `
      <div class="study-kicker">${modeName()}</div>
      <h1 id="study-title" tabindex="-1">${title}</h1>
      <progress value="${state.reviewed}" max="${state.total}" aria-label="${local('Submitted','已提交')}"></progress>
      <p id="study-help">${local('Tap words or drag across a phrase to underline it. Repeat to remove the mark.', '点击单词或拖选词组，可画下划线。再次操作即可擦除。')}<span class="sr-only">${local(' Use the arrow keys to move between words. Press Space to mark or unmark a word.', '用左右方向键选择单词，用空格键添加或移除标记。')}</span></p>
      <form>
        <fieldset class="study-fields">
          <div class="study-passage" lang="en" role="group" aria-describedby="study-help"></div>
          <label class="study-check"><input id="study-no-cue" type="checkbox"> ${local('I found no specific linguistic clue.', '我没有找到具体的语言线索。')}</label>
          <fieldset class="study-verdict">
            <legend>${local('Who wrote this passage?', '这段文字出自谁？')}</legend>
            <div class="study-pair">
              <label><input required type="radio" name="judgement" value="AI">${local('AI-generated', 'AI 生成')}</label>
              <label><input required type="radio" name="judgement" value="Human">${local('Human-written', '人类撰写')}</label>
            </div>
          </fieldset>
          ${notice}
          <button type="submit" class="study-primary study-btn" id="study-submit">${local('Submit response','提交回答')}</button>
        </fieldset>
      </form>`;
    const passage = find('.study-passage');
    const cue = find('#study-no-cue');
    const words = [];
    // Keep punctuation attached to words without changing server indexes or whitespace.
    let cluster;
    function appendPart(node) {
      if (!cluster) {
        cluster = document.createElement('span');
        passage.append(cluster);
      }
      cluster.append(node);
    }
    for (const part of segments) {
      if (part.index === undefined) {
        for (const piece of part.text.match(/\s+|\S+/gu) || []) {
          if (/\s/u.test(piece)) { cluster = null; passage.append(piece); }
          else appendPart(piece);
        }
        continue;
      }
      const word = document.createElement('button');
      word.className = 'study-word';
      word.type = 'button';
      word.textContent = part.text;
      word.dataset.index = part.index;
      word.tabIndex = part.index ? -1 : 0;
      words[part.index] = word;
      appendPart(word);
    }

    function repaint(indices) {
      cue.checked = noCue;
      words.forEach((word,index) => {
        const pressed = String(indices.has(index));
        if (word.getAttribute('aria-pressed') !== pressed) word.setAttribute('aria-pressed',pressed);
      });
    }
    function changed() {
      find('.study-message').textContent = '';
      clearTimeout(timer);
      timer = setTimeout(() => save().catch(error => warn(error)), 350);
    }
    repaint(marked);
    cue.onchange = () => { noCue = cue.checked; marked.clear(); repaint(marked); changed(); };
    for (const input of sheet.querySelectorAll('[name="judgement"]')) {
      input.checked = choice === input.value;
      input.onchange = () => { choice = input.value; changed(); };
    }
    let drag;
    function range(first,last) {
      const result = new Set(marked);
      for (let i = Math.min(first,last); i <= Math.max(first,last); ++i) {
        if (marked.has(first)) result.delete(i);
        else result.add(i);
      }
      return result;
    }
    function apply(first,last) {
      marked = range(first,last);
      noCue = false;
      repaint(marked);
      changed();
    }
    function moveFocus(index) {
      const current = passage.querySelector('[tabindex="0"]');
      if (current) current.tabIndex = -1;
      words[index].tabIndex = 0;
      words[index].focus();
    }
    passage.onkeydown = event => {
      const index = Number(event.target.dataset.index);
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const next = {Home:0,End:words.length-1,ArrowLeft:index-1,ArrowRight:index+1}[event.key];
      if (words[next]) moveFocus(next);
    };
    // Keyboard and assistive technology generate clicks without pointer events.
    passage.onclick = event => {
      if (event.detail || !event.target.matches('.study-word')) return;
      const index = Number(event.target.dataset.index);
      apply(index,index);
    };
    passage.onpointerdown = event => {
      if (drag || !event.isPrimary || event.button || !event.target.matches('.study-word')) return;
      const index = Number(event.target.dataset.index);
      drag = {pointer:event.pointerId, first:index, last:index};
      passage.setPointerCapture(event.pointerId);
    };
    passage.onpointermove = event => {
      if (!drag || drag.pointer !== event.pointerId) return;
      const word = document.elementFromPoint(event.clientX,event.clientY);
      if (!word?.matches('.study-word')) return;
      const index = Number(word.dataset.index);
      if (index !== drag.last) {
        drag.last = index;
        repaint(range(drag.first,index));
      }
    };
    passage.onpointerup = event => {
      if (!drag || drag.pointer !== event.pointerId) return;
      const {first,last} = drag;
      drag = null;
      const target = document.elementFromPoint(event.clientX,event.clientY);
      if (!passage.contains(target)) { repaint(marked); return; }
      apply(first,last);
    };
    passage.onlostpointercapture = () => { drag = null; repaint(marked); };
    find('form').onsubmit = async event => {
      event.preventDefault();
      if (submitting) return;
      if (!noCue && !marked.size) {
        find('.study-message').textContent = local('Underline a word or phrase, or choose “I found no specific linguistic clue.”', '请标出词句，或选择“我没有找到具体的语言线索”。');
        cue.focus();
        return;
      }
      submitting = true;
      stopClock();
      clearTimeout(timer);
      const fields = find('.study-fields');
      fields.disabled = true;
      try {
        await pending.catch(() => {});
        state = await api('response', payload());
        if (!signal.aborted) openTrial();
      } catch (error) {
        fields.disabled = false;
        warn(error);
      } finally {
        submitting = false;
        resumeClock();
      }
    };
  }

  function confirmWithdrawal() {
    options.innerHTML = `<h2 id="study-heading">${local('Withdraw from this session?', '确认撤回参与？')}</h2>
      <p>${local('Your responses will be excluded from future exports. You cannot resume this session after withdrawing.', '撤回后，你的回答将从后续导出中排除，且无法继续此次会话。')}</p>
      <div class="study-buttons">${button('cancel',local('Cancel','取消'))}${button('confirm',withdrawText(),true)}</div>${notice}`;
    if (!options.open) options.showModal();
    action('cancel', () => options.close());
    action('confirm', async event => {
      const control = event.currentTarget;
      control.disabled = true;
      try {
        await pending.catch(() => {});
        await api('withdraw',{confirm:true});
        if (signal.aborted) return;
        active = false;
        state = null;
        options.close();
        localise();
        pauseControl.hidden = true;
        sheet.innerHTML = `<h1>${local('Participation withdrawn', '已撤回参与')}</h1>
          <p>${local('Thank you for your time. You can close this tab now.', '感谢你的时间。现在可以关闭此页面。')}</p>`;
      } catch (error) { control.disabled = false; warn(error,options); }
    });
  }

  function settings() {
    if (submitting || options.open || !study || pauseControl.hidden) return;
    background();
    options.innerHTML = `<h2 id="study-heading">${active ? local('Paused','已暂停') : local('Settings','设置')}</h2>
      <label class="study-language">${local('Language','语言')}
        <select id="study-language"><option value="en">English</option><option value="zh">简体中文</option></select></label>
      <label class="study-check"><input id="study-large" type="checkbox">${local('Larger text','放大文字')}</label>
      <label class="study-check"><input id="study-reduced" type="checkbox">${local('Reduce motion','减少动态效果')}</label>
      <details><summary>${local('Report a problem','报告问题')}</summary>
        <textarea maxlength="500" aria-label="${local('Describe the issue without personal details','请描述问题，勿填写个人信息')}" placeholder="${local('Describe the issue without personal details','请描述问题，勿填写个人信息')}"></textarea>
        ${button('bug',local('Send','发送'))}</details>
      <div class="study-buttons">${button('resume',active ? local('Resume','继续') : local('Done','完成'),true)}
      ${active ? button('exit',local('Save and exit','保存并退出')) : ''}
      ${state ? button('withdraw',withdrawText()) : ''}</div>${notice}`;
    options.showModal();
    const language = find('#study-language');
    language.value = preferences.lang;
    language.onchange = () => {
      preferences.lang = language.value;
      savePreferences();
      if (active) drawTrial();
      else introduction();
      options.close();
    };
    for (const [id, key] of [['#study-large','studyLarge'],['#study-reduced','reduced']]) {
      const input = find(id);
      input.checked = !!preferences[key];
      input.onchange = () => { preferences[key] = input.checked; savePreferences(); localise(); };
    }
    action('bug', async event => {
      const input = find('textarea');
      if (!input.value.trim()) { input.focus(); return; }
      const control = event.currentTarget;
      control.disabled = true;
      try {
        await api('bug',{description:input.value.trim()});
        input.value = '';
        control.textContent = local('Sent','已发送');
      } catch (error) { control.disabled = false; warn(error,options); }
    });
    action('withdraw',confirmWithdrawal);
    action('resume', () => options.close());
    action('exit', async () => {
      try {
        await save();
        if (!options.open || signal.aborted) return;
        introduction();
        options.close();
        window.scrollTo(0,0);
      } catch (error) { warn(error,options); }
    });
  }

  pauseControl.onclick = settings;
  options.onclose = resumeClock;
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !options.open) { event.preventDefault(); settings(); }
  },{signal});
  localise();
  sheet.textContent = local('Loading…','正在加载…');
  Promise.all([api('study'), api('state').catch(error => {
    if (error.status !== 404) throw error;
    return null;
  })]).then(([config,saved]) => {
    if (signal.aborted) return;
    study = config;
    state = saved?.mode === 'research' ? saved : null;
    introduction();
  }).catch(() => {
    if (signal.aborted) return;
    sheet.innerHTML = `<p>${local('Could not load this session.','暂时无法加载会话。')}</p>${button('retry',local('Try again','重试'))}`;
    action('retry',() => location.reload());
  });
  return {dispose() { lifecycle.abort(); clearTimeout(timer); if (options.open) options.close(); }};
}
