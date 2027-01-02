const $=i=>document.getElementById(i);
const MAJ=['내림다','내림사','내림라','내림가','내림마','내림나','바','다','사','라','가','마','나','올림바','올림다'],MAJL='C♭ G♭ D♭ A♭ E♭ B♭ F C G D A E B F♯ C♯'.split(' ');
const MIN=['내림가','내림마','내림나','바','다','사','라','가','마','나','올림바','올림다','올림사','올림라','올림가'],MINL='A♭m E♭m B♭m Fm Cm Gm Dm Am Em Bm F♯m C♯m G♯m D♯m A♯m'.split(' ');
const GAP=['같은 음','단2도','장2도','단3도','장3도','완전4도','증4도','완전5도','단6도','장6도','단7도','장7도'];
const DO={C:'도',D:'레',E:'미',F:'파',G:'솔',A:'라',B:'시'};
const INST=[['피아노·노래 (C)',0],['B♭ 클라리넷',2],['A 클라리넷',3],['트럼펫 (B♭)',2],['소프라노 색소폰 (B♭)',2],['알토 색소폰 (E♭)',9],['테너 색소폰 (B♭)',14],['호른 (F)',7]];
let tk,src,full,base,semis=2,target=null,view='t',pages=[],out,file='환희의 송가',job=0;

const keyName=(f,mode)=>mode==='minor'?`${MIN[f+7]}단조 (${MINL[f+7]})`:mode?`${MAJ[f+7]}장조 (${MAJL[f+7]})`:`${MAJ[f+7]}장조 (${MAJL[f+7]}) 또는 ${MIN[f+7]}단조`;
const say=t=>$('msg').textContent=t;
const near=s=>{const f=mod(base.fifths+7*s+5,12)-5;return f}; // 조표가 적은 쪽
const noteName=n=>DO[n.step]+({'-2':'♭♭','-1':'♭',1:'♯',2:'♯♯'}[n.alter]||'')+n.oct;

function example(){ // 베토벤, 환희의 송가
  const A='E E F G|G F E D|C C D E|E. De Dh',B='E E F G|G F E D|C C D E|D. Ce Ch',C='D D E C|D Ee Fe E C|D Ee Fe E D|C D G3h';
  const ms=[A,B,C,B].join('|').split('|');
  const ch=['C','G','C','G','C','G','C','C','G','G','G','D','C','G','C','C'];
  return`<score-partwise version="4.0"><movement-title>환희의 송가</movement-title><identification><creator type="composer">L. v. Beethoven</creator></identification><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${ms.map((m,i)=>`<measure number="${i+1}">${i?'':'<attributes><divisions>2</divisions><key><fifths>0</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}<harmony><root><root-step>${ch[i]}</root-step></root><kind text="">major</kind></harmony>${m.split(' ').map((n,j,all)=>{const[,s,o,l]=n.match(/^([A-G])(\d?)([.eh]?)$/),e=l==='e',pair=e&&all[j+1]?.endsWith('e')?'begin':e&&all[j-1]?.endsWith('e')?'end':'';return`<note><pitch><step>${s}</step><octave>${o||4}</octave></pitch><duration>${{'':2,'.':3,e:1,h:4}[l]}</duration><type>${e?'eighth':l==='h'?'half':'quarter'}</type>${l==='.'?'<dot/>':''}${pair?`<beam number="1">${pair}</beam>`:''}</note>`}).join('')}${i===15?'<barline location="right"><bar-style>light-heavy</bar-style></barline>':''}</measure>`).join('')}</part></score-partwise>`;
}

function parse(text){
  const d=new DOMParser().parseFromString(text,'application/xml');
  if(d.querySelector('parsererror'))throw Error('파일 내용이 손상되어 읽을 수 없습니다.');
  const r=d.documentElement.tagName;
  if(r==='score-timewise')throw Error('이 파일은 드물게 쓰는 형식(timewise)입니다. MuseScore에서 열어 MusicXML로 다시 내보내 주세요.');
  if(r!=='score-partwise')throw Error('악보 파일이 아닙니다. MusicXML 파일인지 확인해 주세요.');
  if(!d.querySelector('pitch'))throw Error('이 악보에는 조옮김할 음표가 없습니다.');
  return d;
}
const decode=b=>new TextDecoder(b[0]===0xFE&&b[1]===0xFF?'utf-16be':b[0]===0xFF&&b[1]===0xFE?'utf-16le':'utf-8').decode(b);

async function unzip(b){ // 압축 악보(.mxl)에서 필요한 파일만 꺼낸다
  const v=new DataView(b.buffer,b.byteOffset,b.length);let e=b.length-22;
  while(e>=0&&v.getUint32(e,true)!==0x06054b50)e--;
  if(e<0)throw Error('압축 악보를 열 수 없습니다.');
  const list={};let p=v.getUint32(e+16,true);
  for(let i=v.getUint16(e+10,true);i--;){
    const n=v.getUint16(p+28,true),name=new TextDecoder().decode(b.subarray(p+46,p+46+n));
    list[name]={how:v.getUint16(p+10,true),size:v.getUint32(p+20,true),at:v.getUint32(p+42,true)};
    p+=46+n+v.getUint16(p+30,true)+v.getUint16(p+32,true);
  }
  const get=async n=>{const f=list[n],s=f.at+30+v.getUint16(f.at+26,true)+v.getUint16(f.at+28,true),raw=b.subarray(s,s+f.size);
    return f.how?new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()):raw};
  let root;
  if(list['META-INF/container.xml'])root=new DOMParser().parseFromString(decode(await get('META-INF/container.xml')),'application/xml').querySelector('rootfile')?.getAttribute('full-path');
  if(!list[root])root=Object.keys(list).find(n=>/\.(musicxml|xml)$/i.test(n)&&!n.startsWith('META-INF'));
  if(!root)throw Error('압축 파일 안에 악보가 없습니다.');
  return get(root);
}

