/* =========================================================================
   Partie.js — la simulation du contrôle en COOPÉRATION (le serveur fait autorité)
   -------------------------------------------------------------------------
   Le navigateur n'envoie que des touches. Ici, on calcule tout : prof,
   suspicion, réponses trouvées, papiers, stress, notes.
   La copie compte 40 réponses. Chaque joueur possède un ENSEMBLE de réponses :
   s'échanger un papier ne peut donc jamais créer de réponses en double.
   ========================================================================= */
'use strict';
const { AS, V3 } = require('./Donnees');
const { ProfServeur } = require('./ProfServeur');
const V = require('./Validation');
const U = AS.U, DEFS = AS.SPOT_DEFS;

const NB_REPONSES = 40;        // nombre de réponses sur une copie
const PAPIER_MAX = 5;          // réponses par papier
const PAPIERS_PAR_JOUEUR = 4;  // papiers par joueur et par contrôle
const REPRISE_MS = 30000;      // délai pour récupérer sa place après une coupure
// Places [colonne, rang, côté] selon la largeur de la salle
const PLACES = {
  3: [[1, 2, 1], [0, 2, 1], [2, 2, 1], [2, 3, 0]],
  5: [[2, 3, 1], [1, 3, 1], [3, 3, 1], [3, 4, 0]],
};
const BRUITS = {
  creak: { r: 4.2, s: 5, txt: '*criiic*' }, zip: { r: 3.2, s: 3, txt: '*zzzip*' }, clac: { r: 4.4, s: 4, txt: '*CLAC*' },
  crumple: { r: 4.5, s: 8, txt: '*scrountch*' }, vibrate: { r: 5.5, s: 12, txt: '*bzzz bzzz*' },
};

class Partie {
  /** joueurs : [{ id, pseudo, couleur, cachette }] */
  constructor(niveau, joueurs) {
    const base = AS.LEVELS[niveau - 1];
    const L = JSON.parse(JSON.stringify(base));
    L.spots = L.spots.filter((s) => s !== 'papier'); // en coop, les papiers vont aux coéquipiers
    this.level = L;
    const places = PLACES[L.layout.cols];
    L.layout.player = { col: places[0][0], row: places[0][1], side: places[0][2] };
    this.room = AS.Classroom.geometry(L);
    this.room.doorPoint = new V3(this.room.halfW + 1, 1.6, this.room.frontZ - 0.7);
    this.room.doorOpen = 0;
    const self = this;
    Object.defineProperty(this.room, 'playerNode', { get() { const p = self.player; return self.room.nodeForSeat(p.seat); } });

    // --- Petite « fausse » interface attendue par TeacherAI ---
    this.state = 'playing';
    this.scene = { add() {} };
    this.ui = { bubble() {} };
    this.profCourant = null;
    this.susp = {
      register() {},
      get: (w) => (w.cible ? w.cible.susp[w.idx] : 0),
      add: (w, n) => { if (w.cible) this.ajouterSuspicion(w, w.cible, n); },
    };

    this.time = 0; this.duree = L.duration; this.mefiance = 1; this.evs = [];
    this.vols = []; this.volId = 1; this.eventT = U.rand(...L.eventsEvery); this.fini = false;
    this.joueurs = new Map();
    joueurs.forEach((j, i) => this._creerJoueur(j, places[i], i));
    this._creerEleves();
    this.teachers = L.teachers.map((c, i) => new ProfServeur(this, c, i));
    this.camera = L.camera ? this._creerCamera() : null;
  }

