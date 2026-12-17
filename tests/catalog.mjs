import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Script} from 'node:vm';

for(const brand of ['tj','ky']){
  const rows=JSON.parse(readFileSync('db/'+brand+'.json','utf8'));
  assert(rows.length>50000);
  const byNo=new Map(rows.map(([no,title,singer])=>{
    assert(/^[1-9]\d{0,5}$/.test(no)&&title&&typeof singer==='string');
    return [no,title];
  }));
  assert.equal(byNo.size,rows.length);
  assert.equal(byNo.get(brand==='tj'?'83945':'80979'),'Drowning');
  console.log(brand,rows.length);
}
const html=readFileSync('index.html','utf8').replaceAll('\r','');
const ids=Array.from(html.matchAll(/\sid="([\w-]+)"/g),m=>m[1]);
assert.equal(new Set(ids).size,ids.length);
const scripts=Array.from(html.matchAll(/<script>([\s\S]+?)<\/script>/g),m=>m[1]);
assert(scripts.length>5);
for(const script of scripts){
  new Script(script);
  assert(html.includes('sha256-'+createHash('sha256').update(script).digest('base64')));
  for(const [,id] of script.matchAll(/(?:\$|byId)\('([\w-]+)'\)/g))assert(ids.includes(id),'Missing element '+id);
}
console.log('Verified inline scripts, element IDs and catalogues.');

for(const id of ['applyByQR','applyHere','entryQR','staffAdd','adminScan','reviewGroup','ageOK','collectOK','boardOK','allOK','contactPolicy','noticeMessage','noticeSend','backToStart','boardMode'])assert(ids.includes(id));
assert(!html.includes('QR 이미지 선택')&&!html.includes('현재 호출 번호'));
assert(!html.includes('id="saveQR"')&&!html.includes('type="file"'));
assert(html.includes('staff-join')&&html.includes('2026-12-17'));
