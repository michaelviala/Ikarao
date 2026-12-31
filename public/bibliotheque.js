"use strict";
/* La bibliothèque : toutes les vidéos gardées, classées par thème, tags et année. La playlist y pioche pour la soirée. */
let videos = [], ouverte = null, montrees = 60;
const filtre = { tags: new Set() };
const THEMES = ["Chanson française", "Pop", "Rock", "Rap", "Disney", "Films", "Séries", "Dessins animés", "Jeux vidéo", "Publicités", "Noël", "Culture générale"];
const plat = sansAccent;
const CULTURE = "Culture générale", estCulture = v => plat(v.theme) === plat(CULTURE);
const alpha = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

/* ---- Périodes : « 1985 », « 1980-1995 », « années 80 », « 90s » ---- */
function periode(t) { // null : vide ; undefined : pas compris
  t = plat(t).trim();
  if (!t) return null;
  let m = t.match(/^(\d{4})(?:\s*(?:-|a|–)\s*(\d{4}))?$/);
  if (m) { const de = +m[1], a = +(m[2] || m[1]); return de >= 1900 && a <= 2100 && de <= a ? { de, a } : undefined; }
  m = t.match(/^(?:annees?\s*)?(\d0|\d{3}0)\s*'?s?$/);
  if (!m) return undefined;
  const de = m[1].length === 4 ? +m[1] : +m[1] + (+m[1] < 30 ? 2000 : 1900);
  return de >= 1900 && de <= 2090 ? { de, a: de + 9 } : undefined;
}
const decennie = v => v.de % 10 === 0 && v.a === v.de + 9;
const nomDecennie = d => "Années " + (d < 2000 ? d - 1900 : d);
const direPeriode = v => v.de == null ? "" : decennie(v) ? nomDecennie(v.de) : v.de === v.a ? String(v.de) : v.de + "-" + v.a;
const lireTags = t => [...new Set(t.split(/[,;#\n]/).map(x => x.trim().toLowerCase()).filter(Boolean))];

/* ---- Recherche ---- */
function resultats() {
  const mots = plat($("q").value).split(/\s+/).filter(Boolean), theme = $("q-theme").value, ep = $("q-epoque").value, tri = $("q-tri").value;
  const r = videos.filter(v => {
    if (theme === "+musique" ? estCulture(v) : theme && (theme === "-" ? v.theme : plat(v.theme) !== theme && !v.tags.some(t => plat(t) === theme))) return false;
    if (ep && (ep === "-" ? v.de != null : v.de == null || v.de > +ep + 9 || v.a < +ep)) return false;
    for (const t of filtre.tags) if (!v.tags.includes(t)) return false;
    const fiche = plat([v.titre, v.theme, ...v.tags, direPeriode(v)].join(" "));
    return mots.every(m => fiche.includes(m) || /^\d{4}$/.test(m) && v.de != null && +m >= v.de && +m <= v.a);
  });
  if (tri === "ajout") return r.reverse();
  if (tri === "vues") return r.reverse().sort((x, y) => (y.vues ?? -1) - (x.vues ?? -1)); // sans chiffre connu : à la fin, les plus récentes d'abord
  const parTitre = (x, y) => alpha.compare(x.titre, y.titre);
  return r.sort(tri === "titre" ? parTitre
    : tri === "theme" ? (x, y) => !x.theme - !y.theme || alpha.compare(x.theme, y.theme) || parTitre(x, y)
    : (x, y) => (x.de ?? 9999) - (y.de ?? 9999) || parTitre(x, y));
}
function options(select, liste) { const v = select.value; select.replaceChildren(...liste.map(([val, nom]) => new Option(nom, val))); select.value = liste.some(o => o[0] === v) ? v : ""; }

let filtresVus = "";
function afficherFiltres() {
  const vue = JSON.stringify(videos.map(v => [v.theme, v.tags, v.de, v.a]));
  if (vue === filtresVus) return;
  filtresVus = vue;
  const themes = new Map(), compte = new Map(), epoques = new Set();
  for (const v of videos) {
    if (v.theme && !themes.has(plat(v.theme))) themes.set(plat(v.theme), v.theme);
    for (const t of v.tags) {
      compte.set(t, (compte.get(t) || 0) + 1);
      const r = REPERES.find(([n]) => plat(n) === plat(t)); // « Films & Séries » se retrouve aussi au thème Séries
      if (r && !themes.has(plat(t))) themes.set(plat(t), r[0]);
    }
    if (v.de != null) for (let d = v.de - v.de % 10; d <= v.a; d += 10) epoques.add(d);
  }
  const tries = [...themes].sort((x, y) => alpha.compare(x[1], y[1]));
  options($("q-theme"), [["", "Tous"], ...(videos.some(estCulture) && !videos.every(estCulture) ? [["+musique", "Musique (tout sauf culture générale)"]] : []), ...tries, ...(videos.some(v => !v.theme) && tries.length ? [["-", "Sans thème"]] : [])]);
  options($("q-epoque"), [["", "Toutes"], ...[...epoques].sort((x, y) => x - y).map(d => [String(d), nomDecennie(d)]), ...(videos.some(v => v.de == null) && epoques.size ? [["-", "Sans année"]] : [])]);
  $("themes").replaceChildren(...[...new Map([...THEMES.map(t => [plat(t), t]), ...themes]).values()].sort(alpha.compare).map(t => new Option("", t)));
  for (const t of filtre.tags) if (!compte.has(t)) filtre.tags.delete(t);
  $("q-tags").replaceChildren(...[...compte].sort((x, y) => y[1] - x[1] || alpha.compare(x[0], y[0])).slice(0, 40).map(([t]) => {
    const b = bouton(t, () => { filtre.tags.has(t) ? filtre.tags.delete(t) : filtre.tags.add(t); b.setAttribute("aria-pressed", filtre.tags.has(t)); chercher(); }, "");
    b.setAttribute("aria-pressed", filtre.tags.has(t)); return b;
  }));
}
const filtreActif = () => !!($("q").value.trim() || $("q-theme").value || $("q-epoque").value || filtre.tags.size);
function chercher() { montrees = 60; ouverte = null; afficherBiblio(); }

let catalogueVu = "";
function afficherBiblio() {
  afficherFiltres();
  const r = resultats(), actif = filtreActif(), dedans = new Set(etat.file), nouveaux = r.filter(v => !dedans.has(v.id)).length;
  $("filtres").hidden = $("q-tags").hidden = !videos.length;
  if (!videos.length && !$("ajout").dataset.vu) { $("ajout").open = true; $("ajout").dataset.vu = 1; }
  const n = r.length + (r.length > 1 ? " vidéos" : " vidéo");
  $("b-compte").textContent = !videos.length ? "La bibliothèque est vide. Colle un lien YouTube pour commencer."
    : actif ? (r.length ? n + " sur " + videos.length : "Aucune vidéo ne correspond.") : n;
  afficherLots(); reclasser();
  $("effacer").hidden = !actif;
  $("sans-cle").hidden = etat.vues.cle || !videos.length;
  $("tout").hidden = !nouveaux; $("tout").textContent = actif ? "Mettre ces vidéos dans la playlist" : "Tout mettre dans la playlist";
  $("plus").hidden = r.length <= montrees;
  // On ne redessine pas une fiche en cours de modification
  const cle = JSON.stringify([etat.vues.cle, r.slice(0, montrees), ouverte, r.slice(0, montrees).map(v => dedans.has(v.id))]);
  if (cle === catalogueVu || ouverte && $("catalogue").querySelector("form") && $("catalogue").dataset.ouverte === ouverte) return;
  catalogueVu = cle; $("catalogue").dataset.ouverte = ouverte || "";
  $("catalogue").replaceChildren(...r.slice(0, montrees).map(v => ligneBiblio(v, dedans.has(v.id))));
}
const vignette = v => creer("img", { onerror() { this.onerror = null; this.src = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="; }, src: "https://i.ytimg.com/vi/" + v.yt + "/mqdefault.jpg", alt: "", loading: "lazy", width: 112, height: 63 });
const texteVideo = v => creer("div", { className: "texte" }, creer("b", { textContent: v.titre }), creer("small", { textContent: [v.theme, direPeriode(v), ...v.tags].filter(Boolean).join(", ") || "Pas encore classée" }), ...(etat.vues.cle ? [creer("small", { textContent: v.vues == null ? "Vues inconnues" : v.vues.toLocaleString("fr-FR") + (v.vues > 1 ? " vues" : " vue") })] : []));

function ligneBiblio(v, dedans) {
  const li = creer("li", {}, vignette(v), texteVideo(v));
  if (ouverte === v.id) { li.append(formulaire(v)); return li; }
  const mettre = bouton(dedans ? "Dans la playlist" : "Mettre dans la playlist", () => dire({ t: "file+", ids: [v.id] })); mettre.disabled = dedans;
  const modifier = bouton("Modifier", () => { ouverte = v.id; afficherBiblio(); const f = $("catalogue").querySelector("form input"); if (f) f.focus(); }, "lien");
  modifier.setAttribute("aria-label", "Modifier " + v.titre);
  li.append(mettre, modifier); return li;
}
function formulaire(v) {
  const c = (nom, valeur, props) => { const i = creer("input", { value: valeur, autocomplete: "off", ...props }); return [creer("label", { className: props.large ? "large" : "" }, nom, i), i]; };
  const [l1, titre] = c("Titre", v.titre, { maxLength: 120, required: true, large: true }), [l2, theme] = c("Thème", v.theme, { maxLength: 30 });
  const [l3, per] = c("Année ou période", direPeriode(v), { maxLength: 20, placeholder: "1985, années 80" }), [l4, tags] = c("Tags, séparés par des virgules", v.tags.join(", "), { maxLength: 200, large: true });
  theme.setAttribute("list", "themes");
  per.oninput = () => per.setCustomValidity("");
  const fermer = () => { ouverte = null; afficherBiblio(); };
  const f = creer("form", { className: "fiche" }, l1, l2, l3, l4, creer("div", { className: "actions large" },
    creer("button", { className: "b fort", textContent: "Enregistrer" }), bouton("Annuler", fermer), deuxFois("Supprimer de la bibliothèque", () => { ouverte = null; dire({ t: "video-", id: v.id }); }, "lien")));
  f.onsubmit = e => {
    e.preventDefault();
    const p = periode(per.value);
    if (p === undefined) { per.setCustomValidity(ERREUR_PERIODE); per.reportValidity(); return; }
    ouverte = null; dire({ t: "video", id: v.id, titre: titre.value, theme: theme.value, tags: lireTags(tags.value), ...p }); afficherBiblio();
  };
  return f;
}
const ERREUR_PERIODE = "Écris une année (1985), une période (1980-1995) ou une décennie (années 80).";

/* ---- Playlist de la soirée ---- */
function dessinerPlaylist() {
  const par = new Map(videos.map(v => [v.id, v])), n = etat.file.length;
  $("p-compte").textContent = n ? n + (n > 1 ? " vidéos ce soir" : " vidéo ce soir") : "Rien pour ce soir. Choisis des vidéos dans la bibliothèque.";
  $("melanger").hidden = n < 2; $("vider").hidden = !n;
  return etat.file.map((id, i) => {
    const v = par.get(id); if (!v) return "";
    const monter = bouton("↑", () => dire({ t: "monter", id })); monter.disabled = !i; monter.setAttribute("aria-label", "Monter " + v.titre);
    const oter = bouton("Retirer", () => dire({ t: "file-", id }), "lien"); oter.setAttribute("aria-label", "Retirer de la playlist " + v.titre);
    return creer("li", { className: id === etat.courant ? "cours" : "" }, creer("span", { className: "rang", textContent: i + 1 }), vignette(v), texteVideo(v), bouton("Lancer", () => dire({ t: "lancer", id })), monter, oter);
  });
}

/* ---- Ajouter ---- */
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
function completer(titre, theme, tags, p) { // ce que tu écris passe avant ce qui est lu dans le titre
  const c = classer(titre);
  return { trouve: !!(!theme && c.theme || !p && c.de || c.tags.length),
    fiche: { titre, theme: theme || c.theme, tags: [...new Set([...tags, ...c.tags])].filter(t => plat(t) !== plat(theme)), ...(p || { de: c.de, a: c.a }) } };
}
$("a-periode").oninput = () => $("a-periode").setCustomValidity("");
$("f-video").onsubmit = async e => {
  e.preventDefault();
  const texte = $("liens").value, ids = identifiants(texte), info = $("v-info"), p = periode($("a-periode").value);
  if (p === undefined) { $("a-periode").setCustomValidity(ERREUR_PERIODE); $("a-periode").reportValidity(); return; }
  if (!ids.length) { info.textContent = /list=/.test(texte) ? "Les playlists YouTube ne sont pas acceptées : colle les liens des vidéos." : "Ce n'est pas un lien de vidéo YouTube."; return; }
  const theme = $("a-theme").value, tags = lireTags($("a-tags").value), file = $("a-file").checked;
  const envoi = e.submitter; if (envoi) envoi.disabled = true;
  let lues = 0;
  const ajouts = [], mots = [], connues = new Map(videos.map(v => [v.yt, v]));
  for (const [i, yt] of ids.entries()) {
    info.textContent = "Lecture des titres, " + (i + 1) + " sur " + ids.length + "…";
    if (connues.has(yt)) { mots.push("« " + connues.get(yt).titre + " » y était déjà"); continue; }
    let r = {}; try { r = await (await fetch("/api/titre?v=" + yt)).json(); } catch {}
    if (r.statut === 404 || r.statut === 400) { mots.push(yt + " est introuvable sur YouTube"); continue; }
    if (r.statut === 401) mots.push(yt + " risque de ne se lire que sur YouTube");
    const lu = completer(r.titre || "", theme, tags, p);
    if (lu.trouve) lues++;
    ajouts.push({ yt, ...lu.fiche });
  }
  if (envoi) envoi.disabled = false;
  for (let i = 0; i < ajouts.length; i += 50) dire({ t: "videos+", file, videos: ajouts.slice(i, i + 50) });
  if (ajouts.length) $("liens").value = "";
  info.textContent = [ajouts.length ? ajouts.length + (ajouts.length > 1 ? " vidéos ajoutées" : " vidéo ajoutée") + (lues ? ", " + (lues === ajouts.length ? (lues > 1 ? "classées" : "classée") : lues + (lues > 1 ? " classées" : " classée")) + " d'après le titre" : "") : "Aucune vidéo ajoutée", ...mots].join(". ") + ".";
};

/* ---- Vidéos toutes prêtes : on n'ajoute que celles qui manquent ---- */
let lots = null, charge = false;
const LOTS = { musique: "blind tests musicaux", culture: "quiz de culture générale" };
const manquantes = nom => { const la = new Set(videos.map(v => v.yt)); return lots[nom].filter(([yt]) => !la.has(yt)); };
fetch("/selection.json").then(r => r.json()).then(l => { lots = l; if (etat) afficherLots(); }, () => {});
function afficherLots() {
  let reste = 0;
  for (const nom in LOTS) {
    const n = lots ? manquantes(nom).length : 0;
    reste += n; $("lot-" + nom).hidden = !n; $("lot-" + nom).disabled = charge;
    $("lot-" + nom).textContent = "Ajouter " + n + " " + LOTS[nom];
  }
  $("bloc-depart").hidden = !reste;
}
const dejaVues = new Set();
function reclasser() { // une fiche restée toute vide est remplie dès que le classement sait la lire
  for (const v of videos) {
    if (dejaVues.has(v.id) || v.theme || v.tags.length || v.de != null) continue;
    dejaVues.add(v.id);
    const f = completer(v.titre, "", [], null); if (f.trouve) dire({ t: "video", id: v.id, ...f.fiche });
  }
}
for (const nom in LOTS) $("lot-" + nom).onclick = async () => {
  const v = manquantes(nom).map(([yt, titre, tags]) => ({ yt, ...completer(titre, nom === "culture" ? CULTURE : "", tags || [], null).fiche }));
  charge = true; afficherLots();
  for (let i = 0; i < v.length; i += 50) dire({ t: "videos+", videos: v.slice(i, i + 50) });
  for (let i = 0; i < 50 && manquantes(nom).length; i++) await new Promise(r => setTimeout(r, 100));
  charge = false;
  const n = v.length - manquantes(nom).length;
  $("ajout").open = false;
  if (n) { $("effacer").onclick(); $("q-theme").value = nom === "culture" ? plat(CULTURE) : videos.some(estCulture) ? "+musique" : ""; chercher(); }
  afficherLots();
  $("v-info").textContent = n ? n + " vidéos ajoutées à la bibliothèque. Choisis celles de ce soir, ou mets-les toutes dans la playlist." : "Rien n'a été ajouté. Vérifie la connexion et réessaie.";
};

/* ---- Sauvegarde ---- */
$("exporter").onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ videos: videos.map(({ id, ...v }) => v) }, null, 1)], { type: "application/json" }));
  const a = creer("a", { href: url, download: "bibliotheque-blind-test.json" });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
};
$("importer").onclick = () => $("fichier").click();
$("fichier").onchange = async () => {
  const f = $("fichier").files[0]; $("fichier").value = "";
  if (!f) return;
  let l; try { l = JSON.parse(await f.text()).videos; } catch {}
  if (!Array.isArray(l)) { $("i-info").textContent = "Ce fichier n'est pas une copie de bibliothèque."; return; }
  const connues = new Set(videos.map(v => v.yt)), neuves = l.filter(v => v && !connues.has(v.yt));
  for (let i = 0; i < neuves.length; i += 50) dire({ t: "videos+", videos: neuves.slice(i, i + 50) });
  $("i-info").textContent = neuves.length + (neuves.length > 1 ? " vidéos chargées" : " vidéo chargée") + ", " + (l.length - neuves.length) + " déjà là.";
};

function brancherBiblio() {
  $("vers-cle").onclick = () => { onglet("regles"); $("cle").focus(); };
  $("q").oninput = chercher; for (const s of ["q-theme", "q-epoque", "q-tri"]) $(s).onchange = chercher;
  $("effacer").onclick = () => { $("q").value = ""; $("q-theme").value = ""; $("q-epoque").value = ""; filtre.tags.clear(); filtresVus = ""; chercher(); };
  $("plus").onclick = () => { montrees += 60; afficherBiblio(); };
  $("tout").onclick = () => { const l = $("q-tri").value === "ajout" || $("q-tri").value === "vues" && !videos.some(v => v.vues != null) ? resultats().reverse() : resultats(); dire({ t: "file+", ids: l.map(v => v.id).filter(i => !etat.file.includes(i)).slice(0, 300) }); };
  $("melanger").onclick = () => dire({ t: "melanger" });
  $("vider").append(deuxFois("Vider", () => dire({ t: "vider" }), "lien"));
}
