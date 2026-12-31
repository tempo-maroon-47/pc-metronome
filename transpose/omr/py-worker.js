// 브라우저용 파이썬(Pyodide)에서 악보 인식기 homr를 돌린다.
import {loadPyodide} from './pyodide/pyodide.mjs';
let py,ctl,data,port;
const say=(k,v)=>postMessage({k,v});
const wait=()=>{Atomics.wait(ctl,0,0);return Atomics.load(ctl,2)};
const bridge={Obj:Object,
  call(m){
    Atomics.store(ctl,0,0);port.postMessage(m);let n=wait();const all=new Uint8Array(Atomics.load(ctl,1));let p=0;
    for(;;){all.set(data.subarray(0,n),p);p+=n;if(p>=all.length)return all;Atomics.store(ctl,0,0);port.postMessage({op:'more'});n=wait()}
  },
  tick:m=>say('tick',m),staffs:n=>say('staffs',n),segs:n=>say('segs',n),page:i=>say('page',i)};
async function start(m){
  if(m.models)bridge.call=await(await import('./ort-direct.js')).direct(m.models);
  else{ctl=new Int32Array(m.ctl);data=new Uint8Array(m.data);port=m.port}
  py=await loadPyodide({indexURL:new URL('./pyodide/',import.meta.url).href,stdout:()=>{},stderr:s=>self.debugLog?.push(s)});
  say('boot',.4);
  await py.loadPackage(['numpy','opencv-python','pillow','typing-extensions'],{messageCallback(){}});
  py.unpackArchive(await(await fetch(new URL('./homr-1.0.0-py3-none-any.whl',import.meta.url))).arrayBuffer(),'wheel');
  say('boot',.7);
  py.registerJsModule('bridge',bridge);py.FS.mkdir('/w');
  py.FS.writeFile('/home/pyodide/glue.py',await(await fetch(new URL('./glue.py',import.meta.url))).text());
  py.runPython("import sys; sys.path.insert(0,'/home/pyodide'); import glue");
}
self.onmessage=async e=>{
  try{
    if(e.data.start)await start(e.data.start);
    if(e.data.pages){
      for(const f of py.FS.readdir('/w'))if(f[0]!=='.')py.FS.unlink('/w/'+f);
      e.data.pages.forEach((b,i)=>py.FS.writeFile(`/w/p${i}.png`,b));
      say('done',py.runPython(`glue.read(${e.data.pages.length})`));
    }else say('ready');
  }catch(x){say('error',String(x?.message||x).trim().split('\n').slice(-3).join('\n'))}
};