  /* ---------- Mise en place ---------- */
  _siege(c, r, s) { return this.room.seats.find((x) => x.col === c && x.row === r && x.side === s); }
  _creerJoueur(j, pl, i) {
    const seat = this._siege(...pl), n = this.level.teachers.length;
    const base = new V3(seat.x, seat.y + 1.34, seat.z + 0.48);
    const p = {
      id: j.id, num: i, pseudo: j.pseudo, couleur: j.couleur, hide: j.cachette, seat, base, headPos: base.clone(),
      connecte: true, partiA: 0, abandon: false, attrape: false,
      input: { l: 0, u: false, w: false, z: false, d: false, use: false, t: null, yaw: 0, pitch: -0.42 },
      lean: 0, leanCible: 0, under: 0, zoom: 0, writing: false, copying: false, active: null, seenBy: false, proche: 99,
      trouve: new Set(), acc: 0, ecrit: 0, papierRecu: [], papiers: PAPIERS_PAR_JOUEUR, papiersEnvoyes: 0, papierT: 0,
      susp: new Array(n).fill(0), suspT: new Array(n).fill(-99), suspMax: 0, memoire: {},
      stress: 0, masque: 0, items: Object.assign({}, this.level.items), main: false,
      notice: 0, couvert: 0, sousGrince: false, cacheT: [], risque: 0, vibT: U.rand(10, 18), spots: {},
      dirVoisin: seat.side === 1 ? -1 : 1, // son voisin de table est à gauche ou à droite
    };
    [p.hide, ...this.level.spots, 'papierRecu'].forEach((id) => { p.spots[id] = { remaining: DEFS[id].cap, out: false, anim: 0, idle: 0, confisque: false }; });
    p.spots.papierRecu.remaining = 0;
    this.joueurs.set(j.id, p);
  }
  _creerEleves() {
    const occupes = new Set(), vides = new Set(), voisins = new Set();
    for (const p of this.joueurs.values()) {
      const s = p.seat;
      occupes.add(s);
      voisins.add(this._siege(s.col, s.row, 1 - s.side));
      [1, 2].forEach((k) => { const v = this._siege(s.col, s.row - k, s.side); if (v) vides.add(v); }); // pour voir le prof
    }
    this.eleves = [];
    for (const s of this.room.seats) {
      if (occupes.has(s)) continue;
      const voisin = voisins.has(s);
      if (!voisin && (vides.has(s) || Math.random() > this.level.layout.fill)) continue;
      const look = AS.randomStudentLook();
      if (voisin) Object.assign(look, { glasses: true, hairStyle: 'short', shirt: 0xffffff, tie: 0x1d3557 });
      this.eleves.push({ c: s.col, r: s.row, s: s.side, look, role: voisin ? 'premier' : 'normal', seat: s });
    }
    const normaux = this.eleves.filter((e) => e.role === 'normal');
    if (normaux.length) U.pick(normaux).role = 'dormeur';
  }
  _creerCamera() {
    const R = this.room, pos = { x: R.halfW - 0.35, z: R.frontZ - 0.6 };
    const baseYaw = U.yawTo(pos, { x: 0, z: (R.frontZ + R.backZ) / 2 });
    return { pos, baseYaw, vt: false, yaw: baseYaw, range: 15, fov: (26 * Math.PI) / 180 };
  }

  /* ---------- Accès ---------- */
  get actifs() { return [...this.joueurs.values()].filter((p) => p.connecte && !p.abandon && !p.attrape); }
  /** Le joueur auquel pense le prof en cours de calcul (utilisé par TeacherAI). */
  get player() { const t = this.profCourant; return (t && t.cible) || this.joueurs.values().next().value; }
  getExposure() { return this.exposition(this.player); }
  evenement(e) { this.evs.push(e); }
  son(nom, pos) { this.evs.push({ t: 'son', nom, x: pos ? pos.x : undefined, z: pos ? pos.z : undefined }); }
  message(p, text) { this.evs.push({ t: 'toast', pour: p ? p.id : null, text }); }
  texte(pos, text) { this.evs.push({ t: 'texte', x: pos.x, y: pos.y, z: pos.z, text }); }

  ajouterSuspicion(prof, p, n) {
    const i = prof.idx;
    p.susp[i] = U.clamp(p.susp[i] + n * (n > 0 ? this.mefiance : 1), 0, 100);
    if (n > 0) p.suspT[i] = this.time;
    p.suspMax = Math.max(p.suspMax, p.susp[i]);
  }
  /** Exposition = objets sortis + posture louche (mêmes règles qu'en solo). */
  exposition(p) {
    if (!p || p.attrape || !p.connecte) return 0;
    let e = 0;
    for (const id in p.spots) {
      const st = p.spots[id], d = DEFS[id];
      const pres = d.nearRisk && p.proche < 3 ? d.nearRisk : 0;
      if (id === p.active) e = Math.max(e, d.exposure + pres);
      else if (st.anim > 0.05) e = Math.max(e, d.exposure * 0.5 * st.anim);
    }
    e += Math.max(0, Math.abs(p.lean) - 0.25) * 0.2 + p.under * 0.32 + (Math.abs(p.input.yaw) > 1.9 ? 0.06 : 0);
    return Math.min(1.2, e);
  }
  efficacite(p) { return p.stress <= 0.5 ? 1 : U.lerp(1, 0.4, (p.stress - 0.5) / 0.5); }

