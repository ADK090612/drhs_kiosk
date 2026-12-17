'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto');
const {storage}=require('./services.cjs');
const {queue}=require('./queue.cjs');
const host='127.0.0.1',port=18431;
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8'};
const root=path.join(__dirname,'public');
const files=new Set(fs.readdirSync(root));
function create(kiosk,pin){
  const sessions=new Map();
  let failures=[],joins=[];
  const timer=setInterval(()=>{
    try{kiosk.tick()}catch{console.error('자동 호출 저장 실패')}
    for(const [key,end] of sessions)if(Date.now()>end)sessions.delete(key);
  },1000);
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; form-action 'self'");
    function reply(code,obj){
      res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(obj));
    }
    const fail=(code,error)=>reply(code,{error});
    const addr=host+':'+server.address().port;
    if(req.headers.host!==addr||(req.headers.origin&&req.headers.origin!=='http://'+addr))return fail(403,'이 PC에서만 사용할 수 있습니다.');
    try{
      if(req.method==='GET'){
        if(req.url==='/state')return reply(200,kiosk.publicState());
        const file=req.url==='/'?'index.html':req.url.slice(1);
        if(!files.has(file))return fail(404,'파일이 없습니다.');
        res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
        if(file!=='index.html')res.setHeader('Cache-Control','private, max-age=0, must-revalidate');
        return res.end(fs.readFileSync(path.join(root,file)));
      }
      if(req.method!=='POST'||req.headers.origin!=='http://'+addr||req.headers['content-type']!=='application/json')return fail(403,'허용되지 않는 요청입니다.');
      let raw='';req.setEncoding('utf8');
      for await(const chunk of req){raw+=chunk;if(raw.length>8192)return fail(413,'입력값이 너무 깁니다.')}
      let data;
      try{data=JSON.parse(raw)}catch{}
      if(!data||typeof data!=='object')return fail(400,'입력값을 확인하세요.');
      const now=Date.now();
      if(req.url==='/admit')return reply(200,kiosk.admit(data.code));
      if(req.url==='/mail-status')return reply(200,kiosk.mailStatus(data.request));
      if(req.url==='/join'){
        joins=joins.filter(t=>now-t<60000);
        if(joins.length>=24)return fail(429,'잠시 후 다시 접수하세요.');
        const result=kiosk.join(data);joins.push(now);return reply(200,result);
      }
      const token=req.headers['x-session'];
      if(req.url==='/recover'){await kiosk.recover();return reply(200,{})}
      if(['/login','/password'].includes(req.url)){
        failures=failures.filter(t=>now-t<60000);
        if(failures.length>=5)return fail(429,'1분 후 다시 시도하세요.');
        const setup=kiosk.publicState().setup,change=req.url==='/password';
        if(change&&!(sessions.get(token)>now))return fail(401,'다시 로그인하세요.');
        const reset=!change&&!setup&&data.reset===true;
        if(!(setup?data.pin===pin:reset?kiosk.validTemp(data.pin):kiosk.verify(data.pin))){
          failures.push(now);return fail(403,setup?'최초 설정 번호가 일치하지 않습니다.':reset?'임시 비밀번호가 올바르지 않거나 만료됐습니다.':'비밀번호가 일치하지 않습니다.');
        }
        if(setup||reset||change){
          kiosk.setPassword(data.password,reset?undefined:data.email);
          sessions.clear();
        }
        failures=[];const sessionId=crypto.randomBytes(32).toString('hex');
        sessions.set(sessionId,now+300000);
        return reply(200,{token:sessionId,state:kiosk.adminState()});
      }
      if(!sessions.has(token)||sessions.get(token)<=now)return fail(401,'관리자 잠금이 설정되었습니다.');
      if(req.url==='/lock'){sessions.delete(token);return reply(200,{})}
      if(req.url==='/admin'){
        if(data.op==='read')return reply(200,kiosk.adminState());
        sessions.set(token,now+300000);return reply(200,kiosk.action(data));
      }
      fail(404,'요청을 확인하세요.');
    }catch(e){fail(e.public?400:500,e.public?e.message:'처리하지 못했습니다. 저장 공간과 서버를 확인하세요.')}
  });
  server.on('close',()=>clearInterval(timer));
  return server;
}
if(require.main===module){
  const url='http://'+host+':'+port;
  const pin=String(crypto.randomInt(100000,1000000));
  const home=path.join(process.env.LOCALAPPDATA,'ADK','BoothKiosk');
  const kiosk=queue(storage(home));
  const server=create(kiosk,pin);
  server.on('error',e=>{
    console.error(e.code==='EADDRINUSE'?'이미 실행 중이거나 포트를 사용 중입니다. 기존 창을 확인하세요. '+url:'서버를 열지 못했습니다.');
    process.exit(1);
  });
  server.listen(port,host,()=>{
    console.log('\n  ADK  |  대륜고등학교 키오스크\n\n  '+url+'\n\n  '+(kiosk.publicState().setup?'최초 설정 번호  '+pin:'관리자 비밀번호가 설정되어 있습니다.')+'\n\n  이 창을 최소화하고 방문자가 볼 수 없게 해 주세요.\n  종료할 때는 Ctrl+C를 누르세요.\n');
    if(process.argv.includes('--open')){
      const explorer=path.join(process.env.SystemRoot,'explorer.exe');
      require('node:child_process').execFile(explorer,[url],{windowsHide:true},()=>{});
    }
  });
}
module.exports={create};
