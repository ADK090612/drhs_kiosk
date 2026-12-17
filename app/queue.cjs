'use strict';
const crypto=require('node:crypto');
const {deliver,recovery,ticketMail}=require('./services.cjs');
const {digest,newCode,png}=require('./ticket.cjs');
const schools=require('./schools.json');
const id=()=>crypto.randomUUID();
function check(ok,message){if(!ok){const e=new Error(message);e.public=true;throw e}}
function clean(value,max,required=false){
  const s=typeof value==='string'?value.trim():'';
  check(s.length<=max&&!/[\x00-\x1f\x7f]/.test(s)&&(!required||s),'입력값과 길이를 확인해 주세요.');
  return s;
}
function email(v){
  const s=clean(v,160,true);
  check(/^[a-z0-9_+.%'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s)&&!s.includes('..'),'이메일 주소를 확인해 주세요.');
  return s;
}
function number(v,from=false){
  const s=clean(v,24,true).replace(/[- ]/g,'');
  check((from?/^\d{8,12}$/:/^010\d{8}$/).test(s),from?'등록된 발신 번호를 입력하세요.':'010으로 시작하는 휴대폰 번호를 입력하세요.');
  return s;
}
function queue(store,send=deliver,sendRecovery=recovery,sendTicket=ticketMail){
  let db=store.load()||{title:'부스 대기 접수',welcome:'방문을 환영합니다. 접수 순서대로 안내해 드릴게요.',open:true,
    seconds:180,voice:true,creds:{},waiting:[],current:null,next:1,finished:0,revision:0};
  db.admitted??=[];
  db.called??=[];
  let auto=0,due=0,temporary=null,requested=0;
  const hash=(value,salt)=>crypto.scryptSync(value,salt,32);
  const matches=(value,record)=>typeof value==='string'&&value.length<=64&&!!record&&
    crypto.timingSafeEqual(hash(value,record.salt),Buffer.from(record.key,'hex'));
  function record(value){
    const salt=crypto.randomBytes(16).toString('hex');
    return {salt,key:hash(value,salt).toString('hex')};
  }
  function setPassword(value,mail){
    check(typeof value==='string'&&value.trim().length>=6&&value.length<=64,'비밀번호는 6~64자로 설정하세요.');
    const auth=record(value);
    commit(d=>{d.auth=auth;if(mail!==undefined)d.recovery=mail?email(mail):''});
    temporary=null;
  }
  const verify=value=>matches(value,db.auth);
  function validTemp(code){
    if(!temporary||Date.now()>temporary.end||temporary.tries<=0)return false;
    temporary.tries--;
    return matches(code,temporary.record);
  }
  async function recover(){
    check(db.recovery&&db.creds.email,'등록한 복구 이메일과 Gmail 발송 설정이 필요합니다.');
    check(Date.now()-requested>=60000,'1분 후 다시 요청하세요.');
    requested=Date.now();
    const value=crypto.randomBytes(6).toString('hex');
    const next={record:record(value),end:Date.now()+600000,tries:5};
    temporary=next;
    try{await sendRecovery(db.creds.email,db.recovery,value)}
    catch{if(temporary===next)temporary=null;check(false,'복구 메일 발송을 확인하지 못했습니다. Gmail 설정 또는 연결 상태를 확인하세요.')}
  }
  function commit(change){
    const next=structuredClone(db);change(next);next.revision++;
    store.save(next);db=next;
  }
  // Never resend automatically after losing a provider response.
  if(db.current?.status==='sending')commit(d=>d.current.status='uncertain');
  for(const t of [...db.waiting,db.current])if(t?.mail==='sending')t.mail='uncertain';
  const publicState=()=>({
    title:db.title,welcome:db.welcome,open:db.open,voice:db.voice,seconds:db.seconds,
    current:db.current?.num??null,call:db.current?.call??null,channels:Object.keys(db.creds),
    waiting:db.waiting.map(t=>t.num),schools,revision:db.revision,setup:!db.auth,canRecover:!!(db.recovery&&db.creds.email)
  });
  function adminState(){
    const details=({contact,request,code,...t})=>t;
    return {...publicState(),recovery:db.recovery||'',items:db.waiting.map(details),serving:db.current?details(db.current):null,
      admitted:db.admitted.slice(0,100).map(({num,at})=>({num,at})),admittedCount:db.admitted.length,
      called:db.called.map(t=>t.num),
      finished:db.finished,auto,due,senders:Object.fromEntries(Object.entries(db.creds).map(([key,c])=>[key,c.from]))};
  }
  function join(data){
    check(db.open,'지금은 접수가 중지되었습니다.');
    const request=clean(data.request,64,true);
    const found=[...db.waiting,db.current].find(t=>t&&t.request===request);
    if(found)return {num:found.num,qr:png(found.code),mail:found.mail};
    check(db.waiting.length<500,'대기 인원이 많습니다. 운영자에게 문의하세요.');
    const type=clean(data.type,10,true),channel=clean(data.channel,10,true);
    check(['학생','교직원','기타'].includes(type),'방문 유형을 선택하세요.');
    const name=clean(data.name,18),group=clean(data.group,40);
    const seat=type==='학생'?clean(data.seat,15):'';
    let contact='';
    if(channel!=='none'){
      check(['sms','email'].includes(channel)&&db.creds[channel],'현재 이용할 수 없는 알림입니다. 다시 선택해 주세요.');
      check(data.consent===true,'호출 알림 수신에 동의해 주세요.');
      contact=channel==='sms'?number(data.contact):email(data.contact);
      check(![...db.waiting,db.current].some(t=>t&&t.contact.toLowerCase()===contact.toLowerCase()),'이미 접수한 연락처입니다. 운영자에게 문의하세요.');
    }
    const mailTo=channel==='email'?contact:channel==='sms'&&data.ticketEmail?email(data.ticketEmail):'';
    check(!mailTo||db.creds.email,'발신용 Gmail 설정이 필요합니다.');
    const ticket={request,id:id(),code:newCode(),type,group,seat,name,channel,contact,num:db.next,joined:Date.now(),status:channel==='none'?'none':'pending',mail:mailTo?'sending':'none'};
    const qr=png(ticket.code);
    commit(d=>{d.waiting.push(ticket);d.next++});
    if(mailTo){
      const update=mail=>{
        const find=d=>[...d.waiting,d.current].find(t=>t?.id===ticket.id);
        if(find(db))commit(d=>find(d).mail=mail);
      };
      sendTicket(db.creds.email,mailTo,db.title,ticket.num,qr)
        .then(()=>update('accepted'),()=>update('uncertain')).catch(()=>console.error('입장권 발송 결과 저장 실패'));
    }
    return {num:ticket.num,qr,mail:ticket.mail};
  }
  function mailStatus(request){
    const t=[...db.waiting,db.current].find(t=>t&&t.request===request);
    return {mail:t?.mail||'none'};
  }
  function admit(code){
    check(typeof code==='string'&&/^ADK1-[0-9a-f]{40}$/.test(code),'이 키오스크의 QR 입장권을 보여 주세요.');
    const key=digest(code);
    check(!db.admitted.some(t=>t.key===key),'이미 입장 완료된 QR입니다.');
    const item=[db.current,...db.waiting].find(t=>t?.code===code)||db.called.find(t=>t.key===key);
    check(item,'취소되었거나 유효하지 않은 입장권입니다.');
    commit(d=>{
      if(d.current&&d.current.id===item.id)d.current=null;
      else if(item.key)d.called=d.called.filter(t=>t.key!==key);
      else d.waiting=d.waiting.filter(t=>t.id!==item.id);
      d.admitted.unshift({num:item.num,at:Date.now(),key});
      d.finished++;
    });
    return {num:item.num};
  }
  function notify(){
    const ticket=db.current;
    if(!ticket||ticket.status!=='sending')return;
    const update=status=>{
      if(db.current?.id===ticket.id&&db.current.status==='sending'){
        commit(d=>{d.current.status=status;if(status==='accepted')d.current.contact=''});
      }
    };
    send(ticket.channel,db.creds[ticket.channel],ticket.contact,db.title,ticket.num)
      .then(update,()=>update('uncertain')).catch(()=>{console.error('알림 결과 저장 실패');auto=due=0});
  }
  function next(){
    check(db.waiting.length,'대기자가 없습니다.');
    check(db.current?.status!=='sending','발송 결과를 기다리고 있습니다.');
    commit(d=>{
      if(d.current)d.called.push({num:d.current.num,key:digest(d.current.code)});
      d.current=d.waiting.shift();d.current.call=id();
      d.current.status=d.current.channel==='none'?'none':'sending';
    });
    if(auto)due=Date.now()+auto*1000;
    notify();
  }
  function action(data){
    const {op}=data;
    if(['finish','next','recall','retry','clear'].includes(op))
      check((db.current?.id??null)===data.current,'호출 상태가 바뀌었습니다. 다시 확인하세요.');
    switch(op){
      case 'next':
        check(data.head===db.waiting[0]?.id,'대기 순서가 바뀌었습니다. 다시 확인하세요.');
        next();break;
      case 'finish':
        check(db.current&&db.current.status!=='sending','발송이 끝난 뒤 완료할 수 있습니다.');
        commit(d=>{d.current=null;d.finished++});break;
      case 'recall':
        check(db.current,'현재 호출 번호가 없습니다.');
        commit(d=>d.current.call=id());break;
      case 'retry':
        check(['rejected','uncertain'].includes(db.current?.status)&&db.creds[db.current.channel],'재시도할 수 없는 상태입니다.');
        commit(d=>d.current.status='sending');notify();break;
      case 'remove':
        check(db.waiting.some(t=>t.id===data.id),'이미 처리된 번호입니다.');
        commit(d=>d.waiting=d.waiting.filter(t=>t.id!==data.id));break;
      case 'clear':
        check(db.current?.status!=='sending'&&data.rev===db.revision,'상태가 바뀌었습니다. 다시 확인하세요.');
        commit(d=>{d.current=null;d.waiting=[];d.admitted=[];d.called=[];d.finished=0;d.next=1});auto=due=0;break;
      case 'auto':
        check(Number.isInteger(data.seconds)&&(data.seconds===0||data.seconds>=30&&data.seconds<=3600),'간격은 30~3600초로 설정하세요.');
        auto=data.seconds;due=auto?Date.now()+auto*1000:0;break;
      case 'pause':commit(d=>d.open=!d.open);break;
      case 'settings':
        check(Number.isInteger(data.minutes)&&data.minutes>=1&&data.minutes<=120,'예상 소요 시간은 1~120분으로 입력하세요.');
        commit(d=>{
          d.title=clean(data.title,24,true);d.welcome=clean(data.welcome,80,true);
          d.seconds=data.minutes*60;d.voice=data.voice===true;
        });break;
      case 'provider':{
        const k=data.channel;
        check(['sms','email'].includes(k),'알림 방식을 확인하세요.');
        if(data.remove){
          check(!db.waiting.some(t=>t.channel===k)&&!(db.current?.channel===k&&db.current.contact),'알림을 신청한 방문자의 응대가 끝난 뒤 해제하세요.');
          commit(d=>delete d.creds[k]);break;
        }
        let config;
        if(k==='email'){
          const password=clean(data.password,30,true).replace(/ /g,'');
          check(/^[a-zA-Z0-9]{16}$/.test(password),'Google 앱 비밀번호 16자리를 입력하세요.');
          config={from:email(data.from),password};
        }else{
          config={from:number(data.from,true),key:clean(data.key,200,true),secret:clean(data.secret,200,true)};
          check(/^[a-zA-Z0-9_-]+$/.test(config.key),'API Key를 확인하세요.');
        }
        commit(d=>d.creds[k]=config);break;
      }
      default:check(false,'지원하지 않는 작업입니다.');
    }
    return adminState();
  }
  function tick(now=Date.now()){
    if(!auto||now<due)return;
    if(db.current?.status==='sending')return;
    if(['uncertain','rejected'].includes(db.current?.status)){auto=due=0;return}
    if(db.waiting.length)next();
    else due=now+auto*1000;
  }
  return {publicState,adminState,join,action,tick,verify,validTemp,setPassword,recover,admit,mailStatus};
}
module.exports={queue};
