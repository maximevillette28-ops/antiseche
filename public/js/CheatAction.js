/* =========================================================================
   CheatAction.js — les cachettes, gadgets et actions de triche
   -------------------------------------------------------------------------
   Chaque cachette (« spot ») est définie par :
     rate      vitesse de lecture (part de la copie gagnée par seconde)
     cap       ce qu'elle contient au total (0.20 = 20 % de la copie)
     exposure  à quel point c'est louche si le prof te voit (0 → 1)
   Règle de design : plus c'est risqué (exposure), plus ça rapporte (rate/cap).

   AS.CheatManager crée les objets 3D sur la table du joueur, gère la
   lecture (maintenir le clic), le bouton « Cacher » et l'exposition.
   ========================================================================= */
window.AS = window.AS || {};

AS.SPOT_DEFS = {
  trousse:      { name: 'Trousse', verb: 'Lire', label: "l'antisèche de la trousse", rate: 0.016, cap: 0.40, exposure: 0.45 },
  manche:       { name: 'Manche', verb: 'Lire', label: 'les notes dans ta manche', rate: 0.014, cap: 0.32, exposure: 0.4, nearRisk: 0.35 },
  voisin:       { name: 'Copie du voisin', verb: 'Copier', label: 'la copie du premier de la classe', rate: 0.02, cap: 0.35, exposure: 0.6, needLean: true },
  papier:       { name: 'Complice', verb: 'Passer', label: 'un papier au complice', type: 'press', cap: 0, exposure: 0 },
  papierRecu:   { name: 'Papier du complice', verb: 'Lire', label: 'le papier du complice', rate: 0.022, cap: 0.12, exposure: 0.55, stayOut: true },
  dessous:      { name: 'Sous la table', verb: 'Lire', label: "l'antisèche scotchée sous la table", rate: 0.017, cap: 0.20, exposure: 0.35, needUnder: true },
  regle:        { name: 'Règle annotée', verb: 'Lire', label: 'le dos de la règle', rate: 0.022, cap: 0.30, exposure: 0.5 },
  bouteille:    { name: 'Fausse étiquette', verb: 'Lire', label: "l'étiquette de la bouteille", rate: 0.010, cap: 0.28, exposure: 0.18 },
  telephone:    { name: 'Téléphone', verb: 'Consulter', label: 'le téléphone caché', rate: 0.035, cap: 0.50, exposure: 1.0 },
  stylo:        { name: 'Stylo à double fond', verb: 'Dérouler', label: 'le stylo à double fond', rate: 0.007, cap: 0.15, exposure: 0.12 },
  calculatrice: { name: 'Calculatrice trafiquée', verb: 'Consulter', label: 'la calculatrice trafiquée', rate: 0.013, cap: 0.20, exposure: 0.22 },
  corrige:      { name: 'Corrigé du prof', verb: 'Déchiffrer', label: 'le corrigé posé sur le bureau', rate: 0.022, cap: 0.25, exposure: 0.4, needZoom: true, far: true },
};

/**
 * Les 4 cachettes au choix avant chaque niveau (une seule est équipée).
 * qte = nombre d'appuis à réussir pendant le « contrôle surprise des trousses ».
 */
AS.HIDES = {
  trousse:   { label: 'Trousse', where: 'ta trousse bleue, à droite de ta copie', bonus: 'La plus grande réserve (40 %).', risk: 'La fermeture éclair fait du bruit, et c’est la première chose que le prof fouille.', qte: 16 },
  manche:    { label: 'Manche', where: 'ta manche, à gauche de ta copie', bonus: 'Très facile à cacher pendant un contrôle des trousses.', risk: 'Très louche si le prof est à moins de 3 m.', qte: 7 },
  bouteille: { label: 'Étiquette de bouteille', where: 'ta bouteille d’eau, au fond à droite de ta table', bonus: 'Presque invisible, même sous ses yeux.', risk: 'Écrit tout petit : lecture très lente.', qte: 10 },
  regle:     { label: 'Dessous de la règle', where: 'ta règle, en haut de ta table', bonus: 'La lecture la plus rapide.', risk: 'Elle claque quand tu la retournes, et elle est très visible.', qte: 12 },
};

