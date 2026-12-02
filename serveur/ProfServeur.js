/* =========================================================================
   ProfServeur.js — l'IA du prof (TeacherAI.js du solo) face à PLUSIEURS joueurs
   -------------------------------------------------------------------------
   L'IA solo ne connaît qu'un joueur. Ici, à chaque calcul, le prof a une
   « cible » : le joueur dont il se méfie le plus (ou un joueur au hasard).
   La suspicion et la mémoire sont comptées séparément pour chaque joueur.
   ========================================================================= */
'use strict';
const { AS } = require('./Donnees');
const U = AS.U;

class ProfServeur extends AS.TeacherAI {
  /* ---------- Mémoire par joueur ---------- */
  get memory() { return this.cible ? this.cible.memoire[this.idx] || 0 : 0; }
  set memory(v) { /* initialisée par joueur */ }
  remember() { if (this.cible) this.cible.memoire[this.idx] = Math.min(5, (this.cible.memoire[this.idx] || 0) + 1); }

  /* ---------- Tout ce qui est visuel ne sert à rien ici ---------- */
  _buildCones() {
    this.cone = null;
    this.rearCone = this.cfg.rearEyes ? {} : null;
    this.rearFov = (55 * Math.PI) / 180; this.rearRange = 4.2;
  }
  _updateCones() {}
  _vol() { return 1; }
  bubble(text, dur = 2, cls = '') { this.game.evenement({ t: 'bulle', prof: this.idx, text, dur, cls }); }

  /** Rotation du corps et hauteur (sans animer de modèle 3D). */
  _animate(dt) {
    this.sitAmt = U.approach(this.sitAmt, this.state === 'desk' && !this.moving ? 1 : 0, dt * 3);
    if (!this.moving && Math.abs(U.angleDiff(this.bodyYaw, this.gazeYaw)) > 0.9) {
      this.bodyYaw = U.approachAngle(this.bodyYaw, this.gazeYaw, dt * Math.max(3, this.cfg.turn * this.turnBoost * 0.8));
    }
    this.pos.y = this.game.room.floorY(this.pos.z);
  }

  /** Choisit le joueur qui intéresse le prof en ce moment. */
  _choisirCible(dt) {
    const actifs = this.game.actifs;
    if (!actifs.length) { this.cible = null; return; }
    // En alerte ou en train d'aider : il ne change pas d'avis en route
    if (['alert', 'helping'].includes(this.state) && actifs.includes(this.cible)) return;
    if (['alert', 'helping'].includes(this.state)) this.goHome(); // sa cible est partie
    let best = null, bs = 8;
    for (const p of actifs) { const s = p.susp[this.idx]; if (s > bs) { bs = s; best = p; } }
    this.cibleT = (this.cibleT || 0) - dt;
    if (best) this.cible = best;
    else if (this.cibleT <= 0 || !actifs.includes(this.cible)) {
      // Personne de suspect : il surveille au hasard, surtout ceux dont il se souvient
      this.cibleT = U.rand(3, 6);
      const poids = actifs.map((p) => 1 + (p.memoire[this.idx] || 0));
      let r = Math.random() * poids.reduce((a, b) => a + b, 0);
      this.cible = actifs[actifs.length - 1];
      for (let i = 0; i < actifs.length; i++) { r -= poids[i]; if (r <= 0) { this.cible = actifs[i]; break; } }
    }
  }

  /** Exécute fn comme si ce prof s'occupait du joueur p. */
  avec(p, fn) {
    const g = this.game, occupe = ['alert', 'helping'].includes(this.state);
    const avant = this.cible, profAvant = g.profCourant;
    if (p) this.cible = p;
    g.profCourant = this;
    try { fn(); } finally {
      g.profCourant = profAvant;
      if (occupe) this.cible = avant; // il reste concentré sur sa première cible
    }
  }

  update(dt) {
    this._choisirCible(dt);
    if (!this.cible) return;
    this.game.profCourant = this;
    super.update(dt);
    this.game.profCourant = null;
  }

  /** Ce que les navigateurs ont besoin de savoir pour le dessiner. */
  etat() {
    const r = (v) => Math.round(v * 1000) / 1000;
    return {
      x: r(this.pos.x), z: r(this.pos.z), by: r(this.bodyYaw), gy: r(this.gazeYaw), hp: r(this.headPitch),
      st: this.state, sub: this.sub || '', rf: r(this.rangeFactor), sq: this.squint, mv: this.moving ? 1 : 0,
      vt: this.seeingCheat ? 1 : 0, ar: this.path.length ? 0 : 1, dt: this.state === 'distracted' && this.dis ? this.dis.type : '',
    };
  }
}

module.exports = { ProfServeur };
