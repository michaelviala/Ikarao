// Nombre de vues, avec une fausse API YouTube. Lancer le serveur avec YOUTUBE_API=http://localhost:8790
import http from 'http';
import { chromium } from 'playwright-core';
import assert from 'assert';
const B='http://localhost:8787';
const br=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-proxy-server']});
const mock=`window.YT={Player:class{constructor(id,o){this.s=-1;this.o=o;this.log=[];window.P=this;const d=document.getElementById(id);d.style.background='#234';setTimeout(()=>o.events.onReady({}),50)}
set(s){this.s=s;setTimeout(()=>this.o.events.onStateChange({data:s}),30)}
loadVideoById(v){this.log.push('load '+v);this.set(3);this.set(1)}cueVideoById(v,t){this.log.push('cue '+v+' '+t);this.set(5)}playVideo(){this.log.push('play');this.set(1)}pauseVideo(){this.log.push('pause');this.set(2)}stopVideo(){this.set(5)}getPlayerState(){return this.s}getCurrentTime(){return 42}}};onYouTubeIframeAPIReady()`;
const errs=[];
const mk=async(o)=>{const c=await br.newContext(o);await c.route('https://www.youtube.com/**',r=>r.fulfill({contentType:'text/javascript',body:mock}));const p=await c.newPage();p.setDefaultTimeout(5000);p.on('pageerror',e=>errs.push(e.message));return p};
const w=ms=>new Promise(r=>setTimeout(r,ms)),BONNE='AIzaBonneClePourLeTest0000',demandes=[];
const api=http.createServer((q,r)=>{const u=new URL(q.url,'http://x'),ids=u.searchParams.get('id').split(',');demandes.push(ids.length);assert(!q.url.includes('AIza'));
  if(q.headers['x-goog-api-key']!==BONNE){r.writeHead(400);return r.end('{"error":{"details":[{"reason":"API_KEY_INVALID"}]}}')}
  r.end(JSON.stringify({items:ids.filter(i=>i!=='bbbbbbbbbbb').map(id=>({id,statistics:id==='ccccccccccc'?{}:{viewCount:String(id==='ddddddddddd'?1234567:id==='aaaaaaaaaaa'?900:5)}}))}))}).listen(8790);
const p=await mk({viewport:{width:1280,height:720}}),titres=()=>p.locator('#catalogue .texte b').allTextContents();await p.goto(B);await p.click('#creer');await p.waitForSelector('#code:not(:empty)');
const ajout=v=>p.evaluate(v=>dire({t:'videos+',videos:v}),v);await ajout('abcd'.split('').map(x=>({yt:x.repeat(11),titre:x.toUpperCase()})));await ajout([{yt:'eeeeeeeeeee',titre:'Blind test du nouvel an'}]);await w(400);
assert(await p.isVisible('#sans-cle'));assert(!/inconnues/.test(await p.textContent('#catalogue')));assert.equal(await p.evaluate(()=>videos[4].theme),'Fête'); // reclassée toute seule
await p.click('#vers-cle');await p.fill('#cle','AIzaMauvaiseClePourLeTest0');await p.click('#f-cle .b');await w(400);assert.match(await p.textContent('#cle-etat'),/ne reconnaît pas/);
await p.fill('#cle',BONNE);await p.click('#f-cle .b');await w(500);assert.match(await p.textContent('#cle-etat'),/Clé enregistrée/);await p.screenshot({path:(process.env.IMAGES||'/tmp')+'/v-regles.png',fullPage:true});
await p.click('#t-biblio');assert.equal(await p.inputValue('#q-tri'),'vues');assert.deepEqual(await titres(),['D','A','Blind test du nouvel an','C','B']);const t=(await p.textContent('#catalogue')).replace(/\s/g,' ');assert(/1 234 567 vues/.test(t)&&(t.match(/Vues inconnues/g)||[]).length===2,t);
await p.screenshot({path:(process.env.IMAGES||'/tmp')+'/v-biblio.png',fullPage:true});assert(!(await p.evaluate(()=>JSON.stringify(etat)+JSON.stringify(videos))).includes('AIza'));
await ajout(Array.from({length:60},(_,i)=>({yt:'x'.repeat(9)+(10+i),titre:'x'+i})));await w(500);assert.deepEqual(demandes.slice(-2),[50,10]);assert.equal(await p.evaluate(()=>videos.filter(v=>v.vues===5).length),61);
await p.click('#t-regles');await p.click('#oter-cle');await w(300);assert(await p.evaluate(()=>!etat.vues.cle&&videos.every(v=>v.vues==null)));
assert.deepEqual(errs,[]);console.log('vues : ok');await br.close();api.close();
