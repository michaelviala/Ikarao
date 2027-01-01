"use strict";
const CLE = "bt-partie", POSITION = "bt-position";
const tele = location.hash.match(/^#tele\.([A-Z]{4})\.([\w-]+)$/); // ouvert depuis le QR code « télécommande »
let partie = tele ? { code: tele[1], jeton: tele[2] } : memoire.lire(CLE);
let etat = null, lien = null, souci = "";
const dire = m => { if (!lien.envoyer(m)) $("coupure").hidden = false; };

/* ---- Onglets ---- */
const ONGLETS = ["playlist", "biblio", "monde", "regles"];
function onglet(nom) { for (const o of ONGLETS) { $(o).hidden = o !== nom; $("t-" + o).setAttribute("aria-selected", o === nom); } }
const versBiblio = () => { onglet("biblio"); if (!etat.file.length) $("ajout").open = true; document.querySelector(".onglets").scrollIntoView({ behavior: "smooth" }); };
$("vers-biblio").onclick = async () => { if (document.fullscreenElement) await document.exitFullscreen(); versBiblio(); };
for (const o of ONGLETS) $("t-" + o).onclick = () => onglet(o);

/* ---- Accueil ---- */
$("creer").onclick = async () => {
  $("creer").disabled = true;
  try {
    const r = await fetch("/api/partie", { method: "POST" });
    if (!r.ok) throw 0;
    partie = await r.json(); memoire.garder(CLE, partie); demarrer();
  } catch { $("a-info").textContent = "La partie n'a pas pu être créée. Vérifie la connexion et réessaie."; }
  $("creer").disabled = false;
};
$("f-code").onsubmit = e => { e.preventDefault(); location.href = "/jouer#" + $("code-saisi").value.toUpperCase(); };

function qr(boite, adresse) { const q = qrcode(0, "M"); q.addData(adresse); q.make(); boite.innerHTML = q.createSvgTag({ cellSize: 4, margin: 16, scalable: true }); }

function demarrer() {
  $("accueil").hidden = true; $("partie").hidden = false;
  document.body.classList.toggle("tele", !!tele);
  $("bloc-tele").hidden = !!tele;
  $("code").textContent = partie.code;
  qr($("qr"), location.origin + "/jouer#" + partie.code);
  qr($("qr-grand"), location.origin + "/jouer#" + partie.code); $("site").textContent = location.host; $("code-grand").textContent = partie.code;
  qr($("qr-tele"), location.origin + "/#tele." + partie.code + "." + partie.jeton);
  lien = liaison(partie.code, () => ({ t: "admin", jeton: partie.jeton, ecran: !tele }), recevoir, ok => { $("coupure").hidden = ok; });
  if (!tele) chargerYouTube();
}

function recevoir(m) {
  if (m.t === "inconnue" || m.t === "refus") {
    if (!tele) memoire.oublier(CLE);
    lien.arreter(); $("partie").hidden = true; $("accueil").hidden = false;
    $("a-info").textContent = "Cette partie n'existe plus.";
    return;
  }
  if (m.t === "videos") { videos = m.videos; if (etat) { if (!tele) creerLecteur(); afficher(); } return; }
  if (m.t !== "etat") return;
  const avant = etat; etat = m;
  for (const c of [...m.equipes, ...m.joueurs]) if (c.bloque) setTimeout(() => { c.bloque = 0; if (etat === m) afficher(); }, c.bloque);
  if (!avant) onglet(m.file.length ? "playlist" : "biblio");
  if (avant && avant.phase !== m.phase) annoncer(avant, m);
  if (avant && avant.tour && avant.phase === m.phase && avant.reponses.filter(r => r.faux).length < m.reponses.filter(r => r.faux).length) sonner([196, 147], "sawtooth");
  if (avant && m.reglages.mode === "fin" && avant.manche === m.manche && m.reponses.length > avant.reponses.length) sonner([880], "sine");
  if (avant && avant.manche !== m.manche) bilan(m);
  finReponse = m.reste == null ? 0 : Date.now() + m.reste;
  if (avant && avant.lancement !== m.lancement) souci = "";
  if (!tele) { creerLecteur(); piloter(avant); }
  afficher();
}

/* ---- Lecteur YouTube ---- */
let yt = null, pret = false, api = false, attenteLecture;
function creerLecteur() { // seulement quand une vidéo est choisie : sans vidéo, YouTube répond « erreur 2 »
  const v = videos.find(x => x.id === (etat.courant || etat.file[0]));
  if (yt || !api || !v) return;
  yt = new YT.Player("lecteur", {
    width: "100%", height: "100%", videoId: v.yt,
    playerVars: { playsinline: 1, rel: 0, fs: 0, origin: location.origin }, // fs:0, car le plein écran de YouTube cacherait les scores
    events: { onReady: () => { pret = true; if (etat) piloter(null); }, onStateChange: e => changement(e.data), onError: e => erreurVideo(e.data) }
  });
}
function chargerYouTube() {
  window.onYouTubeIframeAPIReady = () => { api = true; if (etat) creerLecteur(); };
  document.head.append(creer("script", { src: "https://www.youtube.com/iframe_api", onerror: () => { souci = "YouTube ne répond pas sur cet appareil. Vérifie la connexion puis recharge la page."; if (etat) afficher(); } }));
}
function piloter(avant) { // l'écran suit ce que le serveur décide
  if (!pret) return;
  const v = videos.find(x => x.id === etat.courant);
  if (!v) { if (avant && avant.courant) yt.stopVideo(); return; }
  if (!avant) { // page rechargée ou lecteur tout juste prêt : on se replace au même endroit
    const p = memoire.lire(POSITION), debut = p && p.v === v.id && p.n === etat.lancement ? p.s : 0;
    if (etat.phase === "lecture" && !debut) yt.loadVideoById(v.yt); else { yt.cueVideoById(v.yt, debut); if (etat.phase === "lecture") return dire({ t: "pause" }); }
  } else if (avant.lancement !== etat.lancement) yt.loadVideoById(v.yt);
  else if (avant.phase !== etat.phase) {
    if (etat.phase === "lecture") { if (yt.getPlayerState() === 0) return dire({ t: "fin" }); yt.playVideo(); }
    else if (yt.getPlayerState() !== 0) yt.pauseVideo();
  } else return;
  surveiller();
}
function surveiller() { // certains navigateurs refusent de lancer le son sans un geste sur cet écran
  clearTimeout(attenteLecture);
  if (etat.phase !== "lecture") return;
  attenteLecture = setTimeout(() => {
    if (etat.phase === "lecture" && !souci && ![1, 3].includes(yt.getPlayerState())) { souci = "Touche la vidéo sur la télé pour la démarrer."; afficher(); }
  }, 4000);
}
function changement(s) {
  if (!etat) return;
  if (s === 1) {
    if (souci) { souci = ""; afficher(); }
    if (etat.phase === "lecture") dire({ t: "demarre", manche: etat.manche });
    if (etat.phase === "buzz" || etat.phase === "reponses") yt.pauseVideo(); else if (etat.phase === "pause") dire({ t: "lecture" });
    else if (etat.phase === "attente") (etat.courant || etat.file[0]) ? dire({ t: "lancer", id: etat.courant || etat.file[0] }) : yt.pauseVideo();
  }
  // Pause faite à la main sur le lecteur. On attend un peu : une ancienne pause (celle d'un buzz) peut être signalée en retard.
  if (s === 2 && etat.phase === "lecture") setTimeout(() => { if (etat.phase === "lecture" && yt.getPlayerState() === 2) dire({ t: "pause" }); }, 400);
  if (s === 0) dire({ t: "fin" });
}
function erreurVideo(n) {
  if (!etat || !etat.courant) return; // rien n'est lancé : l'erreur sera dite au lancement
  souci = [101, 150].includes(n) ? "Cette vidéo ne peut être lue que sur YouTube. Passe à la suivante."
    : n === 100 ? "Cette vidéo a été supprimée ou est privée." : "YouTube refuse cette vidéo (erreur " + n + ").";
  dire({ t: "pause" }); afficher();
}
setInterval(() => { if (pret && etat && etat.courant && yt.getPlayerState() === 1) memoire.garder(POSITION, { v: etat.courant, n: etat.lancement, s: Math.floor(yt.getCurrentTime()) }); }, 3000);

const enumerer = l => l.length > 4 ? l.slice(0, 3).join(", ") + " et " + (l.length - 3) + " autres" : l.length > 1 ? l.slice(0, -1).join(", ") + " et " + l[l.length - 1] : l[0] || "";

/* ---- Verdict : deux secondes de fête, ou un « Raté » ---- */
let annonce = null, finAnnonce;
function annoncer(avant, m) {
  clearTimeout(finAnnonce); annonce = null;
  if (m.phase === "buzz") return sonner([660, 880], "square");
  const j = m.joueurs.find(x => x.id === (avant.phase === "buzz" ? avant.buzz : avant.phase === "reponses" ? avant.tour : null));
  if (!j) return;
  const trouver = e => e.equipes.find(q => q.id === j.equipe) || e.joueurs.find(x => x.id === j.id), c = trouver(m), plus = c.score - (trouver(avant) || c).score;
  if (plus > 0) { annonce = { texte: "Bonne réponse, " + j.nom + " !", couleur: c.couleur, ids: [c.id] }; sonner([523, 659, 784, 1047], "triangle"); }
  else if (c.bloque) { annonce = { texte: "Raté, " + j.nom + " !", couleur: "#d8c3b4" }; sonner([196, 147], "sawtooth"); }
  if (annonce) finAnnonce = setTimeout(() => { annonce = null; afficher(); }, 2200);
}

function bilan(m) { // mode « relance » : la solution est tombée
  if (!m.bilan) return;
  clearTimeout(finAnnonce);
  const j = m.joueurs.find(x => x.id === m.bilan.id), c = j && (m.equipes.find(q => q.id === j.equipe) || j);
  annonce = j ? { texte: "Bonne réponse, " + j.nom + " !", couleur: c.couleur, ids: [c.id] } : { texte: "Personne n'avait juste !", couleur: "#d8c3b4" };
  j ? sonner([523, 659, 784, 1047], "triangle") : sonner([196, 147], "sawtooth");
  finAnnonce = setTimeout(() => { annonce = null; afficher(); }, 2200);
}
let finReponse = 0;
setInterval(() => { // compte à rebours de la réponse
  const s = Math.max(0, Math.ceil((finReponse - Date.now()) / 1000));
  $("compte").hidden = !finReponse; if ($("compte").textContent !== String(s)) $("compte").textContent = s;
}, 100);

/* ---- Sons ---- */
let audio;
document.addEventListener("pointerdown", () => { if (tele) return; try { audio = audio || new AudioContext(); audio.resume(); } catch {} });
function sonner(notes, forme) {
  if (tele || !audio || audio.state !== "running") return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime, fin = t + notes.length * .11 + .35;
  o.type = forme; notes.forEach((n, i) => o.frequency.setValueAtTime(n, t + i * .11));
  g.gain.setValueAtTime(.18, t); g.gain.setValueAtTime(.18, fin - .35); g.gain.exponentialRampToValueAtTime(.001, fin);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(fin);
}

/* ---- Affichage ---- */
const suivante = () => etat.file[etat.file.indexOf(etat.courant) + 1];
const bouton = (texte, quand, classe = "b") => { const b = creer("button", { type: "button", className: classe, textContent: texte }); b.onclick = () => quand(b); return b; };
const verdict = v => dire({ t: "juger", verdict: v, id: etat.tour });
const secondes = ms => (ms / 1000).toFixed(2).replace(".", ",") + " s";
function pleinEcran() { document.fullscreenElement ? document.exitFullscreen() : $("scene").requestFullscreen().catch(() => {}); }
// QR code en grand, au centre : lisible de loin, et à l'écart des boutons que l'appareil pose sur les bords
let pleinPourQr = false;
$("agrandir").onclick = () => { $("grand").hidden = false; $("grand").focus(); if (!document.fullscreenElement && document.fullscreenEnabled) { pleinPourQr = true; pleinEcran(); } };
$("grand").onclick = () => { $("grand").hidden = true; if (pleinPourQr && document.fullscreenElement) document.exitFullscreen(); pleinPourQr = false; };
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("grand").hidden) $("grand").click(); });
document.addEventListener("fullscreenchange", () => etat && afficher());

