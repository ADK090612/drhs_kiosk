'use strict';
const {randomBytes,createCipheriv,createDecipheriv,createHmac}=require('node:crypto');
const fs=require('node:fs'), path=require('node:path');
const {execFileSync,execFile}=require('node:child_process');
const powershell=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
const psArgs=script=>['-NoLogo','-NonInteractive','-NoProfile','-Command',"$ErrorActionPreference='Stop';"+script];

// Wrap a per-installation data key with Windows DPAPI. Secrets never travel on the command line.
function storage(dir){
  fs.mkdirSync(dir,{recursive:true});
  const keyFile=path.join(dir,'windows.key'), db=path.join(dir,'queue.bin');
  const exists=fs.existsSync(keyFile);
  if(!exists&&fs.existsSync(db))throw Error('Windows key missing');
  const input=exists?fs.readFileSync(keyFile,'utf8'):randomBytes(32).toString('base64');
  const script='Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd());'+
    '[Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::'+(exists?'Unprotect':'Protect')+
    '($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser))';
  const result=execFileSync(powershell,psArgs(script),{input,windowsHide:true,timeout:12000,encoding:'utf8'}).trim();
  if(!exists)fs.writeFileSync(keyFile,result,{flag:'wx'});
  const key=Buffer.from(exists?result:input,'base64');
  return {
    load(){
      if(!fs.existsSync(db))return null;
      const data=fs.readFileSync(db), cipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
      cipher.setAuthTag(data.subarray(12,28));
      return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString('utf8'));
    },
    save(obj){
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
      const body=Buffer.concat([cipher.update(JSON.stringify(obj),'utf8'),cipher.final()]);
      fs.writeFileSync(db+'.new',Buffer.concat([iv,cipher.getAuthTag(),body]));
      fs.renameSync(db+'.new',db);
    }
  };
}

// Use STARTTLS on Gmail. Base64 here keeps Korean text independent of the Windows console code page.
const mailScript=String.raw`
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
$m=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
$msg=[Net.Mail.MailMessage]::new($m.from,$m.to)
$msg.SubjectEncoding=$msg.BodyEncoding=[Text.Encoding]::UTF8
$msg.Subject=$m.subject
$msg.Body=$m.text
if ($m.qr) {
  $stream=[IO.MemoryStream]::new([Convert]::FromBase64String($m.qr))
  $file=[Net.Mail.Attachment]::new($stream,'ADK-ticket.png','image/png')
  [void]$msg.Attachments.Add($file)
}
$smtp=[Net.Mail.SmtpClient]::new('smtp.gmail.com',587)
$smtp.EnableSsl=$true
$smtp.UseDefaultCredentials=$false
$smtp.Credentials=[Net.NetworkCredential]::new($m.from,$m.password)
$smtp.Timeout=15000
try {$smtp.Send($msg)} finally {$smtp.Dispose();$msg.Dispose()}
`;
function gmail(req){
  return new Promise((resolve,reject)=>{
    const proc=execFile(powershell,psArgs(mailScript),{windowsHide:true,timeout:22000},err=>err?reject(new Error('mail')):resolve());
    proc.stdin.on('error',()=>reject(new Error('pipe')));
    proc.stdin.end(Buffer.from(JSON.stringify(req)).toString('base64'));
  });
}
async function deliver(channel,creds,to,booth,number,transport={fetch:global.fetch,gmail}){
  const subject='['+booth+'] '+number+'번 입장 안내';
  const text='['+booth+'] '+number+'번 차례입니다. 부스로 와 주세요.';
  if(channel==='email'){
    await transport.gmail({...creds,to,subject,text});
    return 'accepted';
  }
  const date=new Date().toISOString(),salt=randomBytes(16).toString('hex');
  const signature=createHmac('sha256',creds.secret).update(date+salt).digest('hex');
  const authorization='HMAC-SHA256 apiKey='+creds.key+', date='+date+', salt='+salt+', signature='+signature;
  const response=await transport.fetch('https://api.solapi.com/messages/v4/send-many/detail',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{Authorization:authorization,'Content-Type':'application/json'},
    body:JSON.stringify({messages:[{from:creds.from,to,text,autoTypeDetect:true}],showMessageList:true})
  });
  if(!response.ok)return response.status>=500?'uncertain':'rejected';
  const data=await response.json();
  if(data.failedMessageList?.length||data.groupInfo?.count?.registeredFailed||data.groupInfo?.count?.sentFailed)return 'rejected';
  return data.groupInfo?.count?.registeredSuccess===1?'accepted':'uncertain';
}
async function recovery(creds,to,code){
  return gmail({...creds,to,subject:'[ADK 키오스크] 관리자 임시 비밀번호',
    text:'임시 비밀번호는 '+code+' 입니다.\n\n10분 안에 키오스크의 비밀번호 찾기 화면에서 새 비밀번호를 설정하세요. 한 번만 사용할 수 있습니다.\n요청하지 않았다면 이 메일을 무시하세요. 기존 비밀번호는 그대로 유지됩니다.'});
}
async function ticketMail(creds,to,title,number,qr){
  const label=String(number).padStart(3,'0');
  return gmail({...creds,to,qr,subject:'['+title+'] '+label+'번 QR 입장권',
    text:'대기 신청이 완료되었습니다.\n\n'+title+' · 대기 번호 '+label+'번\n\n첨부한 ADK-ticket.png 파일이 1회용 QR 입장권입니다.\n호출 후 키오스크에서 ‘인증하기’를 누르고 QR을 보여 주세요. 다른 사람에게 입장권을 공유하지 마세요.'});
}
module.exports={storage,deliver,mailScript,recovery,ticketMail};
