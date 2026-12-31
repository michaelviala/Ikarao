// Serveur du blind test : une "Partie" par code, qui décide seule qui a buzzé en premier.
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT) || 8787, HOTE = process.env.HOTE || "127.0.0.1"; // derrière Nginx, Caddy…
const DONNEES = process.env.DONNEES || path.join(__dirname, "donnees");
const MAX_PARTIES = 500;

const LETTRES = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // sans I ni O, faciles à confondre
const COULEURS = ["#ffc52e", "#2fd6c3", "#ff9ccf", "#a8e04a", "#6cc8ff", "#ff8f45", "#c3a6ff", "#ffffff"];
const MAX_JOUEURS = 60, MAX_EQUIPES = 12, MAX_VIDEOS = 2000, MAX_FILE = 300;
const OUBLI = 180 * 24 * 3600 * 1000; // une partie sans vidéo, inutilisée depuis 180 jours, est effacée

const id = () => crypto.randomUUID().slice(0, 8);
const texte = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
// Fiche d'une vidéo : thème, tags et période (une année seule, ou de telle à telle année)
function fiche(m) {
  const an = v => Number.isInteger(v) && v >= 1900 && v <= 2100 ? v : null;
  let de = an(m.de), a = an(m.a) ?? de;
  if (de === null || a < de) de = a = null;
  const tags = Array.isArray(m.tags) ? [...new Set(m.tags.slice(0, 20).map(t => texte(t, 24).toLowerCase()).filter(Boolean))].slice(0, 10) : [];
  return { titre: texte(m.titre, 120), theme: texte(m.theme, 30), tags, de, a };
}
const entier = (v, min, max) => Math.min(max, Math.max(min, Math.round(Number(v)) || 0));

// Titre de la vidéo, et refus de YouTube si elle ne peut pas être lue hors de son site.
async function titre(v) {
  try {
    const r = await fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + v), { signal: AbortSignal.timeout(5000) });
    if (r.ok) return { titre: texte((await r.json()).title, 120) };
    return { titre: null, statut: r.status };
  } catch { return { titre: null, statut: 0 }; }
}

class Partie {
  constructor(etat) { this.e = etat; this.prises = new Set(); this.minuteur = null; }

  static creer(code) {
    const p = new Partie({
      code, jeton: crypto.randomUUID(), phase: "attente", courant: null, lancement: 0, buzz: null,
      reglages: { points: 1, blocage: 10 }, equipes: [], joueurs: [], videos: [], file: []
    });
    p.garder();
    return p;
  }

  fichier() { return path.join(DONNEES, this.e.code + ".json"); }
  garder() { this.minuteur ??= setTimeout(() => this.ecrire(), 500); } // après coup : ne retarde jamais un buzz
  ecrire() {
    clearTimeout(this.minuteur); this.minuteur = null;
    try { fs.writeFileSync(this.fichier() + ".tmp", JSON.stringify(this.e), { mode: 0o600 }); fs.renameSync(this.fichier() + ".tmp", this.fichier()); }
    catch (err) { console.error("Sauvegarde impossible :", err.message); }
  }

  // ---- Ce que chacun voit. Les secrets (jeton, clé des joueurs) ne sortent jamais d'ici. ----
  camp(j) { return this.e.equipes.find(q => q.id === j.equipe) || j; } // ce qui marque : l'équipe, sinon le joueur seul

  diffuser(pour) { // la bibliothèque, plus lourde, ne part que si elle a changé : un buzz reste léger
    const e = this.e, maintenant = Date.now(), prises = [...this.prises];
    const infos = prises.map(p => p.info);
    const presents = new Set(infos.map(i => i.joueur));
    const bloque = c => Math.max(0, (c.bloque || 0) - maintenant);
    const commun = {
      t: "etat", code: e.code, phase: e.phase, buzz: e.buzz, reglages: e.reglages,
      equipes: e.equipes.map(q => ({ id: q.id, nom: q.nom, couleur: q.couleur, score: q.score, bloque: bloque(q) })),
      joueurs: e.joueurs.map(j => ({ id: j.id, nom: j.nom, couleur: j.couleur, score: j.score, equipe: j.equipe, manuel: !j.cle, present: presents.has(j.id), bloque: bloque(this.camp(j)) }))
    };
    const pourJoueurs = JSON.stringify(commun);
    const pourAdmin = JSON.stringify({ ...commun, file: e.file, courant: e.courant, lancement: e.lancement, ecran: infos.some(i => i.ecran) });
    const biblio = this.biblio || pour ? JSON.stringify({ t: "videos", videos: e.videos }) : null;
    if (biblio) prises.forEach((p, i) => { if (infos[i].admin && (this.biblio || p === pour)) p.send(biblio); });
    this.biblio = false;
    prises.forEach((p, i) => { try { if (infos[i].admin) p.send(pourAdmin); else if (infos[i].joueur || infos[i].visiteur) p.send(pourJoueurs); } catch {} });
  }

