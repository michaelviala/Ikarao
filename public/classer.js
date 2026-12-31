"use strict";
/* Lit dans un titre ce qui y est écrit : thème, période, tags. Rien n'est deviné au-delà des mots du titre. */
const sansAccent = t => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’`´]/g, "'");
const REPERES = [ // le premier trouvé devient le thème, les autres deviennent des tags
  ["Culture générale", /\b(culture g|culture gene?rale?s?)\b/], ["Noël", /\b(noel|christmas|xmas)\b/], ["Fête", /\b(nouvel an|reveillon|faire la fete|ambiance de fetes?)\b/], ["Tubes de l'été", /\b(l'? ?ete|d'? ?ete|summer)\b/], ["Disney", /\b(disney|pixar)\b/],
  ["Dessins animés", /\b(dessins? animes?|cartoons?|mangas?|animes)\b/], ["Films", /\b(films?|cinema|movies?)\b/], ["Séries", /\b(series?|sitcoms?)\b/],
  ["Jeux vidéo", /\b(jeux? videos?|video ?games?)\b/], ["Publicités", /\b(pubs?|publicites?)\b/], ["Rap", /\b(rap|hip[ -]?hop)\b/],
  ["Rock", /\b(rock|hard ?rock|metal)\b/], ["Disco", /\bdisco\b/], ["Électro", /\b(electro|techno|dance|house)\b/], ["Reggae", /\breggae\b/],
  ["Pop", /\bpop\b/], ["Chanson française", /\b(chansons?|varietes?|musiques?|tubes?|titres?) fran[cç]/]
];
const ETIQUETTES = [["géographie", /\b(geographie|capitales?|drapeaux?)\b/], ["histoire", /\b(quiz+|questions).*\bhistoire\b/], ["sport", /\b(sports?|football)\b/], ["animaux", /\b(animal|animaux)\b/], ["tubes", /\b(hits?|tubes?|plus ecoutee?s)\b(?! de l)/], ["vrai ou faux", /\bvrai (ou|\/) faux\b/],
  ["facile", /\bfaciles?\b/], ["moyen", /\b(niveau )moyen\b/], ["difficile", /\b(difficiles?|expert|hardcore|impossible)\b/], ["français", /\bfrancais(e|es)?\b/],
  ["international", /\b(international(e|es)?|internationaux)\b/], ["enfants", /\b(enfants?|kids)\b/], ["toutes générations", /\btoutes? (les )?generations?\b/], ["tous genres", /\b(tout genre|tous (les )?genres|tous styles)\b/]];
const COMPTES = "(?!\\s*(?:extraits?|titres?|chansons?|musiques?|generiques?|questions?|tubes?|hits?|morceaux|sons?|films?|series?|classiques?|min|sec|%|\\d))";
const AN = "((?:19|20)\\d\\d|\\d0)\\b" + COMPTES;
const SUITE = new RegExp("annees?\\s*" + AN + "(?:'?\\s?s\\b)?((?:\\s*(?:-|–|/|,|&|\\+|\\bet\\b|\\ba\\b|\\baux?\\b)\\s*(?:annees?\\s*)?" + AN + ")*)");

function periodeDuTitre(titre) {
  const t = sansAccent(titre), entier = n => n.length === 4 ? +n : +n + (+n < 30 ? 2000 : 1900), fin = n => n % 10 ? n : n + 9;
  let m = t.match(SUITE), l = null;
  if (m) l = [m[1], ...(m[2].match(/(?:19|20)\d\d|\d0/g) || [])].map(entier).map(n => [n, fin(n)]);
  else if (m = t.match(/\b((?:19|20)\d\d)\s*(?:a|-|–|\/)\s*((?:19|20)\d\d)\b/)) l = [[+m[1], +m[2]]];
  else if (m = [...t.matchAll(/(?:^|[^\d])(\d0|(?:19|20)\d0)'? ?s\b/g)], m.length) l = m.map(x => entier(x[1])).map(n => [n, n + 9]);
  else if (m = t.match(/\b(?:hits?|tubes?|chansons?|musiques?|ete|noel|annee|en)\s+(?:de\s+)?((?:19|20)\d\d)\b/) || t.match(/\b(19\d\d|200\d)\b/)) l = [[+m[1], +m[1]]]; // une année récente seule est souvent la date de la vidéo
  if (!l) return null;
  const de = Math.min(...l.map(x => x[0])), a = Math.max(...l.map(x => x[1]));
  return { de, a };
}
function classer(titre) {
  const t = sansAccent(titre), themes = REPERES.filter(([, r]) => r.test(t)).map(([n]) => n), tags = ETIQUETTES.filter(([, r]) => r.test(t)).map(([n]) => n);
  if (themes[0] === "Chanson française") tags.splice(tags.indexOf("français") >>> 0, 1);
  if (tags.includes("tous genres") && themes.length > 1) { themes.unshift("Tous genres"); tags.splice(tags.indexOf("tous genres"), 1); }
  return { theme: themes[0] || "", tags: [...themes.slice(1).map(x => x.toLowerCase()), ...tags], ...(periodeDuTitre(titre) || { de: null, a: null }) };
}
