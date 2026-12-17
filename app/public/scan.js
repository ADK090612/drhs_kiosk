(()=>{
  const dlg=$('scanner'),video=$('camera'),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
  let stream,scanTimer,exitTimer,session=0,processing=false,scanText='',last=0;
  function stop(){
    session++;
    clearTimeout(scanTimer);clearTimeout(exitTimer);
    stream?.getTracks().forEach(t=>t.stop());stream=null;
    video.srcObject=null;canvas.width=canvas.height=0;
    dlg.classList.remove('liveCamera');
  }
  function timeout(){
    clearTimeout(exitTimer);exitTimer=setTimeout(()=>dlg.close(),75000);
  }
  async function check(value){
    if(processing||!dlg.open||$('scanPanel').hidden)return;
    processing=true;
    const current=session;
    try{
      if(!/^ADK1-[a-f0-9]{40}$/i.test(value))throw Error('이 키오스크에서 발급한 입장권을 보여 주세요.');
      const result=await api('admit',{code:'ADK1-'+value.slice(5).toLowerCase()});
      if(current!==session||!dlg.open)return;
      stop();$('scanPanel').hidden=true;$('scanned').hidden=false;txt('entered',pad(result.num)+'번');
      exitTimer=setTimeout(()=>dlg.close(),5000);poll();
    }catch(e){
      if(current===session){
        txt('scanHint',e.message);$('scanHint').classList.add('error');
        await new Promise(r=>setTimeout(r,1500));
      }
    }finally{if(current===session)processing=false}
  }
  function decode(image,w,h){
    const scale=Math.min(1,1080/Math.max(w,h));
    const width=canvas.width=Math.max(1,Math.round(w*scale)),height=canvas.height=Math.max(1,Math.round(h*scale));
    ctx.drawImage(image,0,0,width,height);
    const pixels=ctx.getImageData(0,0,width,height);
    return jsQR(pixels.data,width,height,{inversionAttempts:'dontInvert'})?.data;
  }
  async function scan(current){
    if(session!==current||!dlg.open||!stream)return;
    if(video.readyState>=2&&!processing){
      try{
        const code=decode(video,video.videoWidth,video.videoHeight);
        if(code)await check(code);
      }catch{txt('scanHint','영상을 읽기 어렵습니다. QR 이미지 파일로 인증해 주세요.')}
    }
    if(session===current)scanTimer=setTimeout(()=>scan(current),180);
  }
  async function camera(){
    stop();timeout();processing=false;
    const current=session;
    txt('retryCamera','연결 중');$('retryCamera').disabled=true;
    $('scanHint').classList.remove('error');txt('scanHint','카메라 사용을 허용하거나 QR 이미지를 선택하세요.');
    try{
      const device=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
      if(current!==session||!dlg.open){device.getTracks().forEach(t=>t.stop());return}
      stream=device;video.srcObject=stream;await video.play();
      if(session!==current)return;
      dlg.classList.add('liveCamera');txt('scanHint','발급받은 QR이 안쪽에 보이도록 카메라에 보여 주세요.');
      txt('retryCamera','카메라 끄기');scan(current);
    }catch{
      if(current===session){
        stop();timeout();
        txt('scanHint','카메라를 열 수 없습니다. 권한을 확인하거나 이미지 또는 USB 스캐너로 인증하세요.');
        txt('retryCamera','카메라 재시도');
      }
    }finally{$('retryCamera').disabled=false}
  }
  $('verify').onclick=()=>{
    $('scanned').hidden=true;$('scanPanel').hidden=false;
    scanText='';dlg.showModal();camera();
  };
  $('retryCamera').onclick=()=>{
    if(!stream)return camera();
    stop();processing=false;timeout();txt('retryCamera','카메라 켜기');txt('scanHint','QR 이미지를 선택하거나 USB 스캐너로 읽어 주세요.');
  };
  $('upload').onclick=()=>$('qrFile').click();
  $('qrFile').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file)return;
    const id=session;
    try{
      if(file.size>15000000)throw Error();
      const bitmap=await createImageBitmap(file);
      if(!dlg.open||session!==id){bitmap.close();return}
      const code=decode(bitmap,bitmap.width,bitmap.height);bitmap.close();
      if(!code)throw Error();await check(code);
    }catch{txt('scanHint','이미지에서 QR을 찾지 못했습니다. 입장권 원본을 선택해 주세요.')}
  };
  dlg.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&(scanText||Date.now()-last<450)){e.preventDefault();if(scanText)check(scanText);scanText='';return}
    if(e.key.length!==1||e.ctrlKey||e.altKey)return;
    if(Date.now()-last>350)scanText='';
    last=Date.now();scanText=(scanText+e.key).slice(-45);
    if(/^ADK1-[a-f0-9]{40}$/i.test(scanText)){check(scanText);scanText=''}
  });
  dlg.onclose=()=>{stop();scanText='';txt('entered','')};
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&dlg.open)dlg.close()});
  window.addEventListener('pagehide',stop);
})();
