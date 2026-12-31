"use strict";
const CLE = "bt-partie", POSITION = "bt-position";
const tele = location.hash.match(/^#tele\.([A-Z]{4})\.([\w-]+)$/); // ouvert depuis le QR code « télécommande »
let partie = tele ? { code: tele[1], jeton: tele[2] } : memoire.lire(CLE);
let etat = null, lien = null, souci = "";
const dire = m => { if (!lien.envoyer(m)) $("coupure").hidden = false; };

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
  $("bloc-tele").hidden = $("quitter").hidden = !!tele;
  $("code").textContent = partie.code;
  qr($("qr"), location.origin + "/jouer#" + partie.code);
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
  if (m.t !== "etat") return;
  const avant = etat; etat = m;
  if (m.phase === "buzz" && avant && avant.phase !== "buzz") sonner();
  if (avant && avant.lancement !== m.lancement) souci = "";
  if (!tele) piloter(avant);
  afficher();
}

/* ---- Lecteur YouTube ---- */
let yt = null, pret = false, attenteLecture;
function chargerYouTube() {
  window.onYouTubeIframeAPIReady = () => {
    yt = new YT.Player("lecteur", {
      width: "100%", height: "100%",
      playerVars: { playsinline: 1, rel: 0, fs: 0, origin: location.origin }, // fs:0, car le plein écran de YouTube cacherait les scores
      events: { onReady: () => { pret = true; if (etat) piloter(null); }, onStateChange: e => changement(e.data), onError: e => erreurVideo(e.data) }
    });
  };
  document.head.append(creer("script", { src: "https://www.youtube.com/iframe_api", onerror: () => { souci = "YouTube ne répond pas sur cet appareil. Vérifie la connexion puis recharge la page."; if (etat) afficher(); } }));
}
function piloter(avant) { // l'écran suit ce que le serveur décide
  if (!pret) return;
  const v = etat.videos.find(x => x.id === etat.courant);
  if (!v) { if (avant && avant.courant) yt.stopVideo(); return; }
  if (!avant) { // page rechargée ou lecteur tout juste prêt : on se replace au même endroit
    const p = memoire.lire(POSITION), debut = p && p.v === v.id && p.n === etat.lancement ? p.s : 0;
    if (etat.phase === "lecture" && !debut) yt.loadVideoById(v.yt); else { yt.cueVideoById(v.yt, debut); if (etat.phase === "lecture") return dire({ t: "pause" }); }
  } else if (avant.lancement !== etat.lancement) yt.loadVideoById(v.yt);
  else if (avant.phase !== etat.phase) {
    if (etat.phase === "lecture") { if (yt.getPlayerState() === 0) return dire({ t: "fin" }); yt.playVideo(); }
    else yt.pauseVideo();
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
    if (etat.phase === "buzz") yt.pauseVideo(); else if (etat.phase === "pause") dire({ t: "lecture" });
    else if (etat.phase === "attente") etat.courant ? dire({ t: "lancer", id: etat.courant }) : yt.pauseVideo();
  }
  // Pause faite à la main sur le lecteur. On attend un peu : une ancienne pause (celle d'un buzz) peut être signalée en retard.
  if (s === 2 && etat.phase === "lecture") setTimeout(() => { if (etat.phase === "lecture" && yt.getPlayerState() === 2) dire({ t: "pause" }); }, 400);
  if (s === 0) dire({ t: "fin" });
}
function erreurVideo(n) {
  souci = [101, 150].includes(n) ? "Cette vidéo ne peut être lue que sur YouTube. Passe à la suivante."
    : n === 100 ? "Cette vidéo a été supprimée ou est privée." : "YouTube refuse cette vidéo (erreur " + n + ").";
  dire({ t: "pause" }); afficher();
}
setInterval(() => { if (pret && etat && etat.courant && yt.getPlayerState() === 1) memoire.garder(POSITION, { v: etat.courant, n: etat.lancement, s: Math.floor(yt.getCurrentTime()) }); }, 3000);

/* ---- Son du buzzer ---- */
let audio;
document.addEventListener("pointerdown", () => { if (tele) return; try { audio = audio || new AudioContext(); audio.resume(); } catch {} });
function sonner() {
  if (tele || !audio || audio.state !== "running") return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.type = "square"; o.frequency.setValueAtTime(660, t); o.frequency.setValueAtTime(880, t + .12);
  g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.001, t + .5);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .5);
}

