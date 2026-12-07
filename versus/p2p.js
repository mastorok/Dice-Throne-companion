/* Dice Throne Versus : transport pair à pair (WebRTC) pour jouer en ligne hors de claude.ai.
   Même interface que la capacité `room` de claude.ai : join(nom) rend une salle avec
   on, emit, presence, onPeers, onConnection, connected, leave.
   La signalisation passe par des brokers MQTT publics (bibliothèque Trystero, vendor/) ;
   une fois les navigateurs reliés, les données de jeu circulent directement de l'un à l'autre.
   Personne n'est hôte : la salle existe tant qu'au moins un joueur garde la page ouverte. */
(function(){
'use strict';
const CFG0={ appId:'dicethrone-companion-versus-1', lib:'vendor/trystero-mqtt.min.js', relayUrls:null, rtcConfig:null, turnConfig:null, openTimeoutMs:20000 };
const cfg=()=>Object.assign({},CFG0,window.DTVS_CFG||{});
const TOPICS={cells:1,sync:1};
const PKEYS=['r','n','s','c','a','x','y','wx','wy','v','k'];
/* --- suivi des connexions WebRTC créées par la bibliothèque : sert au diagnostic (signalisation OK mais liaison directe en échec ?) --- */
const NativePC=typeof RTCPeerConnection==='function'?RTCPeerConnection:null, PCS=[];
if(NativePC){
  const W=function(){ const pc=new NativePC(...arguments); const rec={t:Date.now(),ice:'new',conn:'new',neg:false,tn:0,cand:{host:0,srflx:0,relay:0,prflx:0}}; let sawOffer=false; PCS.push(rec); if(PCS.length>150) PCS.shift();
    pc.addEventListener('iceconnectionstatechange',()=>{ rec.ice=pc.iceConnectionState; });
    pc.addEventListener('connectionstatechange',()=>{ rec.conn=pc.connectionState; });
    /* neg : une offre/réponse a été échangée avec un autre joueur (les connexions « de réserve » créées d'avance n'en ont pas) */
    pc.addEventListener('signalingstatechange',()=>{ if(pc.signalingState!=='stable') sawOffer=true; else if(sawOffer&&!rec.neg){ rec.neg=true; rec.tn=Date.now(); } });
    pc.addEventListener('icecandidate',e=>{ const m=e.candidate&&/ typ (\w+)/.exec(e.candidate.candidate); if(m&&rec.cand[m[1]]!=null) rec.cand[m[1]]++; });
    return pc; };
  W.prototype=NativePC.prototype; Object.setPrototypeOf(W,NativePC); window.RTCPeerConnection=W;
}
const hostOf=u=>{ try{ return new URL(u).host; }catch(e){ return String(u).slice(0,40); } };
/* sonde : ce que ton réseau laisse passer (STUN / TURN) → type de NAT */
async function probe(){
  const out={ok:false,host:0,srflx:[],relay:[],udp:null,turn:false,err:null};
  if(!NativePC){ out.err='webrtc'; return out; }
  const turn=await loadTurn(); out.turn=!!(turn&&turn.length);
  const ice=[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun.cloudflare.com:3478'}].concat(turn||[]);
  let pc; try{
    pc=new NativePC({iceServers:ice}); pc.createDataChannel('probe');
    const done=new Promise(res=>{ const tm=setTimeout(res,7000);
      pc.onicecandidate=e=>{ if(!e.candidate){ clearTimeout(tm); res(); return; } const s=e.candidate.candidate, m=/ (udp|tcp) \d+ (\S+) (\d+) typ (\w+)/i.exec(s); if(!m) return;
        if(m[4]==='host') out.host++; else if(m[4]==='srflx'){ const k=m[2]+':'+m[3]; if(out.srflx.indexOf(k)<0) out.srflx.push(k); } else if(m[4]==='relay') out.relay.push(m[1].toLowerCase()); };
      pc.onicegatheringstatechange=()=>{ if(pc.iceGatheringState==='complete'){ clearTimeout(tm); res(); } }; });
    await pc.setLocalDescription(await pc.createOffer()); await done; out.ok=true;
  }catch(e){ out.err=String(e&&e.message||e).slice(0,80); }
  try{ pc&&pc.close(); }catch(e){}
  out.udp=out.srflx.length>0||out.relay.indexOf('udp')>=0; return out;
}
/* relais TURN : liste fixe (turnConfig) ou récupérée à la demande auprès d'un service (turnApi → tableau iceServers) */
let turnP=null, TURN_RES=null;
/* la réponse du service n'est que des données : on ne garde que des adresses stun:/turn:/turns: et des identifiants texte */
function cleanIce(a){
  if(!Array.isArray(a)) return [];
  return a.slice(0,12).map(s=>{
    if(!s||typeof s!=='object') return null; const u=(Array.isArray(s.urls)?s.urls:[s.urls]).filter(x=>typeof x==='string'&&/^(stun|turns?):[\w.:?=&%-]{3,120}$/i.test(x)).slice(0,8);
    if(!u.length) return null; const o={urls:u};
    if(typeof s.username==='string'&&s.username.length<300) o.username=s.username; if(typeof s.credential==='string'&&s.credential.length<300) o.credential=s.credential; return o;
  }).filter(Boolean);
}
function loadTurn(){
  const c=cfg(); if(c.turnConfig&&c.turnConfig.length){ TURN_RES=c.turnConfig; return Promise.resolve(TURN_RES); }
  if(!c.turnApi||typeof fetch!=='function') return Promise.resolve(null);
  if(turnP) return turnP;
  turnP=Promise.race([ fetch(c.turnApi,{cache:'no-store'}).then(r=>r.ok?r.json():null), new Promise(res=>setTimeout(()=>res(null),3500)) ])
    .then(cleanIce).then(a=>{ if(a.length){ TURN_RES=a; return a; } turnP=null; return null; }).catch(()=>{ turnP=null; return null; });
  return turnP;
}
const active=new Map();   /* nom de salle -> promesse de fin de départ (Trystero refuse deux fois la même salle) */
let libP=null;

function loadLib(){
  if(window.Trystero&&window.Trystero.joinRoom) return Promise.resolve(window.Trystero);
  if(libP) return libP;
  libP=new Promise((res,rej)=>{
    const s=document.createElement('script'); s.src=cfg().lib; s.async=true;
    s.onload=()=>window.Trystero&&window.Trystero.joinRoom?res(window.Trystero):rej(new Error('lib'));
    s.onerror=()=>rej(new Error('lib')); document.head.appendChild(s);
  });
  libP.catch(()=>{ libP=null; });
  return libP;
}
/* présence reçue d'un pair : clés connues seulement, valeurs simples et courtes */
function cleanPresence(p){
  const o={}; if(!p||typeof p!=='object') return o;
  PKEYS.forEach(k=>{
    if(!(k in p)) return; const v=p[k];
    if(v===null) o[k]=null; else if(typeof v==='number'&&isFinite(v)) o[k]=v; else if(typeof v==='string') o[k]=v.slice(0,40);
  });
  return o;
}

async function join(name){
  const T=await loadLib(); name=String(name).slice(0,64);
  if(active.has(name)) await active.get(name);
  const c=cfg(), conf={appId:c.appId}, turn=await loadTurn();
  if(c.relayUrls) conf.relayUrls=c.relayUrls; if(c.rtcConfig) conf.rtcConfig=c.rtcConfig; if(turn) conf.turnConfig=turn;
  const rm=T.joinRoom(conf,name);
  const act=rm.makeAction('dtvs'), send=act[0], recv=act[1];
  const me={id:T.selfId,isMe:true,kind:'viewer',presence:{}};
  const peers=new Map(), subs={cells:new Set(),sync:new Set()}, peerCbs=new Set(), connCbs=new Set(), errCbs=new Set();
  let conn=false, dead=false, acc=null, accT=null; const t0=Date.now();
  const safe=(f,a)=>{ try{ f(a); }catch(e){ try{ console.error(e); }catch(_){} } };
  const view=(joined,left)=>({peers:[me].concat([...peers.values()]),joined:joined||[],left:left||[]});
  const notify=(joined,left)=>{ if(dead) return; const v=view(joined,left); peerCbs.forEach(f=>safe(f,v)); };
  const sendTo=(msg,target)=>{ if(dead) return Promise.resolve(); try{ return Promise.resolve(send(msg,target||null)).catch(()=>{}); }catch(e){ return Promise.resolve(); } };
  const relayOpen=()=>{ try{ return Object.values(T.getRelaySockets()||{}).some(s=>s&&s.readyState===1); }catch(e){ return false; } };
  function updConn(){ const n=relayOpen()||peers.size>0; if(n===conn) return; conn=n; connCbs.forEach(f=>safe(f,conn)); }
  const peerOf=id=>{ let p=peers.get(id); if(!p){ p={id:id,isMe:false,kind:'viewer',presence:{},seen:false}; peers.set(id,p); } return p; };
  function flushPres(){ accT=null; if(!acc) return; const p=acc; acc=null; sendTo({k:'p',p:p}); }

  rm.onPeerJoin(id=>{ if(dead) return; peerOf(id); updConn(); sendTo({k:'p',p:Object.assign({},me.presence)},id); });
  rm.onPeerLeave(id=>{ if(dead) return; const p=peers.get(id); peers.delete(id); updConn(); notify([],p?[p]:[]); });
  recv((m,id)=>{
    if(dead||!m||typeof m!=='object') return;
    if(m.k==='p'){
      const p=peerOf(id), first=!p.seen; p.seen=true; Object.assign(p.presence,cleanPresence(m.p)); notify(first?[p]:[],[]);
    } else if(m.k==='e'&&typeof m.t==='string'&&TOPICS[m.t]){
      const ev={data:m.d,sameTab:false,from:id}; subs[m.t].forEach(f=>safe(f,ev));
    }
  });
  const poll=setInterval(()=>{
    updConn();
    if(!conn&&Date.now()-t0>c.openTimeoutMs) errCbs.forEach(f=>safe(f,{code:'relay_failed',message:'Aucun relais de signalisation joignable.'}));
  },1000);

  const room={
    id:me.id,
    on(topic,cb,errCb){ const s=subs[topic]; if(!s) return ()=>{}; s.add(cb); if(errCb) errCbs.add(errCb); return ()=>{ s.delete(cb); if(errCb) errCbs.delete(errCb); }; },
    emit(topic,data){ if(!TOPICS[topic]) return Promise.reject(new Error('topic')); return sendTo({k:'e',t:topic,d:data}); },
    presence(patch){ const p=cleanPresence(patch); Object.assign(me.presence,p); acc=Object.assign(acc||{},p); if(!accT) accT=setTimeout(flushPres,40); return Promise.resolve(); },
    onPeers(cb,errCb){
      peerCbs.add(cb); if(errCb) errCbs.add(errCb);
      Promise.resolve().then(()=>{ if(!dead&&peerCbs.has(cb)) safe(cb,view([],[])); });
      return ()=>{ peerCbs.delete(cb); if(errCb) errCbs.delete(errCb); };
    },
    onConnection(cb,errCb){ connCbs.add(cb); if(errCb) errCbs.add(errCb); return ()=>{ connCbs.delete(cb); if(errCb) errCbs.delete(errCb); }; },
    connected:()=>conn,
    leave(){
      if(dead) return Promise.resolve();
      clearTimeout(accT); flushPres(); dead=true; clearInterval(poll);
      peerCbs.clear(); connCbs.clear(); errCbs.clear(); subs.cells.clear(); subs.sync.clear();
      /* délai avant un éventuel retour dans la même salle : les autres pairs doivent d'abord oublier l'ancienne connexion (même identifiant de pair) */
      const done=new Promise(res=>setTimeout(()=>{ try{ rm.leave(); }catch(e){} setTimeout(()=>{ active.delete(name); res(); },2400); },150));
      active.set(name,done); return done;
    }
  };
  room.diag=()=>{ let rs={}; try{ rs=T.getRelaySockets()||{}; }catch(e){}
    return { age:Date.now()-t0, conn:conn, peers:peers.size, seen:[...peers.values()].filter(p=>p.seen).length, turn:!!turn,
      relays:Object.keys(rs).map(u=>({h:hostOf(u),ok:!!(rs[u]&&rs[u].readyState===1)})),
      pcs:PCS.filter(p=>p.t>=t0-1500).map(p=>({ice:p.ice,conn:p.conn,neg:p.neg,age:p.neg?Date.now()-p.tn:0,cand:Object.assign({},p.cand)})) }; };
  room.debug=()=>({peers:Object.keys(rm.getPeers()),map:[...peers.keys()],conn:conn,sockets:Object.values(T.getRelaySockets()).map(x=>x.readyState)});
  updConn();
  window.DTVS_P2P.last=room;
  return room;
}

window.DTVS_P2P={ ok:()=>typeof RTCPeerConnection==='function', join:join, probe:probe, diag:()=>window.DTVS_P2P.last&&window.DTVS_P2P.last.diag?window.DTVS_P2P.last.diag():null };
})();
