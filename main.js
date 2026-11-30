import {BleClient} from '@capacitor-community/bluetooth-le';
const $=s=>document.querySelector(s),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const S={imp:0,tmax:110,omax:140,rise:6,drop:8,turbo:1,snd:1,rmax:6000,proto:"",on:["010C","010D","0105","015C","0104","010B"]};
const D={...S};
try{Object.assign(S,JSON.parse(localStorage.getItem("obd")||"{}"))}catch(e){}
/* réglages : valeurs invalides remplacées par les valeurs par défaut */
for(const k of ["tmax","omax","rise","drop","rmax"])if(!isFinite(S[k]))S[k]=D[k];
if(!Array.isArray(S.on))S.on=D.on;
if(typeof S.proto!="string")S.proto="";
const save=()=>{try{localStorage.setItem("obd",JSON.stringify(S))}catch(e){}};
const PIDS=[
{id:"010C",n:"Régime moteur",u:"tr/min",f:(a,b)=>(a*256+b)/4,max:8000,d:0},
{id:"010D",n:"Vitesse",u:"km/h",f:a=>a,max:240,d:0,k:"v"},
{id:"0105",n:"Liquide de refroidissement",u:"°C",f:a=>a-40,max:130,d:0,k:"t"},
{id:"0104",n:"Charge moteur",u:"%",f:a=>a*100/255,max:100,d:0},
{id:"0111",n:"Papillon",u:"%",f:a=>a*100/255,max:100,d:0},
{id:"010F",n:"Air d’admission",u:"°C",f:a=>a-40,max:80,d:0,k:"t"},
{id:"0110",n:"Débit d’air (MAF)",u:"g/s",f:(a,b)=>(a*256+b)/100,max:150,d:1},
{id:"012F",n:"Niveau de carburant",u:"%",f:a=>a*100/255,max:100,d:0},
{id:"015C",n:"Huile moteur",u:"°C",f:a=>a-40,max:150,d:0,k:"t"},
{id:"0142",n:"Tension calculateur",u:"V",f:(a,b)=>(a*256+b)/1000,max:16,d:1},
{id:"010B",n:"Pression d’admission",u:"kPa",f:a=>a,max:300,d:0},
{id:"0170",n:"Pression turbo réelle",u:"kPa",f:(a,b,c,d,e)=>(d*256+e)*.03125,x:(a,b,c)=>(b*256+c)*.03125,max:300,d:0}];
const SV=["0000fff0-0000-1000-8000-00805f9b34fb","0000ffe0-0000-1000-8000-00805f9b34fb","e7810a71-73ae-499d-8c15-faa9aef0c3f2","000018f0-0000-1000-8000-00805f9b34fb","0000ae00-0000-1000-8000-00805f9b34fb"];
const NAMES={"7E8":"Moteur (ECM)","7E9":"Boîte de vitesses (TCM)"};
/* Plugin Bluetooth Classic : cordova-plugin-bluetooth-classic-serial-port expose "bluetoothClassicSerial"
   API (versions 1.x / 2.x) : write(deviceId, interfaceId, data, ok, ko), subscribe(deviceId, interfaceId, delimiteur, ok, ko),
   disconnect(deviceId, interfaceId, ok, ko). */
const SPP="00001101-0000-1000-8000-00805F9B34FB";
const CS=()=>window.bluetoothClassicSerial;
let T=null,q=Promise.resolve(),buf="",wait=null,on=0,demo=0,tab="live",busy=0,rec=0,recd=[],dc=0,BARO=101,V={},VT={},HI={},since={},AL={},lastBeep=0,mute=0,ac,scn=0,t0=Date.now(),connecting=0,fails=0,wl=null,SUP=null;
const enc=new TextEncoder(),dec=new TextDecoder();
const msg=t=>$("#msg").textContent=t;
/* terminal : on ne garde que les 200 dernières lignes */
const L=[];
const showLog=()=>{const p=$("#term");p.textContent=L.join("\n");p.scrollTop=1e9};
const log=(t,c)=>{L.push((c?c+" ":"")+t);if(L.length>200)L.shift();if(tab=="more")showLog()};

/* --- écran allumé (Wake Lock, ou plugin Capacitor KeepAwake s'il est installé) --- */
const KA=()=>window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.KeepAwake;
async function keepOn(){
  try{KA()&&KA().keepAwake()}catch(e){}
  try{if("wakeLock" in navigator&&!wl){wl=await navigator.wakeLock.request("screen");wl.addEventListener("release",()=>{wl=null})}}catch(e){wl=null}}
