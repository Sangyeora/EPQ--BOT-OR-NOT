// NODE_PATH=/path/to/node_modules node tests/browser.cjs
// Only the test runner needs Playwright. Each run starts an isolated local server.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { existsSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium } = require('playwright');

async function runGame(t, settings={}) {
  const dir = mkdtempSync(join(tmpdir(), 'author-browser-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('AUTHOR_')));
  const server = spawn(process.env.PYTHON || 'python3', [
    'app.py', '--port', '0', '--database', join(dir, 'test.sqlite3')
  ], {cwd:join(__dirname, '..'), env:{...env, ...settings}, stdio:['ignore', 'pipe', 'inherit']});
  t.after(async () => {
    if (server.exitCode === null && server.kill()) await once(server, 'exit');
    rmSync(dir, {recursive:true, force:true});
  });
  let log = '';
  for await (const line of server.stdout) {
    log += line;
    const url = log.match(/http:\/\/127\.0\.0\.1:\d+\s/);
    if (url) return url[0].trim() + '/';
  }
  throw new Error('Could not start game server');
}

async function nextLine(page) {
  await page.locator('#briefing-next').evaluate(line => {
    if (line.hasAttribute('data-typing')) line.click();
    line.click();
  });
}

async function begin(page, url, {hasTouch:touch, locale}) {
  const press = selector => touch ? page.tap(selector) : page.click(selector);
  await page.goto(url);
  await press('#settings');
  await press('#menu-sound');
  await page.uncheck('[data-setting="mute"]');
  await page.keyboard.press('Escape');
  await press('#title-start');
  await press('#skip-story');
  assert.ok(await page.locator('.agreement').evaluate(el => el.offsetWidth < el.offsetHeight));
  assert.equal(await page.locator('#contract-seal [stroke-dasharray]').count(), 0);
  await page.fill('#examiner-name', 'FixtureName');
  await press('#agree');
  await page.waitForSelector('#contract-seal');
  await page.waitForSelector('.actor-supervisor svg');
  await nextLine(page);
  const voice = locale.slice(0, 2) + '-supervisor-21.mp3';
  await Promise.all([page.waitForResponse(r => r.url().endsWith(voice) && r.ok()), nextLine(page)]);
  assert.match(await page.getAttribute('#briefing-next', 'aria-label'), /FixtureName/);
  await press('#skip-tutorial');
  await page.waitForSelector('.actor-visitor svg');
  assert.ok(await page.locator('#dossier').evaluate(el => el.offsetWidth < el.offsetHeight));
}

async function dismiss(page, touch = false) {
  // Observe the outgoing scene so a transient camera or speech change cannot slip by.
  await page.evaluate(() => {
    window.interruptions = [];
    const room = document.querySelector('#desk-screen');
    room.addEventListener('camera-view', event => window.interruptions.push(event.detail.view));
    const observer = new MutationObserver(changes => {
      for (const change of changes) {
        if (change.oldValue === null || !change.target.hidden) window.interruptions.push(change.target.className);
      }
    });
    for (const node of [room.querySelector('.window-caption'), document.querySelector('#skip-verdict')]) {
      observer.observe(node, {attributes:true, attributeFilter:['hidden'], attributeOldValue:true});
    }
  });
  const id = await page.locator('#dossier header').textContent();
  if (touch) await page.tap('#dismiss-bell');
  else await page.click('#dismiss-bell');
  await page.waitForFunction(id => document.querySelector('#dossier header')?.textContent !== id, id);
  assert.deepEqual(await page.evaluate(() => window.interruptions), []);
  assert.equal(await page.getAttribute('#desk-screen', 'data-view'), 'desk');
}

test('immersive play, save, annotation, verdicts and mobile controls', {timeout:90000}, async t => {
  const url = await runGame(t);
  const executablePath = process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({executablePath});
  t.after(() => browser.close());
  const errors = [];
  async function open(options) {
    const page = await browser.newPage(options);
    page.setDefaultTimeout(6500);
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (request.postData()?.includes('FixtureName')) errors.push('Alias left the browser');
    });
    await begin(page, url, options);
    return page;
  }

  const page = await open({viewport:{width:1440, height:960}, locale:'en-GB'});
  const state = async () => (await page.request.get(url + 'api/state')).json();
  const actors = [(await state()).current.actor];
  await dismiss(page);
  const saved = await state();
  assert.equal(saved.archived[0].decision, 'Unsure');

  const word = page.locator('.case-word[data-index="4"]');
  for (const draw of [true, false, true]) {
    const clips = await word.evaluate(async node => {
      node.click();
      const pen = node.getAnimations({subtree:true}).find(a => a.transitionProperty === 'clip-path');
      const frames = pen.effect.getKeyframes().map(frame => frame.clipPath);
      await pen.finished;
      return frames;
    });
    assert.equal(clips[0].includes('100%'), draw);
    assert.equal(clips.at(-1).includes('100%'), !draw);
  }
  await page.click('#settings');
  await page.click('#save-exit');
  await page.waitForSelector('#title-start');
  await page.reload();
  await page.click('#title-start');
  await page.click('#skip-story');
  await page.click('#agreement-resume');
  await word.waitFor();
  assert.equal(await word.getAttribute('aria-pressed'), 'true');
  assert.deepEqual((await state()).current, saved.current);

  await page.click('#settings');
  await page.click('#menu-display');
  await page.check('[data-setting="skipAnimation"]');
  await page.keyboard.press('Escape');
  for (let n = 1; n < 10; n++) {
    const before = (await state()).current;
    actors.push(before.actor);
    if (n <= 2) {
      const box = await page.locator('#dossier header').boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + (n === 1 ? -250 : 250), y, {steps:10});
      await page.mouse.up();
    } else await page.click(n % 2 ? '#file-ai' : '#file-human');
    await page.waitForFunction(id => !document.querySelector('#dossier header')?.textContent.includes(id), before.id);
    const last = (await state()).archived[n];
    assert.equal(last.decision, n % 2 ? 'AI' : 'Human');
    if (n === 1) {
      const sheet = page.locator('#filed-ai .filed-slip');
      assert.ok(await sheet.evaluate(el => el.offsetWidth < el.offsetHeight));
      assert.equal(await sheet.locator('.case-text').textContent(), before.segments.map(s => s.text).join(''));
    }
  }
  assert.equal(new Set(actors.slice(0,6)).size, 6);
  assert.ok(actors.every((actor,i) => actor !== actors[i-1]));
  for (let n = 0; n < 4; n++) await nextLine(page);
  await page.waitForSelector('#shift-continue');
  assert.equal(await page.locator('.briefing .actions button').count(), 2);
  assert.equal(await page.locator('#shift-inspect').count(), 0);
  await page.waitForSelector('#shift-finish');
  await page.click('.secret-key');
  assert.ok(await page.isDisabled('#secret-note'));
  await page.click('#secret-lock');
  await Promise.all([
    page.waitForResponse(r => r.request().postData()?.includes('read_note') && r.ok()),
    page.click('#secret-note')
  ]);
  await page.waitForSelector('.secret-letter');
  await page.click('#secret-drawer .secret-back');
  const checkpoint = await state();
  assert.ok(checkpoint.letterOpened && checkpoint.achievements.includes('secret_drawer'));
  await page.click('#shift-continue');
  for (let n = 0; n < 3; n++) await nextLine(page);
  await page.waitForSelector('#end-bell');
  const extra = (await state()).current;
  assert.equal(extra.order, 11);
  await page.click('#file-human');
  await page.waitForFunction(id => !document.querySelector('#dossier header')?.textContent.includes(id), extra.id);
  await page.click('#end-bell');
  await page.click('#end-yes');
  await page.click('#archive');
  assert.equal(await page.locator('#documents option').count(), 11);
  await page.selectOption('#documents', '1');
  assert.equal(await page.locator('.archive-passage mark').count(), 1);

  const mobile = await open({viewport:{width:375,height:720}, isMobile:true, hasTouch:true, locale:'zh-CN'});
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  for (const id of ['letter-book','desk-ledger','file-ai','file-human','dismiss-bell']) {
    const hit = await mobile.locator('#'+id).evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
    });
    assert.ok(hit, id + ' must be reachable on mobile');
  }
  await dismiss(mobile, true);
  assert.deepEqual(errors, []);
});

