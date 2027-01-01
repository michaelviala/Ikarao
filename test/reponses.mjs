// Mode « on répond à la fin », joué dans Chrome avec trois téléphones. Mêmes préparatifs que partie.mjs.
import { chromium } from 'playwright-core';
import assert from 'assert';
const B='http://localhost:8787';
const br=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-proxy-server']});
const mock=`window.YT={Player:class{constructor(id,o){this.s=-1;this.o=o;this.log=[];window.P=this;const d=document.getElementById(id);d.style.background='#234';setTimeout(()=>o.events.onReady({}),50)}
set(s){this.s=s;setTimeout(()=>this.o.events.onStateChange({data:s}),30)}
loadVideoById(v){this.log.push('load '+v);this.set(3);this.set(1)}cueVideoById(v,t){this.log.push('cue '+v+' '+t);this.set(5)}playVideo(){this.log.push('play');this.set(1)}pauseVideo(){this.log.push('pause');this.set(2)}stopVideo(){this.set(5)}getPlayerState(){return this.s}getCurrentTime(){return 42}}};onYouTubeIframeAPIReady()`;
const errs=[];
const mk=async(o)=>{const c=await br.newContext(o);await c.route('https://www.youtube.com/**',r=>r.fulfill({contentType:'text/javascript',body:mock}));const p=await c.newPage();p.setDefaultTimeout(5000);p.on('pageerror',e=>errs.push(e.message));return p};
const w=ms=>new Promise(r=>setTimeout(r,ms));
const I=process.env.IMAGES||'/tmp',ctx={viewport:{width:390,height:780},hasTouch:true,isMobile:true};
const tv=await mk({viewport:{width:1280,height:720}});await tv.goto(B);await tv.click('#creer');await tv.waitForSelector('#code:not(:empty)');
const code=await tv.textContent('#code'),jeton=await tv.evaluate(()=>partie.jeton);
const dire=m=>tv.evaluate(m=>dire(m),m),act=t=>tv.click('#actions >> text='+t);
await dire({t:'videos+',file:true,videos:[{yt:'dQw4w9WgXcQ',titre:'A'},{yt:'9bZkp7q19f0',titre:'B'}]});await dire({t:'equipe+',nom:'Rouges'});await dire({t:'reglages',mode:'fin'});await w(300);
const ph=[];
for(const [n,t] of [['Léa',0],['Paul',0],['Max',1]]){const p=await mk(ctx);await p.goto(B+'/jouer#'+code);await p.waitForSelector('.equipe');await p.fill('#nom',n);await p.locator('.equipe').nth(t).click();await p.click('#f-nom .b');await p.waitForSelector('#dome',{state:'visible'});ph.push(p)}
const [lea,paul,max]=ph,dit=p=>p.textContent('#dit'),noms=()=>tv.locator('#reponses b').allTextContents();
await act('Lancer la partie');await w(500);
// trois buzz : la vidéo continue, chacun a son temps
for(const p of [lea,max,paul]){await p.locator('#dome').tap();await w(250)}
assert.equal(await tv.evaluate(()=>P.s),1);assert.match(await tv.textContent('#dit'),/Léa \d,\d\d s, Max \d,\d\d s et Paul/);
assert.match(await dit(lea),/le plus rapide/);assert.match(await dit(paul),/Tu es 3e/);assert.match(await lea.textContent('#mot'),/^\d,\d\d s$/);assert(await lea.isDisabled('#dome'));
await tv.evaluate(()=>scrollTo(0,0));await tv.screenshot({path:I+'/r-buzz.png'});await max.screenshot({path:I+'/r-tel.png'});
await act('Arrêter et répondre');await w(300);assert.equal(await tv.evaluate(()=>P.s),2);assert.deepEqual(await noms(),['Léa','Max','Paul']);assert.match(await dit(lea),/À toi/);assert.match(await dit(max),/Léa répond/);
assert(await tv.evaluate(()=>document.querySelector('.video').getBoundingClientRect().right<=document.querySelector('.reponses').getBoundingClientRect().left+1));
// faux passe au suivant, et se corrige ; la télécommande juge aussi
await act('Faux');await w(200);assert.match(await dit(lea),/Raté/);assert.match(await dit(max),/À toi/);assert.match(await tv.textContent('#dit'),/Max répond/);
await act('Annuler');await w(200);assert.match(await dit(lea),/À toi/);await act('Faux');await w(200);
const r=await mk(ctx);await r.goto(B+'/#tele.'+code+'.'+jeton);await r.waitForSelector('#reponses li');await tv.screenshot({path:I+'/r-voir.png'});await r.screenshot({path:I+'/r-tele.png'});assert(await r.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.reponses').offsetWidth===innerWidth));
await tv.evaluate(()=>{const id=etat.tour;dire({t:'juger',verdict:'bon',id});dire({t:'juger',verdict:'bon',id})});await w(200);
assert.match(await tv.textContent('#dit'),/Bonne réponse, Max/);await w(200);assert.equal(await tv.evaluate(()=>P.s),1);assert.equal(await max.textContent('#score'),'1');assert.equal(await lea.textContent('#score'),'0');for(const p of ph)assert(!await p.isDisabled('#dome'));
// le chronomètre s'arrête pendant une pause et repart à zéro avec un nouvel extrait
await act('Pause');await w(1500);await act('Reprendre');await w(200);await lea.locator('#dome').tap();await w(200);assert(await tv.evaluate(()=>etat.reponses[0].temps)<1500);
await act('Nouvel extrait');await w(200);assert.equal(await tv.evaluate(()=>etat.reponses.length+etat.phase),'0lecture');assert.equal(await tv.evaluate(()=>P.s),1);await lea.locator('#dome').tap();await w(200);assert(await tv.evaluate(()=>etat.reponses[0].temps)<600);
// tous faux, puis la vidéo se termine alors qu'un buzz attend
await act('Arrêter et répondre');await w(200);await r.click('#actions >> text=Faux');await w(200);assert.match(await tv.textContent('#dit'),/Personne n'a trouvé/);await act('Continuer sans point');await w(300);
await max.locator('#dome').tap();await w(200);await tv.evaluate(()=>P.set(0));await w(300);await act('Arrêter et répondre');await w(300);assert.deepEqual(await noms(),['Max']);await act('Juste');await w(400);assert.equal(await max.textContent('#score'),'2');assert.equal(await tv.evaluate(()=>etat.phase),'attente');
await act('Vidéo suivante');await w(300);await act('Arrêter et répondre');await w(200);assert.match(await tv.textContent('#reponses'),/Aucun buzz/);await act('Reprendre');await w(300);assert.equal(await tv.evaluate(()=>etat.phase),'lecture');
// un téléphone au réseau lent (100 ms par trajet) qui a buzzé 60 ms avant un rapide passe bien devant
const {WebSocket:WS}=await import('ws'),client=(nom,ms)=>new Promise(ok=>{const s=new WS('ws://localhost:8787/ws/'+code,{autoPong:false}),dire=m=>setTimeout(()=>s.send(JSON.stringify(m)),ms);s.on('ping',d=>setTimeout(()=>s.pong(d),2*ms));s.on('open',()=>{dire({t:'rejoindre',nom,cle:nom.padEnd(20,'x')});ok({dire,s})})});
await act('Nouvel extrait');const lent=await client('Lent',100),vif=await client('Vif',0);await w(5000);lent.dire({t:'buzz'});await w(60);vif.dire({t:'buzz'});await w(400);
assert.deepEqual(await tv.evaluate(()=>etat.reponses.map(r=>etat.joueurs.find(j=>j.id===r.id).nom)),['Lent','Vif']);console.log('écart mesuré, attendu 60 ms :',await tv.evaluate(()=>etat.reponses[1].temps-etat.reponses[0].temps));lent.s.close();vif.s.close();
assert.deepEqual(errs,[]);console.log('réponses : ok');await br.close();