function freeScr(){
  try{KA()&&KA().allowSleep()}catch(e){}
  try{wl&&wl.release()}catch(e){}wl=null}
document.addEventListener("visibilitychange",()=>{if(on&&document.visibilityState=="visible")keepOn()});

/* --- liaison Bluetooth : Classic (SPP) + BLE --- */
function onChunk(s){buf+=s;if(buf.includes(">")){const r=buf;buf="";if(wait)wait(r)}}
function send(c,t=5000){
  const run=()=>new Promise(async(ok,no)=>{
    log(c,">");
    if(demo){await sleep(70);const r=sim(c);log(r,"<");return ok(r)}
    if(!T)return no(new Error("Adaptateur non connecté"));
    const tm=setTimeout(()=>{wait=null;no(new Error("Pas de réponse à "+c))},t);
    wait=r=>{clearTimeout(tm);wait=null;log(r.replace(/[\r>]+/g,"\n").trim(),"<");ok(r)};
    buf="";try{await T.write(c+"\r")}catch(e){clearTimeout(tm);wait=null;no(e instanceof Error?e:new Error("Erreur d’écriture : "+(e&&e.message||e)))}});
  const p=q.then(run);q=p.catch(()=>{});return p;
}
const lost=()=>{if(T){T=null;state(0);msg("Connexion perdue. Touchez Connecter pour reprendre.")}};
const drop=()=>{try{const r=T&&T.disconnect();r&&r.catch&&r.catch(()=>{})}catch(_){}lost()};

function choose(paired){return new Promise(res=>{
  const o=document.createElement("div");o.id="dlg";const b=document.createElement("div");o.append(b);
  const done=v=>{o.remove();res(v)};
  const h=document.createElement("h3");h.textContent="Choisir l’adaptateur";b.append(h);
  const p=document.createElement("p");p.textContent=paired.length?"Adaptateurs déjà appairés (Bluetooth Classic) :":"Aucun adaptateur appairé. Appairez-le d’abord dans les réglages Bluetooth d’Android (code 1234 ou 0000), ou utilisez la recherche BLE.";b.append(p);
  for(const d of paired){const ad=d.address||d.id;const x=document.createElement("button");x.textContent=(d.name||"Appareil")+" · "+ad;x.onclick=()=>done({type:"classic",address:ad});b.append(x)}
  const bl=document.createElement("button");bl.className="g";bl.textContent="Rechercher un adaptateur BLE";bl.onclick=()=>done({type:"ble"});b.append(bl);
  const an=document.createElement("button");an.className="g";an.textContent="Annuler";an.onclick=()=>done(null);b.append(an);
  document.body.append(o)})}

/* Bluetooth Classic : CORRIGÉ pour la signature du plugin 1.x / 2.x
   (adresse de l'appareil en premier argument de write, subscribe et disconnect). */
function openClassic(addr){return new Promise((ok,no)=>{
  const bs=CS();if(!bs)return no(new Error("Plugin Bluetooth Classic indisponible dans cette version."));
  let up=0,ins=0;
  const t={
    write:s=>new Promise((a,b)=>bs.write(addr,SPP,s,()=>a(),e=>b(new Error("Écriture impossible : "+(e&&e.message||e))))),
    disconnect:()=>{try{bs.disconnect(addr,SPP,()=>{},()=>{})}catch(_){}}};
  const good=()=>{
    if(up)return;up=1;
    bs.subscribe(addr,SPP,">",d=>onChunk(d.includes(">")?d:d+">"),e=>log("subscribe : "+(e&&e.message||e),"!"));
    ok(t)};
  const bad=e=>{
    if(up)return lost();
    if(!ins){ins=1;return bs.connectInsecure(addr,[SPP],good,bad)}
    no(new Error("Connexion impossible. Vérifiez que l’adaptateur est appairé et alimenté (contact mis). "+(e&&e.message||e||"")))};
  bs.connect(addr,[SPP],good,bad)})}

