// 내 악보함. 저장한 악보는 이 브라우저의 IndexedDB에만 두고 어디로도 보내지 않는다.
{
let db,cur=null,gone=null; // cur: 지금 열린 악보의 저장 번호, gone: 방금 지운 악보(되돌리기용)
const done=q=>new Promise((ok,no)=>{q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});
const connect=()=>db??=new Promise((ok,no)=>{const q=indexedDB.open('transpose-library',1);q.onupgradeneeded=()=>q.result.createObjectStore('scores',{keyPath:'id'});q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)}).catch(e=>{db=null;throw e});
const store=async mode=>(await connect()).transaction('scores',mode).objectStore('scores');
const all=async()=>(await done((await store('readonly')).getAll())).sort((a,b)=>b.at-a.at);
const get=async id=>done((await store('readonly')).get(id));
const put=async r=>{const s=await store('readwrite'),t=s.transaction;s.put(r);await new Promise((ok,no)=>{t.oncomplete=ok;t.onerror=t.onabort=()=>no(t.error)})};
const del=async id=>done((await store('readwrite')).delete(id));
function note(t,act,fn){const p=$('libmsg');p.textContent=t;if(act){const b=document.createElement('button');b.textContent=act;b.onclick=fn;p.append(' ',b)}}
const why=e=>e?.name==='QuotaExceededError'?'저장 공간이 모자랍니다. 쓰지 않는 악보를 지운 뒤 다시 저장해 주세요.':'악보함을 쓸 수 없습니다. 시크릿 창이라면 일반 창에서 열어 주세요.';

async function small(b){ // 비교용 사진은 작게 줄여 공간을 아낀다
  const m=await createImageBitmap(b),s=Math.min(1,1800/Math.max(m.width,m.height)),c=document.createElement('canvas');
  c.width=Math.round(m.width*s);c.height=Math.round(m.height*s);c.getContext('2d').drawImage(m,0,0,c.width,c.height);
  return new Promise(r=>c.toBlob(r,'image/jpeg',.8));
}
function rename(n){
  file=n;
  for(const d of new Set([full,src])){const r=d.documentElement,m=kid(r,'movement-title');if(m)m.textContent=n;
    let w=kid(r,'work');if(w||!m){if(!w){w=d.createElement('work');r.prepend(w)}setKid(w,'work-title',n,['opus'])}}
  refresh();
}
$('title').onchange=()=>{const n=$('title').value.trim();if(n)rename(n);else $('title').value=file};
$('title').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('title').blur();$('keep').click()}};
$('keep').onclick=async()=>{
  if(busy)return;const b=$('keep');b.disabled=true;
  try{
    const n=$('title').value.trim()||file;if(n!==file)rename(n);
    const old=cur&&await get(cur),id=old?cur:crypto.randomUUID();
    const r={id,name:n,at:Date.now(),key:keyName(target,base.mode),xml:new XMLSerializer().serializeToString(full),odd:[...odd],
      set:{from:$('from').value,to:$('to').value,semis,target,part:$('part').value,size:$('size').value,bars:$('bars').value},pics:old?old.pics:await Promise.all(pics.map(small))};
    await put(r);cur=id;navigator.storage?.persist?.().catch(()=>{});
    await list();note(old?'바뀐 내용으로 다시 저장했습니다.':'이 기기에 저장했습니다.');
  }catch(e){console.error(e);note(why(e))}
  b.disabled=false;
};
async function load(id){
  if(busy)return;
  try{
    const r=await get(id);if(!r){await list();return note('이미 지운 악보입니다.')}
    const d=parse(r.xml),s=r.set||{};file=r.name;say('');setPhotos(r.pics||[]);odd=new Set(r.odd||[]);cur=id;
    for(const k of['from','to','size'])if([...$(k).options].some(o=>o.value===s[k]))$(k).value=s[k];
    setBars(s.bars);
    show('t');use(d);
    if(s.part&&[...$('part').options].some(o=>o.value===s.part)){$('part').value=s.part;pick(s.part)}
    semis=+s.semis||0;target=Number.isInteger(s.target)?s.target:null;refresh();
    await list();note('');
  }catch(e){console.error(e);note(e.name==='Error'?e.message:why(e))}
}
async function list(){
  const a=await all();
  $('shelf').replaceChildren(...a.map(r=>{
    const li=document.createElement('li'),o=document.createElement('button'),n=document.createElement('b'),m=document.createElement('span'),x=document.createElement('button');
    n.textContent=r.name;m.textContent=`${r.key.split(' 또는 ')[0]}, ${new Date(r.at).toLocaleDateString('ko-KR',{month:'long',day:'numeric'})}`;
    o.append(n,m);o.className='o';if(r.id===cur)o.setAttribute('aria-current','true');o.onclick=()=>load(r.id);
    x.textContent='삭제';x.setAttribute('aria-label',`${r.name} 삭제`);
    x.onclick=async()=>{try{gone=await get(r.id);await del(r.id);if(cur===r.id)cur=null;await list();const g=gone;note(`"${r.name}"을 지웠습니다.`,'되돌리기',async()=>{await put(g);await list();note('되돌렸습니다.')})}catch(e){note(why(e))}};
    li.append(o,x);return li;
  }));
  $('none').hidden=a.length>0;$('out').disabled=!a.length;
}
const toURL=b=>new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(b)});
$('out').onclick=async()=>{ // 다른 기기로 옮기거나 보관할 파일 하나로 묶는다
  try{
    if(INAPP)return note('이 앱 안에서는 파일을 저장할 수 없습니다. 크롬이나 사파리의 악보함에서 백업해 주세요.');
    const a=await all(),parts=['{"app":"transpose-library","v":1,"items":['];
    for(const[i,r]of a.entries())parts.push((i?',':'')+JSON.stringify({...r,pics:await Promise.all((r.pics||[]).map(toURL))}));
    parts.push(']}');const d=new Date(),z=n=>String(n).padStart(2,'0');
    await save(`악보함 백업 ${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}.json`,new Blob(parts,{type:'application/json'}));
    note(`악보 ${a.length}개를 백업 파일로 저장했습니다.`);
  }catch(e){note(why(e))}
};
window.importShelf=async f=>{
  let j;try{j=JSON.parse(await f.text());if(j.app!=='transpose-library'||!Array.isArray(j.items))throw 0}catch{return note('악보함 백업 파일이 아닙니다.')}
  let n=0,same=0,bad=0;
  try{
    for(const r of j.items){
      try{if(typeof r.id!=='string'||typeof r.name!=='string'||typeof r.key!=='string'||!Number.isFinite(r.at))throw 0;parse(r.xml)}catch{bad++;continue}
      const old=await get(r.id);if(old&&old.at>=r.at){same++;continue}
      const p=[];for(const u of r.pics||[])if(/^data:image\/jpeg;base64,/.test(u))p.push(await(await fetch(u)).blob());
      await put({id:r.id,name:r.name,at:r.at,key:r.key,xml:r.xml,odd:Array.isArray(r.odd)?r.odd.map(String):[],set:r.set||{},pics:p});n++;
    }
    await list();note(`악보 ${n}개를 불러왔습니다.${same?` 이미 있는 ${same}개는 그대로 두었습니다.`:''}${bad?` ${bad}개는 손상되어 읽지 못했습니다.`:''}`);
  }catch(e){await list().catch(()=>{});note(why(e))}
};
$('in').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)importShelf(f)};
window.newScore=()=>{cur=null;note('');document.querySelector('#shelf [aria-current]')?.removeAttribute('aria-current')};
if(window.claude?.use)$('lib').hidden=true;else list().catch(e=>note(why(e)));
unlink();
}