  /** '' si possible, sinon la raison. C'est le serveur qui décide, pas le navigateur. */
  peutUtiliser(p, id) {
    const st = p.spots[id], d = DEFS[id];
    if (!st || !d) return 'inconnu';
    if (st.confisque) return 'confisquée';
    if (id === 'papierRecu') return p.papierRecu.length && p.under < 0.4 ? '' : 'rien à lire';
    if (st.remaining <= 0.0005) return 'épuisé';
    if (p.trouve.size >= NB_REPONSES) return 'complet';
    if (d.needUnder ? p.under < 0.6 : p.under > 0.4) return 'posture';
    if (d.needLean && p.lean * p.dirVoisin < 0.45) return 'penche-toi';
    if (id === 'voisin' && p.couvert > 0) return 'il cache sa feuille';
    if (d.needZoom) {
      if (p.zoom < 0.7) return 'trop loin';
      if (this.teachers.some((t) => t.sitAmt > 0.5 && Math.hypot(t.pos.x, t.pos.z - this.room.seatZ) < 1.2)) return 'bloqué';
    }
    return '';
  }

  /* ---------- Ce que les joueurs envoient ---------- */
  recevoirInput(id, brut) {
    const p = this.joueurs.get(id);
    if (!p || p.attrape || !p.connecte) return;
    const o = V.objet(brut), I = p.input;
    I.l = o.l === -1 || o.l === 1 ? o.l : 0;
    I.u = o.u === true; I.w = o.w === true; I.z = o.z === true; I.d = o.d === true; I.use = o.use === true;
    I.t = typeof o.t === 'string' && Object.prototype.hasOwnProperty.call(p.spots, o.t) ? o.t : null;
    I.yaw = V.nombre(o.yaw, -2.7, 2.7); I.pitch = V.nombre(o.pitch, -1.3, 0.6);
  }
  recevoirAction(id, brut) {
    const p = this.joueurs.get(id);
    if (!p || p.attrape || !p.connecte || this.fini) return;
    AS.Audio.joueur = (nom) => this.son(nom);
    const a = V.objet(brut);
    switch (a.type) {
      case 'cacher': this._cacher(p); break;
      case 'gomme': case 'livre': this._lancer(p, a.type, V.point(a.cible)); break;
      case 'eternuer': this._eternuer(p); break;
      case 'main': this._leverMain(p); break;
      case 'papier': if (typeof a.vers === 'string') this._envoyerPapier(p, this.joueurs.get(a.vers)); break;
      default: break;
    }
    AS.Audio.joueur = null;
  }
  recevoirChat(id, i) {
    const p = this.joueurs.get(id);
    if (!p || !p.connecte || V.entier(i, 0, V.MESSAGES.length - 1) === null) return;
    this.evenement({ t: 'chat', de: id, text: V.MESSAGES[i] });
  }
  /** Départ volontaire : pas de retour possible, la place devient un élève normal. */
  abandonner(id) {
    const p = this.joueurs.get(id);
    if (!p || p.abandon) return;
    this.deconnecter(id, true);
    p.abandon = true;
    this.message(null, p.pseudo + ' a quitté la partie.');
  }
  deconnecter(id, silencieux) {
    const p = this.joueurs.get(id);
    if (!p || !p.connecte) return;
    p.connecte = false; p.partiA = Date.now(); p.active = null;
    Object.values(p.spots).forEach((s) => { s.out = false; s.anim = 0; });
    Object.assign(p.input, { l: 0, u: false, w: false, z: false, use: false, t: null });
    p.lean = p.under = p.zoom = 0; p.writing = false;
    if (!silencieux) this.message(null, p.pseudo + ' a perdu la connexion (30 s pour revenir).');
  }
  /** Reprise de place : même pseudo, moins de 30 s. Renvoie le joueur ou null. */
  reprendre(pseudo, nouvelId) {
    for (const [id, p] of this.joueurs) {
      if (V.cle(p.pseudo) !== V.cle(pseudo) || p.connecte || p.abandon) continue;
      if (Date.now() - p.partiA > REPRISE_MS) return null;
      this.joueurs.delete(id);
      p.id = nouvelId; p.connecte = true;
      this.joueurs.set(nouvelId, p);
      this.message(null, p.pseudo + ' est de retour !');
      return p;
    }
    return null;
  }