async function openBle(){
  const d=await BleClient.requestDevice({optionalServices:SV});let svcs=[];
  for(let k=1;k<=3&&!svcs.length;k++){
    try{msg("Connexion à l’adaptateur… (essai "+k+"/3)");await BleClient.connect(d.deviceId,lost);await sleep(700);svcs=await BleClient.getServices(d.deviceId)}
    catch(err){svcs=[];try{await BleClient.disconnect(d.deviceId)}catch(_){}if(k==3)throw new Error("La liaison BLE se coupe aussitôt. Oubliez l’adaptateur dans les réglages Bluetooth, fermez les autres applis OBD, mettez le contact et réessayez. ("+(err.message||err)+")");await sleep(1200)}}
  let sv=null,n=null,w=null;
  for(const s of svcs){let nn=null,ww=null;
    for(const c of s.characteristics){const p=c.properties;if(!nn&&(p.notify||p.indicate))nn=c;if(!ww&&(p.write||p.writeWithoutResponse))ww=c}
    if(nn&&ww){sv=s;n=nn;w=ww;break}}
  if(!n)throw new Error("Aucun canal série trouvé : cet adaptateur n’est probablement pas en Bluetooth LE. Appairez-le et choisissez-le dans la liste Classic.");
  await BleClient.startNotifications(d.deviceId,sv.uuid,n.uuid,v=>onChunk(dec.decode(v)));
  return{write:async s=>{const b=enc.encode(s);
      for(let i=0;i<b.length;i+=20){const p=new DataView(b.slice(i,i+20).buffer);
        w.properties.writeWithoutResponse?await BleClient.writeWithoutResponse(d.deviceId,sv.uuid,w.uuid,p):await BleClient.write(d.deviceId,sv.uuid,w.uuid,p)}},
    disconnect:()=>BleClient.disconnect(d.deviceId)}}

/* --- mesures prises en charge (bitmaps 0100 / 0120 / 0140 / 0160) --- */
const hx=n=>n.toString(16).toUpperCase().padStart(2,"0");
function bits(m,base){
  const ids=[];let next=0;
  for(const h in m){const g=get({[h]:m[h]},1,base);if(!g)continue;
    for(let i=0;i<32;i++){const b=g.d[i>>3];if(b==null)continue;
      if(b&(0x80>>(i&7))){if(i==31)next=1;else ids.push(base+i+1)}}}
  return{ids,next}}
/* m0 : réponse déjà lue à 0100. Retourne l'ensemble des PID supportés, ex. "010C" */
async function readSupported(m0){
  const out=new Set();let m=m0,base=0;
  for(let n=0;n<4;n++){
    const r=bits(m,base);r.ids.forEach(p=>out.add("01"+hx(p)));
    if(!r.next||base>=0x60)break;
    base+=0x20;
    try{m=parse(await send("01"+hx(base),5000))}catch(e){break}}
  return out}
/* affiche « n/d » sur les tuiles dont la mesure n'est pas supportée */
function markNA(){PIDS.forEach(p=>{if(SUP&&!SUP.has(p.id)){const e=$("#t"+p.id);if(e)e.querySelector("b").textContent="n/d"}})}

