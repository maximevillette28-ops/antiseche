/* =========================================================================
   SuspicionSystem.js — jauge de suspicion (0 → 100) de chaque surveillant
   -------------------------------------------------------------------------
   Chaque « observateur » (prof, surveillant) possède sa propre jauge.
   - add(w, x)   : augmente (ou baisse si x < 0) la jauge de w
   - update(dt)  : la jauge redescend lentement après 1,6 s sans incident
   - max         : la plus haute jauge (affichée en haut de l'écran)
   - maxEver     : record de la partie (sert au bonus « Fantôme » ≤ 30 %)
   ========================================================================= */
window.AS = window.AS || {};

AS.SuspicionSystem = class {
  constructor(level) {
    this.values = new Map();
    this.lastHit = new Map();
    this.decay = level.decay;       // points perdus par seconde
    this.delay = 1.6;               // délai avant de redescendre
    this.time = 0;
    this.maxEver = 0;
  }
  register(w) { this.values.set(w, 0); this.lastHit.set(w, -99); }
  get(w) { return this.values.get(w) || 0; }

  add(w, amount) {
    if (!this.values.has(w)) return;
    const v = AS.U.clamp(this.get(w) + amount, 0, 100);
    this.values.set(w, v);
    if (amount > 0) this.lastHit.set(w, this.time);
    if (v > this.maxEver) this.maxEver = v;
  }
  addAll(amount) { [...this.values.keys()].forEach((w) => this.add(w, amount)); }

  update(dt) {
    this.time += dt;
    for (const [w, v] of this.values) {
      if (v > 0 && this.time - this.lastHit.get(w) > this.delay) this.values.set(w, Math.max(0, v - this.decay * dt));
    }
  }
  get max() {
    let m = 0;
    for (const v of this.values.values()) m = Math.max(m, v);
    return m;
  }
  /** Le surveillant le plus méfiant (pour afficher son nom dans la barre). */
  get top() {
    let best = null, m = -1;
    for (const [w, v] of this.values) if (v > m) { m = v; best = w; }
    return best;
  }
};