  _visiblePar(p) { return this.teachers.filter((t) => t.canSee(p.headPos)); }
  _bruit(pos, rayon, o, p) { this.teachers.forEach((t) => t.avec(p, () => t.hear(pos, rayon, o))); }
  bruitJoueur(p, type, mult = 1) {
    const b = BRUITS[type];
    this.son(type, p.headPos);
    this.texte(new V3(p.headPos.x, p.headPos.y - 0.35, p.headPos.z - 0.45), b.txt);
    if (p.masque > 0) return;
    this._bruit(p.headPos.clone(), b.r * mult, { fromPlayer: true, susp: b.s }, p);
  }
  _cacher(p) {
    Object.values(p.spots).forEach((s) => { s.out = false; s.anim = 0; });
    p.active = null;
    p.cacheT = p.cacheT.filter((t) => this.time - t < 4);
    p.cacheT.push(this.time);
    if (p.cacheT.length < 3) return;
    p.cacheT = [];
    this.teachers.forEach((t) => this.ajouterSuspicion(t, p, 12));
    const t = this._profProche(p.headPos);
    if (t) t.avec(p, () => t.goSuspicious(p.headPos, 2.2, 'Qu’est-ce que tu caches, toi ?'));
  }
  _lancer(p, type, cible) {
    if (!cible || p.items[type] <= 0) return;
    const R = this.room, h = p.headPos;
    const to = new V3(U.clamp(cible.x, -R.halfW, R.halfW), cible.y, U.clamp(cible.z, R.boardZ, R.backWallZ));
    to.y = U.clamp(to.y, R.floorY(to.z) + 0.03, R.H);
    const d = Math.hypot(to.x - h.x, to.y - h.y, to.z - h.z);
    if (d < 1.3 || d > 15) return;
    p.items[type]--;
    this._visiblePar(p).forEach((t) => t.avec(p, () => { this.ajouterSuspicion(t, p, type === 'livre' ? 25 : 18); t.goSuspicious(h, 2, 'Qui a lancé ça ?!'); }));
    const duree = type === 'livre' ? 0.8 : 0.6;
    this._vol(type, new V3(h.x + 0.15, h.y - 0.2, h.z - 0.3), to, duree, () => {
      this.texte(to, type === 'livre' ? '*BADABOUM*' : '*poc*');
      this.son(type === 'livre' ? 'thud' : 'pop', to);
      const i = this.eleves.findIndex((e) => Math.hypot(e.seat.x - to.x, e.seat.z + 0.5 - to.z) < 0.8);
      if (i >= 0) this.evenement({ t: 'bulle', eleve: i, text: U.pick(['Aïe !', 'Hé !', 'Ouille !']), dur: 1.6, cls: 'huh' });
      this._bruit(to, type === 'livre' ? 14 : 6.5, { attention: type === 'livre' ? 4.5 : 2.6, loud: type === 'livre' }, null);
    });
  }
  _eternuer(p) {
    if (p.items.eternuer <= 0) return;
    p.items.eternuer--; p.masque = 5;
    this.son('sneeze', p.headPos);
    this.texte(new V3(p.headPos.x, p.headPos.y - 0.1, p.headPos.z - 0.6), 'ATCHOUM !');
    this._bruit(p.headPos.clone(), 14, { sneeze: true }, p);
  }
  _leverMain(p) {
    if (p.main) return;
    const libres = this.teachers.filter((t) => !t.busy && t.state !== 'suspicious').sort((a, b) => U.dist2D(a.pos, p.headPos) - U.dist2D(b.pos, p.headPos));
    if (!libres.length) { this.message(p, 'Le prof est occupé, réessaie plus tard.'); return; }
    const t = libres[0];
    t.cible = p;
    this.profCourant = t;
    if (t.goHelp()) { p.main = true; this.message(p, 'Tu lèves la main. Range tout avant qu’il arrive !'); }
    this.profCourant = null;
  }
  onHelpGiven(t) { // appelé par l'IA du prof
    if (!t.cible) return;
    this._gagner(t.cible, 3);
    this.message(t.cible, 'Indice obtenu : +3 réponses, en toute légalité !');
  }