async function connect0(){
  try{ac=ac||new AudioContext()}catch(e){}
  try{msg("Autorisation Bluetooth…");await BleClient.initialize({androidNeverForLocation:true});try{await BleClient.enable()}catch(_){}}
  catch(e){msg("Bluetooth refusé ou indisponible : "+(e&&e.message||e));return}
  try{
    const bs=CS();let paired=[],pe="";
    if(bs)paired=await new Promise(r=>bs.list(x=>r(x||[]),e=>{pe=String(e&&e.message||e);r([])}));
    msg(bs?"Plugin Classic OK, "+paired.length+" appairé(s)"+(pe?" – erreur : "+pe:""):"Plugin Classic ABSENT");
    const pick=await choose(paired);
    if(!pick){msg("Aucun appareil choisi.");return}
    msg("Connexion à l’adaptateur…");
    T=pick.type=="ble"?await openBle():await openClassic(pick.address);
    msg("Initialisation du véhicule (contact mis)…");
    for(const c of ["ATZ","ATE0","ATL0","ATS1","ATH1","ATAT1"])await send(c,c=="ATZ"?4000:3000);
    let m={};
    /* protocole mémorisé lors d'une connexion précédente : plus rapide que la détection automatique */
    if(S.proto){
      try{await send("ATSP"+S.proto,3000);m=parse(await send("0100",8000))}catch(e){m={}}
      if(!Object.keys(m).length){S.proto="";save();msg("Protocole mémorisé refusé, détection automatique…")}}
    if(!Object.keys(m).length){
      await send("ATSP0",3000);m=parse(await send("0100",15000));
      if(Object.keys(m).length){
        try{const r=(await send("ATDPN",3000)).replace(/[\r\n>\s]/g,"").toUpperCase(),x=r.match(/^A?([0-9A-C])$/);if(x){S.proto=x[1];save()}}catch(_){}}}
    if(!Object.keys(m).length)throw new Error("Le véhicule ne répond pas. Vérifiez que le contact est mis.");
    msg("Lecture des mesures prises en charge…");
    const sp=await readSupported(m);
    SUP=sp.size?sp:null;
    state(1);msg("Connecté.");go(tab)
  }catch(e){msg(e.name=="NotFoundError"?"Aucun appareil choisi.":(e.message||String(e)));try{T&&T.disconnect()}catch(_){}T=null;state(0)}
}
/* un seul essai de connexion à la fois */
async function connect(){if(connecting)return;connecting=1;try{await connect0()}finally{connecting=0}}
function state(v,d){on=v;demo=d||0;t0=Date.now();fails=0;if(!v)SUP=null;PIDS.forEach(p=>{p.miss=0;p.mt=0;p.lo=p.hi=null});for(const k in HI)delete HI[k];for(const k in V)delete V[k];for(const k in VT)delete VT[k];for(const k in AL)delete AL[k];BARO=101;showAl();const s=$("#st");s.className=v?"on":"";s.textContent=v?(demo?"Mode démo : données simulées":"Connecté"):"Déconnecté";$("#bc").textContent=v&&!demo?"Déconnecter":"Connecter";$("#bd").textContent=demo?"Quitter la démo":"Démo";if(v)keepOn();else freeScr()}
$("#bc").onclick=()=>{if(on&&!demo){try{T&&T.disconnect()}catch(e){}T=null;state(0);msg("Déconnecté.")}else if(!on&&!connecting)connect()};
$("#bd").onclick=async()=>{
  if(demo){state(0);msg("Démo terminée.");return}
  if(on||connecting)return;
  connecting=1;dc=0;try{ac=ac||new AudioContext()}catch(e){}
  try{demo=1;const m=parse(await send("0100",3000));const s=await readSupported(m);SUP=s.size?s:null}catch(e){SUP=null}
  connecting=0;
  state(1,1);msg("Mode démo : toutes les valeurs sont simulées.");go(tab)};

/* --- décodage --- */
function parse(r){const m={};
  r.split(/[\r\n]+/).forEach(l=>{l=l.replace(/>/g,"").trim();if(!/^[0-9A-F ]{4,}$/i.test(l))return;const t=l.toUpperCase().split(/\s+/);
    if(t[0].length==3){const b=t.slice(1).map(x=>parseInt(x,16)),k=b[0]>>4,e=m[t[0]]=m[t[0]]||{d:[],n:0};
      if(k==0)e.d=b.slice(1,1+(b[0]&15));else if(k==1){e.n=((b[0]&15)<<8)|b[1];e.d=b.slice(2)}else if(k==2)e.d=e.d.concat(b.slice(1))}
    else{const e=m.ECU=m.ECU||{d:[],n:0};e.d=e.d.concat(t.map(x=>parseInt(x,16)))}});
  Object.values(m).forEach(e=>{if(e.n)e.d=e.d.slice(0,e.n)});return m}
/* cherche la réponse (mode+0x40) suivie du bon PID ; teste toutes les occurrences, pas seulement la première */
const get=(m,mode,pid)=>{const x=mode+64;for(const h in m){const d=m[h].d;
  for(let i=d.indexOf(x);i>=0;i=d.indexOf(x,i+1))if(pid==null||d[i+1]==pid)return{h,d:d.slice(i+(pid==null?1:2))}}};
const dtcOf=d=>{if(d.length%2)d=d.slice(1);const o=[];for(let i=0;i+1<d.length;i+=2){const a=d[i],b=d[i+1];if(!a&&!b)continue;o.push("PCBU"[a>>6]+((a>>4)&3)+(a&15).toString(16).toUpperCase()+b.toString(16).toUpperCase().padStart(2,"0"))}return o};
const nm=h=>NAMES[h]||(h=="ECU"?"Calculateur":"Calculateur "+h);