/* ---- Affichage ---- */
const suivante = () => etat.videos[etat.videos.findIndex(v => v.id === etat.courant) + 1];
const bouton = (texte, quand, classe = "b") => { const b = creer("button", { type: "button", className: classe, textContent: texte }); b.onclick = () => quand(b); return b; };
const verdict = v => dire({ t: "juger", verdict: v });
function pleinEcran() { document.fullscreenElement ? document.exitFullscreen() : $("scene").requestFullscreen().catch(() => {}); }
document.addEventListener("fullscreenchange", () => etat && afficher());

function campDe(j) { return etat.equipes.find(q => q.id === j.equipe) || j; }
function afficher() {
  const buzz = etat.phase === "buzz" && etat.joueurs.find(j => j.id === etat.buzz), sv = suivante(), camp = buzz && campDe(buzz);
  document.body.classList.toggle("buzz", !!buzz);
  document.body.style.setProperty("--camp", camp ? camp.couleur : "");

  // Bandeau
  const p = $("dit"), a = $("actions");
  if (buzz) p.replaceChildren(buzz.nom + " répond !", ...(camp !== buzz ? [creer("small", { textContent: camp.nom })] : []));
  else p.textContent = tele && !etat.ecran ? "La page de la télé n'est pas ouverte" : souci
    || (!etat.videos.length ? "Ajoute une vidéo dans la playlist, plus bas"
      : etat.phase === "lecture" ? "Buzzez dès que vous avez trouvé !"
      : etat.phase === "pause" ? "En pause" : "Prêts à jouer ?");
  const b = [];
  if (buzz) b.push(bouton("Bonne réponse", () => verdict("bon"), "b fort juge"), bouton("Mauvaise réponse", () => verdict("faux"), "b juge"), bouton("Annuler", () => verdict("annuler"), "b juge"));
  else {
    if (etat.phase === "lecture") b.push(bouton("Pause", () => dire({ t: "pause" })));
    if (etat.phase === "pause" && etat.courant) b.push(bouton("Reprendre", () => dire({ t: "lecture" }), "b fort"));
    if (sv) b.push(bouton(etat.courant ? "Vidéo suivante" : "Lancer la partie", () => dire({ t: "lancer", id: sv.id }), etat.phase === "attente" ? "b fort" : "b"));
  }
  if (!tele && document.fullscreenEnabled) b.push(bouton(document.fullscreenElement ? "Quitter le plein écran" : "Plein écran", pleinEcran, "b plein"));
  a.replaceChildren(...b);

  // Scores : les équipes, plus les joueurs qui jouent seuls
  const camps = [...etat.equipes, ...etat.joueurs.filter(j => !j.equipe)].sort((x, y) => y.score - x.score);
  $("scores").replaceChildren(...(camps.length ? camps.map(c => {
    const membres = etat.joueurs.filter(j => j.equipe === c.id).map(j => j.nom).join(", ");
    const li = creer("li", { className: c.bloque ? "bloque" : "" }, creer("div", {}, creer("b", { textContent: c.nom }), ...(membres ? [creer("small", { textContent: membres })] : [])), creer("strong", { textContent: c.score }));
    li.style.setProperty("--camp", c.couleur); return li;
  }) : [creer("li", { className: "vide", textContent: "Les scores s'afficheront ici dès qu'un joueur aura rejoint la partie." })]));

  // Listes de réglage : on ne les redessine pas pendant qu'on y écrit
  liste("videos", [etat.videos, etat.courant], dessinerVideos);
  liste("equipes", etat.equipes.map(q => [q.id, q.nom, q.score, q.couleur]), dessinerEquipes);
  liste("joueurs", [etat.joueurs.map(j => ({ ...j, bloque: 0 })), etat.equipes.map(q => [q.id, q.nom, q.couleur])], dessinerJoueurs);
  for (const [champ, v] of [["r-points", etat.reglages.points], ["r-blocage", etat.reglages.blocage]]) if (document.activeElement !== $(champ)) $(champ).value = v;
}
const dessine = {};
function liste(nom, donnees, dessiner) {
  const cle = JSON.stringify(donnees), actif = document.activeElement;
  if (dessine[nom] === cle || $(nom).contains(actif) && /INPUT|SELECT/.test(actif.tagName)) return;
  dessine[nom] = cle; $(nom).replaceChildren(...dessiner());
}
for (const l of ["videos", "equipes", "joueurs"]) $(l).addEventListener("focusout", () => setTimeout(() => etat && afficher()));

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

