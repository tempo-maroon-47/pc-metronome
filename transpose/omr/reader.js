// 사진과 PDF를 그림으로 바꾸고 인식기에 넘긴다.
const M={seg:'segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f.onnx',num:'numbers_v1.onnx',enc:'encoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx',dec:'decoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx',pie:'staff_pieces_h1-165e413e0edb2d8d2486e2bface8f345e6641ec9.onnx',rel:'staff_relations_pdmx2-cc40992a36690003f7ed2bebe197016f19242fa6.onnx'};
const at=f=>new URL(f,import.meta.url).href,MAX=20;
let py,ortw,boot;

async function models(report){ // 한 번 받은 모델은 브라우저에 보관한다
  let store=null;try{store=await caches.open('omr-models-1')}catch{}
  const names=Object.values(M),got={},total=111.6e6;let sum=0;
  await Promise.all(names.map(async n=>{
    const u=at('./models/'+n);let r=await store?.match(u),fresh=!r;
    if(fresh){r=await fetch(u);if(!r.ok)throw Error('model '+r.status)}
    const rd=r.body.getReader(),parts=[];
    for(;;){const{done,value}=await rd.read();if(done)break;parts.push(value);sum+=value.length;report(`인식 도구 받는 중 ${Math.min(99,Math.round(sum/total*100))}%`)}
    const b=new Blob(parts);got[n]=new Uint8Array(await b.arrayBuffer());
    if(fresh)try{await store?.put(u,new Response(b))}catch{}
  }));
  return got;
}
async function start(report){
  const ctl=new SharedArrayBuffer(16),data=new SharedArrayBuffer(1<<24),c=new MessageChannel(),ms=await models(report);
  report('인식 도구 준비 중');
  ortw=new Worker(at('./ort-worker.js'),{type:'module'});ortw.postMessage({models:ms,ctl,data,port:c.port1},[c.port1,...Object.values(ms).map(x=>x.buffer)]);
  py=new Worker(at('./py-worker.js'),{type:'module'});
  await ask({start:{ctl,data,port:c.port2}},()=>{},[c.port2]);
}
const ask=(m,on,tr=[])=>new Promise((ok,no)=>{
  py.onmessage=e=>{const{k,v}=e.data;k==='done'||k==='ready'?ok(v):k==='error'?no(Error(v)):on(k,v)};
  py.onerror=e=>no(Error(e.message||'worker'));py.postMessage(m,tr);
});

const png=c=>new Promise(r=>c.toBlob(r,'image/png'));
function canvas(w,h){const c=document.createElement('canvas');c.width=Math.round(w);c.height=Math.round(h);const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);return[c,g]}
async function toPages(files,report){
  const out=[];
  for(const f of files){
    if(/\.pdf$/i.test(f.name)||f.type==='application/pdf'){
      const L=await import('./pdf/pdf.min.mjs');L.GlobalWorkerOptions.workerSrc=at('./pdf/pdf.worker.min.mjs');
      let d;try{d=await L.getDocument({data:await f.arrayBuffer(),verbosity:0}).promise}catch(e){throw Error(e?.name==='PasswordException'?'!암호가 걸린 PDF는 열 수 없습니다.':'!PDF를 열 수 없습니다. 파일이 손상되지 않았는지 확인해 주세요.')}
      if(out.length+d.numPages>MAX)throw Error(`!한 번에 ${MAX}쪽까지 읽을 수 있습니다. 나눠서 올려 주세요.`);
      for(let i=1;i<=d.numPages;i++){report(`PDF 여는 중 ${i}/${d.numPages}쪽`);const p=await d.getPage(i),b=p.getViewport({scale:1}),v=p.getViewport({scale:Math.min(4,2400/Math.min(b.width,b.height))}),[c,g]=canvas(v.width,v.height);await p.render({canvasContext:g,canvas:c,viewport:v}).promise;out.push(await png(c))}
    }else{
      let b;try{b=await createImageBitmap(f,{imageOrientation:'from-image'})}catch{throw Error('!이 사진 형식은 열 수 없습니다. JPG나 PNG로 바꿔서 올려 주세요.')}
      const s=Math.min(1,4000/Math.max(b.width,b.height)),[c,g]=canvas(b.width*s,b.height*s);g.imageSmoothingQuality='high';g.drawImage(b,0,0,c.width,c.height);out.push(await png(c));
      if(out.length>MAX)throw Error(`!한 번에 ${MAX}쪽까지 읽을 수 있습니다. 나눠서 올려 주세요.`);
    }
  }
  return out;
}
export async function readScore(files,report){
  const pages=await toPages(files,report);
  try{await(boot??=start(report))}catch(e){boot=null;py?.terminate();ortw?.terminate();throw e}
  let pg=0,st=0,of=0,seg=0;const n=pages.length,head=()=>n>1?`${pg+1}/${n}쪽, `:'';
  const bytes=await Promise.all(pages.map(async b=>new Uint8Array(await b.arrayBuffer())));
  const res=await ask({pages:bytes},(k,v)=>{
    if(k==='page'){pg=v;st=of=seg=0;report(head()+'사진 살펴보는 중')}
    if(k==='staffs')of=v;
    if(k==='tick'&&v===M.seg)report(head()+`오선 찾는 중 (${++seg})`);
    if(k==='tick'&&v===M.enc)report(head()+`음표 읽는 중, ${Math.min(++st,of||st)}/${of||st}줄`);
  },bytes.map(b=>b.buffer));
  if(!res)throw Error('!악보를 찾지 못했습니다. 오선이 또렷하게 보이도록 밝은 곳에서 다시 찍어 주세요.');
  return{...JSON.parse(res),pages};
}
