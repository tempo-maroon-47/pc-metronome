// 사진과 PDF를 그림으로 바꾸고 인식기에 넘긴다.
const M={seg:'segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f.onnx',num:'numbers_v1.onnx',enc:'encoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx',dec:'decoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx',pie:'staff_pieces_h1-165e413e0edb2d8d2486e2bface8f345e6641ec9.onnx',rel:'staff_relations_pdmx2-cc40992a36690003f7ed2bebe197016f19242fa6.onnx'};
const at=f=>new URL(f,import.meta.url).href,MAX=20;
let py,pool=[],boot,tell,turn=0,from=0; // from: 준비가 끝났을 때의 진행률

async function models(report){ // 한 번 받은 모델은 브라우저에 보관한다
  let store=null;try{store=await caches.open('omr-models-1')}catch{}
  const names=Object.values(M),got={},total=111.1e6;let sum=0;
  const have=await Promise.all(names.map(n=>store?.match(at('./models/'+n)))),first=have.some(r=>!r);
  from=first?40:3; // 처음에는 받는 데 오래 걸리므로 전체의 40%를 내려받기에 배정한다
  await Promise.all(names.map(async(n,i)=>{
    const u=at('./models/'+n);let r=have[i],fresh=!r;
    if(fresh){r=await fetch(u);if(!r.ok)throw Error('model '+r.status)}
    const rd=r.body.getReader(),parts=[];
    for(;;){const{done,value}=await rd.read();if(done)break;parts.push(value);sum+=value.length;report(first?'처음 한 번만 하는 준비 중':'악보 읽을 준비 중',from*Math.min(1,sum/total))}
    const b=got[n]=new Blob(parts);
    if(fresh)try{await store?.put(u,new Response(b))}catch{}
  }));
  return got;
}
// 휴대폰은 메모리가 모자라면 화면째 닫히므로 일꾼 수를 아낀다
const phone=/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)||navigator.maxTouchPoints>1&&/Mac/.test(navigator.platform);
// (일꾼 둘이면 1.6GB, 하나 늘 때마다 0.35GB쯤). 브레이브처럼 기기 정보를 숨기는 브라우저가 있어 너무 적게는 잡지 않는다.
const crew=()=>phone?(navigator.deviceMemory||4)>=8?3:2:Math.max(3,Math.min(navigator.hardwareConcurrency||4,6));
async function start(){
  const report=(...a)=>tell?.(...a),mine=turn;
  const ms=await models(report),raw=async n=>new Uint8Array(await ms[n].arrayBuffer()),little={};
  report('악보 읽을 준비 중',from);
  for(const n of[M.num,M.pie,M.rel])little[n]=await raw(n);
  if(mine!==turn)throw Error('stopped'); // 준비하는 사이에 그만두었다
  py=new Worker(at('./py-worker.js?v=3'),{type:'module'});
  const blobs={[M.seg]:ms[M.seg],[M.enc]:ms[M.enc],[M.dec]:ms[M.dec]},n=self.OMR_CREW||crew();
  pool=Array.from({length:n},()=>new Worker(at('./pool-worker.js?v=3'),{type:'module'}));
  const ready=pool.map(w=>job(w,{blobs,first:M.seg}));ready.forEach(p=>p.catch(()=>{}));
  await ask({start:{models:little}},(k,v)=>{if(k==='boot')report('악보 읽을 준비 중',from+5*v)});from+=5;
  await Promise.all(ready);
}
const ask=(m,on,tr=[])=>new Promise((ok,no)=>{
  py.onmessage=e=>{const{k,v}=e.data;k==='done'?ok(v):k==='error'?no(Error(v)):on?.(k,v)};
  py.onerror=e=>no(Error(e.message||'worker'));py.postMessage(m,tr);
});
const glue=(fn,...args)=>ask({fn,args});
const job=(w,m,tick,tr=[])=>new Promise((ok,no)=>{
  w.onmessage=({data:d})=>d.tick?tick?.():d.err?no(Error(d.err)):ok(d.ok);w.onerror=e=>no(Error(e.message||'worker'));w.postMessage(m,tr);
});
async function share(jobs,run){ // 일감을 노는 일꾼에게 차례로 나눠 준다. 한 일꾼이 쓰러지면 빼고 남은 일꾼이 이어서 한다
  const out=[],left=jobs.map((_,i)=>i);let bad;
  await Promise.all([...pool].map(async w=>{
    while(left.length){const i=left.shift();try{out[i]=await run(w,jobs[i],i)}catch(e){console.error(e);bad=e;left.push(i);w.terminate();pool=pool.filter(x=>x!==w);return}}
  }));
  if(left.length){if(!pool.length)throw bad;for(const i of left.splice(0))out[i]=await run(pool[0],jobs[i],i)}
  return out;
}

