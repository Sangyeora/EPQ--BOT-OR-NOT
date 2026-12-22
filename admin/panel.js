'use strict';
const el = id => document.getElementById(id);
const make = (tag, value) => {
  const node = document.createElement(tag);
  if (value != null) node.textContent = value;
  return node;
};
const pct = n => n == null ? '—' : (n * 100).toFixed(1) + '%';
const date = value => new Date(value).toLocaleString('en-GB');
let library, active, results, requestId = 0, rateLimit = 150;

function notice(message = '') {
  el('status').textContent = message;
  el('status').hidden = !message;
}
async function api(path, body) {
  const response = await fetch('/admin/' + path, body ? {
    method:'POST', headers:{'Content-Type':'application/json', 'X-Author-Admin':'1'}, body:JSON.stringify(body)
  } : {});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
async function run(action, button) {
  notice();
  if (button) button.disabled = true;
  try { await action(); }
  catch (error) { notice(error.message); }
  finally { if (button) button.disabled = false; }
}
function submit(id, action) {
  el(id).onsubmit = event => {
    event.preventDefault();
    run(action, event.submitter);
  };
}
function listButton(title, subtitle, click) {
  const node = make('button', title);
  node.append(make('small', subtitle));
  node.onclick = () => {
    node.parentElement.querySelectorAll('[aria-current]').forEach(item => item.removeAttribute('aria-current'));
    node.setAttribute('aria-current','true');
    click();
  };
  return node;
}
function reviewSession(person) {
  const files = results.rows.filter(item => item.session === person.session);
  el('session').replaceChildren(make('h3', 'Session ' + person.session));
  el('session').append(make('p', date(person.startedAt) + ' · Release ' + person.version + ' · ' +
    person.reviewed + '/' + person.total + ' reviewed' + (person.completed ? ' · Complete' : ' · In progress')));
  if (!files.length) el('session').append(make('small', 'No responses available for analysis.'));
  for (const file of files) {
    const entry = make('details');
    const text = make('p');
    text.className = 'passage';
    const selected = new Set(file.evidence);
    // The positions come from the server's tokenizer. Only presentation is reconstructed here.
    for (const part of file.segments) {
      text.append(selected.has(part.index) ? make('mark', part.text) : document.createTextNode(part.text));
    }
    const words = file.evidence.map((index,i) => file.selectedWords[i] + ' [' + index + ']');
    const evidence = [...words,...file.evidenceKinds].join(', ') || (file.noSpecificCue ? 'No specific cue' : 'No annotation');
    entry.append(
      make('summary', file.order + '. ' + file.documentId + ' · ' + file.label + ' → ' + file.decision +
        (file.correct === null ? ' · Unsure' : file.correct ? ' · Correct' : ' · Incorrect')),
      make('small', file.block + ' · ' + file.responseTimeMs + ' ms · ' + file.timingMethod + ' · document revision ' + (file.revision ?? '—')),
      text, make('p', 'Selected evidence (zero-based) · ' + evidence)
    );
    el('session').append(entry);
  }
}
function renderRates() {
  const needle = el('word').value.trim().toLowerCase();
  const rates = results.rates.filter(item => item.word.includes(needle));
  el('rates').replaceChildren(...rates.slice(0,rateLimit).map(item => {
    const tr = make('tr');
    for (const value of [item.word,item.label,item.exposures,item.selections,pct(item.rate)]) tr.append(make('td',value));
    return tr;
  }));
  el('more').hidden = rates.length <= rateLimit;
}
async function loadResults(resetVersion = false) {
  const id = ++requestId;
  const dataset = el('dataset').value;
  const version = resetVersion ? '' : el('version').value;
  el('block-filter').hidden = dataset !== 'immersive';
  const block = dataset === 'immersive' ? el('block').value : '';
  const query = new URLSearchParams({dataset,version,block}).toString();
  el('counts').replaceChildren();
  el('inspect').hidden = true;
  el('rates').replaceChildren();
  el('empty').textContent = 'Loading…';
  el('empty').hidden = false;
  for (const node of ['export-csv','export-json','export-rates']) el(node).removeAttribute('href');
  const data = await api('results?' + query);
  if (id !== requestId) return;
  results = data;
  el('export-csv').href = '/admin/export?' + query + '&format=csv';
  el('export-json').href = '/admin/export?' + query;
  el('export-rates').href = '/admin/rates?' + query + '&format=csv';
  if (!version) {
    const versions = new Set(data.participants.map(person => person.version));
    el('version').replaceChildren(new Option('All releases',''), ...[...versions].map(v => new Option(v,v)));
  }
  const stats = [
    ['Sessions',data.participants.length],['Judged',data.judged],['Accuracy',pct(data.accuracy)],
    ['Human → AI',data.falsePositive],['AI → Human',data.falseNegative],['Unsure',data.unsure]
  ];
  for (const [name,value] of stats) {
    const stat = make('div',name);
    stat.append(make('b',value));
    el('counts').append(stat);
  }
  el('scope').textContent = ['pilot','research'].includes(dataset) ?
    'Statistics and exports include completed sessions only. Withdrawn sessions are excluded.' :
    'Practice data only. Includes unfinished sessions. Unsure decisions do not enter the accuracy denominator.';
  const sessions = data.participants.slice().reverse().map(person => listButton(person.session,
    person.reviewed + '/' + person.total + ' · ' + date(person.startedAt), () => reviewSession(person)));
  el('sessions').replaceChildren(...sessions);
  el('empty').textContent = 'No sessions recorded.';
  el('empty').hidden = Boolean(sessions.length);
  el('inspect').hidden = !sessions.length;
  if (sessions.length) sessions[0].click();
  rateLimit = 150;
  renderRates();
}
el('dataset').onchange = () => run(() => loadResults(true));
el('block').onchange = () => run(() => loadResults(true));
el('version').onchange = () => run(() => loadResults());
el('refresh').onclick = () => run(() => loadResults(),el('refresh'));
el('word').oninput = () => { rateLimit = 150; if (results) renderRates(); };
el('more').onclick = () => { rateLimit += 150; renderRates(); };

function fill(doc = {}) {
  const fields = el('editor').elements;
  for (const key of ['id','pair','text','provenance','permissions','generation']) fields[key].value = doc[key] || '';
  fields.label.value = doc.label || 'Human';
  fields.url.value = doc.citation?.url || '';
  fields.title.value = doc.citation?.title || '';
  fields.id.readOnly = Boolean(active);
}
async function edit(doc) {
  active = doc;
  el('history-label').hidden = true;
  el('heading').textContent = doc ? 'Edit ' + doc.id : 'New passage';
  fill(doc);
  if (doc) {
    const data = await api('library?id=' + encodeURIComponent(doc.id));
    if (active !== doc) return;
    el('history-label').hidden = false;
    el('history').replaceChildren(...data.history.map(item => new Option('Revision ' + item.revision)));
    el('history').onchange = () => fill(data.history[el('history').selectedIndex]);
  }
}
async function loadLibrary() {
  library = await api('library');
  el('documents').replaceChildren(...library.documents.map(item =>
    listButton(item.id, item.label + ' · ' + item.pair + ' · r' + item.revision, () => run(() => edit(item)))));
  await edit();
}
el('new').onclick = () => edit();
submit('editor', async () => {
  const form = Object.fromEntries(new FormData(el('editor')));
  if (form.url || form.title) form.citation = {title:form.title,url:form.url};
  form.revision = active?.revision ?? 0;
  await api('documents',{documents:[form]});
  await loadLibrary();
  notice('Saved a new revision of ' + form.id + '.');
});
submit('import', async () => {
  const file = el('import').querySelector('input').files[0];
  await api('import',{format:file.name.split('.').pop().toLowerCase(),content:await file.text()});
  el('import').reset();
  await loadLibrary();
  notice('Imported the new drafts.');
});

function showSettings() {
  const closed = el('condition').value === 'demo';
  el('length').disabled = el('information').disabled = el('settings').hidden = closed;
  el('confirm').checked = false;
}
el('condition').onchange = showSettings;
el('all').onchange = () => {
  el('revisions').querySelectorAll('input').forEach(item => { item.checked = el('all').checked; });
};
async function loadRelease() {
  library = await api('library');
  const {study,approved,documents,releases} = library;
  el('current').textContent = 'Active · ' + study.dataset + ' · ' + study.length + ' documents · ' + study.version;
  el('approval').textContent = approved ? 'Formal enrolment is enabled on this server.' :
    'Formal enrolment is disabled. Verify approval and server settings before deployment.';
  el('condition').querySelector('option[value=research]').disabled = !approved;
  el('condition').value = study.dataset === 'research' ? 'research' : 'pilot';
  el('length').value = study.dataset === 'demo' ? 10 : study.length;
  el('information').value = study.information;
  el('all').checked = false;
  el('revisions').replaceChildren(...documents.map(doc => {
    const label = make('label');
    label.className = 'inline';
    const check = make('input');
    check.type = 'checkbox';
    check.value = doc.id;
    check.dataset.revision = doc.revision;
    label.append(check,document.createTextNode(doc.pair + ' · ' + doc.label + ' · ' + doc.id + ' · r' + doc.revision));
    return label;
  }));
  el('releases').replaceChildren(...releases.map(item => {
    const p = make('p',item.version + ' · ' + item.dataset + ' · ' + date(item.createdAt) + ' ');
    if (item.length) {
      const link = make('a',item.length + ' per session · Corpus JSON ↓');
      link.href = '/admin/corpus?version=' + item.version;
      p.append(link);
    }
    return p;
  }));
  showSettings();
}
submit('publish', async () => {
  const checked = [...el('revisions').querySelectorAll('input:checked')];
  const revisions = Object.fromEntries(checked.map(item => [item.value,Number(item.dataset.revision)]));
  await api('release',{dataset:el('condition').value,length:Number(el('length').value),information:el('information').value,revisions});
  await loadRelease();
  notice('Configuration applied. Existing sessions retain their original release.');
});
async function loadFeedback() {
  const bugs = await api('bugs');
  el('reports').replaceChildren(...bugs.map(item => {
    const article = make('article');
    article.append(make('small',date(item.createdAt)),make('p',item.description));
    return article;
  }));
  if (!bugs.length) el('reports').textContent = 'No bug reports.';
}
const views = {results:loadResults,library:loadLibrary,release:loadRelease,feedback:loadFeedback};
for (const button of document.querySelectorAll('nav button')) {
  button.onclick = () => {
    const view = button.dataset.view;
    document.querySelectorAll('nav button').forEach(node => node.setAttribute('aria-pressed',String(node === button)));
    for (const key of Object.keys(views)) el(key).hidden = key !== view;
    run(views[view]);
  };
}
run(loadResults);
