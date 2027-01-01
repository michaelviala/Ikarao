// Une soirée de bout en bout. Lancer d'abord : DONNEES=/tmp/bt npm start, puis : npm i --no-save playwright-core && node test/partie.mjs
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
const tv=await mk({viewport:{width:1280,height:720}});
await tv.goto(B);await tv.screenshot({path:(process.env.IMAGES||'/tmp')+'/0.png'});await tv.click('#creer');await tv.waitForSelector('#code:not(:empty)');await w(300);assert(await tv.isVisible('#vide'));assert.equal(await tv.evaluate(()=>yt),null);await tv.screenshot({path:(process.env.IMAGES||'/tmp')+'/9.png'});await tv.click('#vers-biblio');const page=n=>tv.click('#t-'+n);
const code=await tv.textContent('#code');
await tv.fill('#a-theme','Pop');await tv.fill('#a-periode','années 80');await tv.fill('#a-tags','facile, Tubes');await tv.fill('#liens','https://youtu.be/dQw4w9WgXcQ?si=x https://www.youtube.com/watch?v=9bZkp7q19f0&t=3');await tv.click('#f-video button');
await tv.waitForSelector('#catalogue li:nth-child(2)');assert.equal(await tv.locator('#videos li').count(),2);await page('monde');console.log(await tv.textContent('#v-info'));
for(const n of ['Les Rouges','Les Verts']){await tv.fill('#e-nom',n);await tv.click('#f-equipe button');}
await page('regles');await tv.selectOption('#r-mode','pause');await w(200);await page('monde');
await tv.click('.teinte >> nth=0');await w(200);assert.notEqual(await tv.locator('#scores li b').first().evaluate(e=>getComputedStyle(e.closest('li')).backgroundColor),'rgb(255, 225, 74)');const ph=[];const ctx={viewport:{width:390,height:780},hasTouch:true,isMobile:true};
for(const [n,t] of [['Léa',0],['Paul',0],['Inès',1],['Max',2]]){const p=await mk(ctx);await p.goto(B+'/jouer#'+code);await p.waitForSelector('.equipe');await p.fill('#nom',n);await p.locator('.equipe').nth(t).click();if(!ph.length)await p.screenshot({path:(process.env.IMAGES||'/tmp')+'/1.png'});await p.click('#f-nom .b');await p.waitForSelector('#dome',{state:'visible'});ph.push(p)}
const dis=i=>ph[i].isDisabled('#dome'),dit=i=>ph[i].textContent('#dit');
assert(await dis(0));
await tv.click('#actions >> text=Lancer la partie');await w(400);
for(let i=0;i<4;i++)assert(!await dis(i));
await ph[0].screenshot({path:(process.env.IMAGES||'/tmp')+'/2.png'});
await Promise.all(ph.map(p=>p.locator('#dome').dispatchEvent('pointerdown')));await w(400);
const d=await Promise.all(ph.map((_,i)=>dit(i)));console.log(d);assert.equal(d.filter(x=>x.startsWith('À toi')).length,1);
assert.equal(await tv.evaluate(()=>P.s),2);
let g=d.findIndex(x=>x.startsWith('À toi'));
await tv.evaluate(()=>scrollTo(0,0));await tv.screenshot({path:(process.env.IMAGES||'/tmp')+'/3.png'});await ph[g].screenshot({path:(process.env.IMAGES||'/tmp')+'/4.png'});
await tv.click('#actions >> text=Faux');await w(400);
assert.equal(await tv.evaluate(()=>P.s),1);console.log('après erreur',await Promise.all(ph.map((_,i)=>dit(i))));
if(g<2){assert(await dis(0)&&await dis(1))}
assert.match(await dit(g),/rebuzzer dans \d+ s/);assert.match(await ph[g].textContent('#mot'),/^\d+$/);await ph[g].screenshot({path:(process.env.IMAGES||'/tmp')+'/chrono.png'});assert.equal(await ph[g].evaluate(()=>{const p=document.querySelector('.jeu');return p.scrollHeight<=innerHeight+1}),true);
const o=g===3?2:3;await ph[o].locator('#dome').tap();await w(300);await tv.click('#actions >> text=Juste');await tv.evaluate(()=>scrollTo(0,0));await w(150);await tv.screenshot({path:(process.env.IMAGES||'/tmp')+'/8.png'});await w(300);
assert.equal(await ph[o].textContent('#score'),'1');assert(!await dis(g));
// reconnexion + rechargement
await ph[o].reload();await w(600);assert.equal(await ph[o].textContent('#score'),'1');
await w(3000);await tv.reload();await w(900);console.log(await tv.evaluate(()=>P.log),await tv.textContent('#dit'));
await tv.click('#actions >> text=Reprendre');await w(300);
// télécommande
const jeton=await tv.evaluate(()=>JSON.parse(localStorage['bt-partie']).jeton);
const r=await mk(ctx);await r.goto(B+'/#tele.'+code+'.'+jeton);await w(500);
await ph[2].locator('#dome').tap();await w(300);await r.screenshot({path:(process.env.IMAGES||'/tmp')+'/5.png'});await r.evaluate(()=>scrollTo(0,500));await r.screenshot({path:(process.env.IMAGES||'/tmp')+'/5.png'});await r.click('text=Annuler');await w(300);
await r.click('#actions >> text=Pause');await w(300);assert.equal(await tv.evaluate(()=>P.s),2);assert(await dis(2));
await r.click('#actions >> text=Vidéo suivante');await w(300);
await tv.evaluate(()=>dire({t:'reglages',blocage:1}));await ph[2].locator('#dome').tap();await w(300);await tv.click('#actions >> text=Faux');await w(1400);assert.equal(await ph[2].textContent('#mot'),'BUZZ');assert(!await dis(2));
await tv.evaluate(()=>P.set(0));await w(300);console.log('fin:',await tv.textContent('#dit'),await dit(0));
// joueur manuel, retrait, mauvais jeton, plein écran
await page('monde');await tv.fill('#j-nom','Mamie');await tv.click('#f-joueur button');await w(200);
await tv.click('#joueurs li:nth-child(1) .lien');await tv.click('#joueurs li:nth-child(1) .lien');await w(300);assert(await ph[0].isVisible('#inscription'));
await tv.screenshot({path:(process.env.IMAGES||'/tmp')+'/6.png',fullPage:true});
await tv.evaluate(()=>scrollTo(0,0));await tv.click('#agrandir');await w(600);await tv.screenshot({path:(process.env.IMAGES||'/tmp')+'/qr.png'});assert(await tv.evaluate(()=>{const q=document.querySelector('#qr-grand').getBoundingClientRect(),g=document.querySelector('#grand');return !!document.fullscreenElement&&g.scrollHeight<=innerHeight&&q.left>innerWidth*.2&&q.right<innerWidth*.8&&q.top>=0}));await tv.click('#grand');await w(500);assert(await tv.evaluate(()=>!document.fullscreenElement&&document.querySelector('#grand').hidden));
await tv.click('text=Plein écran');await w(500);assert(await tv.evaluate(()=>!!document.fullscreenElement));await tv.screenshot({path:(process.env.IMAGES||'/tmp')+'/7.png'});
const x=await mk(ctx);await x.goto(B+'/#tele.'+code+'.faux');await w(400);assert(await x.isVisible('#accueil'));
await x.goto(B+'/jouer#ZZZZ');await w(500);console.log(await x.textContent('#message'));
const vu=await new Promise(res=>{const s=new WebSocket('ws://localhost:8787/ws/'+code);s.onopen=()=>{s.send('{"t":"bonjour"}');s.send('{"t":"zero"}')};let a='';s.onmessage=e=>a+=e.data;setTimeout(()=>{s.close();res(a)},400)});
assert(!/jeton|cle"|videos/.test(vu));assert(/"score":1/.test(vu));
console.log('erreurs',errs);await br.close();
