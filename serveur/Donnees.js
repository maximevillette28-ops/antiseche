/* =========================================================================
   Donnees.js — charge les fichiers du jeu solo côté serveur
   -------------------------------------------------------------------------
   Niveaux, cachettes, géométrie de la salle et IA du prof sont les MÊMES
   fichiers que dans le navigateur (public/js). L'équilibrage reste donc à un
   seul endroit. Comme Node n'a ni écran ni Three.js, on fournit des doublures.
   ========================================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/** Doublure minimale de THREE.Vector3 (seulement ce que l'IA utilise). */
class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { return this.set(v.x, v.y, v.z); }
  clone() { return new V3(this.x, this.y, this.z); }
}

const ctx = { THREE: { Vector3: V3 }, console };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['Utils', 'Levels', 'Classroom', 'CheatAction', 'TeacherAI']) {
  const p = path.join(__dirname, '..', 'public', 'js', f + '.js');
  vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: p });
}
const AS = ctx.AS;
AS.makeCharacter = () => ({ group: {}, head: {}, body: {}, setSquint() {} }); // pas de 3D ici
AS.Audio = { joueur: null, play(nom) { if (this.joueur) this.joueur(nom); } }; // « joueur » = partie en cours de calcul

module.exports = { AS, V3 };
