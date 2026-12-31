"use strict";
const $ = id => document.getElementById(id);
function creer(balise, props, ...enfants) { const e = Object.assign(document.createElement(balise), props); e.append(...enfants); return e; }
const memoire = {
  lire(c) { try { return JSON.parse(localStorage.getItem(c)); } catch { return null; } },
  garder(c, v) { try { localStorage.setItem(c, JSON.stringify(v)); } catch {} },
  oublier(c) { try { localStorage.removeItem(c); } catch {} }
};

// Liaison avec le serveur : se reconnecte seule (téléphone verrouillé, Wi-Fi perdu…).
function liaison(code, bonjour, recevoir, etatLiaison, delaiMesure) {
  let ws, vu = 0, essai = 0, minuteur, fini = false, envoi = 0, cadence = 10000;
  function ouvrir() {
    clearTimeout(minuteur);
    if (fini) return;
    const w = ws = new WebSocket(location.origin.replace(/^http/, "ws") + "/ws/" + code);
    vu = Date.now();
    w.onopen = () => { essai = 0; vu = Date.now(); w.send(JSON.stringify(bonjour())); etatLiaison(true); };
    w.onmessage = ev => {
      if (w !== ws) return;
      vu = Date.now();
      if (ev.data === "pong") { if (envoi && delaiMesure) delaiMesure(Math.round(performance.now() - envoi)); envoi = 0; return; }
      const m = JSON.parse(ev.data);
      if (m.t === "inconnue" || m.t === "refus") fini = true;
      recevoir(m);
    };
    w.onclose = () => { if (w !== ws || fini) return; etatLiaison(false); minuteur = setTimeout(ouvrir, Math.min(5000, 400 * 2 ** essai++)); };
  }
  function verifier() {
    if (fini) return;
    if (ws.readyState > 1 || Date.now() - vu > 25000) { const vieux = ws; ouvrir(); try { vieux.close(); } catch {} }
    else if (ws.readyState === 1) { envoi = performance.now(); ws.send("ping"); }
  }
  // Pendant la lecture, un signal toutes les 2 s évite que le Wi-Fi ou la 4G du téléphone s'endorme.
  (function battre() { setTimeout(() => { verifier(); battre(); }, cadence); })();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) verifier(); });
  addEventListener("online", verifier);
  ouvrir();
  return {
    rythme(ms) { if (ms < cadence) verifier(); cadence = ms; },
    envoyer(m) { if (ws.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; },
    arreter() { fini = true; ws.close(); }
  };
}

// Garder l'écran allumé tant que la page est visible, quand le navigateur le permet.
let veille = null;
async function resterAllume() { try { if (!veille || veille.released) veille = await navigator.wakeLock.request("screen"); } catch {} }
document.addEventListener("visibilitychange", () => { if (!document.hidden && veille) resterAllume(); });