/** Vitesse à laquelle tu recopies les réponses trouvées sur ta copie (Espace). */
AS.WRITE_RATE = 0.045;

/** Descriptions affichées à l'écran de briefing quand une cachette est débloquée */
AS.SPOT_INFO = {
  trousse: 'Antisèche pliée dans la trousse.',
  manche: 'Formules écrites à l’intérieur de ta manche.',
  voisin: 'Le premier de la classe, assis à ta gauche. Penche-toi avec Q.',
  papier: 'Le complice, 2 rangs derrière toi. Touche 4 : le papier passe de table en table.',
  dessous: 'Une feuille scotchée sous la table. Maintiens S pour la lire.',
  regle: 'Le dos de ta règle est couvert de notes.',
  bouteille: 'Fausse étiquette de bouteille d’eau : très discret.',
  telephone: 'Le plus efficace… mais il vibre au mauvais moment.',
  stylo: 'Stylo à double fond avec un rouleau de notes. Ultra discret, très lent.',
  calculatrice: 'Calculatrice trafiquée : l’écran affiche ton cours.',
  corrige: 'Le corrigé, sur le bureau du prof. Plisse les yeux avec Z quand il n’est pas assis devant.',
};

AS.CheatManager = class {
  constructor(game) {
    this.game = game;
    this.progress = 0;     // 0 → 1 : réponses TROUVÉES (en trichant)
    this.written = 0;      // 0 → 1 : réponses RECOPIÉES sur ta copie (c'est ça qui est noté)
    this.spots = {};
    this.targets = [];     // meshes visables par le joueur
    this.active = null;    // cachette lue en ce moment
    this.hideTimes = [];
    this.exchanges = 0;
    this.vibT = AS.U.rand(10, 18);
    this.phoneBuzz = 0;
    this.penT = 0;
    const s = game.room.playerSeat;
    this.root = new THREE.Group();
    this.root.position.set(s.x, s.y + 0.755, s.z);
    game.scene.add(this.root);

    // Ta propre copie + le stylo qui sert à « faire semblant d'écrire »
    const copy = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.297), new THREE.MeshLambertMaterial({ map: AS.paperTexture() }));
    copy.rotation.x = -Math.PI / 2; copy.position.set(0.0, 0.002, 0.03);
    this.root.add(copy);
    this.pen = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.006, 0.15, 6), AS.MatF(0x1d3557));
    this.pen.rotation.set(0.6, 0, -0.9);
    this.pen.position.set(0.05, 0.03, 0.06);
    this.root.add(this.pen);

    // La cachette choisie au briefing + les autres moyens du niveau
    this.hide = game.hide;
    [this.hide, ...game.level.spots].forEach((id) => { if (this['_build_' + id]) this['_build_' + id](); });
    if (game.level.spots.includes('papier')) this._build_papierRecu();
  }

  /* ---------- Enregistrement d'une cachette ---------- */
  _addSpot(id, meshes, animFn) {
    const def = AS.SPOT_DEFS[id];
    const st = { id, def, remaining: def.cap, out: false, anim: 0, idle: 0, enabled: true, animFn, meshes };
    meshes.forEach((m) => { m.userData.spot = id; this.targets.push(m); });
    this.spots[id] = st;
    return st;
  }
  _note(w, h) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: AS.noteTex(), side: THREE.DoubleSide }));
    return m;
  }

  /* ---------- Construction des objets 3D (un par cachette) ---------- */
  _build_trousse() {
    const g = new THREE.Group(); g.position.set(0.25, 0.035, -0.15); g.rotation.y = 0.15;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.09), AS.MatF(0x2b6cb0));
    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.012, 0.014), AS.MatF(0xdddddd)); zip.position.y = 0.036;
    const note = this._note(0.11, 0.09); note.visible = false;
    g.add(body, zip, note); this.root.add(g);
    this._addSpot('trousse', [body, zip], (a) => {
      note.visible = a > 0.02;
      note.position.set(-0.03, 0.02 + a * 0.09, a * 0.1);
      note.rotation.x = -Math.PI / 2 + a * 1.1;
      note.scale.setScalar(0.3 + 0.7 * a);
    });
  }
  _build_telephone() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.012, 0.13), AS.MatF(0x111111));
    const screenM = new THREE.MeshBasicMaterial({ color: 0x111827 });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.055, 0.11), screenM);
    screen.rotation.x = -Math.PI / 2; screen.position.y = 0.0065;
    g.add(body, screen); this.root.add(g);
    const base = { x: 0.4, y: 0.03, z: -0.1, ry: 1.2 }, out = { x: 0.13, y: 0.12, z: 0.07, ry: 0 };
    this.phoneMesh = g;
    this._addSpot('telephone', [body, screen], (a, st) => {
      const U = AS.U;
      g.position.set(U.lerp(base.x, out.x, a), U.lerp(base.y, out.y, a), U.lerp(base.z, out.z, a));
      g.rotation.set(0.95 * a, U.lerp(base.ry, out.ry, a), 0);
      if (this.phoneBuzz > 0) { g.position.x += (Math.random() - 0.5) * 0.01; g.rotation.y += (Math.random() - 0.5) * 0.1; }
      screenM.color.setHex(a > 0.3 || this.phoneBuzz > 0 ? 0x9be7ff : 0x111827);
    });
  }
  _build_manche() {
    const arm = new THREE.Group(); arm.position.set(-0.27, 0.04, 0.12); arm.rotation.y = 0.45;
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.3, 8), AS.MatF(0x3d405b));
    sleeve.rotation.x = Math.PI / 2; sleeve.position.z = -0.02;
    const hand = new THREE.Mesh(new THREE.IcosahedronGeometry(0.04, 0), AS.MatF(0xf1c27d)); hand.position.z = -0.2;
    const note = this._note(0.06, 0.08); note.rotation.x = -Math.PI / 2; note.position.set(0, 0.045, -0.13); note.visible = false;
    arm.add(sleeve, hand, note); this.root.add(arm);
    this._addSpot('manche', [sleeve, hand], (a) => {
      sleeve.position.z = -0.02 + a * 0.07;      // on remonte la manche
      note.visible = a > 0.05; note.scale.setScalar(Math.max(0.01, a));
      arm.position.y = 0.05 + a * 0.07;
      arm.rotation.x = a * 0.55;
    });
  }
  _build_dessous() {
    const note = this._note(0.2, 0.24);
    note.rotation.x = Math.PI / 2;            // face vers le bas : visible seulement de dessous
    note.position.set(0.02, -0.046, -0.08);
    this.root.add(note);
    this._addSpot('dessous', [note], null);
  }
  _build_regle() {
    const g = new THREE.Group(); g.position.set(0.02, 0.006, -0.24);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.006, 0.036), AS.MatF(0xf2e8cf));
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.003, 0.036), new THREE.MeshLambertMaterial({ map: AS.noteTex() }));
    back.position.y = -0.0046;
    for (let i = 0; i < 15; i++) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.007, i % 5 ? 0.008 : 0.014), AS.MatF(0x333333)); t.position.set(-0.14 + i * 0.02, 0.001, -0.012); g.add(t); }
    g.add(top, back); this.root.add(g);
    this._addSpot('regle', [top, back], (a) => {
      g.rotation.x = Math.PI * a;   // on retourne la règle
      g.position.y = 0.006 + Math.sin(a * Math.PI) * 0.05 + a * 0.02;
      g.position.z = -0.24 + a * 0.12;
    });
  }
  _build_bouteille() {
    const g = new THREE.Group(); g.position.set(0.4, 0, -0.26);
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 12), new THREE.MeshPhongMaterial({ color: 0x9ad1ff, transparent: true, opacity: 0.55, shininess: 60 }));
    bottle.position.y = 0.11;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.03, 8), AS.MatF(0x1e88e5)); cap.position.y = 0.235;
    const lab = AS.canvasTex(256, 64, (c, w, h) => {
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, w / 2, h);
      c.fillStyle = '#1e88e5'; c.font = 'bold 26px "Baloo 2", sans-serif'; c.fillText('Eau Claire', 6, 40);
      c.fillStyle = '#fff6b0'; c.fillRect(w / 2, 0, w / 2, h);
      c.fillStyle = '#1d3557'; c.font = '11px "Caveat", cursive';
      for (let y = 10; y < h; y += 10) c.fillText('x=5 · 1789 · U=RI · a²+b²=c²', w / 2 + 3, y);
    });
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.07, 16, 1, true), new THREE.MeshLambertMaterial({ map: lab.tex }));
    label.position.y = 0.1;
    g.add(bottle, cap, label); this.root.add(g);
    this._addSpot('bouteille', [bottle, label, cap], (a) => {
      g.rotation.set(0.5 * a, Math.PI * a, 0);
      g.position.set(0.4 - a * 0.12, a * 0.05, -0.26 + a * 0.14);
    });
  }
  _build_stylo() {
    const g = new THREE.Group(); g.position.set(-0.08, 0.012, -0.05); g.rotation.y = 0.5;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.15, 8), AS.MatF(0xd4af37));
    body.rotation.z = Math.PI / 2;
    const scroll = this._note(0.12, 0.035); scroll.rotation.x = -Math.PI / 2; scroll.position.set(0.06, 0.0, 0.02); scroll.visible = false;
    g.add(body, scroll); this.root.add(g);
    this._addSpot('stylo', [body], (a) => {
      g.position.set(-0.08 + a * 0.06, 0.012 + a * 0.09, -0.05 + a * 0.1);
      g.rotation.x = a * 0.8;
      scroll.visible = a > 0.05; scroll.scale.x = Math.max(0.01, a);
    });
  }
  _build_calculatrice() {
    const g = new THREE.Group(); g.position.set(-0.22, 0.009, -0.16); g.rotation.y = -0.2;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.018, 0.16), AS.MatF(0x2b2d42));
    const sm = new THREE.MeshBasicMaterial({ color: 0x6f8f6f });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.035), sm); screen.rotation.x = -Math.PI / 2; screen.position.set(0, 0.0095, -0.05);
    for (let i = 0; i < 12; i++) { const k = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.006, 0.012), AS.MatF(0x8d99ae)); k.position.set(-0.025 + (i % 3) * 0.025, 0.011, 0.0 + Math.floor(i / 3) * 0.022); g.add(k); }
    g.add(body, screen); this.root.add(g);
    this._addSpot('calculatrice', [body, screen], (a) => {
      g.rotation.x = 0.9 * a;
      g.position.y = 0.009 + a * 0.06;
      sm.color.setHex(a > 0.3 ? 0xb8f2b8 : 0x6f8f6f);
    });
  }
  /** Le corrigé : une feuille avec un gros « CORRIGÉ » rouge sur le bureau du prof */
  _build_corrige() {
    const R = this.game.room;
    const t = AS.canvasTex(128, 180, (c, w, h) => {
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#d7263d'; c.font = 'bold 26px "Baloo 2", sans-serif'; c.textAlign = 'center';
      c.fillText('CORRIGÉ', w / 2, 34);
      c.fillStyle = '#1d3557'; c.font = '15px "Caveat", cursive'; c.textAlign = 'left';
      for (let y = 60; y < h - 8; y += 18) c.fillText((y - 42) / 18 + ') ' + AS.U.pick(['x = 5', '1789', 'I = 3 A', '5/6', 'Descartes', '36 W']), 10, y);
    });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.42), new THREE.MeshLambertMaterial({ map: t.tex }));
    sheet.rotation.x = -Math.PI / 2; sheet.rotation.z = Math.PI + 0.25; // posé à l'envers, face au prof
    sheet.position.set(0.5, 0.806, R.deskZ + 0.12);
    this.game.scene.add(sheet);
    this._addSpot('corrige', [sheet], null);
  }

  _build_papierRecu() {
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 0), AS.MatF(0xffffff));
    ball.position.set(0.1, 0.035, -0.05);
    const sheet = this._note(0.12, 0.1); sheet.visible = false;
    this.root.add(ball, sheet);
    const st = this._addSpot('papierRecu', [ball, sheet], (a) => {
      ball.visible = st.enabled && a < 0.6;
      ball.scale.setScalar(Math.max(0.01, 1 - a));
      sheet.visible = st.enabled && a > 0.05;
      sheet.position.set(0.08, 0.03 + a * 0.08, -0.02 + a * 0.08);
      sheet.rotation.x = -Math.PI / 2 + a * 1.0;
      sheet.scale.setScalar(Math.max(0.01, a));
    });
    st.enabled = false; st.remaining = 0; ball.visible = false;
  }
  /** Le complice devient une cible (on vise le personnage pour lui passer un papier). */
  registerComplice(student) {
    const meshes = [];
    student.char.group.traverse((o) => { if (o.isMesh) meshes.push(o); });
    this._addSpot('papier', meshes, null);
  }
  registerNeighborPaper(mesh) { if (this.game.level.spots.includes('voisin')) this._addSpot('voisin', [mesh], null); }

  /** Le papier du complice atterrit sur la table. */
  receivePaper() {
    const st = this.spots.papierRecu; if (!st) return;
    st.enabled = true; st.remaining = st.def.cap; st.out = false; st.anim = 0; st.animFn(0, st);
    this.game.stats.papers++;
    AS.Audio.play('page');
    this.game.ui.toast('Le complice t’a répondu : vise le papier et lis-le !');
  }

  /* ---------- Règles d'utilisation ---------- */
  /** Renvoie '' si l'action est possible, sinon la raison affichée au joueur. */
  canUse(id) {
    const st = this.spots[id], P = this.game.player;
    if (!st || !st.enabled) return 'none';
    const d = st.def;
    if (d.type === 'press') {
      const c = this.game.complice;
      if (!c) return 'none';
      if (c.state === 'tired' || this.exchanges >= 3) return 'Le complice n’a plus d’encre…';
      if (c.state !== 'idle') return 'Le complice est occupé…';
      return '';
    }
    if (st.confiscated) return 'Confisquée par le prof…';
    if (st.remaining <= 0.0005) return 'Épuisé : tu as déjà tout lu';
    if (this.progress >= 0.999) return 'Tu as déjà toutes les réponses !';
    if (d.needUnder && P.under < 0.6) return 'Maintiens [S] pour regarder sous la table';
    if (!d.needUnder && P.under > 0.4) return 'Relève-toi d’abord';
    if (d.needZoom) {
      if (P.zoom < 0.7) return 'Trop loin ! Maintiens [Z] pour plisser les yeux';
      const R = this.game.room;
      const onIt = this.game.teachers.some((t) => t.sitAmt > 0.5 && Math.hypot(t.pos.x, t.pos.z - R.seatZ) < 1.2);
      if (onIt) return 'Le prof a les coudes posés dessus…';
    }
    if (d.needLean && P.lean > -0.45) return 'Penche-toi à gauche [Q] pour voir sa copie';
    if (id === 'voisin' && this.game.premier && this.game.premier.covering) return 'Il cache sa feuille !';
    return '';
  }

  /** Clic « appui » (pas maintenu) : sert à passer un papier. */
  onPress() {
    const t = this.game.player.target;
    if (t === 'papier' && this.canUse('papier') === '') this.game.passPaper();
  }

  /* ---------- Boucle ---------- */
  update(dt) {
    const U = AS.U, P = this.game.player, I = AS.Input;
    const tgt = P.target;
    let act = null;
    if (I.use && tgt && this.spots[tgt] && this.spots[tgt].def.type !== 'press' && this.canUse(tgt) === '' && !P.writing && !this.game.qte) act = tgt;
    // Ouvrir la trousse fait du bruit (fermeture éclair)
    if (act === 'trousse' && this.active !== 'trousse' && this.spots.trousse.anim < 0.1) this.game.playerNoise('zip');
    // Retourner la règle : clac !
    if (act === 'regle' && this.active !== 'regle' && this.spots.regle.anim < 0.1) this.game.playerNoise('clac');
    this.active = act;
    if (this.phoneBuzz > 0) this.phoneBuzz -= dt;

    for (const id in this.spots) {
      const st = this.spots[id];
      if (!st.enabled) continue;
      if (id === act) {
        st.out = true; st.idle = 0;
        const gain = Math.min(st.remaining, st.def.rate * this.game.stressFactor * dt, 1 - this.progress); // mains qui tremblent = moins efficace
        st.remaining -= gain;
        this.progress = Math.min(1, this.progress + gain);
        if (id === 'corrige') this.game.stats.corrige += gain;
        if (id === 'telephone') this.game.stats.phoneUsed = true;
        this._tick = (this._tick || 0) + gain;
        if (this._tick > 0.01) { this._tick = 0; AS.Audio.play('gain', 0.6); }
        if (st.remaining <= 0.0005) this.game.ui.toast(st.def.name + ' : tout est recopié !');
      } else if (st.out) {
        st.idle += dt;
        if (!st.def.stayOut && st.idle > 2.5) st.out = false; // on range tout seul au bout de 2,5 s
      }
      st.anim = U.approach(st.anim, st.out ? 1 : 0, dt * 5);
      if (st.animFn) st.animFn(st.anim, st);
    }
    // Papier du complice terminé et rangé → il disparaît
    const pr = this.spots.papierRecu;
    if (pr && pr.enabled && pr.remaining <= 0.0005 && pr.anim < 0.05) { pr.enabled = false; pr.animFn(0, pr); }

    // Le téléphone vibre au hasard (notifications…), même rangé !
    const ph = this.spots.telephone;
    if (ph && ph.remaining > 0) {
      this.vibT -= dt;
      if (this.vibT <= 0) {
        this.vibT = U.rand(12, 22);
        this.phoneBuzz = 0.7;
        this.game.playerNoise('vibrate', ph.out ? 1.2 : 0.8);
      }
    }
    // Recopier : avec Espace, les réponses trouvées passent sur ta copie (c'est ça qui est noté).
    // S'il n'y a rien à recopier, tu fais juste semblant d'écrire (ça rassure le prof).
    this.copying = false;
    if (P.writing && this.progress - this.written > 0.0005) {
      this.written = Math.min(this.progress, this.written + AS.WRITE_RATE * dt);
      this.copying = true;
    }
    // Animation du stylo
    this.penT += dt;
    const w = P.writing;
    this.pen.position.set(0.05 + (w ? Math.sin(this.penT * 9) * 0.03 : 0), w ? 0.02 + Math.abs(Math.sin(this.penT * 22)) * 0.012 : 0.03, 0.06 + (w ? Math.sin(this.penT * 2) * 0.03 : 0));
  }

  /** Exposition actuelle : 0 = innocent, 1 = flagrant délit. */
  getExposure() {
    let e = 0;
    for (const id in this.spots) {
      const st = this.spots[id];
      if (!st.enabled || st.def.type === 'press') continue;
      // La manche est bien plus louche quand le prof est tout près
      const near = st.def.nearRisk && this.game.nearestDist < 3 ? st.def.nearRisk : 0;
      if (id === this.active) e = Math.max(e, st.def.exposure + near);
      else if (st.anim > 0.05) e = Math.max(e, st.def.exposure * 0.5 * st.anim);
    }
    return e;
  }
  get anythingOut() {
    for (const id in this.spots) { const st = this.spots[id]; if (st.enabled && st.anim > 0.05 && st.def.type !== 'press') return true; }
    return false;
  }

  /** Le prof confisque l'antisèche (contrôle des trousses raté). */
  confiscate() {
    const st = this.spots[this.hide];
    if (!st) return;
    st.confiscated = true; st.remaining = 0; st.out = false; st.anim = 0;
    if (st.animFn) st.animFn(0, st);
  }

  /** Bouton « Cacher » : tout se range instantanément. silent = ne compte pas comme un spam. */
  hideAll(silent) {
    for (const id in this.spots) {
      const st = this.spots[id];
      st.out = false; st.anim = 0;
      if (st.animFn) st.animFn(0, st);
    }
    this.active = null;
    AS.Audio.play('page', 0.5);
    if (silent) return;
    // Si on spamme le bouton, le prof trouve ça louche
    const now = this.game.time;
    this.hideTimes = this.hideTimes.filter((t) => now - t < 4);
    this.hideTimes.push(now);
    if (this.hideTimes.length >= 3) { this.hideTimes = []; this.game.onHideSpam(); }
  }
};