  /* ---------- Papiers entre coéquipiers ---------- */
  _envoyerPapier(p, q) {
    if (!q || q === p || !q.connecte || q.attrape || q.abandon) { this.message(p, 'Ce joueur ne peut pas recevoir de papier.'); return; }
    if (p.papiers <= 0) { this.message(p, 'Tu n’as plus de papier !'); return; }
    if (p.papierT > 0) { this.message(p, 'Attends encore ' + Math.ceil(p.papierT) + ' s.'); return; }
    const dejaEnRoute = new Set(q.papierRecu);
    this.vols.forEach((v) => { if (v.vers === q) v.reponses.forEach((r) => dejaEnRoute.add(r)); });
    const utiles = [...p.trouve].filter((r) => !q.trouve.has(r) && !dejaEnRoute.has(r)).sort(() => Math.random() - 0.5).slice(0, PAPIER_MAX);
    if (!utiles.length) { this.message(p, q.pseudo + ' a déjà toutes tes réponses.'); return; }
    p.papiers--; p.papierT = 5;
    this.bruitJoueur(p, 'crumple');
    const to = new V3(q.seat.x + 0.1, q.seat.y + 0.8, q.seat.z - 0.05), from = new V3(p.headPos.x + 0.15, p.headPos.y - 0.2, p.headPos.z - 0.3);
    const v = this._vol('paper', from, to, 0.7 + Math.hypot(to.x - from.x, to.z - from.z) * 0.12, () => {
      p.papiersEnvoyes++;
      if (!q.connecte || q.attrape) return;
      utiles.forEach((r) => { if (!q.trouve.has(r) && !q.papierRecu.includes(r)) q.papierRecu.push(r); });
      this.message(q, p.pseudo + ' t’a envoyé ' + utiles.length + ' réponse' + (utiles.length > 1 ? 's' : '') + ' : vise le papier et lis-le !');
      this.son('page', q.headPos);
    });
    v.de = p; v.vers = q; v.reponses = utiles;
  }
  _vol(kind, from, to, duree, fin) {
    const dist = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    const v = { id: this.volId++, kind, from, to, t: 0, duree, h: 0.3 + dist * 0.18, fin, reponses: [] };
    this.vols.push(v);
    this.evenement({ t: 'vol', id: v.id, kind, from: [from.x, from.y, from.z], to: [to.x, to.y, to.z], dur: duree });
    return v;
  }
  _majVols(dt) {
    for (const v of this.vols.slice()) {
      v.t += dt / v.duree;
      if (v.kind === 'paper') {
        const k = Math.min(1, v.t), pos = { x: U.lerp(v.from.x, v.to.x, k), z: U.lerp(v.from.z, v.to.z, k) };
        const t = this.teachers.find((x) => x.canSee(pos));
        if (t) { // intercepté !
          this.vols.splice(this.vols.indexOf(v), 1);
          this.evenement({ t: 'intercepte', id: v.id });
          t.avec(v.de, () => {
            this.ajouterSuspicion(t, v.de, 25);
            t.remember();
            t.goSuspicious(new V3(pos.x, 1, pos.z), 2.5, 'Donne-moi ce papier !');
          });
          this.message(null, 'Papier de ' + v.de.pseudo + ' intercepté !');
          continue;
        }
      }
      if (v.t >= 1) { this.vols.splice(this.vols.indexOf(v), 1); v.fin(); }
    }
  }

  /** Donne n réponses au hasard parmi celles qui manquent. */
  _gagner(p, n) {
    for (let k = 0; k < n && p.trouve.size < NB_REPONSES; k++) {
      let r; do { r = U.randInt(0, NB_REPONSES - 1); } while (p.trouve.has(r));
      p.trouve.add(r);
    }
  }
  _profProche(pos) {
    let best = null, bd = Infinity;
    for (const t of this.teachers) { const d = U.dist2D(t.pos, pos); if (d < bd) { bd = d; best = t; } }
    return best;
  }