function dessinerReponses() { // les buzz, du plus rapide au plus lent
  return etat.reponses.length ? etat.reponses.map((r, i) => {
    const j = etat.joueurs.find(x => x.id === r.id), c = campDe(j);
    const li = creer("li", { className: r.faux ? "faux" : r.id === etat.tour ? "tour" : "" }, creer("i", { textContent: i + 1 }),
      creer("span", {}, creer("b", { textContent: j.nom }), ...(c !== j || r.faux ? [creer("small", { textContent: [c !== j ? c.nom : "", r.faux ? "faux" : ""].filter(Boolean).join(", ") })] : [])), creer("strong", { textContent: secondes(r.temps) }));
    li.style.setProperty("--camp", c.couleur); return li;
  }) : [creer("li", { className: "vide", textContent: "Aucun buzz sur cet extrait." })];
}
let actionsVues = "";
function campDe(j) { return etat.equipes.find(q => q.id === j.equipe) || j; }
function afficher() {
  const buzz = etat.joueurs.find(j => j.id === (etat.phase === "buzz" ? etat.buzz : etat.tour)), sv = suivante(), camp = buzz && campDe(buzz);
  document.body.classList.toggle("buzz", !!buzz);
  document.body.classList.toggle("annonce", !!annonce);
  const fin = etat.reglages.mode === "fin", relance = etat.reglages.mode === "relance", voir = etat.phase === "reponses", nomDe = r => (etat.joueurs.find(j => j.id === r.id) || {}).nom;
  document.body.classList.toggle("devoile", voir); $("bloc-reponses").hidden = !voir;
  if (voir) liste("reponses", [etat.manche, etat.tour, etat.reponses, etat.joueurs.map(j => [j.id, j.nom, j.equipe]), etat.equipes.map(q => [q.id, q.nom, q.couleur])], dessinerReponses);
  document.body.style.setProperty("--camp", camp ? camp.couleur : annonce ? annonce.couleur : "");

  // Bandeau
  const p = $("dit"), a = $("actions");
  const dit = buzz ? "b" + buzz.id : ""; // une même annonce n'est pas redessinée, sinon elle rebondit à chaque message
  if (buzz && p.dataset.dit === dit) ; else if (buzz) p.replaceChildren(buzz.nom + " répond !", ...(camp !== buzz ? [creer("small", { textContent: camp.nom })] : []));
  else if (annonce) p.textContent = annonce.texte;
  else p.textContent = tele && !etat.ecran ? "La page de la télé n'est pas ouverte" : souci
    || (!etat.file.length ? (tele ? "Mets des vidéos dans la playlist" : "Bienvenue !")
      : voir ? (etat.reponses.length ? "Personne n'a trouvé" : "Personne n'a buzzé")
      : relance && etat.reponses.length ? "Qui avait juste ?"
      : fin && etat.reponses.length ? enumerer(etat.reponses.map(r => nomDe(r) + " " + secondes(r.temps)))
      : etat.phase === "lecture" ? "Buzzez dès que vous avez trouvé !"
      : etat.phase === "pause" ? "En pause" : "Prêts à jouer ?");
  p.dataset.dit = dit;
  $("vide").hidden = !!etat.file.length || !!yt;
  const b = [];
  if (buzz && relance) {
    b.push(bouton("Relancer", () => dire({ t: "relancer" }), "b fort juge"));
    if (etat.reste != null) b.push(bouton("Attendre", () => dire({ t: "attendre" }), "b juge"));
    b.push(bouton("Annuler ce buzz", () => dire({ t: "oublier" }), "b juge"));
  } else if (buzz && !voir) b.push(bouton("Juste", () => verdict("bon"), "b fort juge"), bouton("Faux", () => verdict("faux"), "b juge"), bouton("Annuler", () => verdict("annuler"), "b juge"));
  else if (voir) {
    if (buzz) b.push(bouton("Juste", () => verdict("bon"), "b fort juge"), bouton("Faux", () => verdict("faux"), "b juge"));
    else b.push(bouton("Continuer sans point", () => dire({ t: "question", manche: etat.manche }), "b fort juge"));
    if (etat.reponses.some(r => r.faux)) b.push(bouton("Annuler « Faux »", () => dire({ t: "revenir" }), "b juge"));
    b.push(bouton("Reprendre l'extrait", () => dire({ t: "lecture" }), "b juge"));
  }
  else {
    if (relance && etat.reponses.length) {
      const manche = etat.manche;
      etat.reponses.forEach((r, i) => { const x = bouton(i + 1 + ". " + nomDe(r), () => dire({ t: "trancher", rang: i, manche }), "b nom"); x.style.setProperty("--camp", campDe(etat.joueurs.find(j => j.id === r.id)).couleur); b.push(x); });
      b.push(bouton("Personne", () => dire({ t: "trancher", manche }), "b juge"));
    } else if (relance && etat.defaire) b.push(bouton("Corriger le dernier point", () => dire({ t: "defaire" })));
    if (fin && etat.courant && (etat.phase === "lecture" || etat.reponses.length)) b.push(bouton("Arrêter et répondre", () => dire({ t: "montrer" }), "b fort"));
    if (fin && etat.phase === "lecture") b.push(bouton("Nouvel extrait", () => dire({ t: "question", manche: etat.manche })));
    if (etat.phase === "lecture") b.push(bouton("Pause", () => dire({ t: "pause" })));
    if (etat.phase === "pause" && etat.courant) b.push(bouton("Reprendre", () => dire({ t: "lecture" }), "b fort"));
    if (sv) b.push(bouton(etat.courant ? "Vidéo suivante" : "Lancer la partie", () => dire({ t: "lancer", id: sv }), etat.phase === "attente" ? "b fort" : "b"));
  }
  if (!tele && !buzz && !voir && etat.phase !== "lecture" && !document.fullscreenElement && $("vide").hidden) b.push(bouton("Mes vidéos", versBiblio, "b"));
  if (!tele && document.fullscreenEnabled) b.push(bouton(document.fullscreenElement ? "Quitter le plein écran" : "Plein écran", pleinEcran, "b plein"));
  const cle = JSON.stringify([b.map(x => [x.textContent, x.className, x.style.cssText]), sv, etat.manche]); // un buzz qui arrive ne doit pas remplacer un bouton sous le doigt
  if (cle !== actionsVues) { actionsVues = cle; a.replaceChildren(...b); }

  // Scores : les équipes, plus les joueurs qui jouent seuls
  const camps = [...etat.equipes, ...etat.joueurs.filter(j => !j.equipe)].sort((x, y) => y.score - x.score);
  $("scores").replaceChildren(...(camps.length ? camps.map(c => {
    const membres = etat.joueurs.filter(j => j.equipe === c.id).map(j => j.nom).join(", ");
    const li = creer("li", { className: annonce && annonce.ids && annonce.ids.includes(c.id) ? "gagne" : c.bloque ? "bloque" : "" }, creer("div", {}, creer("b", { textContent: c.nom }), ...(membres ? [creer("small", { textContent: membres })] : [])), creer("strong", { textContent: c.score }));
    li.style.setProperty("--camp", c.couleur); return li;
  }) : [creer("li", { className: "vide", textContent: "Les scores s'afficheront ici dès qu'un joueur aura rejoint la partie." })]));

  // Listes de réglage : on ne les redessine pas pendant qu'on y écrit
  liste("videos", [etat.file, etat.courant, videos], dessinerPlaylist);
  afficherBiblio();
  liste("equipes", etat.equipes.map(q => [q.id, q.nom, q.score, q.couleur]), dessinerEquipes);
  liste("joueurs", [etat.joueurs.map(j => ({ ...j, bloque: 0 })), etat.equipes.map(q => [q.id, q.nom, q.couleur])], dessinerJoueurs);
  for (const [champ, v] of [["r-points", etat.reglages.points], ["r-blocage", etat.reglages.blocage], ["r-mode", etat.reglages.mode], ["r-secondes", etat.reglages.secondes], ["r-max", etat.reglages.max], ["r-malus", etat.reglages.malus]]) if (document.activeElement !== $(champ)) $(champ).value = v;
  $("l-blocage").hidden = fin; for (const l of document.querySelectorAll(".relance")) l.hidden = !relance;
  const v = etat.vues;
  $("cle-etat").textContent = v.souci ? SOUCIS[v.souci] || SOUCIS.reseau : v.cle ? "Clé enregistrée. Les vues sont relues une fois par jour." : "";
  $("oter-cle").hidden = !v.cle;
}
const dessine = {};
function liste(nom, donnees, dessiner) {
  const cle = JSON.stringify(donnees), actif = document.activeElement;
  if (dessine[nom] === cle || $(nom).contains(actif) && /INPUT|SELECT/.test(actif.tagName)) return;
  dessine[nom] = cle; $(nom).replaceChildren(...dessiner());
}
for (const l of ["equipes", "joueurs"]) $(l).addEventListener("focusout", () => setTimeout(() => etat && afficher()));

