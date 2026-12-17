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
assert(html.includes('staff-join')&&html.includes('2026-12-18'));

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

// Run the bundled registration with small DOM stand-ins and no network calls.
const visitCode=html.split('<!-- assets/registration.js -->')[1].split('<script>')[1].split('</script>')[0];
const registrationControls=new Map();
function control(id){
  if(!registrationControls.has(id))registrationControls.set(id,{
    id,children:[],value:'',dataset:{},hidden:false,add(){},matches(){return false},
    click(){this.onclick?.()},focus(){},blur(){},reset(){},showModal(){this.open=true},close(){this.open=false},
    setAttribute(name,value){this[name]=value},closest(){return id==='consent'?control('contactRow'):control('extraRow')}
  });
  return registrationControls.get(id);
}
for(const [id,labels] of [['roles',['학생','교직원','기타']],['channels',['none','sms','email']]]){
  control(id).children=labels.map(label=>Object.assign(control(label),{dataset:{type:label,channel:label}}));
  control(id).firstElementChild=control(id).children[0];
}
const picker={value:null,reset(){this.value=null},start(){},confirm(){}};
let payload,selected;
const context={
  $:control,Option:class{},crypto:{randomUUID:()=>'test'},txt:(id,val)=>control(id).textContent=val,
  document:{getElementById:control,querySelectorAll:()=>[]},state:{open:true,channels:['email','sms']},
  songPicker:picker,schoolPicker:{proof:'fixture',reset(){}},choices:{sync(){}},toast(){},
  methodChoices(){},registrationDevice:()=>null,submitRegistration:async data=>{payload=data},showReceipt(){}
};
new Script(visitCode).runInNewContext(context);
const submitVisit=()=>control('visit').onsubmit({preventDefault(){}});
context.openRegistration();
assert(!control('roleStep').hidden&&control('identity').hidden&&control('songStep').hidden);
control('학생').click();
assert(!control('identity').hidden&&!control('seat').hidden);
control('name').value='테스트';control('group').value='테스트고등학교';
for(const [key,value] of [['grade','2학년'],['classNo','7반']]){
  control(key+'Button').onclick=()=>selected=key;
  await submitVisit();assert.equal(selected,key);assert(!control('identity').hidden);
  control(key).value=value;
}
control('backToRoles').click();control('학생').click();
assert.equal(context.studentSeat(),'2학년 7반');
await submitVisit();await submitVisit();assert(!control('songStep').hidden);
picker.value={brand:'tj',no:'83945'};
await submitVisit();assert(!control('notify').hidden&&control('channels').hidden);
assert(control('privacy').hidden&&!control('privacy').textContent);
assert.equal(context.channel,'email');assert(control('contact').required&&!control('contact').disabled);
await submitVisit();assert(control('termsStep').hidden);
control('contact').value='invalid';await submitVisit();assert(control('termsStep').hidden);
control('contact').value='test@example.invalid';await submitVisit();
assert(!control('termsStep').hidden&&!control('contactRow').hidden);
assert(control('submit').disabled);
control('backToNotify').click();control('prev').click();
assert(!control('songStep').hidden&&picker.value.no==='83945');
await submitVisit();await submitVisit();
control('allOK').checked=true;control('allOK').onchange();await submitVisit();
assert.equal(payload.channel,'email');assert(payload.autoDelivery&&payload.consent&&payload.permission.extra);
assert.equal(payload.seat,'2학년 7반');assert.equal(payload.song.no,'83945');
context.openRegistration();control('교직원').click();assert(control('seat').hidden);
context.pushSelection=()=>null;context.openRegistration();control('기타').click();
assert(!control('channels').hidden&&!control('contact').required&&control('seat').hidden);
assert.equal(context.channel,'none');
console.log('Verified progressive registration, required fields, back navigation and kiosk-only email.');

// Exercise the actual keyboard handlers with a field, dialogue and key rows.
{
  const keyboardCode=html.split('<!-- assets/touch.js -->')[1].split('<script>')[1].split('</script>')[0];
  function node(id){
    return {
      id,children:[],listeners:{},style:{},dataset:{},value:'',classList:{add(){},remove(){}},
      addEventListener(type,fn){this.listeners[type]=fn},append(...items){this.children.push(...items)},
      replaceChildren(){this.children=[]},getAttribute(){return null},removeAttribute(){this.inputMode=''},
      setAttribute(){},before(){},blur(){},closest(){return null},
      getBoundingClientRect:()=>({top:300,bottom:360,left:30,right:510}),
      showModal(){this.open=true},close(){this.open=false;this.listeners.close()}
    };
  }
  const field=node('name'),keyboard=node(),keyRows=node(),close=node();
  let onModeChange,updates=0;
  field.dispatchEvent=event=>{assert.equal(event.type,'input');updates++};
  keyboard.querySelector=()=>close;
  const mode={matches:false};
  const env={
    $:id=>({keyboard,keyRows})[id],txt(){},window:{addEventListener(){}},Event,
    document:{createElement:node,querySelectorAll:()=>[field],addEventListener(){}},
    MutationObserver:class{constructor(fn){onModeChange=fn}observe(){}},
    matchMedia:()=>mode,fullElement:()=>null,immersive:false,innerWidth:540,innerHeight:960,
    requestAnimationFrame:fn=>fn()
  };
  new Script(keyboardCode).runInNewContext(env);
  const tap=()=>field.listeners.click({preventDefault(){}});
  const press=key=>keyRows.children.flatMap(row=>row.children).find(btn=>btn.textContent===key).onclick();
  tap();assert(!keyboard.open);
  env.immersive=true;onModeChange();assert.equal(field.inputMode,'none');
  tap();assert(keyboard.open);
  for(const k of 'ㄷㅐㄹㅠㄴ')press(k);
  assert.equal(field.value,'대륜');close.onclick();
  assert(!keyboard.open);assert.equal(field.value,'대륜');assert.equal(updates,1);
  tap();close.onclick();assert.equal(updates,1);
  tap();press('ㄱ');press('ㅗ');press('입력 완료');
  assert.equal(field.value,'대륜고');assert.equal(updates,2);
  tap();press('1');keyboard.listeners.pointerdown({target:keyboard,clientX:0,clientY:0});
  assert.equal(field.value,'대륜고1');assert.equal(updates,3);
  env.immersive=false;onModeChange();assert.equal(field.inputMode,'');
  tap();assert(!keyboard.open);
  mode.matches=true;onModeChange();tap();assert(keyboard.open);
  console.log('Verified fullscreen keyboard, Korean composition, closing and input events.');
}
