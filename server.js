// Serveur du blind test : une "Partie" par code, qui décide seule de l'ordre des buzz.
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

// Nombre de vues de 50 vidéos au plus
const JOUR = 24 * 3600 * 1000, API = process.env.YOUTUBE_API || "https://www.googleapis.com/youtube/v3";
async function vues(ids, cle) {
  try {
    const r = await fetch(API + "/videos?part=statistics&maxResults=50&id=" + ids.join(","), { headers: { "X-goog-api-key": cle }, signal: AbortSignal.timeout(10000) }), d = await r.json();
    if (r.ok) return { vues: new Map((d.items || []).filter(v => /^\d+$/.test(v.statistics?.viewCount)).map(v => [v.id, Number(v.statistics.viewCount)])) };
    const m = JSON.stringify(d.error || {});
    return { souci: /API_KEY_INVALID/.test(m) ? "cle" : /quota|rateLimit/i.test(m) ? "quota" : /accessNotConfigured|SERVICE_DISABLED/.test(m) ? "api" : r.status === 403 ? "refus" : "reseau" };
  } catch { return { souci: "reseau" }; }
}

// Trajet d'un message du téléphone au serveur : la moitié de l'aller-retour habituel, mesuré par le serveur
function mesurer(ws) { if (ws.readyState === 1 && !ws.ping0) { ws.ping0 = performance.now(); ws.ping(); } }
function retard(ws) { const l = [...(ws.trajets || [])].sort((x, y) => x - y); return l.length ? Math.min(250, l[l.length >> 1] / 2) : 0; }

class Partie {
  constructor(etat) {
    // mode « relance » (habituel) : le buzz met en pause, on répond à l'oral, la vidéo repart et donne la solution, puis l'animateur touche le nom de celui qui avait juste.
    // mode « fin » : la vidéo continue, chaque buzz est noté avec son temps, on répond à l'oral à l'arrêt. Mode « pause » : le premier buzz arrête la vidéo.
    const { points = 1, blocage = 10, mode = "relance", secondes = 5, max = 3, malus = 1 } = etat.reglages;
    etat.reglages = { points, blocage, mode: etat.regles >= 2 ? mode : "relance", secondes, max, malus }; etat.regles = 2; // les parties d'avant le 1er janvier 2027 passent à la nouvelle règle
    if (etat.phase === "buzz") { etat.phase = "pause"; etat.buzz = null; } // serveur relancé pendant une réponse
    if (etat.phase === "reponses" && etat.reglages.mode !== "fin") { etat.phase = "pause"; etat.reponses = []; } // arrêt propre à l'autre règle
    etat.reponses ??= []; etat.manche ??= 0; etat.depart ??= 0; etat.arret ??= 0; // les buzz de la question en cours, et son chronomètre
    this.e = etat; this.prises = new Set(); this.minuteur = null;
  }