test('same browser keeps the study separate and can verify and withdraw its responses', {timeout:45000}, async t => {
  const password = require('node:crypto').randomBytes(24).toString('hex');
  const url = await runGame(t, {AUTHOR_ADMIN_PASSWORD:password});
  const executablePath = process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({executablePath});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:390,height:800}, hasTouch:true, isMobile:true, locale:'zh-CN'});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  async function admin(path, data) {
    const res = await page.request.fetch(url + 'admin/' + path, {
      method:data ? 'POST' : 'GET', data,
      headers:{Authorization:'Basic ' + Buffer.from('admin:'+password).toString('base64'), 'X-Author-Admin':'1'}
    });
    assert.equal(res.status(),200);
    return res.json();
  }
  const story = await (await page.request.post(url+'api/start',{data:{mode:'immersive'}})).json();
  const session = async () => (await page.request.get(url+'api/state',{headers:{'X-Author-Mode':'research'}})).json();
  const pair = [
    {id:'a',pair:'1',label:'AI',text:'I remember, then I wonder.'},
    {id:'b',pair:'1',label:'Human',text:'I wonder, then I remember.'}
  ];
  await admin('documents',{documents:pair});
  await admin('release',{dataset:'pilot', length:2, information:'Temporary automated test only.', revisions:{a:1,b:1}});
  await page.goto(url+'?study=1');
  await page.check('#consent');
  await page.click('#study-start');
  await page.waitForSelector('.study-word');
  assert.equal(await page.locator('.actor,.dossier,#examiner-name').count(),0);
  assert.equal(await page.getAttribute('.study-passage','lang'),'en');
  await page.check('input[value="AI"]');
  await page.click('#study-submit');
  await page.waitForSelector('.study-message');
  for (const n of [1,2]) await page.tap('.study-word[data-index="'+n+'"]');
  await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/api/progress') && r.ok()),
    page.click('.study-pause')
  ]);
  const paused = await session();
  await page.click('[data-click=exit]');
  await page.waitForSelector('#study-start');
  assert.equal((await session()).draft.responseTimeMs, paused.draft.responseTimeMs);
  await page.reload();
  await page.click('#study-start');
  await page.waitForSelector('.study-word');
  assert.equal(await page.locator('.study-word[aria-pressed=true]').count(),2);
  await page.click('#study-submit');
  await page.waitForSelector('.study-passage:not(:has([aria-pressed=true]))');
  const midway = await session();
  assert.equal(midway.reviewed,1);
  assert.equal(midway.archived[0].actual,undefined);
  await page.check('input[value="AI"]');
  await page.check('#study-no-cue');
  await page.click('#study-submit');
  await page.waitForSelector('.outcomes');
  assert.equal(await page.textContent('[data-actual="Human"][data-decision="AI"]'),'1');
  assert.equal(await page.textContent('[data-actual="AI"][data-decision="Human"]'),'0');
  assert.match(await page.textContent('.report-summary'),/50%/);
  const stats = await admin('results?dataset=pilot');
  assert.equal(stats.falsePositive,1);
  assert.equal(stats.falseNegative,0);
  assert.equal(stats.accuracy,.5);
  const {rows} = await admin('export?dataset=pilot');
  assert.deepEqual(rows[0].evidence,[1,2]);
  assert.ok(rows[0].phrases[0].text.includes(', then'));
  assert.equal(rows[1].noSpecificCue,true);
  assert.equal((await admin('export?dataset=research')).rows.length,0);
  await page.click('#archive');
  assert.equal(await page.locator('.archive-passage mark').count(),2);
  await page.click('#settings');
  page.once('dialog', d=>d.accept());
  await page.click('#withdraw-study');
  await page.waitForSelector('#consent');
  assert.equal((await admin('export?dataset=pilot')).rows.length,0);
  assert.equal((await (await page.request.get(url+'api/state')).json()).current.id,story.current.id);
  assert.deepEqual(errors,[]);
});