const PIC=/\.(pdf|jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i,HOME='https://tempo-maroon-47.github.io/pc-metronome/transpose/';
let busy=false;
async function open(list){
  if(busy)return;
  say('');if(location.hash)history.replaceState(history.state,'',location.pathname);const fs=[...list],f=fs[0];
  if(/\.json$/i.test(f.name))return importShelf(f);
  try{
    if(fs.some(x=>PIC.test(x.name)||x.type.startsWith('image/')))return await add(fs.filter(x=>PIC.test(x.name)||x.type.startsWith('image/')));
    if(/\.(mscz|mscx|sib|musx|mus)$/i.test(f.name))throw Error('이 파일은 악보 프로그램 전용입니다. 그 프로그램에서 PDF나 MusicXML로 내보낸 뒤 올려 주세요.');
    if(/\.midi?$/i.test(f.name))throw Error('MIDI 파일은 읽지 못합니다. MuseScore에서 열어 MusicXML로 내보내 주세요.');
    let b=new Uint8Array(await f.arrayBuffer());
    if(b[0]===0x50&&b[1]===0x4B)b=await unzip(b);
    const d=parse(decode(b));
    file=f.name.replace(/\.[^.]+$/,'');setPhotos([]);newScore();use(d);$('tray').close();
  }catch(e){if($('tray').open)$('te').textContent=e.message;else say(e.message)}
}
// 올릴 사진을 모아 두는 곳. 찍은 것과 고른 것을 섞어 순서를 맞춘 뒤 한꺼번에 읽는다.
let tray=[];const TOUCH=matchMedia('(any-pointer:coarse)').matches;
async function thumb(f){
  if(/\.pdf$/i.test(f.name)||f.type==='application/pdf'){const e=document.createElement('span');e.className='doc';e.textContent='PDF '+f.name.replace(/\.pdf$/i,'').slice(0,24);return e}
  try{const b=await createImageBitmap(f,{imageOrientation:'from-image'}),k=Math.min(1,300/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=Math.round(b.width*k)||1;c.height=Math.round(b.height*k)||1;c.getContext('2d').drawImage(b,0,0,c.width,c.height);b.close();return c}
  catch{const e=document.createElement('span');e.className='doc bad';e.textContent='열 수 없는 사진';return e}
}
const reader=f=>window.claude?.use||import('./omr/reader.js?v=3').then(f).catch(()=>{});
async function add(fs){
  const l=[...fs].sort((a,b)=>a.name.localeCompare(b.name,'ko',{numeric:true})),room=20-tray.length;
  $('te').textContent=l.length>room?'한 번에 20장까지 올릴 수 있습니다.':'';
  if(!$('tray').open)$('tray').showModal();
  for(const f of l.slice(0,room)){
    const el=await thumb(f);if(el.classList.contains('bad')){$('te').textContent=`"${f.name}"은 열 수 없는 형식입니다. JPG나 PNG로 바꿔서 올려 주세요.`;continue}
    tray.push({f,el});drawTray();
  }
  $('tl').scrollTop=1e6;if(tray.length)reader(R=>{if(!busy)R.warm()});
}
function drawTray(){
  const n=tray.length,go=(i,d)=>{const[x]=tray.splice(i,1);if(d)tray.splice(i+d,0,x);drawTray()};
  $('tl').replaceChildren(...tray.map((x,i)=>{
    const li=document.createElement('li'),b=document.createElement('b'),d=document.createElement('div');b.textContent=i+1;
    for(const[s,name,fn,off]of[['◀','앞으로',()=>go(i,-1),!i],['✕','빼기',()=>go(i,0),false],['▶','뒤로',()=>go(i,1),i===n-1]]){const k=document.createElement('button');k.textContent=s;k.setAttribute('aria-label',`${i+1}번째 악보 ${name}`);k.disabled=off;k.onclick=fn;d.append(k)}
    li.append(x.el,b,d);return li}));
  $('ts').textContent=n?`${n}장을 골랐습니다. 순서가 맞는지 보고, 더 있으면 이어서 넣으세요.`:TOUCH?'여러 장이면 한 장씩 이어서 찍거나, 찍어 둔 사진과 PDF를 한꺼번에 고르세요.':'사진과 PDF는 여러 개를 한꺼번에 고를 수 있습니다.';
  $('cl').textContent=n?'이어서 찍기':'사진 찍기';$('fl').textContent=n?'더 고르기':'사진·파일 고르기';
  $('tgo').hidden=$('tbl').hidden=!n;$('tgo').textContent=n>1?`${n}장 한꺼번에 읽기`:'읽기 시작';
}
async function read(fs){ // 사진과 PDF에서 음표를 읽는다
  if(window.claude?.use)throw Error('이 미리보기 화면에서는 사진과 PDF를 읽을 수 없습니다. 이 주소에서 열어 주세요.\n'+HOME);
  busy=true;const t0=Date.now(),slow=TOUCH;let lock=null;navigator.wakeLock?.request('screen').then(l=>busy?lock=l:l.release()).catch(()=>{}); // 읽는 동안 휴대폰 화면이 꺼지지 않게
  let what='준비하는 중',pct=0;
  const show=()=>{const n=Math.floor(pct);$('bn').textContent=n+'%';$('bar2').style.width=pct+'%';$('meter').setAttribute('aria-valuenow',n);$('bt').textContent=what;$('bs').textContent=`${Math.floor((Date.now()-t0)/1000)}초 지남. ${what.startsWith('처음')?'와이파이에서 하는 것이 좋습니다(약 150MB). 다음부터는 바로 읽습니다.':slow?'한 쪽에 1분 안팎 걸립니다. 이 화면을 켜 둔 채 기다려 주세요.':'한 쪽에 30초 안팎 걸립니다.'}`};
  $('busy').hidden=false;$('pages').hidden=true;sheet(-1);$('big').hidden=$('pg').hidden=true;$('drop').disabled=true;show();const tm=setInterval(show,1000);
  try{
    const R=await import('./omr/reader.js?v=3'),{xml,pages:shots,lost,skipped}=await R.readScore(fs,(s,p=pct)=>{what=s;pct=Math.max(pct,Math.min(100,p));show()});
    const d=parse(xml),n=fs[0].name.replace(/\.[^.]+$/,'');
    file=/^(img|dsc|pxl|kakaotalk|screenshot|스크린샷|캡처|scan|image|photo|\d)/i.test(n)?'악보':n;
    let w=kid(d.documentElement,'work');if(!w){w=d.createElement('work');d.documentElement.prepend(w)}
    setKid(w,'work-title',file==='악보'?null:file,['opus']);
    const ps=d.querySelectorAll('part-list>score-part');if(ps.length===1){setKid(ps[0],'part-name','',[]);setKid(ps[0],'part-abbreviation',null)}
    tray=[];drawTray();joinTies(d);setPhotos(shots);odd=oddMeasures(d);newScore();use(d);
    // 다 읽으면 안내 없이 악보만 보여 준다. 빠진 것이 있을 때만 알린다
    say([lost>0?`음 ${lost}개가 빠졌습니다. 한 쪽씩 따로 올려 주세요.`:'',skipped?`악보를 찾지 못한 ${skipped}쪽은 건너뛰었습니다.`:''].filter(Boolean).join('\n'));
  }catch(e){console.error(e);say(e.message?.startsWith('!')?e.message.slice(1):'악보를 읽는 중에 문제가 생겼습니다. 새로고침한 뒤 다시 올려 주세요. 계속 안 되면 더 밝고 또렷한 사진으로 해 보세요.')}
  finally{clearInterval(tm);busy=false;lock?.release();$('busy').hidden=true;$('pages').hidden=false;$('drop').disabled=false;page()}
}
let photos=[],pics=[],odd=new Set();
// 마디 안 길이의 합이 박자표와 다르면 잘못 읽었을 가능성이 크다. 못갖춘마디가 흔한 첫 마디와 끝 마디,
// 도돌이표 앞뒤로 한 마디가 둘로 나뉜 곳은 뺀다.
function oddMeasures(d){
  const bad=new Set();
  for(const p of d.querySelectorAll('part')){
    let div=1,want=4;const ms=[...p.children].filter(m=>m.tagName==='measure'),all=[];
    ms.forEach((m,i)=>{
      let pos=0,len=0;
      for(const e of m.children){
        const n=+(e.querySelector(':scope>duration')?.textContent||0)/div;
        if(e.tagName==='attributes'){div=+(e.querySelector('divisions')?.textContent||div);const b=+e.querySelector('time>beats')?.textContent,k=+e.querySelector('time>beat-type')?.textContent;if(b&&k)want=b*4/k}
        else if(e.tagName==='backup')pos-=n;
        else if(e.tagName==='forward'||e.tagName==='note'&&!e.querySelector(':scope>chord,:scope>grace'))pos+=n;
        len=Math.max(len,pos);
      }
      all.push({len,want,n:m.getAttribute('number'),rep:!!m.querySelector('barline>repeat')});
    });
    const off=x=>x&&Math.abs(x.len-x.want)>.01,pair=(a,b)=>off(a)&&off(b)&&Math.abs(a.len+b.len-a.want)<.01;
    all.forEach((x,i)=>{if(i&&i<all.length-1&&off(x)&&!(x.rep&&x.len<x.want)&&!pair(all[i-1],x)&&!pair(x,all[i+1]))bad.add(x.n)});
  }
  return bad;
}
// 임시표가 붙은 음이 붙임줄로 다음 마디까지 이어지면 뒤 음에도 임시표가 살아 있다.
// 인식기는 이를 다른 두 음의 이음줄로 읽으므로, 뒤 음에 찍힌 임시표가 없을 때만 붙임줄로 되돌린다.
function joinTies(d){
  let n=0;const q=(e,s)=>e?.querySelector(s),v=(e,s)=>q(e,s)?.textContent||'';
  for(const p of d.querySelectorAll('part')){
    const ms=[...p.children].filter(m=>m.tagName==='measure').map(m=>q(m,'backup')?[]:[...m.children].filter(e=>e.tagName==='note'));
    for(let i=1;i<ms.length;i++){
      const a=ms[i-1].at(-1),b=ms[i][0],x=q(a,'slur[type=start]'),y=q(b,'slur[type=stop]');
      if(!x||!y||q(a,'chord')||q(ms[i][1],'chord')||q(b,'accidental')||!v(a,'step')||v(a,'step')!==v(b,'step')||v(a,'octave')!==v(b,'octave')||+v(a,'alter')===+v(b,'alter'))continue;
      const al=q(b,'alter');if(+v(a,'alter')){if(al)al.textContent=v(a,'alter');else{const w=d.createElement('alter');w.textContent=v(a,'alter');q(b,'step').after(w)}}else al?.remove();
      for(const[e,s,k]of[[a,x,'start'],[b,y,'stop']]){const u=d.createElement('tied'),w=d.createElement('tie');u.setAttribute('type',k);w.setAttribute('type',k);s.replaceWith(u);q(e,'duration').after(w)}
      n++;
    }
  }
  return n;
}
function marked(d){ // 의심스러운 마디를 원본 보기에서만 빨갛게 칠한다
  if(!odd.size)return d;
  const c=d.cloneNode(true);
  for(const m of c.querySelectorAll('part>measure'))if(odd.has(m.getAttribute('number')))for(const n of m.querySelectorAll('note'))n.setAttribute('color','#d0021b');
  return c;
}
function setPhotos(b){odd=new Set();pics=b;photos.forEach(URL.revokeObjectURL);photos=b.map(x=>URL.createObjectURL(x));$('vp').hidden=!b.length;if(view==='p')show('t')}
function use(d){
  full=d;at=0;
  const ps=[...d.querySelectorAll('part-list>score-part')];
  $('partbox').hidden=ps.length<2;
  $('part').replaceChildren(new Option('전체 악보',''),...ps.map((p,i)=>new Option(val(p,'part-name')||`파트 ${i+1}`,p.id||p.getAttribute('id'))));
  pick('');
}
function pick(id){
  src=full;
  if(id){src=full.cloneNode(true);
    for(const p of [...src.documentElement.children])if(p.tagName==='part'&&p.getAttribute('id')!==id)p.remove();
    for(const p of [...kid(src.documentElement,'part-list').children])if(p.getAttribute('id')!==id||p.tagName!=='score-part')p.remove();
    if(!src.querySelector('pitch')){src=full;$('part').value='';say('그 파트에는 조옮김할 음표가 없습니다.')}
  }
  base=info(src);target=null;refresh();
}

function sign(id,x,f){ // 높은음자리표 오선에 조표를 그린다. 숫자는 맨 윗줄에서 반 칸씩 내려온 수
  $(id).replaceChildren(...(f>0?[0,3,-1,2,5,1,4]:[4,1,5,2,6,3,7]).slice(0,Math.abs(f)).map((s,n)=>{const u=document.createElementNS('http://www.w3.org/2000/svg','use');u.setAttribute('href',f>0?'#gs':'#gf');u.setAttribute('x',x+n*245);u.setAttribute('y',1100+s*125);return u}));
}
function refresh(){
  semis=Math.max(-24,Math.min(24,semis));
  if(target===null||mod(target-base.fifths-7*semis,12))target=near(semis);
  const minor=base.mode==='minor';
  $('key').replaceChildren(...Array.from({length:13},(_,i)=>i-6).map(f=>new Option(`${(minor?MIN:MAJ)[f+7]}${minor?'단조':'장조'} (${(minor?MINL:MAJL)[f+7]})${f?` ${f>0?'♯':'♭'}${Math.abs(f)}개`:''}`,f)));
  $('key').value=target;
  out=transposeScore(src,semis,target-base.fifths);
  const i=info(out),n=Math.abs(semis),o=Math.floor(n/12),r=n%12;
  $('name').textContent=file;if(document.activeElement!==$('title'))$('title').value=file;
  sign('so',900,base.fifths);sign('sn',4650,i.fifths);
  $('r1').textContent=`원본 ${keyName(base.fifths,base.mode)}`;const[k,alt]=keyName(i.fifths,base.mode).split(' 또는 ');$('r2').textContent=k;
  $('r3').textContent=(alt?`또는 ${alt}, `:'')+(n?`${[o?`${o}옥타브`:'',r?GAP[r]:''].filter(Boolean).join('와 ')} ${semis>0?'위로':'아래로'}`:'원래 음 그대로');
  const cl=/클라리넷/.test(INST[$('to').value][0])&&i.lo.midi<52&&src.querySelectorAll('part').length===1&&!src.querySelector('staves');
  $('r4').classList.toggle('warn',cl);$('r4').textContent=`음역 ${noteName(i.lo)}부터 ${noteName(i.hi)}까지${cl?'. 클라리넷 최저음 미3보다 낮은 음이 있으니 한 옥타브 올려 보세요.':''}`;
  draw();
}

// 한 줄에 넣을 마디를 묶는다. 못갖춘마디는 세지 않고, 도돌이표로 나뉜 반쪽 둘과 여러 마디 쉼은 한 마디로 센다
function groups(d){
  const ms=[...d.querySelector('part').children].filter(m=>m.tagName==='measure'),v=[];let div=1,want=4,skip=0;
  ms.forEach((m,i)=>{
    let pos=0,len=0;
    for(const e of m.children){
      const n=+(e.querySelector(':scope>duration')?.textContent||0)/div;
      if(e.tagName==='attributes'){div=+(e.querySelector('divisions')?.textContent||div);const b=+e.querySelector('time>beats')?.textContent,k=+e.querySelector('time>beat-type')?.textContent;if(b&&k)want=b*4/k}
      else if(e.tagName==='backup')pos-=n;
      else if(e.tagName==='forward'||e.tagName==='note'&&!e.querySelector(':scope>chord,:scope>grace'))pos+=n;
      len=Math.max(len,pos);
    }
    if(skip>0){skip--;return}
    skip=(+m.querySelector('multiple-rest')?.textContent||1)-1;
    const s=skip<=0&&len<want-.01,p=v.at(-1);
    const rep=k=>!!m.querySelector(`barline>repeat[direction=${k}]`);
    v.push({i,len,want,end:rep('backward'),one:!(s&&(!v.length||(p.end||rep('forward'))&&p.one&&p.len<p.want-.01&&p.i===i-1&&Math.abs(p.len+len-want)<.01))});
  });
  return v;
}
function breaks(v,n){const o=[];let k=0;v.forEach((x,j)=>{if(x.one&&++k>n){o.push(j);k=1}});return o}
function lined(d,at){ // 정한 마디 앞에서 줄을 바꾸도록 적은 악보
  const c=d.cloneNode(true),s=new Set(at);
  for(const p of c.querySelectorAll('part'))[...p.children].filter(m=>m.tagName==='measure').forEach((m,i)=>{
    for(const x of m.querySelectorAll(':scope>print')){x.removeAttribute('new-system');x.removeAttribute('new-page')}
    if(s.has(i)){let x=m.querySelector(':scope>print');if(!x){x=c.createElement('print');m.prepend(x)}x.setAttribute('new-system','yes')}
  });
  return c;
}
const SMALL=5.5;
// 마디마다 필요한 폭을 재서, 겹치지 않는 음표 크기를 정한다. 너무 작아지면 마디 수를 줄인다
function plan(d,opt,load){
  const n=+$('bars').value;if(!n)return null;
  const v=groups(d),no=k=>breaks(v,k).map(j=>v[j].i);
  tk.setOptions({...opt,breaks:'none',noJustification:true});load(d);
  const box=document.createElement('div');box.innerHTML=tk.renderToSVG(1);
  const ms=[...box.querySelectorAll('g.measure')],x=g=>Math.max(...[...g.querySelectorAll('g.barLine path')].map(p=>+(p.getAttribute('d').match(/M\s*(-?[\d.]+)/)||[])[1]||0),0);
  const e=ms.map(x),left=Math.min(...[...ms[0]?.querySelectorAll('g.staff>path')||[]].map(p=>+(p.getAttribute('d').match(/M\s*(-?[\d.]+)/)||[])[1]||0));
  tk.setOptions({noJustification:false});
  if(e.length!==v.length||!isFinite(left)||e.some((a,i)=>!a||i&&a<=e[i-1]))return{n,at:no(n),unit:Math.min(opt.unit,n>4?7:opt.unit)};
  const U=opt.unit*10,keys=Math.max(0,...[...d.querySelectorAll('key>fifths')].map(f=>Math.abs(+f.textContent))),head=U*(8+2*keys),room=(opt.pageWidth-opt.pageMarginLeft-opt.pageMarginRight)*10;
  const unit=k=>{const b=[0,...breaks(v,k),v.length];let w=0;for(let i=0;i<b.length-1;i++)w=Math.max(w,e[b[i+1]-1]-(b[i]?e[b[i]-1]-head:left));return Math.min(opt.unit,opt.unit*room/w/.93)};
  let k=n;while(k>1&&unit(k)<SMALL)k--;
  return{n:k,at:no(k),unit:Math.max(4,unit(k))};
}

let at=0,wides=[];
function page(d=0){ // 한 번에 한 쪽씩 보여 준다. 인쇄할 때는 모든 쪽이 나온다
  const im=[...$('pages').querySelectorAll('img:not(.pap)')],n=im.length,w=im[0]?.className.includes('scr');at=Math.max(0,Math.min(n-1,at+d));
  im.forEach((x,i)=>x.classList.toggle('cur',i===at));$('pn').textContent=`${at+1}/${n}${w?'':'쪽'}`;
  $('pp').disabled=!at;$('pq').disabled=at>=n-1;$('pg').hidden=busy||n<2;$('big').hidden=busy||!n;if(d)$('pages').scrollTo(0,0);
}
function sheet(i){ // 악보함, 파일, 도움말을 아래에서 올라오는 창으로 연다
  [...document.querySelectorAll('#low section')].forEach((x,j)=>x.classList.toggle('open',i===j));
  [...$('tabs').children].forEach((x,j)=>x.setAttribute('aria-expanded',i===j));document.body.classList.toggle('sheet',i>=0);
}
function big(on){document.body.classList.toggle('big',on);fit()}
// PC처럼 넓은 화면에서는 A4 한 장을 통째로 줄여 보여 주면 음표가 너무 작다. 줄 나눔은 종이와 똑같이 두고
// 화면 높이에 들어갈 만큼만 끊어서 폭 가득 보여 준다. 인쇄와 PDF는 A4 그대로다(.pap).
const WIDE=matchMedia('(min-width:601px)');let shape=0,fitT;
function room(){
  if(!WIDE.matches)return 0;
  const r=$('pages').getBoundingClientRect(),d=view==='t'?out:src;if(!r.width||!r.height||!d)return 0;
  const st=[...d.querySelectorAll('part')].reduce((a,p)=>a+Math.max(1,...[...p.querySelectorAll('staves')].map(x=>+x.textContent||1)),0);
  return Math.min(2970,Math.max(Math.round(2100*r.height/r.width),500,240+st*270));
}
function fit(){clearTimeout(fitT);fitT=setTimeout(()=>{if(!busy&&view!=='p'&&Math.abs(room()-shape)>20)draw()},150)}
addEventListener('resize',fit);
function draw(){
  if(!src||!tk&&view!=='p')return;
  const my=++job;
  if(view==='p'){$('print').disabled=$('pdf').disabled=$('xml').disabled=true;$('pages').replaceChildren(...photos.map((u,i)=>{const im=new Image();im.src=u;im.alt=`올린 악보 ${i+1}쪽`;return im}));page();return}
 $('print').disabled=$('pdf').disabled=$('xml').disabled=true;
  setTimeout(()=>{
    if(my!==job)return;
    try{
      const opt={pageWidth:2100,pageHeight:2970,pageMarginLeft:110,pageMarginRight:110,pageMarginTop:110,pageMarginBottom:110,unit:+$('size').value,scale:100,breaks:'auto',footer:'none',header:'auto',svgViewBox:true};
      // Verovio는 첫 마디부터 여러 마디 쉼이면 음자리표를 한 번 더 그린다. 묶음을 나눠 주면 그러지 않는다.
      const load=d=>tk.loadData(new XMLSerializer().serializeToString(d).replace(/(<\/clef>)(\s*<measure-style>)/,'$1</attributes><attributes>$2')),doc=view==='t'?out:marked(src),L=plan(doc,opt,load);
      tk.setOptions(L?{...opt,breaks:'line',unit:L.unit}:opt);if(!load(L?lined(doc,L.at):doc))throw 0;
      cap(L);
      const flat=(s,h)=>URL.createObjectURL(new Blob([s.replace(/<svg /,`<svg width="2100" height="${h}" `).replace(/(<svg width="2100" height="\d+"[^>]*?) width="[^"]*" height="[^"]*"/,'$1')],{type:'image/svg+xml'}));
      const svg=Array.from({length:tk.getPageCount()},(_,i)=>tk.renderToSVG(i+1));
      if(!svg.length)throw 0;
      for(const p of[...pages,...wides])URL.revokeObjectURL(p.url);
      pages=svg.map(s=>({url:flat(s,2970)}));
      shape=room();wides=[];
      if(shape){tk.setOptions({pageHeight:shape,pageMarginTop:60,pageMarginBottom:40});tk.redoLayout();wides=Array.from({length:tk.getPageCount()},(_,i)=>({url:flat(tk.renderToSVG(i+1),shape)}))}
      $('pages').replaceChildren(...pages.map((p,i)=>{const im=new Image();im.src=p.url;im.width=2100;im.height=2970;im.style.height='auto';if(shape)im.className='pap';im.alt=`${file} ${view==='t'?'조옮김한 악보':'원본 악보'} ${i+1}쪽`;return im}),...wides.map((p,i)=>{const im=new Image();im.src=p.url;im.className='scr';im.alt=`${file} ${view==='t'?'조옮김한 악보':'원본 악보'} ${i+1}번째 화면`;return im}));page();
      const a4=document.querySelector('#print small');if(a4)a4.textContent=`A4 ${pages.length}장으로 나옵니다`;
      $('wait').hidden=true;$('print').disabled=$('pdf').disabled=$('xml').disabled=false;
    }catch{$('pages').replaceChildren();$('wait').hidden=false;$('wait').textContent='이 악보를 그리지 못했습니다. MuseScore에서 열어 MusicXML로 다시 내보낸 뒤 올려 보세요.'}
  },20);
}

// 네이버 앱처럼 앱 안에 든 브라우저는 인쇄와 파일 저장을 말없이 무시한다. 지금 악보를 주소에 담아 진짜 브라우저로 넘긴다.
// 주소의 # 뒤는 서버로 보내지지 않으므로 악보가 밖으로 나가지 않는다.
const UA=navigator.userAgent,DROID=/Android/i.test(UA),IOS=/iPhone|iPad|iPod/.test(UA)||/Mac/.test(navigator.platform)&&navigator.maxTouchPoints>1;
const INAPP=/; ?wv\)|NAVER\(|KAKAOTALK|DaumApps|Instagram|FBA[NV]|\bLine\//i.test(UA)||IOS&&!/Safari\//.test(UA);
const pipe=async(b,s)=>new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer());
async function link(){
  const o={n:file,x:new XMLSerializer().serializeToString(full),f:$('from').value,t:$('to').value,s:semis,g:target,p:$('part').value,z:$('size').value,b:$('bars').value,o:[...odd]};
  const b=await pipe(new TextEncoder().encode(JSON.stringify(o)),new CompressionStream('deflate-raw'));let s='';
  for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));
  return location.origin+location.pathname+'#s='+btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
