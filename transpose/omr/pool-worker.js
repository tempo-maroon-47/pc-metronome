// 악보 한 장을 조각과 줄로 나눠 여러 작업자가 동시에 읽는다. 이 파일은 그 작업자 하나다.
// seg: 사진 조각에서 오선, 음표 머리 같은 것을 가려낸다. staff: 오선 한 줄을 음표로 읽는다.
import {direct} from './ort-direct.js?v=2';
let ort,blobs,held;const bytes={},open=new Set();
async function need(n){if(open.has(n))return;bytes[n]=new Uint8Array(await blobs[n].arrayBuffer());open.add(n)}
const drop=n=>{if(open.delete(n))ort.close(n)};
const u8=a=>new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
async function seg(m){ // 조각마다 칸별로 점수가 가장 높은 종류(0~5)를 돌려준다
  if(m.save){drop(m.enc);drop(m.dec)}await need(m.seg);
  const W=320*320,n=m.x.length/W,f=new Float32Array(n*3*W);
  for(let i=0;i<n;i++){const s=m.x.subarray(i*W,i*W+W);for(let c=0;c<3;c++)f.set(s,(i*3+c)*W)}
  const[h,[b]]=ort.run({model:m.seg,feeds:[{name:'input',type:'float32',dims:[n,3,320,320],data:u8(f)}],out:['output'],free:[]});
  const v=new Float32Array(b.buffer),K=h[0].dims[1],r=new Uint8Array(n*W);
  for(let i=0;i<n;i++)for(let p=0,o=i*K*W;p<W;p++){let k=0,t=v[o+p];for(let c=1;c<K;c++){const z=v[o+c*W+p];if(z>t){t=z;k=c}}r[i*W+p]=k}
  return{r};
}
const OUT=['out_rhythms','out_pitchs','out_lifts','out_positions','out_articulations','out_slurs','attention'];
async function staff(m){ // homr의 ScoreDecoder.generate를 옮긴 것. 한 번에 기호 하나씩, 끝 표시가 나올 때까지
  if(m.save)drop(m.seg);await need(m.enc);await need(m.dec);
  const[eh,[eb]]=ort.run({model:m.enc,feeds:[{name:'input',type:'float32',dims:[1,1,256,1280],data:u8(m.x)}],out:['output'],free:[]});
  const d=eh[0].dims,one=eb.subarray(0,4*d[2]),N=m.depth*4;let last=[1,0,0,0,0],ids=null;const sym=[],att=[];let ad;
  const names=[...OUT,...Array.from({length:N},(_,i)=>'cache_out'+i)];
  for(let s=0;s<m.max;s++){
    const i1=(name,v)=>({name,type:'int64',dims:[1,1],data:u8(new BigInt64Array([BigInt(v)]))});
    const feeds=[i1('rhythms',last[0]),i1('pitchs',last[1]),i1('lifts',last[2]),i1('articulations',last[3]),i1('slurs',last[4]),
      {name:'context',type:'float32',dims:s?[d[0],1,d[2]]:d,data:s?one:eb},{name:'cache_len',type:'int64',dims:[1],data:u8(new BigInt64Array([BigInt(s)]))}];
    for(let i=0;i<N;i++)feeds.push(ids?{name:'cache_in'+i,id:ids[i]}:{name:'cache_in'+i,type:'float32',dims:[1,m.heads,0,m.dim/m.heads],data:new Uint8Array(0)});
    const[h,c]=ort.run({model:m.dec,feeds,out:names,free:ids||[]});ids=h.slice(7).map(x=>x.id);held=ids;
    const best=k=>{const v=new Float32Array(c[k].buffer),n=h[k].dims.at(-1),o=v.length-n;let b=0;for(let j=1;j<n;j++)if(v[o+j]>v[o+b])b=j;return b};
    const[r,p,l,q,a,z]=[0,1,2,3,4,5].map(best);
    if(r===m.eos)break;
    sym.push([r,p,l,a,z,q]);att.push(c[6]);ad=h[6].dims;last=[r,p,l,a,z];postMessage({tick:1});
  }
  ort.free(ids||[]);held=null;
  const n=att.length?att[0].length:0,r=new Uint8Array(n*att.length);att.forEach((x,i)=>r.set(x,i*n));
  return{r,sym,ad:ad||[]};
}
onmessage=async e=>{
  const m=e.data;
  try{
    if(m.blobs){blobs=m.blobs;ort=await direct(bytes);await need(m.first);bytes[m.first]&&ort({op:'load',model:m.first});postMessage({ok:{}});return}
    const o=await(m.kind==='seg'?seg(m):staff(m));postMessage({ok:o},[o.r.buffer]);
  }catch(x){if(held)ort.free(held);held=null;postMessage({err:String(x?.message||x)})}
};
