/* Naraxus : salles en ligne. Tous les joueurs d'une salle voient et modifient la Vie de Naraxus,
   la Vie des héros et les jetons posés sur Naraxus.
   Même mécanique que la page Versus : état en cellules « dernier écrivain gagnant » (compteur de Lamport),
   transport pair à pair WebRTC (versus/p2p.js, relais MQTT publics pour se trouver, relais TURN si besoin).
   Personne n'est hôte : la salle existe tant qu'un joueur garde la page ouverte.
   Rien n'est chargé tant qu'on n'ouvre pas le menu Salle (ou qu'on n'était pas déjà dans une salle). */
(function(){
'use strict';
const $=id=>document.getElementById(id);
const LSget=k=>{ try{ return localStorage.getItem(k); }catch(e){ return null; } };
const LSset=(k,v)=>{ try{ localStorage.setItem(k,v); }catch(e){} };
const LSdel=k=>{ try{ localStorage.removeItem(k); }catch(e){} };
const U=(k,fb,vars)=>{ let s=typeof UI==='function'?UI(k,fb):fb; if(vars) Object.keys(vars).forEach(n=>{ s=s.split('{'+n+'}').join(vars[n]); }); return s; };
const PREF='dtdb.naraRoom', BAK='dtdb.naraRoomBak', CTX='dtdb.naraCells.';
const ALPHA='ABCDEFGHJKMNPQRSTUVWXYZ23456789', CL=6;
const rid=n=>{ let s=''; for(let i=0;i<n;i++) s+=ALPHA[Math.random()*ALPHA.length|0]; return s; };
const fnv=s=>{ let x=0x811c9dc5; for(let i=0;i<s.length;i++){ x^=s.charCodeAt(i); x=Math.imul(x,0x01000193); } return x>>>0; };
const ME={peer:rid(8)};
const clampI=(v,a,b)=>Math.max(a,Math.min(b,Math.round(v)));

/* ================= état partagé : cellules {v,l,p} ================= */
const hooks={cell:null};
const Store=(function(){
  let cells=new Map(), lam=0, ctx='', pt=null;
  const subs=[], KEY_RE=/^[a-z0-9_.\-]{1,48}$/;
  const cmp=(a,b)=>a.l!==b.l?a.l-b.l:(a.p<b.p?-1:a.p>b.p?1:0);
  const fire=(keys,remote)=>subs.forEach(f=>{ try{ f(keys,remote); }catch(e){ console.error(e); } });
  const get=(k,d)=>{ const c=cells.get(k); return c===undefined?d:c.v; };
  function set(k,v){
    const c=cells.get(k); if(c&&c.v===v) return false;
    const n={v:v,l:++lam,p:ME.peer}; cells.set(k,n); persistSoon(); fire([k],false);
    if(hooks.cell) hooks.cell(k,n); return true;
  }
  function merge(list){
    const ch=[];
    for(const e of list){
      if(!Array.isArray(e)||e.length<4) continue;
      const k=e[0], v=e[1], l=e[2], p=e[3];
      if(typeof k!=='string'||!KEY_RE.test(k)||typeof v!=='string'||v.length>1200) continue;
      if(!Number.isInteger(l)||l<0||l>1e9||typeof p!=='string'||p.length>16) continue;
      const n={v:v,l:l,p:p}, c=cells.get(k);
      if(l>lam) lam=l;
      if(!c||cmp(n,c)>0){ cells.set(k,n); ch.push(k); }
    }
    if(ch.length){ persistSoon(); fire(ch,true); }
    return ch.length;
  }
  const snapshot=()=>{ const out=[]; cells.forEach((c,k)=>out.push([k,c.v,c.l,c.p])); return out; };
  function digest(){ let s=0; cells.forEach((c,k)=>{ s=(s+fnv(k+'|'+c.l+'|'+c.p))>>>0; }); return s.toString(36)+'.'+cells.size; }
  function persistSoon(){ clearTimeout(pt); pt=setTimeout(persist,350); }
  function persist(){ if(!ctx) return; try{ LSset(CTX+ctx,JSON.stringify({c:snapshot(),l:lam})); }catch(e){} }
  function load(c){
    clearTimeout(pt); ctx=c; cells=new Map(); lam=0;
    let o=null; try{ o=JSON.parse(LSget(CTX+c)||'null'); }catch(e){}
    if(o&&Array.isArray(o.c)){ merge0(o.c); }
  }
  function merge0(list){ list.forEach(e=>{ if(Array.isArray(e)&&e.length>=4&&typeof e[0]==='string'&&KEY_RE.test(e[0])&&typeof e[1]==='string'){ cells.set(e[0],{v:e[1],l:e[2],p:e[3]}); if(e[2]>lam) lam=e[2]; } }); }
  function drop(){ clearTimeout(pt); if(ctx) LSdel(CTX+ctx); ctx=''; cells=new Map(); lam=0; }
  return {get,set,merge,snapshot,digest,load,drop,flush:persist,keys:()=>[...cells.keys()],onChange:f=>subs.push(f),size:()=>cells.size};
})();

/* ================= lecture / écriture de l'écran Naraxus ================= */
const barKey=w=>'bar.'+(w==='ally'?'ally':'boss');
function parseBar(str){
  if(typeof str!=='string'||!str) return null;
  let o; try{ o=JSON.parse(str); }catch(e){ return null; }
  if(!o||typeof o!=='object'||!Number.isFinite(o.m)||o.m<1||o.m>300||!Number.isFinite(o.c)) return null;
  const h=Array.isArray(o.h)?o.h.filter(e=>Array.isArray(e)&&Number.isFinite(e[0])&&Number.isFinite(e[1])).slice(0,60).map(e=>[clampI(e[0],-999,999),clampI(e[1],0,999)]):[];
  return {i:Number.isFinite(o.i)?clampI(o.i,-1,9):0,m:clampI(o.m,1,300),c:clampI(o.c,0,310),o:o.o?1:0,h:h};
}
function parseTok(k,str){
  if(typeof str!=='string'||!str) return null;
  const a=str.split('|'); if(a.length<4) return null;
  const id=a[0], x=+a[1], y=+a[2], z=+a[3];
  if(!(DATA.tokens&&DATA.tokens[id]&&DATA.tokens[id].icon)||!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z)) return null;
  return {k:k.slice(3),id:id,x:clampI(x,0,10000)/10000,y:clampI(y,0,10000)/10000,z:clampI(z,0,1e9)};
}
const tokList=()=>{ const L=[]; Store.keys().forEach(k=>{ if(k.slice(0,3)==='tk.'){ const t=parseTok(k,Store.get(k,'')); if(t) L.push(t); } }); L.sort((a,b)=>a.z-b.z||(a.k<b.k?-1:1)); return L; };
let applying=false;
function applyKeys(keys){
  applying=true;
  try{
    const all=keys.indexOf('*')>=0;
    if(all||keys.indexOf('bar.boss')>=0) NHP.remote('boss',parseBar(Store.get('bar.boss','')));
    if(all||keys.indexOf('bar.ally')>=0) NHP.remote('ally',parseBar(Store.get('bar.ally','')));
    if(all||keys.some(k=>k.slice(0,3)==='tk.')) NTK.sync(tokList());
  }finally{ applying=false; }
}
let dirty=new Set(), dirtyT=0;
Store.onChange((keys,remote)=>{
  if(!remote) return;
  keys.forEach(k=>dirty.add(k));
  if(!dirtyT) dirtyT=setTimeout(()=>{ dirtyT=0; const k=[...dirty]; dirty=new Set(); applyKeys(k); },60);
});

/* ce qu'ils envoient à la salle (appelé par la Vie et les jetons de Naraxus) */
let want=false, tkc=0;
const API={
  bar(w,o){ if(!want||applying) return; Store.set(barKey(w),o?JSON.stringify({i:o.i,m:o.m,c:o.c,o:o.o,h:o.h}):''); },
  tok(p){
    if(!want||applying) return;
    if(!p.k) p.k=ME.peer.slice(0,4).toLowerCase()+(++tkc).toString(36)+Date.now().toString(36).slice(-3);
    Store.set('tk.'+p.k,p.id+'|'+Math.round(p.x*1e4)+'|'+Math.round(p.y*1e4)+'|'+Math.round(p.z||0));
  },
  tokDel(p){ if(!want||applying||!p.k) return; Store.set('tk.'+p.k,''); }
};

/* ================= réseau ================= */
const Net=(function(){
  let apiP=null, room=null, code='', status='off', conn=false, others=[], session=0, unsubs=[], digT=null, helloT=[], gotSnap=false, err='';
  const snapTimers=new Map(), outQ=[], pend=new Map(); let pump=null, flushT=null;
  function loadScript(src){ return new Promise((res,rej)=>{ const s=document.createElement('script'); s.src=src; s.async=true; s.onload=()=>res(); s.onerror=()=>rej(new Error(src)); document.head.appendChild(s); }); }
  function getApi(){
    if(!apiP) apiP=(async()=>{
      try{
        if(!window.DTVS_P2P){
          window.DTVS_CFG=Object.assign({lib:'versus/vendor/trystero-mqtt.min.js'},window.DTVS_CFG||{});
          await loadScript('versus/config.js?v=141'); await loadScript('versus/p2p.js?v=141');
        }
      }catch(e){}
      return (window.DTVS_P2P&&window.DTVS_P2P.ok())?window.DTVS_P2P:null;
    })();
    apiP.then(a=>{ if(!a) apiP=null; });
    return apiP;
  }
  const genCode=()=>rid(CL);
  function kick(){ if(pump) return; pump=setInterval(()=>{ if(!outQ.length){ clearInterval(pump); pump=null; return; } const m=outQ.shift(); if(room&&conn){ try{ room.emit(m[0],m[1]).catch(()=>{}); }catch(e){} } },210); }
  function send(topic,data){ if(!room||!conn) return; if(outQ.length>60) outQ.shift(); outQ.push([topic,data]); kick(); }
  function pack(items){
    const out=[]; let cur=[], len=140;
    items.forEach(it=>{ const l=JSON.stringify(it).length+1; if(len+l>3200&&cur.length){ out.push(cur); cur=[]; len=140; } cur.push(it); len+=l; });
    if(cur.length) out.push(cur); return out;
  }
  function flush(){
    flushT=null; if(!pend.size) return; const items=[]; pend.forEach((c,k)=>items.push([k,c.v,c.l,c.p])); pend.clear();
    pack(items).forEach(c=>send('cells',{r:code,p:ME.peer,c:c}));
  }
  hooks.cell=(k,c)=>{ if(!room) return; pend.set(k,c); if(!flushT) flushT=setTimeout(flush,100); };
  function sendSnapshot(key){
    const msgs=pack(Store.snapshot()).map(c=>({r:code,p:ME.peer,s:1,c:c}));
    if(msgs.length&&key) msgs[0].a=key; msgs.forEach(m=>send('cells',m));
  }
  function respond(key){
    if(snapTimers.has(key)) return;
    snapTimers.set(key,setTimeout(()=>{ snapTimers.delete(key); sendSnapshot(key); },90+Math.random()*700));
  }
  const onCells=tok=>msg=>{
    if(tok!==session||msg.sameTab) return; const d=msg.data; if(!d||typeof d!=='object'||d.r!==code) return;
    if(typeof d.a==='string'&&snapTimers.has(d.a)){ clearTimeout(snapTimers.get(d.a)); snapTimers.delete(d.a); }
    if(d.s) gotSnap=true;
    if(Array.isArray(d.c)) Store.merge(d.c.slice(0,200));
  };
  const onSync=tok=>msg=>{
    if(tok!==session||msg.sameTab) return; const d=msg.data; if(!d||typeof d!=='object'||d.r!==code) return;
    if(d.t==='hello'&&typeof d.h==='string') respond('h:'+d.h.slice(0,8));
    else if(d.t==='dg'&&typeof d.d==='string'&&d.d!==Store.digest()) respond('dg:'+String(d.p||'').slice(0,10)+':'+d.d.slice(0,14));
  };
  const onPeers=tok=>ch=>{
    if(tok!==session) return;
    others=ch.peers.filter(p=>!p.isMe&&p.kind==='viewer'&&p.presence&&p.presence.r===code);
    if(!gotSnap&&ch.joined.some(p=>!p.isMe&&p.presence&&p.presence.r===code)) send('sync',{r:code,t:'hello',h:rid(5),p:ME.peer});
    paint();
  };
  const onConn=tok=>c=>{
    if(tok!==session) return; const was=conn; conn=!!c; status=conn?'on':'connecting'; paint();
    if(conn&&!was){ identity(); hello(); }
  };
  const onErr=tok=>e=>{
    if(tok!==session||!e) return;
    if(['not_granted','revoked','capability_removed','capability_disabled','transform_error','relay_failed'].indexOf(e.code)>=0){ status='unavailable'; teardown(); paint(); }
  };
  function hello(){
    helloT.forEach(clearTimeout); helloT=[]; gotSnap=false; const id=rid(5);
    [500,2300,6000].forEach(ms=>helloT.push(setTimeout(()=>{ if(!gotSnap) send('sync',{r:code,t:'hello',h:id,p:ME.peer}); },ms)));
  }
  function identity(){ if(!room) return; try{ room.presence({r:code,n:'Naraxus'}).catch(()=>{}); }catch(e){} }
  function teardown(){
    session++; unsubs.forEach(f=>{ try{ f(); }catch(e){} }); unsubs=[];
    helloT.forEach(clearTimeout); helloT=[]; clearInterval(digT); digT=null; clearInterval(pump); pump=null; outQ.length=0; pend.clear(); clearTimeout(flushT); flushT=null;
    snapTimers.forEach(t=>clearTimeout(t)); snapTimers.clear();
    if(room){ try{ room.presence({r:null,n:null}).catch(()=>{}); }catch(e){} if(typeof room.leave==='function'){ try{ room.leave().catch(()=>{}); }catch(e){} } }
    room=null; conn=false; others=[];
  }
  async function start(){
    teardown(); if(!want||!code){ paint(); return; }
    status='connecting'; paint(); const my=session, c0=code;
    const api=await getApi(); if(my!==session||!want) return;
    if(!api){ status='unavailable'; paint(); return; }
    let rm=null;
    try{ rm=await api.join('dtna-'+c0.toLowerCase()); }catch(e){ if(my===session&&want){ status='unavailable'; paint(); } return; }
    if(my!==session||!want||c0!==code){ if(rm&&rm.leave){ try{ rm.leave(); }catch(e){} } return; }
    room=rm;
    const tok=my;
    unsubs=[rm.on('cells',onCells(tok),onErr(tok)),rm.on('sync',onSync(tok),onErr(tok)),rm.onPeers(onPeers(tok),onErr(tok)),rm.onConnection(onConn(tok),onErr(tok))];
    conn=!!rm.connected(); status=conn?'on':'connecting'; identity(); if(conn) hello(); paint();
    digT=setInterval(()=>{ if(conn) send('sync',{r:code,t:'dg',d:Store.digest(),p:ME.peer}); },12000);
  }
  return {
    start, teardown, getApi, genCode,
    get code(){ return code; }, set code(c){ code=c; },
    status:()=>status, others:()=>others, live:()=>!!room&&conn, err:()=>err, setErr:e=>{ err=e; }, setStatus:s=>{ status=s; }
  };
})();

/* ================= entrer / sortir d'une salle ================= */
function backup(){ try{ LSset(BAK,JSON.stringify({b:NHP.dump(),t:NTK.dump()})); }catch(e){} }
function restore(){
  let o=null; try{ o=JSON.parse(LSget(BAK)||'null'); }catch(e){} LSdel(BAK);
  applying=true;
  try{
    NHP.remote('boss',o&&parseBar(JSON.stringify(o.b&&o.b.boss))||null); NHP.remote('ally',o&&parseBar(JSON.stringify(o.b&&o.b.ally))||null);
    NTK.sync(((o&&o.t)||[]).filter(t=>t&&DATA.tokens[t.id]).map(t=>({k:null,id:t.id,x:+t.x||0,y:+t.y||0,z:0})).map((t,i)=>{ t.z=i+1; return t; }));
  }finally{ applying=false; }
}
function seedFromScreen(){
  const d=NHP.dump(); API.bar('boss',d.boss); API.bar('ally',d.ally);
  NTK.live().forEach(p=>API.tok(p)); /* les jetons de l'écran reçoivent leur clé de salle : pas de clignotement */
}
async function enable(c,seed){
  c=String(c||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,CL);
  if(c.length<4) return false;
  Net.setErr(''); paint();
  const api=await Net.getApi();
  if(!api){ Net.setErr(U('nara:room:unavail','Impossible de joindre le réseau des salles. Vérifie ta connexion Internet (ou ton pare-feu) et réessaie.')); paint(); return false; }
  const was=want;
  if(was){ Net.teardown(); Store.flush(); } else backup();
  want=true; Net.code=c; LSset(PREF,JSON.stringify({on:true,code:c}));
  Store.load(c);
  if(was||!seed){ /* on adopte l'état de la salle : l'écran d'avant est mis de côté (retrouvé en quittant) */
    applyKeys(['*']);
  }
  if(seed&&!was){ seedFromScreen(); applyKeys(['*']); }
  Net.start(); paint(); return true;
}
function disable(){
  if(!want) return;
  Net.teardown(); want=false; Net.setStatus('off'); LSdel(PREF); Store.flush(); Store.drop();
  restore(); paint();
}

/* ================= fenêtre Salle ================= */
let popOpen=false;
function statusText(){
  const st=Net.status();
  if(!want) return Net.err()||U('nara:room:off','Hors ligne. Cet écran reste local.');
  if(st==='unavailable') return U('nara:room:unavail','Impossible de joindre le réseau des salles. Vérifie ta connexion Internet (ou ton pare-feu) et réessaie.');
  if(st==='connecting') return U('nara:room:connecting','Connexion à la salle {c}…',{c:Net.code});
  const n=Net.others().length+1;
  return n>1?U('nara:room:onN','Salle {c} · {n} joueurs connectés',{c:Net.code,n:n}):U('nara:room:on1','Salle {c} · 1 joueur connecté',{c:Net.code});
}
function paint(){
  const btn=$('nararoom'); if(!btn) return;
  const on=want&&Net.status()==='on', n=Net.others().length+1;
  btn.classList.toggle('on',want&&Net.status()!=='unavailable');
  btn.setAttribute('aria-pressed',String(want));
  btn.textContent=U('nara:room:btn','Salle')+(on?' · '+n:'');
  btn.title=statusText();
  const st=$('nroomst'); if(st){ st.textContent=statusText(); st.classList.toggle('bad',(want&&Net.status()==='unavailable')||(!want&&!!Net.err())); }
  const off=$('nroomoff'), onp=$('nroomon'); if(off) off.hidden=want; if(onp) onp.hidden=!want;
  const cd=$('nroomcode'); if(cd) cd.textContent=want?Net.code:'';
}
function openPop(){
  const pop=$('nroom'); if(!pop) return; popOpen=true; paint();
  pop.hidden=false; requestAnimationFrame(()=>pop.classList.add('on'));
  Net.getApi(); /* charge le transport pendant que le joueur lit */
  setTimeout(()=>{ const i=$('nroomin'); if(i&&!want&&window.matchMedia&&matchMedia('(pointer:fine)').matches) i.focus({preventScroll:true}); },160);
}
function closePop(){ const pop=$('nroom'); if(!pop) return; popOpen=false; pop.classList.remove('on'); setTimeout(()=>{ if(!pop.classList.contains('on')) pop.hidden=true; },200); }

function bindUi(){
  const btn=$('nararoom'); if(!btn) return;
  btn.addEventListener('click',()=>{ popOpen?closePop():openPop(); });
  $('nroomclose').addEventListener('click',closePop);
  $('nroom').addEventListener('click',e=>{ if(e.target===$('nroom')) closePop(); });
  $('nroomcreate').addEventListener('click',()=>{ enable(Net.genCode(),true); });
  const inp=$('nroomin'), join=()=>{
    const c=inp.value.toUpperCase().replace(/[^A-Z0-9]/g,'');
    if(c.length<4){ Net.setErr(U('nara:room:badcode','Code invalide : 4 à 6 lettres ou chiffres.')); paint(); inp.focus(); return; }
    enable(c,false).then(ok=>{ if(ok) inp.value=''; });
  };
  $('nroomjoin').addEventListener('click',join);
  inp.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); join(); } });
  inp.addEventListener('input',()=>{ inp.value=inp.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,CL); if(Net.err()){ Net.setErr(''); paint(); } });
  $('nroomleave').addEventListener('click',()=>{ disable(); });
  const cp=$('nroomcopy');
  cp.addEventListener('click',()=>{
    const c=Net.code, done=()=>{ cp.textContent=U('nara:room:copied','Code copié'); setTimeout(()=>{ cp.textContent=U('nara:room:copy','Copier le code'); },1600); };
    try{ navigator.clipboard.writeText(c).then(done,()=>{ const r=document.createRange(); r.selectNodeContents($('nroomcode')); const s=getSelection(); s.removeAllRanges(); s.addRange(r); }); }catch(e){}
  });
}

function boot(){
  bindUi();
  let p=null; try{ p=JSON.parse(LSget(PREF)||'null'); }catch(e){}
  if(p&&p.on&&/^[A-Z0-9]{4,6}$/.test(p.code||'')){
    want=true; Net.code=p.code; Store.load(p.code); applyKeys(['*']); paint(); Net.start();
  }else paint();
}

window.NaraRoom={
  bar:API.bar, tok:API.tok, tokDel:API.tokDel,
  esc(){ if(popOpen){ closePop(); return true; } return false; },
  refresh(){ paint(); const cp=$('nroomcopy'); if(cp&&cp.textContent!==U('nara:room:copied','Code copié')) cp.textContent=U('nara:room:copy','Copier le code'); },
  live:()=>Net.live(), wanted:()=>want, code:()=>Net.code
};
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
})();