const png=c=>new Promise(r=>c.toBlob(r,'image/png'));
function canvas(w,h){const c=document.createElement('canvas');c.width=Math.round(w);c.height=Math.round(h);const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);return[c,g]}
async function toPages(files,report){
  const out=[];
  for(const f of files){
    if(/\.pdf$/i.test(f.name)||f.type==='application/pdf'){
      const L=await import('./pdf/pdf.min.mjs');L.GlobalWorkerOptions.workerSrc=at('./pdf/pdf.worker.min.mjs');
      let d;try{d=await L.getDocument({data:await f.arrayBuffer(),verbosity:0}).promise}catch(e){throw Error(e?.name==='PasswordException'?'!암호가 걸린 PDF는 열 수 없습니다.':'!PDF를 열 수 없습니다. 파일이 손상되지 않았는지 확인해 주세요.')}
      if(out.length+d.numPages>MAX)throw Error(`!한 번에 ${MAX}쪽까지 읽을 수 있습니다. 나눠서 올려 주세요.`);
      for(let i=1;i<=d.numPages;i++){report(`PDF 여는 중 ${i}/${d.numPages}쪽`,0);const p=await d.getPage(i),b=p.getViewport({scale:1}),v=p.getViewport({scale:Math.min(4,2400/Math.min(b.width,b.height))}),[c,g]=canvas(v.width,v.height);await p.render({canvasContext:g,canvas:c,viewport:v}).promise;out.push(await png(c))}
    }else{
      let b;try{b=await createImageBitmap(f,{imageOrientation:'from-image'})}catch{throw Error('!이 사진 형식은 열 수 없습니다. JPG나 PNG로 바꿔서 올려 주세요.')}
      const s=Math.min(1,4000/Math.max(b.width,b.height)),[c,g]=canvas(b.width*s,b.height*s);g.imageSmoothingQuality='high';g.drawImage(b,0,0,c.width,c.height);out.push(await png(c));
      if(out.length>MAX)throw Error(`!한 번에 ${MAX}쪽까지 읽을 수 있습니다. 나눠서 올려 주세요.`);
    }
  }
  return out;
}
const stop=()=>{turn++;boot=null;py?.terminate();pool.forEach(w=>w.terminate());pool=[]};
// 악보를 고르는 동안 준비를 미리 해 둔다. 모델을 아직 내려받지 않았으면 데이터를 몰래 쓰지 않도록 하지 않는다
export async function warm(){
  if(boot)return;
  try{const c=await caches.open('omr-models-1');for(const n of Object.values(M))if(!await c.match(at('./models/'+n)))return;
    if(!boot){const b=boot=start();b.catch(()=>{if(boot===b)stop()})}}catch{}
}
export const cool=()=>{if(boot)stop()}; // 카메라가 메모리를 많이 쓰므로 사진을 찍으러 갈 때는 자리를 비운다
export async function readScore(files,report){
  const pages=await toPages(files,report);
  tell=report;try{await(boot??=start())}catch(e){stop();throw e}finally{tell=null}
  // 한 쪽의 시간은 대략 오선 찾기 3, 음표 읽기 7. 한 줄에 음표가 몇 개일지는 미리 알 수 없어 갈수록 천천히 찬다.
  const base=from,n=pages.length;from=0;let res;
  const now=(p,part,s)=>report((n>1?`${p+1}/${n}쪽, `:'')+s,base+(100-base)*(p+part)/n);
  try{
    const bytes=await Promise.all(pages.map(async b=>new Uint8Array(await b.arrayBuffer())));
    await ask({fn:'begin',args:[bytes]},null,bytes.map(b=>b.buffer));
    for(let p=0;p<n;p++){
      now(p,0,'사진 살펴보는 중');
      const W=320*320,x=await glue('windows',p),bits=[];for(let i=0;i<x.length;i+=2*W)bits.push(x.slice(i,i+2*W));
      let d=0;const got=await share(bits,async(w,b)=>{const o=await job(w,{kind:'seg',x:b,seg:M.seg,enc:M.enc,dec:M.dec,save:phone});now(p,.02+.26*++d/bits.length,'오선 찾는 중');return o.r});
      const mask=new Uint8Array(x.length);got.forEach((r,i)=>mask.set(r,i*2*W));
      const L=256*1280,s=await glue('staves',p,mask),rows=[];for(let i=0;i<s.length;i+=L)rows.push(s.slice(i,i+L));
      if(!rows.length)continue;
      const seen=rows.map(()=>0);d=0;const tell=()=>now(p,.3+.68*seen.reduce((a,b)=>a+b,0)/rows.length,`음표 읽는 중, ${d}/${rows.length}줄`);
      now(p,.3,`오선 ${rows.length}줄을 찾았습니다`);
      const ans=await share(rows,async(w,r,i)=>{let k=0;const o=await job(w,{kind:'staff',x:r,seg:M.seg,enc:M.enc,dec:M.dec,save:phone,depth:8,heads:8,dim:512,max:608,eos:2},()=>{seen[i]=.95*(1-Math.exp(-++k/45));tell()});seen[i]=1;d++;tell();return o});
      await glue('finish',p,ans);
    }
    res=await glue('read');
  }catch(e){stop();throw e}
  if(!res)throw Error('!악보를 찾지 못했습니다. 오선이 또렷하게 보이도록 밝은 곳에서 다시 찍어 주세요.');
  report('악보 그리는 중',100);
  return{...JSON.parse(res),pages};
}
