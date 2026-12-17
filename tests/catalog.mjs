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

// Exercise the real QR view against a deterministic clock. No backend requests.
const methods=html.split('<!-- assets/method.js -->')[1].split('<script>')[1].split('</script>')[0];
let now=0,timeout,due,opened=false;
const elements=new Map();
function $(id){
  if(!elements.has(id))elements.set(id,{
    id,open:false,showModal(){this.open=true},close(){this.open=false;this.events.close?.()},
    events:{},addEventListener(name,fn){this.events[name]=fn},focus(){}
  });
  return elements.get(id);
}
new Script(methods).runInNewContext({
  $,Date:{now:()=>now},window:{addEventListener(){}},document:{addEventListener(){}},
  setTimeout(fn,delay){timeout=fn;due=now+delay},clearTimeout(){timeout=null},
  state:{open:true},online:true,lastTouch:0,txt(){},openRegistration(){opened=true}
});
$('start').onclick();
now=5000;$('applyByQR').onclick();
assert($('method').open&&!$('phoneCode').hidden);
assert.equal(due,65000);
now=64000;$('method').events.pointerdown();
assert.equal(due,124000);
now=123999;timeout();assert($('method').open);
now=124000;timeout();assert(!$('method').open&&$('phoneCode').hidden);
$('start').onclick();$('applyHere').onclick();
assert(opened&&!$('method').open&&!timeout);
assert(ids.includes('lockStation')&&html.includes('[data-device=admin] #manage #lock'));
console.log('Verified QR inactivity reset, method navigation and admin lock controls.');

new Script(scripts.join('\n'));
for(const id of ['adminId','pin','grantGrid','operatorPassword','accountsTab','accountDialog'])assert(ids.includes(id));
assert(!ids.includes('buffer'));
assert(!html.includes('KIOSK_MASTER_PROOF')&&!html.includes('KIOSK_PIN'));
assert(html.includes('kioskTicketMail()')&&html.includes('account-password'));
console.log('Verified account controls and single field keyboard.');