function champ(valeur, etiquette, max, quand) {
  const i = creer("input", { value: valeur, maxLength: max, autocomplete: "off" }); i.setAttribute("aria-label", etiquette);
  i.onchange = () => { if (i.value.trim()) quand(i.value); else i.value = valeur; };
  i.onkeydown = e => { if (e.key === "Enter") i.blur(); };
  return i;
}
function deuxFois(texte, quand, classe) { // second appui pour confirmer
  return bouton(texte, b => { if (b.dataset.sur) return quand(); b.dataset.sur = 1; b.textContent = "Confirmer ?"; setTimeout(() => { delete b.dataset.sur; b.textContent = texte; }, 3000); }, classe);
}
function points(c) {
  const moins = bouton("−", () => dire({ t: "score", id: c.id, plus: -1 })), plus = bouton("+", () => dire({ t: "score", id: c.id, plus: 1 }));
  moins.setAttribute("aria-label", "Retirer un point à " + c.nom); plus.setAttribute("aria-label", "Ajouter un point à " + c.nom);
  return [moins, creer("strong", { textContent: c.score }), plus];
}
const pastille = (couleur, absent) => { const i = creer("i", { className: absent ? "absent" : "", title: absent ? "Téléphone déconnecté" : "" }); i.style.setProperty("--camp", couleur); return i; };

