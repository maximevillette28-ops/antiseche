/* =========================================================================
   Utils.js — petites fonctions partagées par tous les scripts
   -------------------------------------------------------------------------
   Tout le jeu vit dans un seul objet global « AS » (pour AntiSèche).
   Pas de modules ES : chaque fichier est un <script> classique, ce qui
   permet d'ouvrir index.html par simple double-clic (file://).
   ========================================================================= */
window.AS = window.AS || {};

AS.U = {
  clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
  lerp: (a, b, t) => a + (b - a) * t,
  rand: (a, b) => a + Math.random() * (b - a),
  randInt: (a, b) => Math.floor(a + Math.random() * (b - a + 1)),
  pick: (arr) => arr[Math.floor(Math.random() * arr.length)],
  /** Rapproche v de target d'au plus « step » (utile pour les animations). */
  approach(v, target, step) {
    return v < target ? Math.min(target, v + step) : Math.max(target, v - step);
  },
  /** Différence d'angle ramenée dans [-PI, PI]. */
  angleDiff(a, b) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  },
  /** Tourne l'angle cur vers target d'au plus maxStep radians. */
  approachAngle(cur, target, maxStep) {
    const d = AS.U.angleDiff(cur, target);
    return Math.abs(d) <= maxStep ? target : cur + Math.sign(d) * maxStep;
  },
  dist2D(a, b) {
    return Math.hypot(a.x - b.x, a.z - b.z);
  },
  /**
   * Convention d'angle (« yaw ») utilisée partout :
   * yaw = 0  → on regarde vers -Z (vers le tableau)
   * yaw = PI → on regarde vers +Z (vers le fond de la classe)
   * C'est la même convention que object.rotation.y dans Three.js
   * pour un modèle construit « face à -Z ».
   */
  yawTo(from, to) {
    return Math.atan2(-(to.x - from.x), -(to.z - from.z));
  },
  fmtTime(sec) {
    sec = Math.max(0, Math.ceil(sec));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  },
  /** Arrondi au demi-point, comme une vraie note. */
  roundHalf: (v) => Math.round(v * 2) / 2,
  fmtNote: (v) => String(AS.U.roundHalf(v)).replace('.', ','),

  /** localStorage protégé (navigation privée, iframe…). */
  store: {
    get(key, def) {
      try {
        const v = localStorage.getItem(key);
        return v ? JSON.parse(v) : def;
      } catch (e) { return def; }
    },
    set(key, val) {
      try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* ignoré */ }
    },
  },
};