  /* ---------- Un joueur, un pas de temps ---------- */
  _majJoueur(p, dt) {
    const I = p.input, L = this.level;
    p.masque = Math.max(0, p.masque - dt); p.papierT = Math.max(0, p.papierT - dt);
    // Se pencher / sous la table (la chaise peut grincer)
    if (I.l !== p.leanCible) {
      if (I.l !== 0 && !I.d && Math.random() < L.creakChance) this.bruitJoueur(p, 'creak');
      p.leanCible = I.l;
    }
    p.lean = U.approach(p.lean, I.l, dt * (I.d ? 1.6 : 4.5));
    if (I.u && p.under < 0.02 && !p.sousGrince) { p.sousGrince = true; if (!I.d && Math.random() < L.creakChance + 0.1) this.bruitJoueur(p, 'creak'); }
    if (!I.u) p.sousGrince = false;
    p.under = U.approach(p.under, I.u ? 1 : 0, dt * (I.d ? 1.8 : 3.5));
    p.zoom = U.approach(p.zoom, I.z && p.under < 0.3 ? 1 : 0, dt * 4);
    p.headPos.set(p.base.x + p.lean * 0.36, p.base.y - p.under * 0.77 - Math.abs(p.lean) * 0.05, p.base.z - p.under * 0.13);

    // Tricher
    p.writing = I.w && p.under < 0.2 && !p.active;
    const act = I.use && I.t && !p.writing && this.peutUtiliser(p, I.t) === '' ? I.t : null;
    if (act === 'trousse' && p.active !== 'trousse' && p.spots.trousse.anim < 0.1) this.bruitJoueur(p, 'zip');
    if (act === 'regle' && p.active !== 'regle' && p.spots.regle.anim < 0.1) this.bruitJoueur(p, 'clac');
    p.active = act;
    for (const id in p.spots) {
      const st = p.spots[id], d = DEFS[id];
      if (id === act) {
        st.out = true; st.idle = 0;
        if (id === 'papierRecu') {
          p.lecture = (p.lecture || 0) + dt;
          if (p.lecture >= 0.6) { p.lecture = 0; const r = p.papierRecu.shift(); if (r !== undefined) p.trouve.add(r); if (!p.papierRecu.length) { st.out = false; st.anim = 0; } }
        } else {
          const gain = Math.min(st.remaining, d.rate * this.efficacite(p) * dt);
          st.remaining -= gain; p.acc += gain * NB_REPONSES;
          while (p.acc >= 1) { p.acc -= 1; this._gagner(p, 1); }
        }
        p.risque += d.exposure * dt;
      } else if (st.out) { st.idle += dt; if (!d.stayOut && st.idle > 2.5) st.out = false; }
      st.anim = U.approach(st.anim, st.out ? 1 : 0, dt * 5);
    }
    // Recopier : seules les réponses recopiées comptent
    p.copying = p.writing && p.trouve.size - p.ecrit > 0.001;
    if (p.copying) p.ecrit = Math.min(p.trouve.size, p.ecrit + AS.WRITE_RATE * NB_REPONSES * dt);
    // Le téléphone vibre, même rangé
    const ph = p.spots.telephone;
    if (ph && ph.remaining > 0.0005) { p.vibT -= dt; if (p.vibT <= 0) { p.vibT = U.rand(12, 22); this.bruitJoueur(p, 'vibrate', ph.out ? 1.2 : 0.8); } }
    // Le voisin cache sa feuille si on se penche trop longtemps
    if (p.lean * p.dirVoisin > 0.4) p.notice += dt * L.premierNotice; else p.notice = Math.max(0, p.notice - dt * 0.3);
    if (p.couvert > 0) p.couvert -= dt;
    else if (p.notice > 1.8) {
      p.couvert = U.rand(6, 9); p.notice = 0;
      const i = this.eleves.findIndex((e) => e.c === p.seat.col && e.r === p.seat.row && e.s === 1 - p.seat.side);
      if (i >= 0) this.evenement({ t: 'bulle', eleve: i, text: U.pick(['Eh ! Copie pas !', 'C’est MA copie !', 'Pas touche !']), dur: 2, cls: 'huh' });
    } else if (Math.random() < dt * 0.025) p.couvert = U.rand(3, 5);
    // Stress
    const t = this._profProche(p.headPos);
    p.proche = t ? U.dist2D(t.pos, p.headPos) : 99;
    let up = U.clamp(1 - p.proche / 3.6, 0, 1) * 0.3 + (p.seenBy ? 0.25 : 0);
    if (this.teachers.some((x) => x.state === 'alert' && x.cible === p)) up += 0.08;
    p.stress = U.clamp(p.stress + ((up > 0.02 ? up : -0.08) - (p.writing ? 0.06 : 0)) * dt, 0, 1);
  }

  /* ---------- Vision : qui voit qui ? ---------- */
  _vision(dt) {
    this.teachers.forEach((t) => { t.seeingCheat = false; });
    if (this.camera) this.camera.vt = false;
    for (const p of this.joueurs.values()) {
      p.seenBy = false;
      if (!p.connecte || p.attrape || p.abandon) continue;
      const e = this.exposition(p);
      for (const t of this.teachers) {
        const vu = t.canSee(p.headPos);
        if (vu && e > 0.04) {
          t.seeingCheat = true; p.seenBy = true;
          const prox = U.clamp(1.6 - U.dist2D(t.pos, p.headPos) / t.range, 0.5, 1.6);
          this.ajouterSuspicion(t, p, 55 * e * prox * t.sharpness * dt);
        }
        if (vu && p.writing && e < 0.04) this.ajouterSuspicion(t, p, -7 * dt);
      }
      const c = this.camera;
      if (c && e > 0.04) {
        const dx = p.headPos.x - c.pos.x, dz = p.headPos.z - c.pos.z, d = Math.hypot(dx, dz);
        if (d < c.range && Math.abs(U.angleDiff(c.yaw, Math.atan2(-dx, -dz))) < c.fov / 2) {
          c.vt = true; p.seenBy = true;
          const g = 55 * e * U.clamp(1.6 - d / c.range, 0.5, 1.6) * 0.45 * dt;
          this.teachers.forEach((t) => this.ajouterSuspicion(t, p, g * 0.5));
        }
      }
      // La suspicion redescend lentement
      p.susp.forEach((v, i) => { if (v > 0 && this.time - p.suspT[i] > 1.6) p.susp[i] = Math.max(0, v - this.level.decay * dt); });
    }
  }