  message(ws, brut) {
    let m; try { m = JSON.parse(brut); } catch { return; }
    if (!m || typeof m !== "object") return;
    const qui = ws.info;
    const change = m.t === "admin" || m.t === "bonjour" ? this.entrer(ws, m)
      : qui.admin ? this.commande(m)
      : m.t === "rejoindre" ? this.rejoindre(ws, m)
      : qui.joueur ? this.joueur(qui.joueur, m) : false;
    if (!change) return;
    this.diffuser(m.t === "admin" ? ws : null); // d'abord prévenir tout le monde, ensuite enregistrer
    this.garder();
  }

  entrer(ws, m) {
    if (m.t === "admin") {
      if (m.jeton !== this.e.jeton) { ws.send(JSON.stringify({ t: "refus" })); return false; }
      ws.info = { admin: true, ecran: !!m.ecran };
      return true;
    }
    // Un téléphone déjà inscrit retrouve sa place grâce à sa clé.
    const j = m.cle && this.e.joueurs.find(x => x.cle === m.cle);
    ws.info = j ? { joueur: j.id } : { visiteur: true };
    ws.send(JSON.stringify({ t: "moi", id: j ? j.id : null }));
    return true;
  }

  rejoindre(ws, m) {
    const nom = texte(m.nom, 20), cle = texte(m.cle, 64), e = this.e;
    if (!nom || cle.length < 16) return false;
    let j = e.joueurs.find(x => x.cle === cle);
    if (!j) {
      if (e.joueurs.length >= MAX_JOUEURS) { ws.send(JSON.stringify({ t: "erreur", texte: "La partie est complète." })); return false; }
      j = this.nouveau(nom, cle);
    }
    j.nom = nom;
    j.equipe = e.equipes.some(q => q.id === m.equipe) ? m.equipe : null;
    ws.info = { joueur: j.id };
    ws.send(JSON.stringify({ t: "moi", id: j.id }));
    return true;
  }

  nouveau(nom, cle) {
    const j = { id: id(), cle, nom, equipe: null, score: 0, bloque: 0, couleur: COULEURS[this.e.joueurs.length % COULEURS.length] };
    this.e.joueurs.push(j);
    return j;
  }

  joueur(jid, m) {
    const j = this.e.joueurs.find(x => x.id === jid);
    return m.t === "buzz" && !!j && this.buzzer(j);
  }

  buzzer(j) { // les messages arrivent un par un : le premier traité gagne, les suivants trouvent la phase "buzz"
    if (this.e.phase !== "lecture" || (this.camp(j).bloque || 0) > Date.now()) return false;
    this.e.phase = "buzz";
    this.e.buzz = j.id;
    return true;
  }

  debloquer() { for (const c of [...this.e.equipes, ...this.e.joueurs]) c.bloque = 0; }