  static creer(code) {
    const p = new Partie({
      code, jeton: crypto.randomUUID(), phase: "attente", courant: null, lancement: 0, buzz: null,
      reglages: {}, equipes: [], joueurs: [], videos: [], file: []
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

  tour() { const r = this.e.phase === "reponses" && this.e.reponses.find(x => !x.faux); return r ? r.id : null; } // à qui de répondre : le plus rapide qui ne s'est pas trompé

  diffuser(pour) { // la bibliothèque, plus lourde, ne part que si elle a changé : un buzz reste léger
    const e = this.e, maintenant = Date.now(), prises = [...this.prises];
    const infos = prises.map(p => p.info);
    const presents = new Set(infos.map(i => i.joueur));
    const bloque = c => Math.max(0, (c.bloque || 0) - maintenant);
    const commun = {
      t: "etat", code: e.code, phase: e.phase, buzz: e.buzz, reglages: e.reglages, manche: e.manche, reponses: e.reponses, tour: this.tour(), bilan: e.bilan || null, defaire: !!e.defaire, reste: e.phase === "buzz" && this.limite ? Math.max(0, this.limite - maintenant) : null,
      equipes: e.equipes.map(q => ({ id: q.id, nom: q.nom, couleur: q.couleur, score: q.score, bloque: bloque(q) })),
      joueurs: e.joueurs.map(j => ({ id: j.id, nom: j.nom, couleur: j.couleur, score: j.score, equipe: j.equipe, manuel: !j.cle, present: presents.has(j.id), bloque: bloque(this.camp(j)) }))
    };
    const pourJoueurs = JSON.stringify(commun);
    const pourAdmin = JSON.stringify({ ...commun, file: e.file, courant: e.courant, lancement: e.lancement, ecran: infos.some(i => i.ecran), vues: { cle: !!e.cleYT, souci: e.souciVues || "" } });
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
      : qui.joueur ? this.joueur(qui.joueur, m, retard(ws)) : false;
    if (!change) return;
    this.diffuser(m.t === "admin" ? ws : null); // d'abord prévenir tout le monde, ensuite enregistrer
    this.garder();
  }

  entrer(ws, m) {
    if (m.t === "admin") {
      if (m.jeton !== this.e.jeton) { ws.send(JSON.stringify({ t: "refus" })); return false; }
      ws.info = { admin: true, ecran: !!m.ecran };
      setTimeout(() => this.actualiserVues());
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

  joueur(jid, m, retard) {
    const j = this.e.joueurs.find(x => x.id === jid);
    return m.t === "buzz" && !!j && this.buzzer(j, retard);
  }

  buzzer(j, retard = 0) { // les messages arrivent un par un : le premier traité gagne, les suivants trouvent la phase "buzz"
    if (this.e.phase !== "lecture" || (this.camp(j).bloque || 0) > Date.now()) return false;
    if (this.e.reglages.mode === "fin") {
      if (this.e.reponses.some(r => r.id === j.id)) return false;
      this.e.reponses.push({ id: j.id, temps: Math.max(0, Math.round(Date.now() - retard - this.e.depart)), faux: false }); // on retire le trajet du réseau, pour ne pas pénaliser un téléphone lent
      this.e.reponses.sort((x, y) => x.temps - y.temps);
      return true;
    }
    if (this.e.reglages.mode === "relance") { // après sa réponse, l'équipe (ou le joueur seul) attend quelques secondes avant de rebuzzer
      const e = this.e, s = e.reglages.secondes, manche = e.manche;
      if (e.reponses.length >= e.reglages.max) return false;
      this.arreter(); e.reponses.push({ id: j.id, temps: Math.max(0, e.arret - e.depart), faux: false }); e.defaire = null;
      clearTimeout(this.compte); this.limite = s ? Date.now() + s * 1000 : 0;
      if (s) this.compte = setTimeout(() => { if (e.phase === "buzz" && e.buzz === j.id && e.manche === manche) { this.relancer(); this.diffuser(); this.garder(); } }, s * 1000);
    }
    this.e.phase = "buzz";
    this.e.buzz = j.id;
    return true;
  }

  relancer() { clearTimeout(this.compte); this.limite = 0;
    const j = this.e.joueurs.find(x => x.id === this.e.buzz); if (j) this.camp(j).bloque = Date.now() + this.e.reglages.blocage * 1000; // le décompte part quand la vidéo repart
    this.e.buzz = null; this.repartir();
  }
  question() { const e = this.e; clearTimeout(this.compte); this.limite = 0; e.bilan = e.defaire = null; e.reponses = []; e.manche++; e.parti = false; e.depart = e.arret = Date.now(); }
  arreter() { if (this.e.phase === "lecture") this.e.arret = Date.now(); } // le chronomètre s'arrête avec la vidéo
  repartir() { if (this.e.phase !== "lecture") this.e.depart += Date.now() - this.e.arret; this.e.phase = "lecture"; }

  // Nombre de vues, par l'API officielle de YouTube : il faut la clé Google de l'animateur, qui ne ressort jamais du serveur
  async actualiserVues(cleNeuve) {
    const e = this.e, t = Date.now(), cle = e.cleYT;
    if (!cle || this.lecture || !cleNeuve && e.souciVues && t - (this.essai || 0) < 60000) return;
    const l = e.videos.filter(v => cleNeuve || !v.vuesLe || t - v.vuesLe > JOUR);
    if (!l.length) return;
    this.lecture = true; this.essai = t; let souci = "";
    for (let i = 0; i < l.length && !souci; i += 50) {
      const r = await vues(l.slice(i, i + 50).map(v => v.yt), cle);
      if (cle !== e.cleYT) { this.lecture = false; return this.actualiserVues(true); } // clé changée ou retirée entre-temps
      if (r.souci) souci = r.souci; else for (const v of l.slice(i, i + 50)) { v.vues = r.vues.get(v.yt) ?? null; v.vuesLe = t; }
    }
    if (souci) for (const v of l) if (t - (v.vuesLe || 0) > 30 * JOUR) v.vues = null; // un vieux chiffre n'est plus montré
    this.lecture = false; e.souciVues = souci; this.biblio = true; this.diffuser(); this.garder();
    if (!souci && e.videos.some(v => !v.vuesLe)) this.actualiserVues();
  }

  debloquer() { for (const c of [...this.e.equipes, ...this.e.joueurs]) c.bloque = 0; }

  gagner(gains, sens) { for (const [qui, n] of gains) { const c = [...this.e.equipes, ...this.e.joueurs].find(x => x.id === qui); if (c) c.score += sens * n; } }

  commande(m) {
    const e = this.e, j = e.joueurs.find(x => x.id === m.id), q = e.equipes.find(x => x.id === m.id);
    switch (m.t) {
      // Lecture
      case "lancer":
        if (!e.videos.some(v => v.id === m.id)) return false;
        if (!e.file.includes(m.id)) e.file.push(m.id);
        e.courant = m.id; e.lancement++; e.phase = "lecture"; e.buzz = null; this.debloquer(); this.question(); return true;
      case "lecture": if (!["pause", "reponses"].includes(e.phase) || !e.courant) return false; this.repartir(); return true;
      case "demarre": if (e.parti || e.phase !== "lecture" || m.manche !== e.manche) return false; e.parti = true; if (!e.reponses.length) e.depart = Date.now(); return false; // la vidéo joue vraiment : le chronomètre part de là
      // Mode « fin » : arrêter pour écouter les réponses, ou passer à la question suivante
      case "montrer": if (e.reglages.mode !== "fin" || !e.courant || ["buzz", "reponses"].includes(e.phase)) return false; this.arreter(); e.phase = "reponses"; return true;
      case "question": if (e.reglages.mode !== "fin" || m.manche !== e.manche || !["lecture", "reponses"].includes(e.phase)) return false; this.question(); if (e.phase === "lecture") e.parti = true; e.phase = "lecture"; return true;
      // Mode « relance »
      case "relancer": if (e.reglages.mode !== "relance" || e.phase !== "buzz") return false; this.relancer(); return true;
      case "attendre": if (e.phase !== "buzz" || !this.limite) return false; clearTimeout(this.compte); this.limite = 0; return true;
      case "oublier": if (e.reglages.mode !== "relance" || e.phase !== "buzz") return false; e.reponses.pop(); e.buzz = null; this.relancer(); return true;
      case "trancher": { // la solution est connue : le gagnant marque, ceux qui ont répondu avant lui se sont trompés ; sans gagnant, tous se sont trompés
        const i = m.rang === undefined ? e.reponses.length : Number.isInteger(m.rang) && e.reponses[m.rang] ? m.rang : -1; // par rang : un joueur peut avoir répondu deux fois
        if (e.reglages.mode !== "relance" || e.phase === "buzz" || m.manche !== e.manche || !e.reponses.length || i < 0) return false;
        const gains = e.reponses.slice(0, i + 1).map((r, k) => [this.camp(e.joueurs.find(x => x.id === r.id)).id, k === i ? e.reglages.points : -e.reglages.malus]), avant = e.reponses;
        this.gagner(gains, 1); this.question(); this.debloquer(); e.parti = true;
        e.bilan = { id: avant[i]?.id || null }; e.defaire = { gains, reponses: avant }; return true;
      }
      case "defaire": { const d = e.defaire; if (!d || e.reponses.length) return false; this.gagner(d.gains, -1); this.question(); e.parti = true; e.reponses = d.reponses.filter(r => e.joueurs.some(x => x.id === r.id)); return true; }
      case "revenir": { const r = e.reponses.findLast(x => x.faux); if (!r || e.phase !== "reponses") return false; r.faux = false; return true; }
      case "pause": if (e.phase !== "lecture") return false; this.arreter(); e.phase = "pause"; return true;
      case "fin": if (["buzz", "attente", "reponses"].includes(e.phase)) return false; this.arreter(); e.phase = "attente"; return true;
      case "buzzer": return !!j && !j.cle && this.buzzer(j); // joueur sans téléphone
      case "juger": {
        if (e.phase === "reponses") { // un double appui ne compte qu'une fois : on juge celui qui a la parole
          const r = m.id && m.id === this.tour() && e.reponses.find(x => x.id === m.id);
          if (!r) return false;
          if (m.verdict === "faux") return r.faux = true;
          if (m.verdict !== "bon") return false;
          this.camp(j).score += e.reglages.points; this.question(); e.phase = "lecture"; return true;
        }
        const b = e.joueurs.find(x => x.id === e.buzz);
        if (e.phase !== "buzz" || e.reglages.mode !== "pause") return false;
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
          e.reponses = e.reponses.filter(r => r.id !== j.id);
          if (e.buzz === j.id) { e.buzz = null; e.phase = "pause"; }
          for (const p of this.prises) if (p.info.joueur === j.id) { p.info = { visiteur: true }; p.send(JSON.stringify({ t: "moi", id: null })); }
          return true;
        }
        return false;
      case "zero": e.defaire = null; for (const c of [...e.equipes, ...e.joueurs]) { c.score = 0; c.bloque = 0; } return true;
      case "reglages": {
        const r = e.reglages, mode = ["relance", "fin", "pause"].includes(m.mode) ? m.mode : r.mode;
        if (mode !== r.mode) { this.question(); e.buzz = null; this.debloquer(); if (["buzz", "reponses"].includes(e.phase)) e.phase = "pause"; }
        e.reglages = { mode, points: entier(m.points ?? r.points, 1, 100), blocage: entier(m.blocage ?? r.blocage, 0, 60), secondes: entier(m.secondes ?? r.secondes, 0, 60), max: entier(m.max ?? r.max, 1, 10), malus: entier(m.malus ?? r.malus, 0, 100) }; return true;
      }
      case "soiree": // on garde la bibliothèque et les équipes, on repart avec de nouveaux joueurs
        this.question(); e.joueurs = []; for (const c of e.equipes) { c.score = 0; c.bloque = 0; }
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
        setTimeout(() => this.actualiserVues());
        return this.biblio = e.videos.length > avant;
      }
      case "cle": {
        const cle = texte(m.cle, 200);
        if (cle && !/^[\w-]{20,}$/.test(cle)) { e.souciVues = "cle"; return true; }
        e.cleYT = cle; e.souciVues = ""; if (!cle) { for (const v of e.videos) { delete v.vues; delete v.vuesLe; } this.biblio = true; } else setTimeout(() => this.actualiserVues(true));
        return true;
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
    if (e.courant === vid) { e.courant = null; e.phase = "attente"; e.buzz = null; this.question(); }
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
    ws.on("pong", () => { if (ws.ping0) ws.trajets = [...(ws.trajets || []), performance.now() - ws.ping0].slice(-7); ws.ping0 = 0; });
    mesurer(ws);
    ws.on("close", () => { p.prises.delete(ws); p.diffuser(); });
  });
});
setInterval(() => { for (const p of parties.values()) if (p.e.phase !== "attente" || p.e.reponses.length) for (const ws of p.prises) if (ws.info.joueur) mesurer(ws); }, 2000);
setInterval(() => { for (const p of parties.values()) for (const ws of p.prises) if (Date.now() - ws.vu > 60000) ws.terminate(); }, 15000);

serveur.listen(PORT, HOTE, () => console.log(`Blind test sur http://${HOTE}:${PORT}`));
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { for (const p of parties.values()) if (p.minuteur) p.ecrire(); process.exit(0); });
