// Règle habituelle (pause au buzz, puis la vidéo donne la solution), joué dans Chrome avec trois téléphones. Mêmes préparatifs que partie.mjs.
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
await dire({t:'videos+',file:true,videos:[{yt:'dQw4w9WgXcQ',titre:'A'},{yt:'9bZkp7q19f0',titre:'B'}]});await dire({t:'equipe+',nom:'Rouges'});await dire({t:'reglages',secondes:2,max:3,blocage:2});await w(300);
const ph=[];
for(const [n,t] of [['Léa',0],['Paul',0],['Max',1]]){const p=await mk(ctx);await p.goto(B+'/jouer#'+code);await p.waitForSelector('.equipe');await p.fill('#nom',n);await p.locator('.equipe').nth(t).click();await p.click('#f-nom .b');await p.waitForSelector('#dome',{state:'visible'});ph.push(p)}
const [lea,paul,max]=ph,dit=p=>p.textContent('#dit'),P=()=>tv.evaluate(()=>P.s),buzz=async p=>{await p.locator('#dome').tap();await w(250)},scores=()=>tv.evaluate(()=>[etat.equipes[0].score,...etat.joueurs.filter(j=>!j.equipe).map(j=>j.score)]);
assert.equal(await tv.evaluate(()=>etat.reglages.mode),'relance');
await act('Lancer la partie');await w(400);await buzz(lea);
// pause, compte à rebours, reprise seule
assert.equal(await P(),2);assert.match(await tv.textContent('#dit'),/Léa répond/);assert(await tv.isVisible('#compte'));assert.match(await dit(lea),/Dis ta réponse/);assert.match(await lea.textContent('#mot'),/^[12]$/);assert.match(await dit(max),/Léa répond/);
await tv.evaluate(()=>scrollTo(0,0));await tv.screenshot({path:I+'/n-buzz.png'});await lea.screenshot({path:I+'/n-tel.png'});
await w(2100);assert.equal(await P(),1);assert(await tv.isHidden('#compte'));assert.match(await dit(lea),/rebuzzer dans [12] s/);assert.match(await lea.textContent('#mot'),/^[12]$/);await lea.screenshot({path:I+'/n-chrono.png'});assert.match(await dit(paul),/rebuzzer dans/);assert(await paul.isDisabled('#dome'));assert.match(await dit(max),/autre réponse/);
// le décompte fini, Léa peut rebuzzer ; Max passe d'abord, relancé à la main
await w(2000);assert.equal(await lea.textContent('#mot'),'BUZZ');assert(!await lea.isDisabled('#dome'));assert.equal(await tv.locator('#scores .bloque').count(),0);
await buzz(max);assert.equal(await P(),2);await act('Relancer');await w(200);assert.equal(await P(),1);await tv.screenshot({path:I+'/n-qui.png'});
const r=await mk(ctx);await r.goto(B+'/#tele.'+code+'.'+jeton);await r.waitForSelector('#actions .nom');await r.screenshot({path:I+'/n-tele.png'});assert(await r.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
// Max avait juste : +1, et Léa, qui avait répondu avant, perd un point. Double appui sans effet. La vidéo ne s'arrête pas.
await tv.evaluate(()=>{const m={t:'trancher',rang:1,manche:etat.manche};dire(m);dire(m)});await w(200);assert.deepEqual(await scores(),[-1,1]);assert.equal(await P(),1);assert.match(await tv.textContent('#dit'),/Bonne réponse, Max/);await tv.screenshot({path:I+'/n-gagne.png'});for(const p of ph)assert(!await p.isDisabled('#dome'));
// correction : Léa avait juste, Max n'est pas pénalisé car il a répondu après
await act('Corriger');await w(200);assert.deepEqual(await scores(),[0,0]);await r.click('#actions >> text=Léa');await w(200);assert.deepEqual(await scores(),[1,0]);
// Léa se trompe puis trouve : -1 et +1. Limite de 3 atteinte : aucun décompte, aucun buzzer actif
await buzz(lea);await act('Relancer');await w(2200);await buzz(lea);await act('Relancer');await w(2200);await buzz(max);await act('Relancer');await w(200);
for(const p of ph){assert(await p.isDisabled('#dome'));assert.match(await dit(p),/Plus de buzz/);assert.equal(await p.textContent('#mot'),'BUZZ')}
await act('2. Léa');await w(200);assert.deepEqual(await scores(),[1,0]);for(const p of ph)assert(!await p.isDisabled('#dome'));
// annuler un buzz, attendre, personne
await buzz(max);await act('Annuler ce buzz');await w(200);assert(!await max.isDisabled('#dome'));assert.equal(await P(),1);
await buzz(max);await act('Attendre');await w(2300);assert.equal(await P(),2);await act('Relancer');await w(200);await act('Personne');await w(200);assert.deepEqual(await scores(),[1,-1]);assert.match(await tv.textContent('#dit'),/Personne n'avait/);
// sans malus ; trois appuis en même temps : un seul passe ; la vidéo finit avant le verdict
await dire({t:'reglages',malus:0,max:3});await w(100);await Promise.all(ph.map(p=>p.locator('#dome').dispatchEvent('pointerdown')));await w(300);assert.equal(await tv.evaluate(()=>etat.reponses.length),1);await act('Relancer');await w(200);
await tv.evaluate(()=>P.set(0));await w(300);assert.equal(await tv.evaluate(()=>etat.phase),'attente');const av=await scores();await act('Personne');await w(200);assert.deepEqual(await scores(),av);
await tv.click('#t-regles');await tv.screenshot({path:I+'/n-regles.png',fullPage:true});await tv.selectOption('#r-mode','pause');await w(200);assert(await tv.isVisible('#l-blocage'));assert(await tv.isHidden('#r-max'));
assert.deepEqual(errs,[]);console.log('relance : ok');await br.close();