  commande(m) {
    const e = this.e, j = e.joueurs.find(x => x.id === m.id), q = e.equipes.find(x => x.id === m.id);
    switch (m.t) {
      // Lecture
      case "lancer":
        if (!e.videos.some(v => v.id === m.id)) return false;
        if (!e.file.includes(m.id)) e.file.push(m.id);
        e.courant = m.id; e.lancement++; e.phase = "lecture"; e.buzz = null; this.debloquer(); return true;
      case "lecture": if (e.phase !== "pause" || !e.courant) return false; e.phase = "lecture"; return true;
      case "pause": if (e.phase !== "lecture") return false; e.phase = "pause"; return true;
      case "fin": if (e.phase === "buzz" || e.phase === "attente") return false; e.phase = "attente"; return true;
      case "buzzer": return !!j && !j.cle && this.buzzer(j); // joueur sans téléphone
      case "juger": {
        const b = e.joueurs.find(x => x.id === e.buzz);
        if (e.phase !== "buzz") return false;
        if (b && m.verdict === "bon") { this.camp(b).score += e.reglages.points; this.debloquer(); }
        if (b && m.verdict === "faux") this.camp(b).bloque = Date.now() + e.reglages.blocage * 1000;
        e.phase = "lecture"; e.buzz = null; return true;
      }
      // Scores, joueurs, équipes
      case "score": { const c = q || j; if (!c) return false; c.score = entier(c.score + entier(m.plus, -100, 100), -9999, 9999); return true; }
      case "equipe+": {
        if (e.equipes.length >= MAX_EQUIPES) return false;
        const prise = new Set(e.equipes.map(x => x.couleur));
        const couleur = COULEURS.find(c => !prise.has(c)) || COULEURS[e.equipes.length % COULEURS.length];
        e.equipes.push({ id: id(), nom: texte(m.nom, 20) || "Équipe " + (e.equipes.length + 1), couleur, score: 0, bloque: 0 }); return true;
      }
      case "couleur": { // passe à la prochaine couleur qu'aucune autre équipe n'utilise
        if (!q) return false;
        const i = COULEURS.indexOf(q.couleur), suite = [...COULEURS.slice(i + 1), ...COULEURS.slice(0, i)];
        q.couleur = suite.find(c => !e.equipes.some(x => x.couleur === c)) || suite[0]; return true;
      }
      case "joueur+": { const nom = texte(m.nom, 20); if (!nom || e.joueurs.length >= MAX_JOUEURS) return false; this.nouveau(nom, null).equipe = e.equipes.some(x => x.id === m.equipe) ? m.equipe : null; return true; }
      case "nommer": { const c = q || j, nom = texte(m.nom, 20); if (!c || !nom) return false; c.nom = nom; return true; }
      case "affecter": if (!j) return false; j.equipe = e.equipes.some(x => x.id === m.equipe) ? m.equipe : null; return true;
      case "retirer":
        if (q) { e.equipes = e.equipes.filter(x => x !== q); for (const x of e.joueurs) if (x.equipe === q.id) x.equipe = null; return true; }
        if (j) {
          e.joueurs = e.joueurs.filter(x => x !== j);
          if (e.buzz === j.id) { e.buzz = null; e.phase = "pause"; }
          for (const p of this.prises) if (p.info.joueur === j.id) { p.info = { visiteur: true }; p.send(JSON.stringify({ t: "moi", id: null })); }
          return true;
        }
        return false;
      case "zero": for (const c of [...e.equipes, ...e.joueurs]) { c.score = 0; c.bloque = 0; } return true;
      case "reglages": e.reglages = { points: entier(m.points, 1, 100), blocage: entier(m.blocage, 0, 60) }; return true;
      case "soiree": // on garde la bibliothèque et les équipes, on repart avec de nouveaux joueurs
        e.joueurs = []; for (const c of e.equipes) { c.score = 0; c.bloque = 0; }
        e.phase = "attente"; e.buzz = null; e.courant = null;
        for (const p of this.prises) if (p.info.joueur) { p.info = { visiteur: true }; p.send(JSON.stringify({ t: "moi", id: null })); }
        return true;
      // Bibliothèque
      case "videos+": {
        const connues = new Set(e.videos.map(v => v.yt)), avant = e.videos.length;
        for (const v of Array.isArray(m.videos) ? m.videos.slice(0, 200) : []) {
          if (!v || !/^[\w-]{11}$/.test(v.yt || "") || connues.has(v.yt) || e.videos.length >= MAX_VIDEOS) continue;
          connues.add(v.yt);
          const f = fiche(v), n = { id: id(), yt: v.yt, ...f, titre: f.titre || "Vidéo " + (e.videos.length + 1) };
          e.videos.push(n);
          if (m.file && e.file.length < MAX_FILE) e.file.push(n.id);
        }
        return this.biblio = e.videos.length > avant;
      }
      case "video": { const v = e.videos.find(x => x.id === m.id), f = fiche(m); if (!v || !f.titre) return false; Object.assign(v, f); return this.biblio = true; }
      case "video-":
        if (!e.videos.some(v => v.id === m.id)) return false;
        e.videos = e.videos.filter(v => v.id !== m.id); this.biblio = true;
        return this.sortir(m.id), true;
      // Playlist de la soirée : une suite de vidéos de la bibliothèque
      case "file+": {
        const la = new Set(e.file), connues = new Set(e.videos.map(v => v.id));
        for (const i of Array.isArray(m.ids) ? m.ids : []) if (connues.has(i) && !la.has(i) && e.file.length < MAX_FILE) { la.add(i); e.file.push(i); }
        return true;
      }
      case "file-": this.sortir(m.id); return true;
      case "vider": e.file = e.file.filter(i => i === e.courant && e.phase !== "attente"); return true;
      case "monter": { const i = e.file.indexOf(m.id); if (i < 1) return false; e.file.splice(i - 1, 0, ...e.file.splice(i, 1)); return true; }
      case "melanger": { // seulement ce qui n'est pas encore passé
        const n = e.file.indexOf(e.courant) + 1, reste = e.file.splice(n);
        for (let i = reste.length - 1; i > 0; i--) { const k = crypto.randomInt(i + 1); [reste[i], reste[k]] = [reste[k], reste[i]]; }
        e.file.push(...reste); return true;
      }
    }
    return false;
  }