async function unlink(){ // 넘겨받은 악보를 연다
  const m=location.hash.match(/^#s=([\w-]+)$/);if(!m)return;
  try{
    const b=Uint8Array.from(atob(m[1].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
    const o=JSON.parse(new TextDecoder().decode(await pipe(b,new DecompressionStream('deflate-raw')))),d=parse(o.x);
    file=String(o.n||'악보');setPhotos([]);odd=new Set((o.o||[]).map(String));newScore();
    for(const[k,v]of[['from',o.f],['to',o.t],['size',o.z]])if([...$(k).options].some(x=>x.value===v))$(k).value=v;
    setBars(o.b);use(d);if(o.p&&[...$('part').options].some(x=>x.value===o.p)){$('part').value=o.p;pick(o.p)}
    semis=+o.s||0;target=Number.isInteger(o.g)?o.g:null;refresh();
    say(INAPP?'':'보던 악보를 그대로 가져왔습니다. "인쇄하기"나 "PDF로 저장"을 누르세요.');
  }catch(e){console.error(e);say('넘겨받은 악보를 열지 못했습니다. 주소가 중간에 잘렸을 수 있습니다. 악보를 다시 올려 주세요.')}
}
async function away(what,sure=true){ // 다른 브라우저로 옮겨 가는 창
  let u=HOME;try{u=await link();history.replaceState(history.state,'',u)}catch(e){console.error(e)}
  const br=IOS?'사파리':'크롬',g=$('ago');
  $('ah').textContent=sure?`이 앱 안에서는 ${what}할 수 없습니다`:'인쇄 창이 열리지 않았나요?';
  $('ap').textContent=`${br}에서 열면 지금 악보 그대로 ${what}할 수 있습니다.`;
  g.textContent=br+'에서 열기';g.hidden=!DROID&&!IOS;
  g.href=IOS?'x-safari-'+u:u.replace(/^https?:/,'intent:')+`#Intent;scheme=${u.split(':')[0]};package=com.android.chrome;end`;
  $('acp').textContent='주소 복사하기';$('as').textContent=`열리지 않으면 주소를 복사해서 ${br} 주소창에 붙여 넣으세요.`;
  $('acp').onclick=async()=>{
    let ok=false;
    try{await navigator.clipboard.writeText(u);ok=true}catch{
      const a=document.createElement('textarea');a.value=u;a.style.cssText='position:fixed;opacity:0';$('away').append(a);a.select();a.setSelectionRange(0,u.length);
      try{ok=document.execCommand('copy')}catch{}a.remove()}
    if(ok)$('acp').textContent='복사했습니다';
    $('as').textContent=ok?`이제 ${br} 앱을 열고 주소창에 붙여 넣으세요. 주소가 길게 보여도 괜찮습니다.`:'복사하지 못했습니다. 앱의 메뉴에서 다른 브라우저로 열기를 골라 주세요.'};
  if(!$('away').open)$('away').showModal();
}
async function save(name,blob){
  if(INAPP)return away('저장');
  if(window.claude?.use){ // Claude 미리보기 화면에서는 전용 저장 기능을 쓴다
    const d=await claude.use('downloads');if(!d){say('이 화면에서는 파일을 저장할 수 없습니다.');return}
    try{await d.save({filename:name,data:blob})}catch(e){if(e?.code!=='declined')say('파일을 저장하지 못했습니다. 잠시 뒤 다시 눌러 주세요.')}
    return;
  }
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
const outName=()=>`${file} - ${view==='t'?keyName(target,base.mode||'major').replace(/ .*/,''):'원본'}`;

async function makePdf(){ // A4 한 쪽에 300dpi 그림 한 장
  const enc=new TextEncoder(),parts=[],at=[];let len=0;
  const put=x=>{const b=typeof x==='string'?enc.encode(x):x;parts.push(b);len+=b.length};
  const obj=(n,...x)=>{at[n]=len;put(n+' 0 obj\n');x.forEach(put);put('\nendobj\n')};
  put('%PDF-1.4\n');const N=pages.length;
  obj(1,'<</Type/Catalog/Pages 2 0 R>>');obj(2,`<</Type/Pages/Count ${N}/Kids[${pages.map((_,i)=>3+i*3+' 0 R').join(' ')}]>>`);
  const c=document.createElement('canvas');c.width=2480;c.height=3508;const g=c.getContext('2d');
  for(let i=0;i<N;i++){
    const im=new Image();im.src=pages[i].url;await im.decode();
    g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);
    const j=new Uint8Array(await(await new Promise(r=>c.toBlob(r,'image/jpeg',.92))).arrayBuffer()),n=3+i*3,s='q 595.28 0 0 841.89 0 0 cm /I Do Q';
    obj(n,`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</I ${n+2} 0 R>>>>/Contents ${n+1} 0 R>>`);
    obj(n+1,`<</Length ${s.length}>>stream\n${s}\nendstream`);
    obj(n+2,`<</Type/XObject/Subtype/Image/Width ${c.width}/Height ${c.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.length}>>stream\n`,j,'\nendstream');
  }
  const x=len,T=3+N*3;put(`xref\n0 ${T}\n0000000000 65535 f \n${at.slice(1).map(a=>String(a).padStart(10,'0')+' 00000 n \n').join('')}trailer<</Size ${T}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  return new Blob(parts,{type:'application/pdf'});
}

// 고른 마디 수로는 음표가 겹칠 때만 알린다
let capT;function cap(L){const less=L&&L.n<+$('bars').value,s=less?`음표가 많아 한 줄에 ${L.n}마디로 맞췄습니다`:'';if(s===cap.s)return;cap.s=s;clearTimeout(capT);$('few').textContent=s;$('few').hidden=!s;if(s)capT=setTimeout(()=>$('few').hidden=true,5000)}

function engineLoaded(){verovio.module.onRuntimeInitialized=()=>{tk=new verovio.toolkit();draw()}}
function engineFailed(){$('wait').textContent='악보 그리는 도구를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.'}

for(const k of['from','to'])$(k).replaceChildren(...INST.map((x,i)=>new Option(x[0],i)));
$('to').value=1;
const byInst=()=>{semis=INST[$('to').value][1]-INST[$('from').value][1];target=null;refresh()};
$('from').onchange=$('to').onchange=byInst;
const move=n=>{semis+=n;if(n%12)target=null;refresh()};
$('dn').onclick=()=>move(-1);$('up').onclick=()=>move(1);$('od').onclick=()=>move(-12);$('ou').onclick=()=>move(12);
$('key').onchange=e=>{target=+e.target.value;const s=mod(7*(target-base.fifths),12);semis=s>6?s-12:s;refresh()};
$('part').onchange=e=>{say('');pick(e.target.value)};
$('size').onchange=draw;
function setBars(v){for(const k of['bars','tbars'])$(k).value=[...$(k).options].some(o=>o.value===String(v))?v:'0'}
for(const k of['bars','tbars']){$(k).replaceChildren(new Option('자동',0),...[2,3,4,5,6,8].map(n=>new Option(n+'마디',n)));$(k).onchange=e=>{setBars(e.target.value);at=0;cap.s=null;draw()}}
function show(v){if(v!==view&&(v==='p'||view==='p'))at=0;view=v;$('vp').setAttribute('aria-pressed',v==='p');$('vo').setAttribute('aria-pressed',v==='o');$('vt').setAttribute('aria-pressed',v==='t');draw()}
$('vp').onclick=()=>show('p');
$('vo').onclick=()=>show('o');$('vt').onclick=()=>show('t');
for(const k of['file','cam'])$(k).onchange=e=>{const f=[...e.target.files];e.target.value='';if(f.length)open(f)};
$('cb').hidden=!TOUCH;if(!TOUCH)$('tadd').style.gridTemplateColumns='1fr';drawTray();
$('cam').addEventListener('click',()=>reader(R=>{if(!busy)R.cool()}));
$('drop').onclick=()=>{if(busy)return;if(!TOUCH)reader(R=>R.warm());$('te').textContent='';if(TOUCH||tray.length)$('tray').showModal();else $('file').click()};
$('tx').onclick=()=>$('tray').close();
$('tgo').onclick=async()=>{$('tray').close();say('');try{await read(tray.map(x=>x.f))}catch(e){say(e.message)}};
$('pp').onclick=()=>page(-1);$('pq').onclick=()=>page(1);$('big').onclick=()=>big(true);$('bigx').onclick=()=>big(false);$('mx').onclick=()=>say('');
[...$('tabs').children].forEach((b,i)=>b.onclick=()=>sheet(b.getAttribute('aria-expanded')==='true'?-1:i));
$('shut').onclick=()=>sheet(-1);$('low').onclick=e=>{if(e.target===$('low')||e.target.closest('#shelf .o'))sheet(-1)};
addEventListener('keydown',e=>{if(e.key==='Escape'){sheet(-1);big(false)}else if((e.key==='ArrowRight'||e.key==='ArrowLeft')&&!e.target.closest?.('input,select'))page(e.key==='ArrowRight'?1:-1)});
let depth=0;
addEventListener('dragenter',e=>{e.preventDefault();depth++;document.body.classList.add('over')});
addEventListener('dragleave',()=>{if(--depth<=0){depth=0;document.body.classList.remove('over')}});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>{e.preventDefault();depth=0;document.body.classList.remove('over');if(e.dataTransfer.files.length)open(e.dataTransfer.files)});
$('xml').onclick=()=>save(outName()+'.musicxml',new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n'+new XMLSerializer().serializeToString((d=>+$('bars').value?lined(d,breaks(groups(d),+$('bars').value).map((v=>j=>v[j].i)(groups(d)))):d)(view==='t'?out:src).documentElement)],{type:'application/vnd.recordare.musicxml+xml'}));
$('pdf').onclick=async()=>{const b=$('pdf');b.disabled=true;b.textContent='PDF 만드는 중';try{await save(outName()+'.pdf',await makePdf())}catch{say('PDF를 만들지 못했습니다. 다시 눌러 주세요.')}b.disabled=false;b.textContent='PDF로 저장'};
use(parse(example()));
$('ax').onclick=()=>$('away').close();
$('print').onclick=async()=>{ // 인쇄 창의 파일 이름이 곡 이름이 되도록 제목을 잠시 바꾼다
  if(INAPP)return away('인쇄');
  await Promise.race([Promise.all([...$('pages').children].map(i=>i.decode().catch(()=>{}))),new Promise(r=>setTimeout(r,2500))]);
  // 인쇄 창이 정말 열렸는지 살펴서, 아니면 다른 브라우저로 여는 길을 알려 준다
  const t=document.title,on=DROID||IOS?['blur','visibilitychange']:['beforeprint'];let ok=false;const seen=()=>ok=true;
  for(const e of on)addEventListener(e,seen,true);document.title=outName();
  try{window.print()}catch{}
  document.title=t;setTimeout(()=>{for(const e of on)removeEventListener(e,seen,true);if(!ok)away('인쇄',false)},2500);
};
if(window.claude?.use){ // Claude 미리보기 화면은 인쇄와 MusicXML 저장을 막는다
  $('xml').hidden=$('print').hidden=true;$('phow').hidden=false;document.body.classList.add('solo');
}