/* --- direct --- */
const conv=(p,v)=>S.imp?(p.k=="v"?v*.621371:p.k=="t"?v*1.8+32:v):v;
const unit=p=>S.imp?(p.k=="v"?"mph":p.k=="t"?"°F":p.u):p.u;
function tiles(){$("#tiles").innerHTML=PIDS.filter(p=>S.on.includes(p.id)).map(p=>`<div class="t" id="t${p.id}"><small>${p.n}</small><b>—</b><i>${unit(p)}</i><em><u></u></em><s></s></div>`).join("");markNA()}
function setv(p,v){const e=$("#t"+p.id);if(!e)return;
  p.lo=p.lo==null?v:Math.min(p.lo,v);p.hi=p.hi==null?v:Math.max(p.hi,v);
  e.querySelector("b").textContent=conv(p,v).toFixed(p.d);
  e.querySelector("u").style.width=Math.max(0,Math.min(100,v/p.max*100))+"%";
  e.querySelector("s").textContent="min "+conv(p,p.lo).toFixed(p.d)+" · max "+conv(p,p.hi).toFixed(p.d);
  e.classList.toggle("w",(p.id=="0105"&&v>=S.tmax)||(p.id=="015C"&&v>=S.omax)||(p.id=="010C"&&v>S.rmax))}
$("#rec").onclick=()=>{rec=!rec;if(rec)recd=[];$("#rec").textContent=rec?"Arrêter ("+"enregistrement)":"Enregistrer";msg(rec?"Enregistrement en cours.":recd.length+" relevés enregistrés. Touchez Copier le CSV.")};
$("#cp").onclick=async()=>{
  const h="heure,"+PIDS.filter(p=>S.on.includes(p.id)).map(p=>p.n+" ("+p.u+")").join(",");
  const t=[h,...recd.map(r=>r.join(","))].join("\n");
  try{await navigator.clipboard.writeText(t);msg("CSV copié ("+recd.length+" lignes).")}
  catch(e){go("more");$("#term").textContent=t;msg("Copie impossible : sélectionnez le texte du terminal pour le copier.")}};

/* --- surveillance intelligente --- */
const ALP=["010C","0104","0105","015C","010B"];
const want=p=>S.on.includes(p.id)||ALP.includes(p.id)||(p.id=="0170"&&S.turbo);
function push(id,v){const n=Date.now();V[id]=v;VT[id]=n;const h=HI[id]=HI[id]||[];h.push([n,v]);while(h.length&&n-h[0][0]>60000)h.shift()}
function rate(id){const h=HI[id];if(!h||h.length<3)return null;const n=Date.now();let a=null;for(const s of h)if(n-s[0]<=40000){a=s;break}if(!a)return null;const b=h[h.length-1],dt=(b[0]-a[0])/60000;return dt<1/3?null:(b[1]-a[1])/dt}
async function loop(){
  if(busy)return;busy=1;fails=0;
  try{
    if(!demo&&(!SUP||SUP.has("0133"))){try{const g=get(parse(await send("01331",2500)),1,0x33);if(g)BARO=g.d[0]}catch(e){}}
    while(on){
      const row=[new Date().toISOString()];
      for(const p of PIDS.filter(want)){
        if(!on)break;
        const keep=S.on.includes(p.id);
        /* mesure non supportée par la voiture : on ne l'interroge pas (colonne vide dans le CSV) */
        if(SUP&&!SUP.has(p.id)){if(keep)row.push("");continue}
        /* PID en échec : on le retente seulement toutes les 30 s */
        if(p.miss>=3&&Date.now()-(p.mt||0)<30000){if(keep)row.push("");continue}
        let v=null;
        try{const r=await send(p.id+"1",2500);fails=0;const g=get(parse(r),1,parseInt(p.id.slice(2),16));if(g){v=p.f(...g.d);if(p.x)V.cmd=p.x(...g.d)}}
        catch(e){if(!on)break;if(++fails>=4){drop();break}}
        if(v!=null&&!isNaN(v)){p.miss=0;push(p.id,v);setv(p,v)}
        else if(++p.miss>=3){p.mt=Date.now();const e=$("#t"+p.id);if(e)e.querySelector("b").textContent="n/d"}
        if(keep)row.push(v==null||isNaN(v)?"":v.toFixed(2))}
      if(!on)break;
      evalAl();
      if(rec&&row.length>1)recd.push(row);
      await sleep(30)}}
  finally{busy=0}}
function beep(){try{ac=ac||new AudioContext();ac.resume();[0,.3].forEach(d=>{const o=ac.createOscillator(),g=ac.createGain();o.frequency.value=880;g.gain.value=.15;o.connect(g);g.connect(ac.destination);o.start(ac.currentTime+d);o.stop(ac.currentTime+d+.2)})}catch(e){}}
function showAl(){const k=Object.values(AL).sort((a,b)=>(b.sev=="crit")-(a.sev=="crit"));
  $("#al").hidden=!k.length;$("#ai").innerHTML=k.map(a=>`<div class="${a.sev}">${a.t}</div>`).join("");$("#mu").hidden=!k.some(a=>a.sev=="crit")}