function teinte(q) { const b = bouton("", () => dire({ t: "couleur", id: q.id }), "teinte"); b.title = "Changer de couleur"; b.setAttribute("aria-label", "Changer la couleur de " + q.nom); b.append(pastille(q.couleur)); return b; }

function dessinerEquipes() {
  return etat.equipes.map(q => creer("li", {}, teinte(q), champ(q.nom, "Nom de l'équipe", 20, n => dire({ t: "nommer", id: q.id, nom: n })), ...points(q), deuxFois("Retirer", () => dire({ t: "retirer", id: q.id }), "lien")));
}
function dessinerJoueurs() {
  return etat.joueurs.map(j => {
    const li = creer("li", {}, pastille(campDe(j).couleur, !j.manuel && !j.present), champ(j.nom, "Nom du joueur", 20, n => dire({ t: "nommer", id: j.id, nom: n })));
    if (etat.equipes.length) {
      const s = creer("select", {}, new Option("Seul", ""), ...etat.equipes.map(q => new Option(q.nom, q.id)));
      s.value = j.equipe || ""; s.setAttribute("aria-label", "Équipe de " + j.nom); s.onchange = () => { dire({ t: "affecter", id: j.id, equipe: s.value }); s.blur(); };
      li.append(s);
    }
    if (!j.equipe) li.append(...points(j));
    if (j.manuel) li.append(bouton("Buzz", () => dire({ t: "buzzer", id: j.id })));
    li.append(deuxFois("Retirer", () => dire({ t: "retirer", id: j.id }), "lien"));
    return li;
  });
}