  sortir(vid) {
    const e = this.e;
    e.file = e.file.filter(i => i !== vid);
    if (e.courant === vid) { e.courant = null; e.phase = "attente"; e.buzz = null; }
  }
}

/* ---- Parties gardées sur le disque ---- */
fs.mkdirSync(DONNEES, { recursive: true });
const parties = new Map();
function oublier() { // efface les parties inutilisées
  for (const f of fs.readdirSync(DONNEES)) {
    const code = f.match(/^([A-Z]{4})\.json$/)?.[1], chemin = path.join(DONNEES, f);
    if (!code || parties.get(code)?.prises.size || Date.now() - fs.statSync(chemin).mtimeMs < OUBLI) continue;
    try { if (JSON.parse(fs.readFileSync(chemin, "utf8")).videos.length) continue; } catch { continue; } // une bibliothèque remplie n'est jamais effacée
    fs.unlinkSync(chemin); parties.delete(code);
  }
}
oublier(); setInterval(oublier, 24 * 3600 * 1000);
for (const f of fs.readdirSync(DONNEES)) if (/^[A-Z]{4}\.json$/.test(f)) {
  try { parties.set(f.slice(0, 4), new Partie(JSON.parse(fs.readFileSync(path.join(DONNEES, f), "utf8")))); } catch (err) { console.error("Partie illisible :", f, err.message); }
}

/* ---- Pages et API ---- */
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".json": "application/json" };
const pages = new Map(fs.readdirSync(path.join(__dirname, "public")).map(f => ["/" + f, { type: TYPES[path.extname(f)], corps: fs.readFileSync(path.join(__dirname, "public", f)) }]));
pages.set("/", pages.get("/index.html")); pages.set("/jouer", pages.get("/jouer.html"));

function repondre(res, statut, corps, type = "application/json") {
  res.writeHead(statut, { "Content-Type": type, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin" });
  res.end(typeof corps === "string" || Buffer.isBuffer(corps) ? corps : JSON.stringify(corps));
}
const serveur = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/api/partie" && req.method === "POST") {
    if (parties.size >= MAX_PARTIES) return repondre(res, 503, { erreur: "Trop de parties" });
    let code; do code = Array.from({ length: 4 }, () => LETTRES[crypto.randomInt(LETTRES.length)]).join(""); while (parties.has(code));
    const p = Partie.creer(code); parties.set(code, p);
    return repondre(res, 200, { code, jeton: p.e.jeton });
  }
  if (url.pathname === "/api/titre") {
    const v = url.searchParams.get("v") || "";
    return /^[\w-]{11}$/.test(v) ? repondre(res, 200, await titre(v)) : repondre(res, 400, { erreur: "Vidéo invalide" });
  }
  const page = pages.get(url.pathname);
  page && (req.method === "GET" || req.method === "HEAD") ? repondre(res, 200, page.corps, page.type) : repondre(res, 404, "Introuvable", "text/plain; charset=utf-8");
});

/* ---- Liaisons avec la télé et les téléphones ---- */
const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 });
serveur.on("upgrade", (req, prise, tete) => {
  const code = req.url.match(/^\/ws\/([A-Z]{4})$/)?.[1];
  if (!code) return prise.destroy();
  wss.handleUpgrade(req, prise, tete, ws => {
    const p = parties.get(code);
    ws.on("error", () => {});
    if (!p) { ws.send(JSON.stringify({ t: "inconnue" })); return ws.close(4004); }
    ws.info = {}; ws.vu = Date.now(); p.prises.add(ws);
    ws.on("message", (brut, binaire) => { ws.vu = Date.now(); if (binaire) return; const t = brut.toString(); if (t === "ping") return ws.send("pong"); p.message(ws, t); });
    ws.on("close", () => { p.prises.delete(ws); p.diffuser(); });
  });
});
setInterval(() => { for (const p of parties.values()) for (const ws of p.prises) if (Date.now() - ws.vu > 60000) ws.terminate(); }, 15000);

serveur.listen(PORT, HOTE, () => console.log(`Blind test sur http://${HOTE}:${PORT}`));
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { for (const p of parties.values()) if (p.minuteur) p.ecrire(); process.exit(0); });
