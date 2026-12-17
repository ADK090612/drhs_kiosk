'use strict';
const $=id=>document.getElementById(id);
const txt=(id,value)=>{if($(id).textContent!==String(value))$(id).textContent=value};
const pad=n=>String(n).padStart(3,'0');
const channels={sms:'문자',email:'이메일',none:'화면만'};
let state,admin,token='',speaking=false,prior,online=false,busy=false,toastTimer,role,channel,receiptTimer,request,lastTouch=Date.now(),adminStart=0;
function toast(message){
  clearTimeout(toastTimer);
  const host=document.querySelector('dialog[open]#question')||document.querySelector('dialog[open]')||document.body;
  host.append($('toast'));txt('toast',message);$('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,3400);
}
function icon(id,src,label){
  const el=$(id);
  el.querySelector('use').setAttribute('href','#'+src);el.title=label;el.setAttribute('aria-label',label);
  el.querySelector('span').textContent=label;
}
function theme(dark){
  document.documentElement.dataset.theme=dark?'dark':'light';
  document.querySelector('meta[name=theme-color]').content=dark?'#101011':'#ffffff';
  icon('theme',dark?'sun':'moon',dark?'라이트 모드':'다크 모드');
}
let preferred;
try{preferred=localStorage.getItem('adk-booth-theme')}catch{}
theme(preferred?preferred==='dark':matchMedia('(prefers-color-scheme:dark)').matches);
$('theme').onclick=()=>{theme(document.documentElement.dataset.theme!=='dark');try{localStorage.setItem('adk-booth-theme',document.documentElement.dataset.theme)}catch{}};
$('expand').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{toast('브라우저에서 전체 화면을 지원하지 않습니다.')}};
document.onfullscreenchange=()=>icon('expand',document.fullscreenElement?'collapse':'fullscreen',document.fullscreenElement?'전체 화면 종료':'전체 화면');
function speak(content){
  if(!speaking||!state.voice||!window.speechSynthesis)return;
  speechSynthesis.cancel();
  const u=new SpeechSynthesisUtterance(content);u.lang='ko-KR';u.rate=.96;
  u.onerror=e=>{if(!['interrupted','canceled'].includes(e.error))toast('음성 안내를 사용할 수 없습니다. 한국어 음성 설정을 확인하세요.')};
  speechSynthesis.speak(u);
}
$('listen').onclick=()=>{
  speaking=!speaking;
  icon('listen',speaking?'loud':'mute',speaking?'음성 안내 끄기':'음성 안내 켜기');
  if(speaking)speak(state.current?state.current+'번, 입장해 주세요.':'음성 안내를 시작합니다.');
  else window.speechSynthesis?.cancel();
};
async function api(url,payload,session=''){
  let res;
  try{
    res=await fetch('/'+url,{method:payload?'POST':'GET',cache:'no-store',signal:AbortSignal.timeout(url==='recover'?26000:7000),
      headers:payload?{'Content-Type':'application/json','X-Session':session}:{},body:payload?JSON.stringify(payload):undefined});
  }catch{throw Error('서버 연결을 확인하세요.')}
  const body=await res.json();
  if(res.status===401&&session===token)$('manage').close();
  if(!res.ok)throw Error(body.error||'다시 시도해 주세요.');
  return body;
}
function render(s){
  if(state&&s.revision<state.revision&&online)return;
  const refresh=!online||state?.revision!==s.revision;
  const first=!state;
  online=true;state=s;
  if(!refresh)return;
  if(first){
    $('schools').replaceChildren(...s.schools.map(name=>new Option(name,name)));
  }
  txt('live',s.open?'접수 중':'접수 일시 중지');$('live').classList.toggle('open',s.open);
  txt('heading',s.title);$('heading').classList.toggle('long',s.title.length>9);
  txt('welcome',s.welcome);txt('count',s.waiting.length);
  txt('minutes',Math.ceil((s.waiting.length+(s.current?1:0))*s.seconds/60));
  txt('now',s.current?pad(s.current):'–––');
  $('now').classList.toggle('blank',!s.current);
  $('now').style.fontSize=s.current>=1000?'11cqw':'';
  $('now').setAttribute('aria-label',s.current?s.current+'번':'호출 대기 중');
  $('start').disabled=!s.open;$('start').querySelector('span').textContent=s.open?'대기 신청하기':'접수 일시 중지';
  $('listen').hidden=!s.voice||!window.speechSynthesis;
  const waiting=s.waiting.length>0;
  document.querySelector('.bottom').hidden=!waiting;$('line').hidden=!waiting;
  
  txt('lineHint',waiting?'총 '+s.waiting.length+'명':'');
  txt('guideNote',s.channels.includes('email')?'이메일을 선택하면 QR 입장권을 보내 드립니다.':'접수 후 번호와 QR 입장권을 사진으로 남겨 주세요.');
  $('line').replaceChildren(...s.waiting.slice(0,6).map((n,i)=>{
    const li=document.createElement('li');li.textContent=pad(n);
    if(!i){const label=document.createElement('small');label.textContent='다음';li.prepend(label)}
    return li;
  }));
  if(s.waiting.length>6){const li=document.createElement('li');li.textContent='외 '+(s.waiting.length-6)+'명';$('line').append(li)}
  if(prior!==undefined&&s.call&&s.call!==prior){
    speak(s.current+'번, '+s.current+'번. 입장해 주세요.');
    if(!matchMedia('(prefers-reduced-motion:reduce)').matches)$('now').animate([{opacity:.15,scale:.8},{opacity:1,scale:1}],{duration:420,easing:'ease-out'});
  }
  prior=s.call;
}
let polling=false;
async function poll(){
  if(polling||busy)return;polling=true;
  const session=token;
  try{
    const result=await (session?api('admin',{op:'read'},session):api('state'));
    if(session!==token||busy)return;
    render(result);if(session)renderAdmin(result);
  }catch{
    online=false;txt('live','서버 연결 중');$('live').classList.remove('open');$('start').disabled=true;
  }finally{polling=false}
}
poll();setInterval(poll,1200);
function select(id,button){for(const el of $(id).children)el.setAttribute('aria-pressed',String(el===button))}
for(let i=1;i<=30;i++)$('classNo').add(new Option(i+'반',i+'반'));
for(const btn of $('roles').children)btn.onclick=()=>{
  select('roles',btn);role=btn.textContent;
  $('seat').hidden=role!=='학생';const other=role==='기타';
  txt('groupLabel',other?'소속':'학교');$('group').value='';
  $('group').placeholder=other?'소속을 입력하세요':'학교 이름 검색 또는 직접 입력';
  if(other)$('group').removeAttribute('list');else $('group').setAttribute('list','schools');
};
for(const btn of $('channels').children)btn.onclick=()=>{
  select('channels',btn);channel=btn.dataset.channel;
  const enabled=channel!=='none',sms=channel==='sms';
  $('delivery').hidden=!enabled;$('consent').required=$('contact').required=enabled;
  $('consent').checked=false;$('contact').value='';$('contact').type=sms?'tel':'email';
  $('contact').placeholder=sms?'010-1234-5678':'name@example.com';
  txt('contactLabel',sms?'휴대폰 번호':'이메일 주소');
  const extra=sms&&state.channels.includes('email');
  $('ticketEmailRow').hidden=!extra;$('ticketEmail').disabled=!extra;$('ticketEmail').value='';
  txt('privacy',(sms?'호출 시 SOLAPI로 문자 알림을 보냅니다.'+(extra?' 이메일도 입력하면 Gmail로 QR 입장권을 보냅니다.':''):'Gmail로 신청 직후 QR 입장권을, 호출 시 입장 안내를 보냅니다.')+' 연락처는 발송 접수 또는 응대 종료 시 기기에서 삭제합니다.');
  if(enabled&&btn.matches(':focus'))$('contact').focus();
};
function step(next){
  $('identity').hidden=next;$('notify').hidden=!next;txt('step',next?'02 / 02':'01 / 02');
  $('enroll').scrollTop=0;
  if(next){
    for(const el of $('channels').children)el.disabled=el.dataset.channel!=='none'&&!state.channels.includes(el.dataset.channel);
    txt('channelNote',state.channels.includes('email')?'이메일로 QR 입장권을 받거나 접수 완료 화면의 QR을 촬영해 주세요.':'입장할 때 필요하니 접수 완료 화면의 QR을 촬영해 주세요.');
  }
  $('channels').children[next&&state.channels.includes('email')?2:0].click();
}
$('start').onclick=()=>{
  request=crypto.randomUUID();$('visit').reset();$('roles').firstElementChild.click();
  $('issued').hidden=true;$('visit').hidden=false;$('submit').disabled=false;
  step(false);lastTouch=Date.now();$('enroll').showModal();
};
$('prev').onclick=()=>step(false);
$('visit').onsubmit=async e=>{
  e.preventDefault();
  if(!$('identity').hidden){step(true);return}
  if($('submit').disabled)return;
  $('submit').disabled=true;
  const active=request;
  try{
    const result=await api('join',{request,type:role,name:$('name').value,group:$('group').value,
      seat:[$('grade').value,$('classNo').value].join(' ').trim(),channel,contact:$('contact').value,ticketEmail:$('ticketEmail').value,consent:$('consent').checked});
    if(active!==request||!$('enroll').open)return;
    $('visit').reset();$('visit').hidden=true;$('issued').hidden=false;
    txt('myNumber',pad(result.num));$('ticketImage').src='data:image/png;base64,'+result.qr;
    txt('receipt',channel==='none'?'호출되면 ‘인증하기’에서 QR을 보여 주세요.':'차례가 되면 '+channels[channel]+'로 알려 드립니다.');
    let n=18;txt('done','확인 ('+n+')');$('done').focus();$('enroll').scrollTop=0;
    const updateMail=status=>txt('mailResult',status==='accepted'?'QR 입장권 메일 발송이 접수되었습니다.':status==='sending'?'입장권 메일을 보내고 있습니다. QR도 촬영해 두세요.':status==='uncertain'?'메일 발송을 확인할 수 없습니다. QR을 촬영해 주세요.':'입장할 때 사용할 QR을 촬영해 주세요.');
    updateMail(result.mail);
    receiptTimer=setInterval(async()=>{
      if(--n===0)return $('enroll').close();txt('done','확인 ('+n+')');
      if(result.mail==='sending'&&n%2===0)try{
        result.mail=(await api('mail-status',{request:active})).mail;
        if(request===active)updateMail(result.mail);
      }catch{}
    },1000);
    poll();
  }catch(err){toast(err.message);$('submit').disabled=false}
};
$('enroll').onclose=()=>{request=null;clearInterval(receiptTimer);$('visit').reset();txt('myNumber','');$('ticketImage').removeAttribute('src')};
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>b.closest('dialog').close();
let resetMode=false;
function loginForm(reset){
  resetMode=reset;
  const first=state.setup,changing=first||reset;
  $('unlock').reset();$('newAccount').hidden=!changing;
  $('newPass').required=$('repeatPass').required=changing;$('firstMailLabel').hidden=!first;
  $('pin').inputMode=first?'numeric':'text';
  $('pin').placeholder=first?'최초 설정 번호 6자리':reset?'임시 비밀번호':'비밀번호';
  txt('loginTitle',first?'관리자 계정 만들기':reset?'비밀번호 재설정':'관리자 모드');
  txt('pinNote',first?'실행 창의 최초 설정 번호를 입력하세요. 이메일 복구는 알림 설정에서 발신용 Gmail을 연결한 뒤 사용할 수 있습니다.':
    reset?'등록한 관리자 이메일에서 임시 비밀번호를 확인하세요. 10분간 한 번만 사용할 수 있습니다.':'관리자 비밀번호를 입력하세요.');
  txt('loginSubmit',changing?'비밀번호 저장':'잠금 해제');
  $('forgot').hidden=first;$('haveCode').hidden=first||!state.canRecover;
  txt('forgot',reset?'임시 비밀번호 다시 받기':'비밀번호 찾기');
  txt('haveCode',reset?'기존 비밀번호로 로그인':'임시 비밀번호 입력');
  $('pin').focus();
}
let taps=0,lastTap=0;
$('admin').onclick=()=>{
  const now=Date.now();
  taps=now-lastTap>1600?1:taps+1;lastTap=now;
  if(taps<5)return;
  taps=0;
  if(!state||!online)return toast('서버를 확인하세요.');
  $('login').showModal();loginForm(false);
};
$('login').onclose=()=>{$('unlock').reset()};
$('haveCode').onclick=()=>loginForm(!resetMode);
$('forgot').onclick=()=>{
  if(!state.canRecover)return toast('미리 관리자 이메일과 Gmail 발송 설정을 등록해야 복구할 수 있습니다.');
  ask('임시 비밀번호를 보낼까요?','기존에 등록한 관리자 이메일로만 전송합니다.',async()=>{
    $('forgot').disabled=true;
    try{await api('recover',{});if($('login').open){loginForm(true);toast('복구 메일 발송을 요청했습니다.')}}catch(e){toast(e.message)}finally{$('forgot').disabled=false}
  });
};
const statusText={sending:'발송 중',accepted:'발송 접수',rejected:'발송 거절 · 발신 번호와 계정 확인',uncertain:'발송 결과 미확인 · 서비스 내역 확인',none:'화면만'};
function info(t){return [t.name,t.type,t.group,t.seat].filter(Boolean).join(' · ')}
function renderAdmin(s){
  const changed=s.revision!==admin?.revision;
  admin=s;
  const current=s.serving,sending=current?.status==='sending';
  txt('currentTitle',current?pad(current.num)+'번 응대 중':'호출 대기 중');
  txt('currentDetail',current?info(current):'다음 호출을 누르면 첫 번째 번호가 호출됩니다.');
  txt('deliveryResult',current?(current.channel==='none'?'화면만':channels[current.channel]+' · '+statusText[current.status]):'');
  $('retry').hidden=!['uncertain','rejected'].includes(current?.status);
  $('call').disabled=sending||!s.items.length;$('finish').disabled=!current||sending;$('recall').disabled=!current;
  txt('pause',s.open?'접수 중지':'접수 재개');txt('waitingTitle','대기 '+s.items.length+'명');txt('finished','응대 완료 '+s.finished+'명');
  txt('autoToggle',s.auto?'자동 호출 중지':'자동 호출 시작');$('interval').disabled=!!s.auto;
  if(s.auto)$('interval').value=s.auto;
  clock();
  if(!changed)return;
  txt('recoveryNote',s.canRecover?'복구 이메일과 Gmail 발송 설정이 등록되었습니다.':'복구 이메일을 저장한 뒤 알림 설정에서 Gmail도 연결하세요.');
  const rows=s.items.map(t=>{
    const row=document.createElement('div');row.className='person';
    const num=document.createElement('strong'),desc=document.createElement('div'),sub=document.createElement('p'),remove=document.createElement('button');
    num.textContent=pad(t.num);desc.textContent=info(t);
    sub.textContent=channels[t.channel]+' · '+new Date(t.joined).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})+' 접수'+(t.mail&&t.mail!=='none'?' · 입장권 '+statusText[t.mail]:'');
    desc.append(sub);remove.textContent='취소';
    remove.onclick=()=>ask(pad(t.num)+'번 접수 취소','해당 방문자의 대기 정보와 연락처를 삭제합니다.',()=>action('remove',{id:t.id}));
    row.append(num,desc,remove);return row;
  });
  $('tickets').replaceChildren(...rows);if(!rows.length)txt('tickets','대기 중인 방문자가 없습니다.');
  txt('admittedCount',s.admittedCount+'명');
  $('calledLog').hidden=!s.called.length;
  txt('calledCount',s.called.length+'명');txt('calledNumbers',s.called.map(pad).join(' · '));
  $('entries').replaceChildren(...s.admitted.map(t=>{
    const row=document.createElement('p');
    row.textContent=pad(t.num)+'번 · 입장 완료 · '+new Date(t.at).toLocaleString('ko-KR');
    return row;
  }));
  if(!s.admittedCount)txt('entries','인증한 입장권이 없습니다.');
  for(const k of ['email','sms']){
    txt(k+'State',s.senders[k]?'설정됨':'미설정');document.querySelector('[data-remove="'+k+'"]').disabled=!s.senders[k];
  }
  txt('example','['+s.title+'] 12번 차례입니다. 부스로 와 주세요.');
}
function ask(title,body,run){txt('questionTitle',title);txt('questionText',body);$('ok').onclick=()=>{$('question').close();run()};$('question').showModal()}
for(const btn of $('tabs').children)btn.onclick=()=>{
  select('tabs',btn);for(const pane of ['queue','setup','send'])$(pane).hidden=pane!==btn.dataset.pane;
  $('manage').scrollTop=0;
};
$('unlock').onsubmit=async e=>{
  e.preventDefault();
  try{
    if($('newPass').value!==$('repeatPass').value)return toast('새 비밀번호를 똑같이 입력하세요.');
    const result=await api('login',{pin:$('pin').value,password:$('newPass').value,email:$('firstMail').value,reset:resetMode});
    $('login').close();token=result.token;adminStart=Date.now();admin=null;
    render(result.state);renderAdmin(result.state);
    $('recoveryEmail').value=admin.recovery;$('booth').value=admin.title;$('greeting').value=admin.welcome;$('duration').value=admin.seconds/60;
    $('interval').value=admin.auto||admin.seconds;$('voice').checked=admin.voice;
    $('tabs').firstElementChild.click();$('manage').showModal();
  }catch(err){$('pin').value='';toast(err.message)}
};
$('security').onsubmit=async e=>{
  e.preventDefault();
  if($('new').value!==$('repeat').value)return toast('새 비밀번호를 똑같이 입력하세요.');
  try{
    const result=await api('password',{pin:$('old').value,password:$('new').value||$('old').value,email:$('recoveryEmail').value},token);
    token=result.token;adminStart=Date.now();render(result.state);renderAdmin(result.state);
    $('security').reset();$('recoveryEmail').value=admin.recovery;toast('계정 설정을 저장했습니다.');
  }catch(err){toast(err.message)}
};
$('manage').onclose=()=>{
  const session=token;token='';admin=null;
  if(session)api('lock',{},session).catch(()=>{});
  $('question').close();$('tickets').replaceChildren();$('entries').replaceChildren();txt('currentDetail','');txt('calledNumbers','');
  for(const f of $('manage').querySelectorAll('form'))f.reset();
  for(const d of $('manage').querySelectorAll('details'))d.open=false;
  poll();
};
async function action(op,extra={},message=''){
  if(!token||busy)return;
  busy=true;const session=token;
  try{
    const s=await api('admin',{op,current:admin.serving?.id??null,head:admin.items[0]?.id,rev:admin.revision,...extra},session);
    if(session!==token)return;
    adminStart=Date.now();render(s);renderAdmin(s);
    if(message)toast(message);
    return true;
  }catch(err){toast(err.message)}finally{busy=false}
}
$('pause').onclick=()=>action('pause');
$('finish').onclick=()=>{
  const current=admin.serving?.id;
  ask('응대를 직접 완료할까요?','이 번호의 QR 입장권은 더 이상 사용할 수 없습니다. QR로 입장할 경우 첫 화면에서 인증하기를 이용하세요.',()=>action('finish',{current}));
};
$('call').onclick=()=>action('next');
$('recall').onclick=()=>{
  if(!admin.voice||!speaking)return toast('접수 화면에서 음성 안내를 먼저 켜 주세요.');
  action('recall');
};
$('retry').onclick=()=>ask('알림을 다시 보낼까요?','이미 도착했다면 중복으로 발송될 수 있습니다. 서비스 내역을 확인한 후 진행하세요.',()=>action('retry'));
$('preferences').onsubmit=e=>{
  e.preventDefault();action('settings',{title:$('booth').value,welcome:$('greeting').value,minutes:Number($('duration').value),voice:$('voice').checked},'운영 설정을 저장했습니다.');
};
$('autoForm').onsubmit=e=>{
  e.preventDefault();const sec=Number($('interval').value);
  if(admin.auto)action('auto',{seconds:0},'자동 호출을 중지했습니다.');
  else ask('자동 호출을 시작할까요?',sec+'초마다 다음 대기자를 호출합니다. 알림을 신청했다면 문자나 이메일도 자동으로 보냅니다.',()=>action('auto',{seconds:sec},'자동 호출을 시작했습니다.'));
};
$('reset').onclick=()=>{const rev=admin.revision;ask('대기 명단을 초기화할까요?','현재 응대와 모든 대기 정보를 지우고 1번부터 다시 시작합니다. 자동 호출도 중지됩니다.',()=>action('clear',{rev},'초기화했습니다.'))};
for(const k of ['sms','email']){
  const form=$(k+'Config');
  form.onsubmit=async e=>{
    e.preventDefault();
    if(await action('provider',{channel:k,...Object.fromEntries(new FormData(form))},channels[k]+' 설정을 저장했습니다.')){form.reset();form.closest('details').open=false}
  };
  form.querySelector('[data-remove]').onclick=()=>ask(channels[k]+' 연결 해제','저장한 발신 계정 정보를 지웁니다.',()=>action('provider',{channel:k,remove:true}));
}
document.onkeydown=e=>{
  lastTouch=Date.now();
  if(!token||!$('manage').open||$('question').open||$('queue').hidden||!['F1','F2'].includes(e.key))return;
  e.preventDefault();if(!e.repeat)$(e.key==='F1'?'call':'finish').click();
};
for(const ev of ['input','pointerdown','wheel'])document.addEventListener(ev,()=>lastTouch=Date.now(),{passive:true});
function clock(){
  const now=Date.now();txt('time',new Date().toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'}));
  if(admin)txt('autoInfo',admin.auto?'다음 자동 호출까지 '+Math.max(0,Math.ceil((admin.due-now)/1000))+'초':'수동 호출');
  if($('enroll').open&&now-lastTouch>90000){$('keyboard').close();$('enroll').close()}
  if($('login').open&&now-lastTouch>90000){$('keyboard').close();$('login').close()}
  if($('manage').open&&(now-lastTouch>120000||now-adminStart>295000)){$('keyboard').close();$('manage').close()}
}
clock();setInterval(clock,1000);

