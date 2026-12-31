// La bibliothèque : ajout, classement, recherche, modification, playlist. Même préparation que partie.mjs.
import { chromium } from 'playwright-core';
import assert from 'assert';
const B = 'http://localhost:8787', I = process.env.IMAGES || '/tmp';
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-proxy-server'] });
const c = await br.newContext({ viewport: { width: 1280, height: 720 } });
await c.route('https://www.youtube.com/**', r => r.abort());
const titres = { aaaaaaaaaa1: 'Blind test années 80', aaaaaaaaaa2: 'Le Roi lion, générique', aaaaaaaaaa3: 'Été 1998', aaaaaaaaaa4: 'Rock des années 2000', aaaaaaaaaa5: 'Sans rien' };
await c.route('**/api/titre?v=*', r => { const v = new URL(r.request().url()).searchParams.get('v'); return r.fulfill({ json: titres[v] ? { titre: titres[v] } : { titre: null, statut: 404 } }); });
const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(B); await p.click('#creer'); await p.waitForSelector('#biblio:not([hidden])');
const lien = n => 'https://youtu.be/aaaaaaaaaa' + n;
async function ajouter(ns, theme, per, tags, file = false) {
  await p.fill('#liens', ns.map(lien).join('\n')); await p.fill('#a-theme', theme); await p.fill('#a-periode', per); await p.fill('#a-tags', tags); await p.setChecked('#a-file', file);
  await p.click('#f-video button'); await p.waitForFunction(() => /ajout[ée]e/.test($('v-info').textContent)); await p.waitForTimeout(150); return p.textContent('#v-info');
}
const vus = () => p.locator('#catalogue .texte b').allTextContents();
await ajouter([1, 4], '', '', 'facile');
await ajouter([2], 'Disney', '1994', 'enfants, Facile');
await ajouter([3], 'Pop', '1998', 'été');
assert.match(await ajouter([5, 1, 9], '', '', ''), /1 vidéo ajoutée.*déjà.*introuvable/);
assert.deepEqual(await vus(), ['Sans rien', 'Été 1998', 'Le Roi lion, générique', 'Rock des années 2000', 'Blind test années 80']);
await p.fill('#q', 'ete'); assert.deepEqual(await vus(), ['Été 1998']);
await p.fill('#q', '1985'); assert.deepEqual(await vus(), ['Blind test années 80']);
await p.fill('#q', ''); await p.selectOption('#q-epoque', '1990'); assert.equal((await vus()).length, 2);
await p.selectOption('#q-epoque', '-'); assert.deepEqual(await vus(), ['Sans rien']);
await p.click('#effacer'); await p.click('#q-tags >> text=facile'); assert.equal((await vus()).length, 3);
await p.selectOption('#q-theme', 'disney'); assert.deepEqual(await vus(), ['Le Roi lion, générique']);
await p.click('#effacer'); await p.selectOption('#q-tri', 'annee'); assert.equal((await vus())[0], 'Blind test années 80'); assert.equal((await vus())[4], 'Sans rien');
await p.locator('#catalogue li', { hasText: 'Sans rien' }).locator('text=Modifier').click();
const f = p.locator('#catalogue form'); await f.locator('input').nth(1).fill('Jeux <b>vidéo</b>'); await f.locator('input').nth(2).fill('bidule'); await f.locator('text=Enregistrer').click();
assert(await f.isVisible()); await f.locator('input').nth(2).fill('1990-2005'); await p.screenshot({ path: I + '/b-fiche.png', fullPage: true }); await f.locator('text=Enregistrer').click(); await p.waitForTimeout(200);
await p.fill('#q', '1998'); assert.equal((await vus()).length, 2); assert.match(await p.textContent('#catalogue'), /Jeux <b>vidéo<\/b>, 1990-2005/);
await p.click('#tout'); await p.click('#t-playlist'); await p.waitForTimeout(200); assert.equal(await p.locator('#videos li').count(), 2);
await p.click('#videos li:nth-child(2) >> text=↑'); await p.click('#videos li:nth-child(1) >> text=Retirer'); await p.waitForTimeout(200); assert.equal(await p.locator('#videos li').count(), 1);
await p.click('#t-biblio'); await p.click('#effacer'); assert.equal((await vus()).length, 5);
// sauvegarde puis rechargement dans une partie neuve
await p.click('#t-regles'); const [d] = await Promise.all([p.waitForEvent('download'), p.click('#exporter')]); await d.saveAs(I + '/biblio.json');
await p.screenshot({ path: I + '/b-regles.png', fullPage: true });
await p.evaluate(() => localStorage.clear()); await p.reload(); await p.click('#creer'); await p.waitForSelector('#biblio:not([hidden])');
await p.setInputFiles('#fichier', I + '/biblio.json'); await p.waitForTimeout(300); assert.equal((await vus()).length, 5);
await p.click('#t-regles'); await p.click('text=Commencer une nouvelle soirée'); await p.click('text=Confirmer ?'); await p.waitForTimeout(200); await p.click('#t-biblio'); assert.equal((await vus()).length, 5);
const code = await p.textContent('#code'), jeton = await p.evaluate(() => partie.jeton), m = await br.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }), t = await m.newPage(); t.on('pageerror', e => errs.push(e.message));
await t.goto(B + '/#tele.' + code + '.' + jeton); await t.waitForSelector('#catalogue li'); assert(await t.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await t.screenshot({ path: I + '/b-tel.png' });
assert.deepEqual(errs, []); console.log('bibliothèque : ok'); await br.close();
