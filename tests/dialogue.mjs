import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {getVoiceClip} from '../static/js/voice-lines.js';
import {strings, briefing,training,checkpoint,overtime} from '../static/js/copy.js';
import {dialogue} from '../static/js/dialogue.js';
const files = new Set();
for(const [i,locale] of ['en','zh'].entries()){
  function check(role,text) {
    let clip=getVoiceClip(locale,role,text);
    assert.ok(clip?.file,role+' / '+text);
    assert.ok(clip.duration > 0.4 && clip.duration < 12,clip.file);
    assert.ok(clip.file.includes(locale+'-'+role+'-'),clip.file);
    const data=readFileSync(new URL('../static/js/'+clip.file,import.meta.url));
    assert.ok(data.byteLength>3500);
    assert.ok(!files.has(clip.file),clip.file);
    files.add(clip.file);
  }
  for (const line of [...briefing,...training,...checkpoint,...overtime,strings.finished]){
    const text = line? line[i]: strings.nameLine[i].replace('{name}', '1');
    check('supervisor', text);
    if(!line) assert.ok(getVoiceClip(locale,'supervisor', text).file.endsWith('supervisor-21.mp3'));
  }
  const lines=dialogue[locale];
  for(const role of ['male','female'])for (const line of [...lines.ambient,...lines.objections,...lines.release,lines.evidence].filter(Boolean))check(role,line);
  lines.guards.forEach((text,idx)=>check(idx%2?'guard-right':'guard-left',text));
}
assert.equal(files.size,110);
console.log(files.size+' unique dialogue clips verified with live scripts.');
