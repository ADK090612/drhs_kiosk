(()=>{
  const lead='ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ',vowel='ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ',tail=' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
  const pair={'ㅗㅏ':'ㅘ','ㅗㅐ':'ㅙ','ㅗㅣ':'ㅚ','ㅜㅓ':'ㅝ','ㅜㅔ':'ㅞ','ㅜㅣ':'ㅟ','ㅡㅣ':'ㅢ','ㄱㅅ':'ㄳ','ㄴㅈ':'ㄵ','ㄴㅎ':'ㄶ','ㄹㄱ':'ㄺ','ㄹㅁ':'ㄻ','ㄹㅂ':'ㄼ','ㄹㅅ':'ㄽ','ㄹㅌ':'ㄾ','ㄹㅍ':'ㄿ','ㄹㅎ':'ㅀ','ㅂㅅ':'ㅄ'};
  const split=Object.fromEntries(Object.entries(pair).map(([a,b])=>[b,a]));
  function compose(keys){
    let prefix='',l='',v='',t='';
    function flush(){
      prefix+=l&&v?String.fromCharCode(44032+(lead.indexOf(l)*21+vowel.indexOf(v))*28+tail.indexOf(t||' ')):l+v;
      l=v=t='';
    }
    for(const ch of keys){
      if(lead.includes(ch)){
        if(l&&v&&!t&&tail.includes(ch))t=ch;
        else if(t&&pair[t+ch])t=pair[t+ch];
        else{flush();l=ch}
      }else if(vowel.includes(ch)){
        if(t){
          const end=split[t]||t;t=end.length===2?end[0]:'';flush();l=end.at(-1);v=ch;
        }else if(!v)v=ch;
        else if(pair[v+ch])v=pair[v+ch];
        else{flush();v=ch}
      }else{flush();prefix+=ch}
    }
    flush();return prefix;
  }
  const dlg=$('keyboard');
  let field,keys,mode,shift;
  const layout={
    한글:['ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔ','ㅁㄴㅇㄹㅎㅗㅓㅏㅣ','ㅋㅌㅊㅍㅠㅜㅡ'],
    영어:['qwertyuiop','asdfghjkl','zxcvbnm'],
    기호:['1234567890','!@#$%^&*()','-_=+[]{};:',"',./?~|<>\\"],
    숫자:['123','456','789']
  };
  function update(){
    const str=compose(keys);
    $('buffer').textContent=field.type==='password'?'•'.repeat(str.length):str||field.placeholder||'입력하세요';
    $('buffer').scrollLeft=$('buffer').scrollWidth;
  }
  function press(k){
    if(k==='입력 완료'){
      field.value=compose(keys);field.dispatchEvent(new Event('input',{bubbles:true}));dlg.close();return
    }
    if(layout[k]){mode=k;shift=false;draw();return}
    if(k==='⇧'){shift=!shift;draw();return}
    if(k==='지우기')keys.pop();
    else if(k==='전체 삭제')keys=[];
    else{
      const add=k==='공백'?' ':k;
      if(compose([...keys,...add]).length<=(field.maxLength>0?field.maxLength:160))keys.push(...add);
      if(shift){shift=false;draw()}
    }
    update();
  }
  function row(items){
    const div=document.createElement('div');
    for(const k of items){
      const b=document.createElement('button');b.type='button';b.textContent=k;
      if(k==='입력 완료')b.className='primary';
      if(k.length>1||k==='⇧')b.classList.add('function');
      b.onclick=()=>press(k);div.append(b);
    }
    $('keyRows').append(div);
  }
  function draw(){
    $('keyRows').replaceChildren();
    if(mode==='숫자'){
      for(const s of layout.숫자)row([...s]);
      row(['전체 삭제','0','지우기']);row(['입력 완료']);return;
    }
    if(mode!=='기호')row([...'1234567890']);
    for(const line of layout[mode]){
      let s=shift?(mode==='한글'?line.replace('ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔ','ㅃㅉㄸㄲㅆㅛㅕㅑㅒㅖ'):line.toUpperCase()):line;
      row([...s]);
    }
    if(field.type==='email')row(['@','.','_','-','@gmail.com','@naver.com']);
    row([...(mode==='기호'?['한글','영어']:['⇧',mode==='영어'?'한글':'영어','기호']),'공백','지우기','입력 완료']);
  }
  function open(el){
    field=el;keys=[...field.value];shift=false;
    mode=el.type==='tel'||el.inputMode==='numeric'||el.type==='number'?'숫자':['name','group','booth','greeting'].includes(el.id)?'한글':'영어';
    txt('keyLabel',el.closest('label')?.innerText.split('\n')[0]||el.placeholder||'화면 키보드');
    dlg.showModal();draw();update();
  }
  for(const input of document.querySelectorAll('dialog input:not([type=checkbox]):not([type=file])')){
    const box=document.createElement('div');box.className='field';
    const btn=document.createElement('button');btn.type='button';btn.className='keyOpen';
    btn.setAttribute('aria-label','화면 키보드 열기');btn.innerHTML='<svg><use href="#keys"/></svg>';
    input.before(box);box.append(input,btn);
    btn.onclick=ev=>{ev.preventDefault();open(input)};
    input.addEventListener('pointerdown',ev=>{
      if(ev.pointerType==='touch'&&/Windows/.test(navigator.userAgent)){ev.preventDefault();open(input)}
    });
  }
  dlg.addEventListener('close',()=>{keys=[];field=null;txt('buffer','')});
  dlg.addEventListener('keydown',e=>{
    if(e.key==='Escape'||e.key==='Tab'||e.ctrlKey||e.altKey)return;
    if(e.key==='Enter'||e.key==='Backspace'||e.key.length===1){
      e.preventDefault();press(e.key==='Enter'?'입력 완료':e.key==='Backspace'?'지우기':e.key);
    }
  });
})();