function dessinerVideos() {
  return etat.videos.map((v, n) => {
    const monter = bouton("↑", () => dire({ t: "monter", id: v.id })); monter.disabled = !n; monter.setAttribute("aria-label", "Monter " + v.titre);
    return creer("li", { className: v.id === etat.courant ? "cours" : "" }, champ(v.titre, "Titre de la vidéo", 120, t => dire({ t: "titre", id: v.id, titre: t })),
      bouton("Lancer", () => dire({ t: "lancer", id: v.id })), monter, deuxFois("Retirer", () => dire({ t: "video-", id: v.id }), "lien"));
  });
}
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
function identifiants(texte) { // tous les liens YouTube trouvés dans le texte collé
  const trouves = [];
  for (const [mot] of texte.matchAll(/(?:https?:\/\/)?(?:[\w-]+\.)?(?:youtube\.com|youtu\.be)\/[^\s,;]+/gi)) {
    let u; try { u = new URL(/^http/i.test(mot) ? mot : "https://" + mot); } catch { continue; }
    if (!/^(?:[\w-]+\.)?(?:youtube\.com|youtu\.be)$/.test(u.hostname)) continue;
    const c = u.pathname.split("/");
    const v = u.hostname.endsWith("youtu.be") ? c[1] : u.searchParams.get("v") || (["shorts", "live", "embed"].includes(c[1]) ? c[2] : "");
    if (/^[\w-]{11}$/.test(v || "")) trouves.push(v);
  }
  return [...new Set(trouves)];
}
$("f-video").onsubmit = async e => {
  e.preventDefault();
  const texte = $("liens").value, ids = identifiants(texte), info = $("v-info");
  if (!ids.length) { info.textContent = /list=/.test(texte) ? "Les playlists YouTube ne sont pas acceptées : colle les liens des vidéos une par une." : "Ce n'est pas un lien de vidéo YouTube."; return; }
  $("liens").value = ""; info.textContent = "Ajout en cours…";
  let ajoutees = 0; const refus = [];
  for (const yt of ids) {
    let r = {}; try { r = await (await fetch("/api/titre?v=" + yt)).json(); } catch {}
    if (r.statut === 404 || r.statut === 400) { refus.push(yt + " est introuvable sur YouTube"); continue; }
    if (r.statut === 401) refus.push(yt + " risque de ne se lire que sur YouTube");
    dire({ t: "video+", yt, titre: r.titre }); ajoutees++;
  }
  info.textContent = [ajoutees ? ajoutees + (ajoutees > 1 ? " vidéos ajoutées" : " vidéo ajoutée") : "", ...refus].filter(Boolean).join(". ") + ".";
};
$("f-equipe").onsubmit = e => { e.preventDefault(); dire({ t: "equipe+", nom: $("e-nom").value }); $("e-nom").value = ""; };
$("f-joueur").onsubmit = e => { e.preventDefault(); dire({ t: "joueur+", nom: $("j-nom").value }); $("j-nom").value = ""; };
for (const r of ["r-points", "r-blocage"]) $(r).onchange = () => { $(r).blur(); dire({ t: "reglages", points: $("r-points").value, blocage: $("r-blocage").value }); };
$("zero").replaceWith(deuxFois("Remettre les scores à zéro", () => dire({ t: "zero" }), "b"));
$("voir-tele").onclick = () => { $("qr-tele").hidden = !$("qr-tele").hidden; $("voir-tele").textContent = $("qr-tele").hidden ? "Afficher le QR code de la télécommande" : "Cacher le QR code"; };
$("quitter").replaceWith(Object.assign(deuxFois("Créer une autre partie", () => { memoire.oublier(CLE); location.reload(); }, "lien"), { id: "quitter" }));

if (partie) demarrer(); else $("accueil").hidden = false;
addEventListener("hashchange", () => location.reload());
