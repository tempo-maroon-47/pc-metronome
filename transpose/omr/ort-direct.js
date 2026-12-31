// 인식 모델을 그 작업자 안에서 한 가닥으로 바로 실행한다. 공유 메모리를 막아 둔 앱 안의 브라우저에서도 된다.
// 빠르게 하는 일은 작업자를 여럿 띄워서 한다(pool-worker.js).
import factory from './ort/ort-wasm-simd-threaded.mjs';
const TYPE={float32:1,uint8:2,int8:3,int32:6,int64:7,bool:9},NAME=Object.fromEntries(Object.entries(TYPE).map(([k,v])=>[v,k])),SIZE={float32:4,uint8:1,int8:1,int32:4,int64:8,bool:1};
export async function direct(models){
  const M=await factory({numThreads:1,locateFile:f=>new URL('./ort/'+f,import.meta.url).href}),ses={},ten=new Map();let next=1;
  const fail=w=>{const s=M.stackSave(),p=M.stackAlloc(8);M._OrtGetLastError(p,p+4);const q=M.getValue(p+4,'*'),t=q?M.UTF8ToString(q):'';M.stackRestore(s);throw Error(w+': '+t)};
  if(M._OrtInit(1,3))fail('init');
  function open(name){
    if(ses[name])return ses[name];
    const b=models[name],p=M._malloc(b.length);if(!p)throw Error('memory');M.HEAPU8.set(b,p);
    const id=M._malloc(1);M.HEAPU8[id]=0;
    const o=M._OrtCreateSessionOptions(99,true,true,0,false,0,id,3,0,0);if(!o)fail('options');
    const h=M._OrtCreateSession(p,b.length,o);M._free(p);M._free(id);M._OrtReleaseSessionOptions(o);if(!h)fail('session');
    delete models[name]; // 자리를 아끼려고 원본은 바로 버린다
    const s=M.stackSave(),c=M.stackAlloc(8);if(M._OrtGetInputOutputCount(h,c,c+4))fail('count');
    const n=M.getValue(c,'i32'),m=M.getValue(c+4,'i32'),ptr={},all=[];
    for(let i=0;i<n+m;i++){if(M._OrtGetInputOutputMetadata(h,i,c,c+4))fail('names');const q=M.getValue(c,'*'),t=M.UTF8ToString(q);ptr[t]??=q;all.push(t);const d=M.getValue(c+4,'*');if(d)M._OrtFree(d)}
    M.stackRestore(s);return ses[name]={h,ptr,in:all.slice(0,n),out:all.slice(n)};
  }
  function look(t){ // 텐서의 종류, 크기, 자료 위치
    const s=M.stackSave(),j=M.stackAlloc(16);if(M._OrtGetTensorData(t,j,j+4,j+8,j+12))fail('data');
    const type=NAME[M.getValue(j,'i32')],p=M.getValue(j+4,'*'),q=M.getValue(j+8,'*'),r=M.getValue(j+12,'i32'),dims=[];
    for(let i=0;i<r;i++)dims.push(M.getValue(q+4*i,'i32'));
    M._OrtFree(q);M.stackRestore(s);if(!type)throw Error('type');
    return{type,dims,bytes:M.HEAPU8.slice(p,p+dims.reduce((a,b)=>a*b,1)*SIZE[type])};
  }
  function run(m){
    const S=open(m.model),tmp=[],own=[],s=M.stackSave(),head=[],chunks=[];
    try{
      const names=m.out.length?m.out:S.out,n=m.feeds.length,k=names.length;
      const inN=M.stackAlloc(4*n),inV=M.stackAlloc(4*n),outN=M.stackAlloc(4*k),outV=M.stackAlloc(4*k);
      m.feeds.forEach((x,i)=>{
        let t;
        if(x.id)t=ten.get(x.id);
        else{
          const p=M._malloc(x.data.length||1);if(!p)throw Error('memory');tmp.push(p);M.HEAPU8.set(x.data,p);
          const d=M.stackAlloc(4*x.dims.length||4);x.dims.forEach((v,j)=>M.setValue(d+4*j,v,'i32'));
          t=M._OrtCreateTensor(TYPE[x.type],p,x.data.length,d,x.dims.length,1);if(!t)fail('tensor');own.push(t);
        }
        M.setValue(inN+4*i,S.ptr[x.name],'*');M.setValue(inV+4*i,t,'*');
      });
      names.forEach((x,i)=>{M.setValue(outN+4*i,S.ptr[x],'*');M.setValue(outV+4*i,0,'*')});
      const id=M._malloc(1);M.HEAPU8[id]=0;tmp.push(id);
      const o=M._OrtCreateRunOptions(3,0,false,id);if(!o)fail('run options');
      const e=M._OrtRun(S.h,inN,inV,n,outN,k,outV,o);M._OrtReleaseRunOptions(o);if(e)fail('run');
      for(const i of m.free){const t=ten.get(i);if(t){M._OrtReleaseTensor(t);ten.delete(i)}}
      names.forEach((x,i)=>{
        const t=M.getValue(outV+4*i,'*');
        if(x.startsWith('cache_out')){ten.set(next,t);head.push({name:x,id:next++})}
        else{const r=look(t);M._OrtReleaseTensor(t);head.push({name:x,type:r.type,dims:r.dims});chunks.push(r.bytes)}
      });
    }finally{own.forEach(t=>M._OrtReleaseTensor(t));tmp.forEach(p=>M._free(p));M.stackRestore(s)}
    return[head,chunks];
  }
  function pack(head,chunks){
    const h=new TextEncoder().encode(JSON.stringify(head)),b=new Uint8Array(8+h.length+chunks.reduce((a,c)=>a+c.length,0));
    new DataView(b.buffer).setUint32(0,h.length,true);b.set(h,8);let p=8+h.length;for(const c of chunks){b.set(c,p);p+=c.length}return b;
  }
  const call=m=>{
    try{
      if(m.op==='get'){const r=look(ten.get(m.id));return pack([{type:r.type,dims:r.dims}],[r.bytes])}
      if(m.op==='load'){const s=open(m.model);return pack({in:s.in,out:s.out},[])}
      return pack(...run(m));
    }catch(e){return pack({error:String(e?.message||e)},[])}
  };
  call.run=run;
  call.free=ids=>{for(const i of ids){const t=ten.get(i);if(t){M._OrtReleaseTensor(t);ten.delete(i)}}};
  call.close=n=>{if(ses[n]){M._OrtReleaseSession(ses[n].h);delete ses[n]}};
  return call;
}
