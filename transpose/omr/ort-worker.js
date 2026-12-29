// 인식 모델을 실행한다. 파이썬 쪽(py-worker.js)은 공유 메모리에서 답이 올 때까지 기다린다.
import * as ort from './ort/ort.wasm.min.mjs';
ort.env.wasm.wasmPaths=new URL('./ort/',import.meta.url).href;
ort.env.wasm.numThreads=Math.max(1,Math.min(8,(navigator.hardwareConcurrency||4)));
ort.env.logLevel='error';
const TYPE={float32:Float32Array,int64:BigInt64Array,int32:Int32Array,uint8:Uint8Array,int8:Int8Array,bool:Uint8Array};
const ses={},ten=new Map();let models,ctl,data,next=1,rest=null;
function reply(head,chunks){ // [머리말 길이][머리말][자료]
  const h=new TextEncoder().encode(JSON.stringify(head)),n=8+h.length+chunks.reduce((a,c)=>a+c.byteLength,0),b=new Uint8Array(n);
  new DataView(b.buffer).setUint32(0,h.length,true);b.set(h,8);let p=8+h.length;
  for(const c of chunks){b.set(new Uint8Array(c.buffer,c.byteOffset,c.byteLength),p);p+=c.byteLength}
  rest=b;Atomics.store(ctl,1,n);send();
}
function send(){const c=rest.subarray(0,data.length);data.set(c);rest=rest.subarray(c.length);Atomics.store(ctl,2,c.length);Atomics.store(ctl,0,1);Atomics.notify(ctl,0)}
async function handle(m){
  if(m.op==='more')return send();
  try{
    if(m.op==='get'){const t=ten.get(m.id);return reply([{type:t.type,dims:t.dims}],[t.data])}
    if(!ses[m.model])ses[m.model]=await ort.InferenceSession.create(models[m.model],{executionProviders:['wasm'],graphOptimizationLevel:'all'});
    if(m.op==='load')return reply({in:ses[m.model].inputNames,out:ses[m.model].outputNames},[]);
    const feeds={};
    for(const x of m.feeds)feeds[x.name]=x.id?ten.get(x.id):new ort.Tensor(x.type,new TYPE[x.type](x.data.buffer,x.data.byteOffset,x.data.byteLength/TYPE[x.type].BYTES_PER_ELEMENT),x.dims);
    const out=await ses[m.model].run(feeds),head=[],chunks=[];
    for(const id of m.free)ten.delete(id);
    for(const n of m.out.length?m.out:ses[m.model].outputNames){const t=out[n];
      if(n.startsWith('cache_out')){ten.set(next,t);head.push({name:n,id:next++})}
      else{head.push({name:n,type:t.type,dims:t.dims});chunks.push(t.data)}}
    reply(head,chunks);
  }catch(e){reply({error:String(e?.message||e)},[])}
}
self.onmessage=e=>{const m=e.data;models=m.models;ctl=new Int32Array(m.ctl);data=new Uint8Array(m.data);m.port.onmessage=e=>handle(e.data)};