/* valeur d'un capteur seulement si elle date de moins de 6 s */
const fr=(id,n)=>VT[id]&&n-VT[id]<=6000?V[id]:null;
function evalAl(){
  const n=Date.now(),A={},add=(k,s,t)=>A[k]={sev:s,t},c=fr("0105",n),o=fr("015C",n),r=fr("010C",n),ld=fr("0104",n),mp=fr("010B",n),ra=fr("0170",n),run=r>400;
  const dg=v=>S.imp?(v*1.8+32).toFixed(0)+" °F":v.toFixed(0)+" °C",dr=x=>(S.imp?x*1.8:x).toFixed(0)+(S.imp?" °F/min":" °C/min");
  /* capteur qui répondait puis ne répond plus */
  for(const [id,nom] of [["0105","du liquide de refroidissement"],["015C","de l’huile moteur"]])
    if(VT[id]&&n-VT[id]>6000)add("l"+id,"crit","Mesure "+nom+" perdue : le capteur ne répond plus. Surveillez la température autrement.");
  const tmp=(k,v,lim,wm,nom,fault)=>{if(v==null)return;
    if(v<=-30||v>=fault){add(k+"s","crit","Sonde "+nom+" : valeur aberrante ("+dg(v)+"). Capteur ou câblage défaillant : cette mesure n’est plus fiable.");return}
    if(v>=lim)add(k,"crit","Surchauffe "+nom+" : "+dg(v)+". Arrêtez-vous dès que possible.");
    else if(v>=lim-5)add(k,"warn","Température "+nom+" élevée : "+dg(v)+".");
    const q=rate(k=="c"?"0105":"015C");
    if(q!=null){
      if(q>=S.rise&&v>=wm)add(k+"r","crit","Montée trop rapide "+nom+" : +"+dr(q)+". Ralentissez et préparez-vous à vous arrêter.");
      if(k=="c"&&q<=-S.drop&&v>=50&&run)add("cd","crit","Chute anormale de la température du liquide : "+dr(q)+". Fuite de liquide ou capteur défaillant : vérifiez le niveau dès l’arrêt.")}};
  tmp("c",c,S.tmax,85,"du liquide de refroidissement",160);
  tmp("o",o,S.omax,100,"de l’huile moteur",200);
  if(S.turbo&&run){let bad=null;const cm=ra!=null?V.cmd:null;
    if(cm!=null&&ra!=null&&cm>BARO+30){if(ra<cm*.75)bad="réelle "+ra.toFixed(0)+" kPa pour "+cm.toFixed(0)+" kPa demandés"}
    else if(mp!=null&&ld!=null&&ld>=75&&r>=2200&&mp<BARO+30)bad="pression d’admission "+mp.toFixed(0)+" kPa sous forte charge";
    if(bad){since.tb=since.tb||n;if(n-since.tb>=3000)add("tb","crit","Manque de pression turbo ("+bad+"). Fuite d’air, turbo ou électrovanne à vérifier : évitez les fortes charges.")}else since.tb=0}else since.tb=0;
  for(const k in A){if(!AL[k]&&A[k].sev=="crit")lastBeep=0;AL[k]={...A[k],ts:n}}
  for(const k in AL)if(n-AL[k].ts>15000)delete AL[k];
  showAl();
  if(Object.values(AL).some(a=>a.sev=="crit")&&S.snd&&n>mute&&n-lastBeep>4000){lastBeep=n;beep();try{navigator.vibrate&&navigator.vibrate([250,120,250])}catch(e){}}}

