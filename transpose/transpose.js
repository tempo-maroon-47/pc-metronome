// 악보(MusicXML)의 음, 조표, 임시표, 코드 이름을 함께 옮긴다.
// 음이름을 5도권 위의 한 점(파=0 도=1 솔=2 … , 올림표 하나에 +7)으로 보면 조옮김은 같은 수를 더하는 일이 된다.
const FIFTH='FCGDAEB', SEMI={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
const mod=(a,n)=>((a%n)+n)%n;
const kid=(e,t)=>{for(const c of e.children)if(c.tagName===t)return c;return null};
const val=(e,t)=>kid(e,t)?.textContent.trim();
const num=(e,t,d=0)=>{const v=parseFloat(val(e,t));return Number.isFinite(v)?v:d};
const keyAlter=(step,f)=>{const i=FIFTH.indexOf(step);return f>0?(i<f?1:0):(6-i<-f?-1:0)};
const normKey=f=>f>7?f-12:f<-7?f+12:f;

function shiftName(step,alter,d){
  const whole=Math.round(alter);let p=FIFTH.indexOf(step)+7*whole+d;
  while(p>20)p-=12;while(p<-14)p+=12; // 겹올림·겹내림보다 복잡한 이름은 피한다
  return{step:FIFTH[mod(p,7)],alter:Math.floor(p/7)+(alter-whole)};
}
const midiOf=(s,a,o)=>12*(o+1)+SEMI[s]+a;

function setKid(e,tag,v,before){
  let c=kid(e,tag);
  if(v===null){c?.remove();return}
  if(!c){c=e.ownerDocument.createElement(tag);const ref=[...e.children].find(x=>before.includes(x.tagName));e.insertBefore(c,ref||null)}
  c.textContent=v;return c;
}
const AFTER_ACC=['time-modification','stem','notehead','notehead-text','staff','beam','notations','lyric','play','listen'];
const ACC={'-2':'flat-flat','-1':'flat','0':'natural','1':'sharp','2':'double-sharp'};

function info(doc){ // 첫 조표, 음역
  let f=null,mode=null,lo=null,hi=null;
  for(const part of doc.documentElement.children){
    if(part.tagName!=='part'||!part.querySelector('pitch'))continue;
    if(f===null){const k=part.querySelector('attributes>key');f=k?num(k,'fifths'):0;mode=k?val(k,'mode')||null:null}
    for(const p of part.querySelectorAll('pitch')){
      const n={step:val(p,'step'),alter:num(p,'alter'),oct:num(p,'octave')};n.midi=midiOf(n.step,n.alter,n.oct);
      if(!lo||n.midi<lo.midi)lo=n;if(!hi||n.midi>hi.midi)hi=n;
    }
  }
  return{fifths:f??0,mode,lo,hi};
}

function transposeScore(src,semis,d){ // semis 반음 수, d 조표 변화(7*semis와 12로 나눈 나머지가 같아야 한다)
  const doc=src.cloneNode(true);
  if(!semis&&!d)return doc;
  for(const part of doc.documentElement.children){
    if(part.tagName!=='part'||!part.querySelector('pitch'))continue;
    const first=kid(part,'measure');
    if(first&&!part.querySelector('attributes>key')){ // 조표가 없으면 다장조로 본다
      let at=kid(first,'attributes');if(!at){at=doc.createElement('attributes');first.prepend(at)}
      const k=doc.createElement('key'),x=doc.createElement('fifths');x.textContent='0';k.append(x);
      const dv=kid(at,'divisions');dv?dv.after(k):at.prepend(k);
    }
    let shift=d;const sig={}; // 보표별 현재 조표
    for(const m of part.children){
      if(m.tagName!=='measure')continue;
      let t=0,onset=0;const ev=[];
      for(const e of [...m.children]){
        const tag=e.tagName;
        if(tag==='attributes'){
          for(const k of e.children){
            if(k.tagName!=='key'||!kid(k,'fifths'))continue;
            const old=num(k,'fifths'),nw=normKey(old+d);shift=nw-old;
            setKid(k,'cancel',null);kid(k,'fifths').textContent=nw;
            ev.push({t,o:-1,key:nw,staff:k.getAttribute('number')});
          }
        }else if(tag==='backup')t-=num(e,'duration');
        else if(tag==='forward')t+=num(e,'duration');
        else if(tag==='harmony'){
          for(const r of['root','bass'])for(const h of e.querySelectorAll(r)){
            const n=shiftName(val(h,r+'-step'),num(h,r+'-alter'),shift);
            kid(h,r+'-step').textContent=n.step;kid(h,r+'-step').removeAttribute('text');
            setKid(h,r+'-alter',n.alter||null,['bass-separator']);
          }
        }else if(tag==='note'){
          const chord=kid(e,'chord'),grace=kid(e,'grace');
          if(!chord)onset=t;
          const p=kid(e,'pitch');
          if(p){
            const a=num(p,'alter'),o=num(p,'octave'),s=val(p,'step'),n=shiftName(s,a,shift);
            const oct=Math.round((midiOf(s,a,o)+semis-n.alter-SEMI[n.step])/12)-1;
            kid(p,'step').textContent=n.step;kid(p,'octave').textContent=oct;
            setKid(p,'alter',n.alter||null,['octave']);
            ev.push({t:onset,o:ev.length,note:e,step:n.step,alter:n.alter,oct,staff:val(e,'staff')||'1'});
            const st=kid(e,'stem');if(st&&/up|down/.test(st.textContent))st.remove();
          }
          if(!chord&&!grace)t+=num(e,'duration');
        }
      }
      ev.sort((a,b)=>a.t-b.t||a.o-b.o);
      let seen={};
      for(const x of ev){
        if(x.key!==undefined){if(x.staff)sig[x.staff]=x.key;else{for(const k in sig)delete sig[k];sig.all=x.key}seen={};continue}
        const id=x.staff+x.step+x.oct,cur=seen[id]??keyAlter(x.step,sig[x.staff]??sig.all??0);
        const old=kid(x.note,'accidental'),polite=old&&(old.getAttribute('cautionary')==='yes'||old.getAttribute('parentheses')==='yes');
        const held=[...x.note.children].some(c=>c.tagName==='tie'&&c.getAttribute('type')==='stop');
        if(x.alter!==cur&&!held||polite)setKid(x.note,'accidental',ACC[x.alter]??'natural',AFTER_ACC);
        else setKid(x.note,'accidental',null);
        if(!held)seen[id]=x.alter;
      }
    }
  }
  return doc;
}
