"use strict";
const code = location.hash.slice(1).toUpperCase();
const CLE = "bt-joueur-" + code;
let moi = memoire.lire(CLE), monId = null, etat = null, edition = false, finBlocage = 0, tic, avant = "", lien = null;

function montrer(quoi) { for (const x of ["inscription", "message", "jeu"]) $(x).hidden = x !== quoi; if (quoi !== "jeu") document.body.classList.remove("moi"); }
function arret(titre, texte) { $("m-titre").textContent = titre; $("m-texte").textContent = texte; montrer("message"); }

function recevoir(m) {
  if (m.t === "inconnue") return arret("Partie introuvable", "Ce code ne correspond à aucune partie. Scanne à nouveau le QR code affiché sur la télé.");
  if (m.t === "erreur") return void ($("info").textContent = m.texte);
  if (m.t === "moi") { monId = m.id; if (monId) edition = false; }
  if (m.t === "etat") etat = m;
  if (etat) afficher();
}

function afficher() {
  const j = etat.joueurs.find(x => x.id === monId);
  if (!j || edition) return inscription(j);
  montrer("jeu");
  const fin = etat.reglages.mode === "fin", ma = etat.reponses.find(r => r.id === j.id);
  const equipe = etat.equipes.find(q => q.id === j.equipe), camp = equipe || j, buzz = etat.joueurs.find(x => x.id === etat.buzz);
  if (etat.phase !== "lecture" || ma) appui = 0;
  lien.rythme(etat.phase === "lecture" ? 2000 : 10000);
  finBlocage = Date.now() + j.bloque;
  document.body.style.setProperty("--camp", camp.couleur);
  $("qui").textContent = equipe ? j.nom + ", " + equipe.nom : j.nom;
  $("score").textContent = camp.score;
  const aMoi = fin && etat.phase === "reponses" ? etat.tour === j.id : etat.phase === "buzz" && etat.buzz === j.id;
  if (aMoi && avant !== "moi") { try { navigator.vibrate([200, 80, 200]); } catch {} }
  avant = aMoi ? "moi" : "";
  document.body.classList.toggle("moi", aMoi);
  $("mot").textContent = aMoi ? "À TOI" : "BUZZ";
  clearInterval(tic);
  if (fin) return sequence(ma, aMoi);
  $("mot").classList.remove("temps", "chrono");
  if (etat.reglages.mode === "relance") return relance(j, camp, buzz, aMoi);
  const dire = () => {
    if (appui) return; // buzz parti, on attend le verdict du serveur
    $("dome").classList.remove("envoye");
    const reste = Math.ceil((finBlocage - Date.now()) / 1000), libre = etat.phase === "lecture" && reste <= 0;
    $("dome").disabled = !libre;
    if (!aMoi) { $("mot").textContent = reste > 0 ? reste : "BUZZ"; $("mot").classList.toggle("chrono", reste > 0); }
    const phrase = aMoi ? "À toi de répondre !"
      : etat.phase === "buzz" ? (buzz ? buzz.nom : "Quelqu'un") + " répond…"
      : reste > 0 ? "Raté ! Tu pourras rebuzzer dans " + reste + " s"
      : libre ? "Buzze dès que tu as trouvé !"
      : etat.phase === "pause" ? "En pause" : "La vidéo va bientôt commencer";
    if ($("dit").textContent !== phrase) $("dit").textContent = phrase;
    if (reste <= 0) clearInterval(tic);
  };
  if (j.bloque) tic = setInterval(dire, 200);
  dire();
}

/* Mode « réponses à la fin » : le buzz est noté avec son temps, la vidéo continue, et on répond à l'oral quand elle s'arrête */
const secondes = ms => (ms / 1000).toFixed(2).replace(".", ",") + " s";
function sequence(ma, aMoi) {
  if (appui) return;
  $("dome").classList.remove("envoye");
  const libre = etat.phase === "lecture" && !ma, rang = etat.reponses.indexOf(ma) + 1, parle = etat.joueurs.find(x => x.id === etat.tour);
  $("dome").disabled = !libre;
  if (ma && !aMoi) $("mot").textContent = secondes(ma.temps);
  $("mot").classList.toggle("temps", !!ma && !aMoi);
  const phrase = aMoi ? "À toi de répondre !"
    : ma && ma.faux ? "Raté !"
    : etat.phase === "reponses" ? (parle ? parle.nom + " répond…" : "Personne n'a trouvé")
    : ma ? (rang === 1 ? "Tu es le plus rapide !" : "Tu es " + rang + "e")
    : libre ? "Buzze dès que tu as trouvé !"
    : etat.phase === "pause" ? "En pause" : "La vidéo va bientôt commencer";
  if ($("dit").textContent !== phrase) $("dit").textContent = phrase;
}