/* --- défauts --- */
const need=()=>on||(msg("Connectez l’adaptateur ou lancez la démo d’abord."),0);
$("#rd").onclick=async()=>{
  if(!need())return;msg("Lecture en cours…");const out={};
  for(const [k,c] of [["Enregistrés","03"],["En attente","07"],["Permanents","0A"]]){
    try{const m=parse(await send(c,6000));
      for(const h in m){const d=m[h].d;if(d[0]!=parseInt(c,16)+64)continue;(out[h]=out[h]||{})[k]=dtcOf(d.slice(1))}}catch(e){}}
  const hs=Object.keys(out);
  if(!hs.length){$("#dres").innerHTML='<div class="c"><p>Aucun calculateur n’a répondu.</p></div>';msg("Lecture terminée.");return}
  $("#dres").innerHTML=hs.map(h=>`<div class="c"><h3>${nm(h)}</h3>`+Object.entries(out[h]).map(([k,l])=>
    `<p>${k}</p>`+(l.length?l.map(c=>`<a class="k" target="_blank" rel="noopener" href="https://www.google.com/search?q=${encodeURIComponent("code défaut OBD "+c)}">${c}</a>`).join(""):'<span class="ok">Aucun défaut</span>')).join("")+`</div>`).join("");
  const tot=hs.reduce((a,h)=>a+Object.values(out[h]).reduce((b,l)=>b+l.length,0),0);
  msg(tot?tot+" code(s) trouvé(s). Touchez un code pour chercher sa signification.":"Aucun défaut dans les calculateurs ayant répondu.")};
let arm=0;
$("#cl").onclick=async()=>{
  if(!need())return;const b=$("#cl");
  if(!arm){arm=1;b.className="d";b.textContent="Confirmer l’effacement";msg("Effacer remet aussi à zéro les tests anti-pollution et ne répare pas la panne. Touchez de nouveau pour confirmer.");
    setTimeout(()=>{arm=0;b.className="g";b.textContent="Effacer les défauts"},6000);return}
  arm=0;b.className="g";b.textContent="Effacer les défauts";
  try{
    const r=parse(await send("04",6000));
    if(Object.values(r).some(e=>e.d[0]==0x44)){dc=1;msg("Défauts effacés. Relancez une lecture pour vérifier.");$("#dres").innerHTML=""}
    else msg("Effacement non confirmé par le véhicule. Contact mis, moteur à l’arrêt, puis réessayez.")
  }catch(e){msg(e.message)}};

/* --- calculateurs --- */
$("#se").onclick=async()=>{
  if(!need())return;msg("Recherche des calculateurs…");
  try{const m=parse(await send("0100",10000));const hs=Object.keys(m).filter(h=>m[h].d[0]==0x41);
    $("#eres").innerHTML=hs.length?hs.map(h=>{const d=m[h].d.slice(2),n=d.reduce((a,x)=>a+x.toString(2).replace(/0/g,"").length,0);
      return `<div class="c"><h3>${nm(h)}</h3><p>Adresse de réponse ${h} · ${n} mesures standard prises en charge</p></div>`}).join(""):'<div class="c"><p>Aucune réponse.</p></div>';
    msg(hs.length+" calculateur(s) répondent aux requêtes OBD standard.")}catch(e){msg(e.message)}};
$("#vn").onclick=async()=>{
  if(!need())return;msg("Lecture du VIN…");
  try{const g=get(parse(await send("0902",8000)),9,2);
    const v=g?String.fromCharCode(...g.d.slice(1).filter(x=>x>32&&x<127)):"";
    const c=document.createElement("div");c.className="c";const h=document.createElement("h3");h.textContent="VIN";const p=document.createElement("p");p.textContent=v||"Non communiqué par le véhicule.";
    c.append(h,p);$("#eres").prepend(c);msg(v?"VIN lu.":"Ce véhicule ne fournit pas son VIN.")}catch(e){msg(e.message)}};

/* --- réglages & terminal --- */
function pl(){$("#pl").innerHTML=PIDS.map(p=>`<label><input type="checkbox" value="${p.id}" ${S.on.includes(p.id)?"checked":""}> ${p.n}</label>`).join("");
  $("#pl").onchange=()=>{S.on=[...document.querySelectorAll("#pl input:checked")].map(i=>i.value);save();tiles()}}
/* champ numérique borné : une valeur vide ou absurde est corrigée au lieu de désactiver les alertes */
const setn=(id,k,lo,hi)=>{$(id).onchange=e=>{let v=parseFloat(e.target.value);if(!isFinite(v))v=S[k];S[k]=Math.min(hi,Math.max(lo,v));e.target.value=S[k];save()}};
$("#un").onchange=e=>{S.imp=+e.target.value;save();tiles()};
setn("#tm","tmax",60,150);setn("#om","omax",60,200);setn("#ri","rise",1,30);setn("#dr","drop",1,40);setn("#rm","rmax",1000,9000);
$("#tu").onchange=e=>{S.turbo=+e.target.checked;save()};
$("#sn").onchange=e=>{S.snd=+e.target.checked;save();if(e.target.checked)beep()};
$("#sc").onchange=e=>{scn=+e.target.value;t0=Date.now()};
$("#mu").onclick=()=>{mute=Date.now()+60000};
$("#ts").onclick=async()=>{const i=$("#ti"),c=i.value.trim().toUpperCase();if(!c)return;if(!need())return;i.value="";try{await send(c,8000)}catch(e){log(e.message,"!")}};
$("#ti").onkeydown=e=>{if(e.key=="Enter")$("#ts").click()};