/* ---- Formulaires ---- */
const SOUCIS = { cle: "Google ne reconnaît pas cette clé. Vérifie que tu l'as copiée en entier.", api: "La clé est bonne, mais « YouTube Data API v3 » n'est pas activée dans ton projet Google.",
  quota: "Le quota Google du jour est atteint. Les vues reviendront demain.", refus: "Google refuse cette clé. Vérifie ses restrictions.", reseau: "Les vues n'ont pas pu être lues. Recharge la page pour réessayer." };
$("f-cle").onsubmit = e => { e.preventDefault(); dire({ t: "cle", cle: $("cle").value.trim() }); $("cle").value = ""; $("cle-etat").textContent = "Lecture des vues…"; };
$("oter-cle").onclick = () => dire({ t: "cle", cle: "" });
$("f-equipe").onsubmit = e => { e.preventDefault(); dire({ t: "equipe+", nom: $("e-nom").value }); $("e-nom").value = ""; };
$("f-joueur").onsubmit = e => { e.preventDefault(); dire({ t: "joueur+", nom: $("j-nom").value }); $("j-nom").value = ""; };
for (const r of ["r-points", "r-blocage", "r-mode", "r-secondes", "r-max", "r-malus"]) $(r).onchange = () => { $(r).blur(); dire({ t: "reglages", points: $("r-points").value, blocage: $("r-blocage").value, mode: $("r-mode").value, secondes: $("r-secondes").value, max: $("r-max").value, malus: $("r-malus").value }); };
$("zero").replaceWith(deuxFois("Remettre les scores à zéro", () => dire({ t: "zero" }), "b"));
$("soiree").replaceWith(deuxFois("Commencer une nouvelle soirée", () => dire({ t: "soiree" }), "b"));
$("voir-tele").onclick = () => { $("qr-tele").hidden = !$("qr-tele").hidden; $("voir-tele").textContent = $("qr-tele").hidden ? "Afficher le QR code de la télécommande" : "Cacher le QR code"; };

brancherBiblio();
if (partie) demarrer(); else $("accueil").hidden = false;
addEventListener("hashchange", () => location.reload());