/* Mode « relance » : pause au buzz, réponse à l'oral, puis la vidéo repart */
function relance(j, camp, buzz, aMoi) {
  const fin = etat.reste == null ? 0 : Date.now() + etat.reste, campDe = x => etat.equipes.find(q => q.id === x.equipe) || x;
  const deja = etat.reponses.find(r => { const x = etat.joueurs.find(y => y.id === r.id); return x && campDe(x).id === camp.id; }), plein = etat.reponses.length >= etat.reglages.max;
  const dire = () => {
    if (appui) return;
    $("dome").classList.remove("envoye");
    const libre = etat.phase === "lecture" && !deja && !plein;
    $("dome").disabled = !libre;
    if (aMoi && fin) $("mot").textContent = Math.max(0, Math.ceil((fin - Date.now()) / 1000));
    const phrase = aMoi ? "Dis ta réponse !"
      : etat.phase === "buzz" ? (buzz ? buzz.nom : "Quelqu'un") + " répond…"
      : deja ? (deja.id === j.id ? "Réponse donnée. Tu pourras rebuzzer à l'extrait suivant" : "Ton équipe a répondu. À vous au prochain extrait")
      : plein ? "Plus de buzz. Rendez-vous à l'extrait suivant"
      : libre ? (etat.reponses.length ? "Une autre réponse ? Buzze !" : "Buzze dès que tu as trouvé !")
      : etat.phase === "pause" ? "En pause" : "La vidéo va bientôt commencer";
    if ($("dit").textContent !== phrase) $("dit").textContent = phrase;
  };
  if (aMoi && fin) tic = setInterval(dire, 100);
  dire();
}

let equipesVues = "";
function inscription(j) {
  montrer("inscription");
  if (!$("nom").value) $("nom").value = j ? j.nom : moi && moi.nom || "";
  const vues = JSON.stringify(etat.equipes.map(q => [q.id, q.nom]));
  if (vues === equipesVues) return;
  equipesVues = vues;
  const coche = document.querySelector("[name=equipe]:checked"), choisie = coche ? coche.value : j && j.equipe || "";
  $("equipes").hidden = !etat.equipes.length;
  $("equipes").replaceChildren($("equipes").firstElementChild, ...(etat.equipes.length ? [...etat.equipes, { id: "", nom: "Je joue seul", couleur: "#ffffff" }] : []).map(q => {
    const l = creer("label", { className: "equipe" }, creer("input", { type: "radio", name: "equipe", value: q.id, checked: q.id === choisie, required: true }), q.nom);
    l.style.setProperty("--camp", q.couleur);
    return l;
  }));
  if (!coche && !j) for (const r of document.querySelectorAll("[name=equipe]")) r.checked = false; // on fait choisir, on ne devine pas
}

$("f-nom").onsubmit = e => {
  e.preventDefault();
  const nom = $("nom").value.trim(), r = document.querySelector("[name=equipe]:checked");
  if (!nom) return;
  moi = { cle: moi && moi.cle || crypto.randomUUID(), nom };
  memoire.garder(CLE, moi);
  if (!lien.envoyer({ t: "rejoindre", cle: moi.cle, nom, equipe: r ? r.value : null })) $("info").textContent = "Pas encore connecté, réessaie dans un instant.";
  resterAllume();
};
$("changer").onclick = () => { edition = true; equipesVues = ""; $("nom").value = ""; $("equipes").replaceChildren($("equipes").firstElementChild); afficher(); };
let appui = 0;
const buzzer = () => { // le téléphone réagit tout de suite, sans attendre la réponse du serveur
  if ($("dome").disabled || Date.now() - appui < 1500 || !lien.envoyer({ t: "buzz" })) return;
  appui = Date.now();
  $("dome").classList.add("envoye"); $("dit").textContent = "Buzz !";
  try { navigator.vibrate(40); } catch {}
  setTimeout(() => { if (appui && Date.now() - appui >= 1500) { appui = 0; if (etat) afficher(); } }, 1550);
};
$("dome").addEventListener("pointerdown", buzzer); // à l'appui, pas au relâchement
$("dome").addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) buzzer(); });
$("dome").addEventListener("contextmenu", e => e.preventDefault());
document.addEventListener("pointerdown", () => { if (monId) resterAllume(); }, { once: true });

if (/^[A-Z]{4}$/.test(code)) lien = liaison(code, () => ({ t: "bonjour", cle: moi && moi.cle }), recevoir, ok => { $("coupure").hidden = ok; if (!ok) $("dome").disabled = true; },
  ms => { $("reseau").textContent = "Réseau : " + ms + " ms" + (ms > 250 ? ", un peu lent" : ""); });
else arret("Il manque le code", "Scanne le QR code affiché sur la télé.");
addEventListener("hashchange", () => location.reload());