/* --- onglets --- */
function go(t){tab=t;for(const s of ["live","dtc","ecu","more"])$("#"+s).hidden=s!=t;
  document.querySelectorAll("nav button").forEach(b=>b.classList.toggle("a",b.dataset.t==t));
  if(t=="more")showLog();
  if(on)loop()}
document.querySelectorAll("nav button").forEach(b=>b.onclick=()=>go(b.dataset.t));

/* --- simulateur (mode démo) --- */
function sim(c){c=c.replace(/\s/g,"").toUpperCase().slice(0,4);const t=Date.now()/1e3,el=(Date.now()-t0)/1e3,cT=scn==1?Math.min(125,88+el*.2):scn==2?Math.max(35,90-Math.max(0,el-8)*.25):90+3*Math.sin(t/20),oT=scn==1?Math.min(150,100+el*.15):100+2*Math.sin(t/30),hi=scn==3;
  const R=(h,...b)=>h+" "+[b.length,...b].map(x=>x.toString(16).toUpperCase().padStart(2,"0")).join(" ");
  const w=(p,v)=>R("7E8",0x41,p,v>>8,v&255);
  if(c.startsWith("AT"))return c=="ATRV"?"12.6V":"OK";
  switch(c){
    case"0100":return R("7E8",0x41,0,0xBE,0x3F,0xA8,0x13)+"\r"+R("7E9",0x41,0,0x88,0x18,0,1);
    case"0120":return R("7E8",0x41,0x20,0,2,0x20,1);
    case"0140":return R("7E8",0x41,0x40,0x40,0,0,0x11);
    case"0160":return R("7E8",0x41,0x60,0,1,0,0);
    case"010C":return w(0x0C,Math.round((hi?3200:1900+900*Math.sin(t/2))*4));
    case"010D":return R("7E8",0x41,0x0D,Math.round(60+35*Math.sin(t/5)));
    case"0105":return R("7E8",0x41,5,Math.round(cT)+40);
    case"0104":return R("7E8",0x41,4,Math.round((hi?82:40+25*Math.sin(t/3))*2.55));
    case"0111":return R("7E8",0x41,0x11,Math.round((25+20*Math.sin(t/3))*2.55));
    case"010F":return R("7E8",0x41,0x0F,70);
    case"0110":return w(0x10,Math.round((9+5*Math.sin(t/3))*100));
    case"012F":return R("7E8",0x41,0x2F,140);
    case"015C":return R("7E8",0x41,0x5C,Math.round(oT)+40);
    case"010B":return R("7E8",0x41,0x0B,hi?112:Math.round(130+30*Math.sin(t/3)));
    case"0133":return R("7E8",0x41,0x33,101);
    case"0170":{const m=(hi?220:180+30*Math.sin(t/3))*32,a=m*(hi?.6:.97);return R("7E8",0x41,0x70,1,m>>8&255,m&255,a>>8&255,a&255)}
    case"0142":return w(0x42,14400+Math.round(100*Math.sin(t)));
    case"03":return dc?R("7E8",0x43,0)+"\r"+R("7E9",0x43,0):R("7E8",0x43,2,3,1,1,0x71)+"\r"+R("7E9",0x43,0);
    case"07":return R("7E8",0x47,0)+"\r"+R("7E9",0x47,0);
    case"0A":return R("7E8",0x4A,0)+"\r"+R("7E9",0x4A,0);
    case"04":return R("7E8",0x44);
    case"0902":return "7E8 10 14 49 02 01 44 45 4D\r7E8 21 4F 56 49 4E 30 30 31\r7E8 22 32 33 34 35 36 37 38";
    default:return "NO DATA"}}

/* --- démarrage --- */
$("#un").value=S.imp;$("#tm").value=S.tmax;$("#rm").value=S.rmax;$("#om").value=S.omax;$("#ri").value=S.rise;$("#dr").value=S.drop;$("#tu").checked=!!S.turbo;$("#sn").checked=!!S.snd;pl();tiles();
