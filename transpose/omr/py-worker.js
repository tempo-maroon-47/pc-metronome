// 브라우저용 파이썬(Pyodide)에서 악보 인식기 homr를 돌린다.
import {loadPyodide} from './pyodide/pyodide.mjs';
let py;
const say=(k,v)=>postMessage({k,v});
const bridge={Obj:Object};
async function start(m){
  const {direct}=await import('./ort-direct.js?v=2');bridge.call=await direct(m.models);
  py=await loadPyodide({indexURL:new URL('./pyodide/',import.meta.url).href,stdout:()=>{},stderr:s=>self.debugLog?.push(s)});
  say('boot',.4);
  await py.loadPackage(['numpy','opencv-python','pillow','typing-extensions'],{messageCallback(){}});
  py.unpackArchive(await(await fetch(new URL('./homr-1.0.0-py3-none-any.whl',import.meta.url))).arrayBuffer(),'wheel');
  say('boot',.7);
  py.registerJsModule('bridge',bridge);py.FS.mkdir('/w');
  py.FS.writeFile('/home/pyodide/glue.py',await(await fetch(new URL('./glue.py?v=3',import.meta.url))).text());
  py.runPython("import sys; sys.path.insert(0,'/home/pyodide'); import glue");
}
const js=v=>{const o=v.toJs({dict_converter:Object.fromEntries,create_proxies:false});v.destroy();return o};
self.onmessage=async e=>{
  const m=e.data;
  try{
    if(m.start){await start(m.start);return say('done')}
    const g=py.globals.get('glue'),f=m.fn;
    if(f==='begin'){
      for(const x of py.FS.readdir('/w'))if(x[0]!=='.')py.FS.unlink('/w/'+x);
      m.args[0].forEach((b,i)=>py.FS.writeFile(`/w/p${i}.png`,b));g.begin(m.args[0].length);say('done');
    }else{
      const a=m.args.map(x=>x&&typeof x==='object'?py.toPy(x):x),r=g[f](...a);say('done',r?.toJs?js(r):r);
    }
  }catch(x){say('error',String(x?.message||x).trim().split('\n').slice(-3).join('\n'))}
};