  /** Appelé par l'IA : le prof attrape le joueur qu'il avait en tête. */
  caught(t) {
    const p = t.cible;
    if (!p || p.attrape) return;
    p.attrape = true; p.active = null; p.writing = false;
    Object.values(p.spots).forEach((s) => { s.out = false; s.anim = 0; });
    p.susp.fill(0);
    t.bubble('PRIS, ' + p.pseudo + ' ! À la fin du cours !', 4, 'alert');
    this.evenement({ t: 'pris', id: p.id });
    this.son('caught');
    // Coopération : le prof devient plus méfiant envers tout le monde
    this.mefiance *= 1.2;
    for (const q of this.actifs) this.teachers.forEach((x) => { this.ajouterSuspicion(x, q, 12); q.memoire[x.idx] = Math.min(5, (q.memoire[x.idx] || 0) + 1); });
    this.message(null, p.pseudo + ' s’est fait prendre ! Le prof se méfie de tout le monde.');
    t.goHome();
  }

  /* ---------- Événements qui distraient le prof ---------- */
  _evenementAleatoire() {
    const libres = this.teachers.filter((t) => !t.busy && t.state !== 'suspicious');
    if (!libres.length) return;
    const t = U.pick(libres), R = this.room, iD = this.eleves.findIndex((e) => e.role === 'dormeur');
    const ev = U.pick(['phone', 'door', iD >= 0 ? 'snore' : 'phone', 'clumsy']);
    if (ev === 'phone') {
      this.son('ring', t.pos); this.message(null, 'Le téléphone du prof sonne !');
      t.distract({ type: 'phone', dur: 6, rangeFactor: 0.2, lookDown: true, bubble: 'Allô ? Oui, je suis en contrôle, là !', endBubble: 'Bon. Où en étais-je ?' });
    } else if (ev === 'door') {
      this.son('knock'); this.message(null, 'Quelqu’un frappe à la porte !');
      t.distract({ type: 'door', node: R.nodeDoor, dur: 7, lookPoint: R.doorPoint, bubble: 'Oui ? Ah, bonjour !', onArrive: () => { R.doorOpen = 1; }, onEnd: () => { R.doorOpen = 0; }, endBubble: 'Bon, on reprend !' });
    } else if (ev === 'snore') {
      const e = this.eleves[iD];
      this.evenement({ t: 'bulle', eleve: iD, text: 'ZZZZRRRR…', dur: 2.5, cls: 'zzz' }); this.son('snore', e.seat);
      t.distract({ type: 'snore', node: R.nodeNear(e.seat.x, e.seat.z), dur: 3, lookPoint: new V3(e.seat.x, 1, e.seat.z + 0.5), bubble: 'ON SE RÉVEILLE !' });
    } else {
      const i = U.randInt(0, this.eleves.length - 1), e = this.eleves[i];
      this.evenement({ t: 'bulle', eleve: i, text: U.pick(['Oups !', 'Ah zut, ma trousse !']), dur: 2, cls: '' }); this.son('thud', e.seat);
      this._bruit(new V3(e.seat.x, 1, e.seat.z), 9, { attention: 3 }, null);
    }
  }

  /* ---------- Boucle (20 fois par seconde) ---------- */
  tick(dt) {
    if (this.fini) return;
    const connectes = [...this.joueurs.values()].filter((p) => p.connecte);
    for (const p of this.joueurs.values()) {
      if (!p.connecte && !p.abandon && Date.now() - p.partiA > REPRISE_MS) { p.abandon = true; this.message(null, p.pseudo + ' a quitté la partie.'); }
    }
    if (!connectes.length) return; // plus personne : le contrôle est en pause
    AS.Audio.joueur = (nom) => { const t = this.profCourant; if (nom !== 'step') this.son(nom, t ? t.pos : null); };
    this.time += dt;
    for (const p of this.actifs) this._majJoueur(p, dt);
    this.teachers.forEach((t) => t.update(dt));
    if (this.camera) this.camera.yaw = this.camera.baseYaw + Math.sin(this.time * 0.32) * 0.8;
    this._vision(dt);
    this._majVols(dt);
    this.eventT -= dt;
    if (this.eventT <= 0) { this.eventT = U.rand(...this.level.eventsEvery); this._evenementAleatoire(); }
    AS.Audio.joueur = null;
    if (this.time >= this.duree || !this.actifs.length) this.fini = true;
  }