test('pause and save during bell, stamping, escort and a slow submission', {timeout:50000}, async t => {
  const url = await runGame(t);
  const executablePath = process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({executablePath});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const getState = async () => (await page.request.get(url+'api/state')).json();
  await page.request.post(url+'api/start',{data:{mode:'immersive'}});
  const expected = [];
  for (const [tool,phase,choice] of [
    ['#dismiss-bell','[data-phase="released"]','Unsure'],
    ['#file-human','.stamp-impression','Human'],
    ['#file-ai','.actor-guard-left','AI'],
    ['#dismiss-bell',null,'Unsure']
  ]) {
    const before = await getState();
    await page.goto(url);
    await page.tap('#title-start');
    await page.tap('#skip-story');
    await page.tap('#agreement-resume');
    await page.waitForSelector('.actor-visitor');
    assert.match(await page.textContent('#dossier header'),new RegExp(before.current.id));
    await page.tap('.case-word[data-index="1"]');
    if (phase) {
      await page.tap(tool);
      await page.waitForSelector(phase);
      await page.keyboard.press('Escape');
      await page.tap('#save-exit');
    } else {
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      await page.route('**/api/response',async route => { await gate; await route.continue(); }, {times:1});
      await Promise.all([page.waitForRequest('**/api/response'),page.tap(tool)]);
      await page.tap('#settings');
      await page.tap('#save-exit');
      assert.equal(await page.isDisabled('#save-exit'), true);
      assert.equal((await getState()).reviewed,expected.length);
      release();
    }
    await page.waitForSelector('#title-start');
    expected.push(choice);
    const state = await getState();
    assert.deepEqual(state.archived.map(row=>row.decision),expected);
    assert.deepEqual(state.archived.at(-1).evidence,[1]);
  }
  assert.deepEqual(errors,[]);
});