  /* ---------- Ce qui part vers les navigateurs ---------- */
  /** Données fixes envoyées une seule fois, au lancement (ou à la reprise). */
  debut() {
    return {
      niveau: this.level.id, duree: this.duree, nbReponses: NB_REPONSES, spots: this.level.spots,
      joueurs: [...this.joueurs.values()].map((p) => ({ id: p.id, num: p.num, pseudo: p.pseudo, couleur: p.couleur, cachette: p.hide, c: p.seat.col, r: p.seat.row, s: p.seat.side, dirVoisin: p.dirVoisin })),
      eleves: this.eleves.map((e) => ({ c: e.c, r: e.r, s: e.s, look: e.look, role: e.role })),
    };
  }
  /** État commun à tous. */
  etatCommun() {
    const r = (v) => Math.round(v * 1000) / 1000;
    return {
      t: r(this.time), porte: this.room.doorOpen, profs: this.teachers.map((t) => t.etat()), cam: this.camera ? (this.camera.vt ? 1 : 0) : -1,
      j: [...this.joueurs.values()].map((p) => ({
        id: p.id, y: r(p.input.yaw), p: r(p.input.pitch), l: r(p.lean), u: r(p.under), w: p.writing ? 1 : 0, a: p.active || '',
        tr: p.trouve.size, ec: Math.floor(p.ecrit), su: Math.round(Math.max(...p.susp)), cn: p.connecte && !p.abandon ? 1 : 0, pr: p.attrape ? 1 : 0,
      })),
    };
  }
  /** État privé d'un joueur (ses cachettes, son stress…). */
  etatPrive(p) {
    const spots = {};
    for (const id in p.spots) { const s = p.spots[id]; spots[id] = [Math.round(s.remaining * 1000) / 1000, s.out ? 1 : 0, s.confisque ? 1 : 0]; }
    return {
      id: p.id, susp: p.susp.map((v) => Math.round(v * 10) / 10), sm: Math.round(p.suspMax * 10) / 10, st: Math.round(p.stress * 1000) / 1000,
      spots, ec: Math.round(p.ecrit * 10) / 10, tr: p.trouve.size, cp: p.copying ? 1 : 0, a: p.active, vu: p.seenBy ? 1 : 0, pq: p.papierRecu.length,
      it: p.items, pap: p.papiers, papT: Math.ceil(p.papierT), main: p.main ? 1 : 0, mq: Math.ceil(p.masque), cv: p.couvert > 0 ? 1 : 0,
      mem: this.teachers.map((t) => p.memoire[t.idx] || 0),
    };
  }
  prendreEvenements() { const e = this.evs; this.evs = []; return e; }

  /** Classement final : notes, moyenne de la classe, titres rigolos. */
  resultat() {
    const l = [...this.joueurs.values()].map((p) => {
      const part = p.ecrit / NB_REPONSES, fantome = !p.attrape && !p.abandon && p.suspMax <= 30;
      const note = p.attrape ? 0 : U.roundHalf(Math.min(20, 3 + 17 * part + (fantome ? 2 : 0)));
      return { id: p.id, pseudo: p.pseudo, couleur: p.couleur, note, part, trouve: p.trouve.size, attrape: p.attrape, abandon: p.abandon, fantome, suspMax: Math.round(p.suspMax), papiers: p.papiersEnvoyes, risque: p.risque, titres: [] };
    });
    const presents = l.filter((x) => !x.abandon);
    const meilleur = (arr, f, min) => arr.filter((x) => f(x) > min).sort((a, b) => f(b) - f(a))[0];
    const libres = presents.filter((x) => !x.attrape);
    const f = libres.slice().sort((a, b) => a.suspMax - b.suspMax)[0];
    if (f && f.suspMax <= 30) f.titres.push('Le Fantôme');
    const k = meilleur(presents, (x) => x.risque, 5); if (k) k.titres.push('Le Kamikaze');
    const fa = meilleur(presents, (x) => x.papiers, 0); if (fa) fa.titres.push('Le Facteur');
    const s = meilleur(libres, (x) => x.note, 13); if (s) s.titres.push('La Grosse Tête');
    presents.filter((x) => x.attrape).forEach((x) => x.titres.push('En Retenue'));
    const moyenne = presents.length ? Math.round((presents.reduce((a, x) => a + x.note, 0) / presents.length) * 10) / 10 : 0;
    return { mode: 'coop', niveau: this.level.id, moyenne, joueurs: l.sort((a, b) => b.note - a.note).map(({ risque, ...x }) => x) };
  }
}

module.exports = { Partie, NB_REPONSES, REPRISE_MS };
