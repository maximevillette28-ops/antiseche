/* =========================================================================
   GameManager.js — le chef d'orchestre
   -------------------------------------------------------------------------
   - crée le rendu Three.js et la boucle de jeu
   - construit un niveau (salle, élèves, profs, cachettes)
   - calcule la vision : si un prof te voit tricher → suspicion
   - gère les bruits, les distractions, les événements aléatoires
   - calcule la note finale, les étoiles, le bonus Fantôme, les records
   États : menu → briefing → playing ⇄ paused → ended
   ========================================================================= */
window.AS = window.AS || {};

/* Étapes du tutoriel (niveau 1). until() = condition pour passer à la suite. */
AS.TUTO = [
  { touch: 'Glisse ton doigt sur l’écran pour tourner la tête. Le <b>cône au sol</b> montre où regarde Mme Bonnefoy : <span class="g">vert</span> = tranquille, <span class="o">orange</span> = méfiante, <span class="r">rouge</span> = elle te voit tricher !',
    text: 'Bouge la souris pour tourner la tête. Le <b>cône au sol</b> montre où regarde Mme Bonnefoy : <span class="g">vert</span> = tranquille, <span class="o">orange</span> = méfiante, <span class="r">rouge</span> = elle te voit tricher !', until: (g, t) => t > 8 },
  { text: (g) => 'Vise <b>' + AS.HIDES[g.hide].where + '</b> et <b>maintiens <kbd>Clic gauche</kbd></b> pour lire ton antisèche… pendant qu’elle corrige ses copies.', until: (g) => g.cheat.progress > 0.04 },
  { text: 'Elle lève les yeux ? <kbd>R</kbd> ou <kbd>Clic droit</kbd> pour <b>tout cacher</b>.', until: (g, t) => t > 6 },
  { text: 'Une réponse trouvée ne compte que si tu la <b>recopies</b> : maintiens <kbd>Espace</kbd> pour écrire sur ta copie. C’est sans risque, et si elle te regarde écrire, elle se calme.', until: (g, t) => g.cheat.written > 0.03 || t > 14 },
  { text: 'Penche-toi à gauche avec <kbd>Q</kbd> et vise la copie de ton voisin, <b>le premier de la classe</b>. S’il te voit trop longtemps, il cache sa feuille !', until: (g, t) => g.cheat.spots.voisin.remaining < 0.31 || t > 16 },
  { text: 'Ton <b>complice</b> est assis 2 rangs derrière toi. <kbd>4</kbd> : ton papier lui arrive de table en table, puis il répond. Si elle voit passer le papier, elle l’<b>intercepte</b> !', until: (g, t) => g.cheat.exchanges > 0 || t > 16 },
  { text: 'Surveille ton <b>stress</b> : il monte quand elle est proche. Au-delà de 50 %, tes mains tremblent et tu lis moins vite. Éloigne-la ou écris pour te calmer.', until: (g, t) => t > 10 },
  { text: 'Diversions : <kbd>1</kbd> lancer une gomme là où tu vises, <kbd>2</kbd> lancer un livre (gros boucan), <kbd>3</kbd> éternuer (couvre tes bruits 5 s).', until: (g, t) => t > 10 },
  { text: 'Le <b>rapporteur</b> devant toi se retourne parfois (« … » puis 👀). Ne triche pas sous son nez ! Et garde <kbd>Maj</kbd> enfoncée pour bouger sans faire grincer ta chaise.', until: (g, t) => t > 11 },
  { text: 'Bloqué·e ? <kbd>F</kbd> pour <b>lever la main</b> : une fois par contrôle, elle vient te donner un indice. Mais range tout avant qu’elle arrive !', until: (g, t) => t > 9 },
  { touch: 'Si elle t’interroge, touche vite une des 3 réponses. Et regarde tes <b>défis</b> en haut à gauche : chacun vaut +0,5 point.',
    text: 'Si elle t’interroge, réponds vite avec <kbd>1</kbd> <kbd>2</kbd> ou <kbd>3</kbd>. Et regarde tes <b>défis</b> en haut à gauche : chacun vaut +0,5 point.', until: (g, t) => t > 10 },
];

AS.Game = {
  state: 'boot',

  init() {
    if (!window.THREE) { document.getElementById('fatal').hidden = false; return; }
    const U = AS.U;
    // Mobile / tablette : écran tactile comme pointeur principal
    const isTouch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isTouch ? 1.25 : 1.75)); // moins de pixels sur mobile = plus fluide
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    document.getElementById('game').appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(72, (window.innerWidth || 16) / (window.innerHeight || 9), 0.03, 80);
    this.camera.rotation.order = 'YXZ';
    window.addEventListener('resize', () => this.onResize());
    AS.Input.init(this.renderer.domElement);
    AS.Input.onAction = (a) => this.onAction(a);
    if (isTouch) AS.Input.initTouch();
    // Changement d'onglet / appel entrant sur mobile → pause automatique
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
    this.save = Object.assign({ unlocked: 1, best: {}, board: {}, name: '', muted: false, hide: 'trousse' }, U.store.get('antiseche_v1', {}));
    AS.Audio.setMuted(!!this.save.muted);
    this.ui = new AS.UIManager(this);
    this.buildLevel(1);
    this.state = 'menu';
    this.ui.showMenu();
    this.clock = new THREE.Clock();
    const loop = () => { requestAnimationFrame(loop); this.frame(); };
    loop();
  },
  persist() { AS.U.store.set('antiseche_v1', this.save); },
  onResize() {
    if (!window.innerWidth || !window.innerHeight) return; // fenêtre masquée : on garde l'ancien format
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  },

  /* ---------------------------------------------------------------------
     Construction d'un niveau
     --------------------------------------------------------------------- */
  buildLevel(id) {
    const U = AS.U, L = AS.LEVELS[id - 1];
    this.level = L;
    this.ui.clearWorld();
    this.ui.hideDialog(); this.ui.hideQte();
    this.disposeScene();
    // Cachette choisie au briefing (une seule parmi les 4)
    this.hide = AS.HIDES[this.save.hide] ? this.save.hide : 'trousse';
    this.stress = 0; this.nearestDist = 99; this.closeness = 0; this.anySeeing = false;
    this.qte = null; this.qteT = L.duration * U.rand(0.6, 0.78);
    this.relays = []; this.particles = [];
    this.scene = new THREE.Scene();
    this.room = AS.Classroom.build(this.scene, L);
    this.susp = new AS.SuspicionSystem(L);
    this.time = 0; this.projectiles = []; this.maskT = 0; this.heartT = 0; this.clockT = 0;
    this.items = Object.assign({}, L.items);
    this.eventT = U.rand(...L.eventsEvery);
    this.tuto = L.tutorial ? { i: 0, t: 0, shown: false, wait: 2 } : null;
    this.endInfo = null;
    // Statistiques pour les défis
    this.stats = { papers: 0, corrige: 0, dormeurHit: false, rapporteurHit: false, goodAnswer: false, help: false, phoneUsed: false };
    this.defisDone = new Set();
    this.handUsed = false;
    this.dialog = null;
    this.questionT = L.duration * U.rand(0.3, 0.55); // au moins une interrogation par contrôle
    this.camera.fov = 72; this.camera.updateProjectionMatrix();

    this.player = new AS.PlayerController(this);
    this.cheat = new AS.CheatManager(this);

    // --- Élèves : rôles spéciaux autour du joueur ---
    const R = this.room, ps = R.playerSeat;
    const find = (col, row, side) => R.seats.find((s) => s.col === col && s.row === row && s.side === side);
    const premierSeat = find(ps.col, ps.row, 1 - ps.side);
    const relaisSeat = find(ps.col, ps.row + 1, ps.side);   // juste derrière : fait passer les papiers
    const compliceSeat = find(ps.col, ps.row + 2, ps.side); // 2 rangs derrière : le complice
    const rappSeat = find(ps.col, ps.row - 1, 0) || find(ps.col, ps.row - 1, 1);
    const roles = new Map([[premierSeat, 'premier'], [compliceSeat, 'complice'], [relaisSeat, 'relais'], [rappSeat, 'rapporteur']]);
    // Les deux places juste devant toi restent vides : sinon on ne voit pas le bureau du prof
    const emptySeats = [find(ps.col, ps.row - 1, ps.side), find(ps.col, ps.row - 2, ps.side)].filter((s) => s && !roles.has(s));
    const others = R.seats.filter((s) => !s.isPlayer && !roles.has(s) && !emptySeats.includes(s)).sort(() => Math.random() - 0.5);
    if (others[0]) roles.set(others[0], 'dormeur');
    if (others[1]) roles.set(others[1], 'maladroit');
    this.students = [];
    for (const seat of R.seats) {
      if (seat.isPlayer || !seat) continue;
      const role = roles.get(seat);
      if (emptySeats.includes(seat) || (!role && Math.random() > L.layout.fill)) { if (seat.paper) seat.paper.visible = false; continue; }
      this.students.push(new AS.Student(this, seat, role || 'normal'));
    }
    const byRole = (r) => this.students.find((s) => s.role === r) || null;
    this.premier = byRole('premier'); this.complice = byRole('complice');
    this.relais = byRole('relais');
    this.dormeur = byRole('dormeur'); this.maladroit = byRole('maladroit'); this.rapporteur = byRole('rapporteur');
    if (premierSeat) this.cheat.registerNeighborPaper(premierSeat.paper);
    if (this.complice && L.spots.includes('papier')) this.cheat.registerComplice(this.complice);

    // --- Surveillants ---
    this.teachers = L.teachers.map((c, i) => new AS.TeacherAI(this, c, i));
    this.watchers = this.teachers.slice();
    this.secCam = null;
    if (L.camera) { this.secCam = new AS.SecurityCamera(this); this.watchers.push(this.secCam); }
    this.teachers.forEach((t) => this.ui.addHeadBar(t));
  },

  /** Libère la mémoire graphique de l'ancien niveau. */
  disposeScene() {
    if (!this.scene) return;
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material.map) o.material.map.dispose();
    });
  },

  startLevel(id) {
    this.buildLevel(id);
    this.state = 'briefing';
    this.player.update(0.016);
    this.ui.showBriefing(this.level);
  },
  beginPlay() {
    AS.Audio.init();
    AS.Audio.startMusic();
    this.state = 'playing';
    this.ui.showHUD();
    AS.Input.goFullscreen();
    AS.Input.requestLock();
    this.clock.getDelta();
  },
  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    AS.Audio.stopMusic();
    AS.Input.releaseLock();
    this.ui.showPause();
  },
  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    AS.Audio.init(); AS.Audio.startMusic();
    this.ui.hidePause();
    AS.Input.goFullscreen();
    AS.Input.requestLock();
    this.clock.getDelta();
  },
  toMenu() {
    AS.Audio.stopMusic();
    AS.Input.releaseLock();
    this.buildLevel(Math.min(this.save.unlocked, AS.LEVELS.length));
    this.state = 'menu';
    this.ui.showMenu();
  },

  onAction(a) {
    if (this.state === 'net') { this.net.onAction(a); return; }
    const playing = this.state === 'playing';
    // Pendant une interrogation, 1 / 2 / 3 servent à choisir la réponse
    if (playing && this.dialog && ['d1', 'd2', 'd3'].includes(a)) { this.answerDialog(+a[1] - 1); return; }
    // Contrôle des trousses : chaque appui sur E / clic compte
    if (playing && this.qte && a === 'use_press') { this.qtePress(); return; }
    switch (a) {
      case 'd4': if (playing) this.tryPassPaper(); break;
      case 'hand': if (playing) this.raiseHand(); break;
      case 'pause': if (playing) this.pause(); else if (this.state === 'paused') this.resume(); break;
      case 'lock_lost': if (playing) this.pause(); break;
      case 'use_press':
        if (playing) { if (!AS.Input.locked) AS.Input.requestLock(); this.cheat.onPress(); }
        break;
      case 'hide': if (playing) this.cheat.hideAll(); break;
      case 'd1': if (playing) this.throwItem('gomme'); break;
      case 'd2': if (playing) this.throwItem('livre'); break;
      case 'd3': if (playing) this.sneeze(); break;
    }
  },

  /* ---------------------------------------------------------------------
     Boucle
     --------------------------------------------------------------------- */
  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    // Sur mobile tenu à la verticale, le jeu attend qu'on tourne le téléphone
    const portraitTouch = AS.Input.touch && window.innerHeight > window.innerWidth;
    if (this.state === 'net') { // partie en ligne : tout est géré par game.js
      this.net.frame(dt);
      this.ui.updateWorld(dt, this.camera);
      this.renderer.render(this.net.scene, this.camera);
      return;
    }
    if (this.state === 'playing' && !portraitTouch) this.update(dt);
    else if (this.state === 'menu') this.updateMenu(dt);
    else if (this.state === 'ended') this.updateEnded(dt);
    this.ui.updateWorld(dt, this.camera);
    this.renderer.render(this.scene, this.camera);
  },

  updateMenu(dt) {
    // Caméra qui survole la classe derrière le menu
    this.menuT = (this.menuT || 0) + dt;
    const R = this.room;
    this.camera.position.set(Math.sin(this.menuT * 0.12) * R.halfW * 0.55, 2.5 + R.floorY(R.backZ), R.backZ + 0.7);
    this.camera.lookAt(0, 1.1, R.frontZ - 1);
    this.students.forEach((s) => s.update(dt));
    this.teachers.forEach((t) => t.update(dt));
    if (this.secCam) this.secCam.update(dt);
  },

  updateEnded(dt) {
    this.students.forEach((s) => s.update(dt));
    this.teachers.forEach((t) => t.update(dt));
    this.updateProjectiles(dt);
    this.updateParticles(dt);
    const P = this.player, U = AS.U;
    if (this.endInfo && this.endInfo.caught && this.endInfo.by) {
      // On tourne la tête vers le prof qui t'a attrapé…
      const h = this.endInfo.by.headWorld;
      const yaw = U.yawTo(P.headPos, h);
      P.yaw = U.approachAngle(P.yaw, yaw, dt * 3);
      const dy = h.y - P.headPos.y, dist = U.dist2D(P.headPos, h);
      P.pitch = U.lerp(P.pitch, Math.atan2(dy, dist), dt * 3);
      if (P.shake > 0) P.shake -= dt;
      this.camera.position.copy(P.headPos);
      if (P.shake > 0) this.camera.position.x += (Math.random() - 0.5) * 0.09 * P.shake;
      if (P.shake > 0) this.camera.position.y += (Math.random() - 0.5) * 0.09 * P.shake;
      this.camera.rotation.set(P.pitch, P.yaw, 0);
    }
  },

  update(dt) {
    const L = this.level, U = AS.U, R = this.room;
    this.time += dt;
    const remaining = L.duration - this.time;
    if (remaining <= 0) { this.endLevel(); return; }
    this.maskT = Math.max(0, this.maskT - dt);

    this.player.update(dt);
    this.cheat.update(dt);
    this.students.forEach((s) => s.update(dt));
    this.teachers.forEach((t) => t.update(dt));
    if (this.state !== 'playing') return; // attrapé pendant la mise à jour d'un prof
    if (this.secCam) this.secCam.update(dt);

    /* ----- VISION : qui te voit, et que fais-tu ? ----- */
    const exp = this.getExposure();
    const head = this.player.headPos;
    this.anySeeing = false;
    for (const w of this.watchers) {
      const sees = w.canSee(head);
      w.seesPlayer = sees;
      w.seeingCheat = sees && exp > 0.04;
      if (w.seeingCheat) {
        this.anySeeing = true;
        const d = U.dist2D(w.pos, head);
        const prox = U.clamp(1.6 - d / w.range, 0.5, 1.6);   // plus il est près, plus ça monte vite
        const gain = 55 * exp * prox * w.sharpness * dt;
        if (w.isCamera) {
          this.teachers.forEach((t) => this.susp.add(t, gain * 0.5));
          if (!w._flash) { w._flash = true; AS.Audio.play('shutter'); this.ui.bubble(w.mesh, '*clic clic*', 1.2, 'huh', 0.3); }
        } else this.susp.add(w, gain);
      } else if (w.isCamera) w._flash = false;
      // Faire semblant d'écrire sous ses yeux le rassure
      if (sees && !w.isCamera && this.player.writing && exp < 0.04) this.susp.add(w, -7 * dt);
    }
    this.susp.update(dt);
    this.updateProjectiles(dt);
    this.updateRelays(dt);
    this.updateParticles(dt);
    this.updateStress(dt);

    /* ----- Contrôle surprise des trousses (une fois par contrôle) ----- */
    if (this.qteT > 0) {
      this.qteT -= dt;
      if (this.qteT <= 0 && !this.startPouchCheck()) this.qteT = 4;
    }
    if (this.qte) {
      this.qte.left -= dt;
      if (this.qte.left <= 0) this.endQte(false);
    }

    /* ----- Événements aléatoires ----- */
    this.eventT -= dt;
    if (this.eventT <= 0) { this.eventT = U.rand(...L.eventsEvery); this.randomEvent(); }
    // Interrogation garantie au milieu du contrôle
    if (this.questionT > 0) {
      this.questionT -= dt;
      if (this.questionT <= 0) {
        const t = this.qte ? null : this.teachers.find((x) => !x.busy && x.state !== 'suspicious');
        if (t) this.askQuestion(t); else this.questionT = 5;
      }
    }
    // Compte à rebours de l'interrogation en cours
    if (this.dialog) {
      this.dialog.left -= dt;
      if (this.dialog.left <= 0) this.answerDialog(-1);
    }
    this.checkDefis(false);

    /* ----- Battement de cœur quand un prof est tout près ----- */
    const nt = this.nearestTeacher(head);
    const d = nt ? U.dist2D(nt.pos, head) : 99;
    this.nearestDist = d;
    this.closeness = U.clamp(1 - d / 3.6, 0, 1);
    if (d < 3.6) {
      this.heartT -= dt;
      if (this.heartT <= 0) { this.heartT = 0.38 + (d / 3.6) * 0.6; AS.Audio.play('heart', U.clamp(1.3 - d / 3.6, 0.25, 1)); }
    }
    AS.Audio.setIntensity(this.susp.max / 100);

    R.door.rotation.y = U.approach(R.door.rotation.y, R.doorOpen ? 1.3 : 0, dt * 2);
    this.clockT -= dt;
    if (this.clockT <= 0) { this.clockT = 0.5; R.updateClock(this.time / L.duration, remaining); }
    if (this.tuto) this.updateTuto(dt);
    this.ui.updateHUD(dt);
  },

  /** Exposition totale = objets de triche sortis + posture louche */
  getExposure() { return Math.min(1.2, this.cheat.getExposure() + this.player.getPostureExposure()); },

  nearestTeacher(pos) {
    let best = null, bd = Infinity;
    for (const t of this.teachers) { const d = AS.U.dist2D(t.pos, pos); if (d < bd) { bd = d; best = t; } }
    return best;
  },

  /* ---------------------------------------------------------------------
     Bruits
     --------------------------------------------------------------------- */
  playerNoise(type, mult = 1) {
    const N = {
      creak: { r: 4.2, s: 5, snd: 'creak', txt: '*criiic*' },
      zip: { r: 3.2, s: 3, snd: 'zip', txt: '*zzzip*' },
      clac: { r: 4.4, s: 4, snd: 'clac', txt: '*CLAC*' },
      crumple: { r: 4.5, s: 8, snd: 'crumple', txt: '*scrountch*' },
      vibrate: { r: 5.5, s: 12, snd: 'vibrate', txt: '*bzzz bzzz*' },
    };
    const n = N[type];
    AS.Audio.play(n.snd, 0.9);
    if (this.state !== 'playing') return;
    const pos = this.player.headPos.clone();
    this.ui.worldText(new THREE.Vector3(pos.x, pos.y - 0.35, pos.z - 0.45), n.txt);
    if (this.maskT > 0) return; // l'éternuement couvre le bruit
    this.noise(pos, n.r * mult, { fromPlayer: true, susp: n.s });
  },
  noise(pos, radius, o) {
    this.teachers.forEach((t) => t.hear(pos, radius, o));
    this.students.forEach((s) => { if (AS.U.dist2D(s.char.group.position, pos) < radius * 0.8 && Math.random() < 0.6) s.lookAt(pos); });
  },

  /* ---------------------------------------------------------------------
     Distractions du joueur : gomme, livre, éternuement
     --------------------------------------------------------------------- */
  throwItem(kind) {
    const U = AS.U, head = this.player.headPos;
    const label = { gomme: 'gomme', livre: 'livre' }[kind];
    if (this.items[kind] <= 0) { this.ui.toast('Plus de ' + label + ' à lancer !'); return; }
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    ray.far = 14;
    const hits = ray.intersectObjects(this.room.solids, false);
    const to = hits.length ? hits[0].point.clone() : ray.ray.at(8, new THREE.Vector3());
    if (to.distanceTo(head) < 1.3) { this.ui.toast('Vise plus loin pour lancer ' + (kind === 'livre' ? 'ton livre' : 'ta gomme') + ' !'); return; }
    to.y = Math.max(to.y, this.room.floorY(to.z) + 0.03);
    this.items[kind]--;
    // Si un prof te voit lancer… c'est raté
    this.teachers.filter((t) => t.canSee(head)).forEach((t) => {
      this.susp.add(t, kind === 'livre' ? 25 : 18);
      t.goSuspicious(head, 2, 'Qui a lancé ça ?!');
    });
    AS.Audio.play('whoosh', 0.6);
    this.throwObj(kind, this.player.handPos(), to, kind === 'livre' ? 0.8 : 0.6, (p) => {
      if (kind === 'gomme') {
        AS.Audio.play('pop', 0.8);
        this.ui.worldText(p, '*poc*');
        this.burst(p, 0xff8fab, 10, 1.3);
        const s = this.students.find((st) => st.char.group.position.distanceTo(new THREE.Vector3(p.x, st.char.group.position.y, p.z)) < 0.8);
        if (s) {
          if (s.role === 'dormeur' && s.awakeT <= 0) this.stats.dormeurHit = true;
          if (s.role === 'rapporteur') this.stats.rapporteurHit = true;
          s.hit();
        }
        this.noise(p, 6.5, { attention: 2.6 });
      } else {
        AS.Audio.play('thud', 1);
        this.ui.worldText(p, '*BADABOUM*');
        this.burst(p, 0xd9c5a0, 18, 2);
        this.noise(p, 14, { attention: 4.5, loud: true });
        this.students.forEach((s) => s.lookAt(p));
      }
    });
  },
  sneeze() {
    const U = AS.U, head = this.player.headPos;
    if (this.items.eternuer <= 0) { this.ui.toast('Tu n’as plus envie d’éternuer…'); return; }
    this.items.eternuer--;
    AS.Audio.play('sneeze', 1);
    this.ui.worldText(new THREE.Vector3(head.x, head.y - 0.1, head.z - 0.6), 'ATCHOUM !');
    this.teachers.forEach((t) => t.hear(head, 14, { sneeze: true }));
    this.students.filter((s) => s.char.group.position.distanceTo(head) < 3).slice(0, 2).forEach((s) => s.bubble(U.pick(['À tes souhaits !', 'Beurk…', 'Santé !']), 1.6));
    this.maskT = 5;
    this.ui.toast('Éternuement : tes bruits sont couverts pendant 5 s');
  },

  /* ---------------------------------------------------------------------
     Papiers avec le complice
     --------------------------------------------------------------------- */
  passPaper() {
    const c = this.complice;
    this.cheat.exchanges++;
    c.state = 'incoming';
    this.playerNoise('crumple');
    this.startRelay([this.player.handPos(), this._desk(this.relais), this._desk(c)], () => c.receive());
  },
  throwPaperBack(c) {
    const to = this.cheat.root.position.clone().add(new THREE.Vector3(0.1, 0.04, -0.05));
    AS.Audio.play('crumple', 0.4);
    this.startRelay([this._desk(c), this._desk(this.relais), to], () => this.cheat.receivePaper());
  },
  /** Touche 4 : passe un papier, ou explique pourquoi c'est impossible. */
  tryPassPaper() {
    const why = this.cheat.canUse('papier');
    if (why === 'none') return;
    if (why) { this.ui.toast(why); return; }
    this.passPaper();
  },
  /** Point juste au-dessus de la table d'un élève. */
  _desk(s) { return new THREE.Vector3(s.seat.x, s.seat.y + 0.8, s.seat.z + 0.1); },

  /* Le papier va de table en table (stops). Il reste un instant chez l'élève relais. */
  startRelay(stops, done) {
    const r = { stops, i: 0, wait: 0, mesh: null, done };
    this.relays.push(r);
    this._relayHop(r);
  },
  _relayHop(r) {
    this.throwObj('paper', r.stops[r.i], r.stops[r.i + 1], 0.75, (p) => {
      r.i++;
      if (r.i >= r.stops.length - 1) { this._dropRelay(r); r.done(); return; }
      r.wait = AS.U.rand(0.9, 1.5);
      r.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 0), AS.MatF(0xffffff));
      r.mesh.position.copy(p); this.scene.add(r.mesh);
      this.relais.bubble(AS.U.pick(['Psst… tiens.', 'Fais passer !', 'Chut…']), 1.2);
    }, r);
  },
  _dropRelay(r) {
    if (r.mesh) { this.scene.remove(r.mesh); r.mesh = null; }
    this.relays = this.relays.filter((x) => x !== r);
  },
  updateRelays(dt) {
    for (const r of this.relays.slice()) {
      if (r.wait <= 0) continue;
      r.wait -= dt;
      if (r.wait <= 0) { if (r.mesh) { this.scene.remove(r.mesh); r.mesh = null; } this._relayHop(r); }
    }
  },
  /** Un prof a vu le papier voler : il le confisque. */
  onPaperIntercepted(t, p) {
    const c = this.complice;
    if (p.relay) this._dropRelay(p.relay);
    this.burst(p.mesh.position, 0xffffff, 12, 1.4);
    this.susp.add(t, 25);
    t.remember();
    t.goSuspicious(p.mesh.position, 2.5, 'Donne-moi ce papier !');
    if (c) { c.state = 'cooldown'; c.timer = 3; c.bubble('C’est pas à moi !', 2, 'huh'); }
    this.ui.toast('Papier intercepté !');
  },

  /* ---------------------------------------------------------------------
     Particules (poussière, miettes de gomme, confettis de papier)
     --------------------------------------------------------------------- */
  burst(pos, color, n, speed) {
    const U = AS.U, mat = AS.MatF(color);
    for (let i = 0; i < n && this.particles.length < 120; i++) {
      const s = U.rand(0.012, 0.035), m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), mat);
      m.position.copy(pos); this.scene.add(m);
      this.particles.push({ m, v: new THREE.Vector3(U.rand(-1, 1) * speed, U.rand(0.6, 1.6) * speed, U.rand(-1, 1) * speed), life: U.rand(0.5, 0.9) });
    }
  },
  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.scene.remove(p.m); p.m.geometry.dispose(); this.particles.splice(i, 1); continue; }
      p.v.y -= 6 * dt;
      p.m.position.addScaledVector(p.v, dt);
      p.m.rotation.x += dt * 8; p.m.rotation.y += dt * 6;
      p.m.scale.setScalar(Math.min(1, p.life * 3));
    }
  },

  /* ---------------------------------------------------------------------
     Stress : monte quand un prof est proche ou te voit tricher
     --------------------------------------------------------------------- */
  updateStress(dt) {
    let up = (this.closeness || 0) * 0.3 + (this.anySeeing ? 0.25 : 0) + (this.qte ? 0.05 : 0);
    if (this.teachers.some((t) => t.state === 'alert')) up += 0.08;
    const rate = up > 0.02 ? up : -0.08;
    this.stress = AS.U.clamp(this.stress + (rate - (this.player.writing ? 0.06 : 0)) * dt, 0, 1);
  },
  /** Efficacité de la triche : 100 % jusqu'à 50 % de stress, puis jusqu'à 40 %. */
  get stressFactor() { return this.stress <= 0.5 ? 1 : AS.U.lerp(1, 0.4, (this.stress - 0.5) / 0.5); },

  /* ---------------------------------------------------------------------
     Contrôle surprise des trousses : 5 s pour appuyer vite
     --------------------------------------------------------------------- */
  startPouchCheck() {
    if (this.dialog || this.qte) return false;
    const t = this.teachers.find((x) => !x.busy && x.state !== 'suspicious');
    if (!t) return false;
    if (!t.distract({ type: 'check', dur: 6.5, lookYaw: Math.PI, rangeFactor: 0.3, bubble: 'Contrôle surprise des trousses !' })) return false;
    this.qteT = 0;
    this.qte = { teacher: t, left: 5, max: 5, count: 0, need: AS.HIDES[this.hide].qte };
    AS.Audio.play('alert');
    this.ui.showQte(this.qte);
    return true;
  },
  qtePress() {
    const q = this.qte;
    if (!q) return;
    q.count++;
    AS.Audio.play('pop', 0.5);
    this.ui.bumpQte();
    if (q.count >= q.need) this.endQte(true);
  },
  endQte(ok) {
    const q = this.qte;
    if (!q) return;
    this.qte = null;
    AS.Input.use = false;
    this.ui.hideQte();
    const t = q.teacher;
    if (t.state === 'distracted' && t.dis && t.dis.type === 'check') t.disT = Math.min(t.disT, 1);
    if (ok) {
      this.cheat.hideAll(true);
      this.susp.add(t, -10);
      t.bubble('Rien à signaler. Continuez.', 2);
      this.ui.toast('Antisèche planquée à temps !');
      AS.Audio.play('win', 0.5);
    } else {
      this.cheat.confiscate();
      this.susp.add(t, 35);
      this.stress = Math.min(1, this.stress + 0.3);
      t.remember();
      t.bubble('Tiens, tiens… Confisqué !', 2.4, 'alert');
      this.ui.toast('Antisèche confisquée !');
    }
  },

  throwObj(kind, from, to, dur, onLand, relay) {
    let mesh;
    if (kind === 'paper') mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 0), AS.MatF(0xffffff));
    else if (kind === 'gomme') mesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 0.03), AS.MatF(0xff8fab));
    else mesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.27), AS.MatF(0xc1121f));
    mesh.position.copy(from);
    this.scene.add(mesh);
    this.projectiles.push({ kind, mesh, from: from.clone(), to: to.clone(), t: 0, dur, h: 0.3 + from.distanceTo(to) * 0.18, onLand, seen: false, relay: relay || null });
  },
  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.t += dt / p.dur;
      const k = Math.min(1, p.t);
      p.mesh.position.lerpVectors(p.from, p.to, k);
      p.mesh.position.y += Math.sin(Math.PI * k) * p.h;
      p.mesh.rotation.x += dt * 9; p.mesh.rotation.z += dt * 6;
      // Un papier qui vole sous les yeux du prof : très mauvais !
      if (p.kind === 'paper' && !p.seen && this.state === 'playing') {
        for (const t of this.teachers) {
          if (t.canSee(p.mesh.position)) {
            p.seen = true;
            this.projectiles.splice(i, 1);
            this.scene.remove(p.mesh);
            this.onPaperIntercepted(t, p);
            break;
          }
        }
        if (p.seen) continue; // intercepté : il n'arrive jamais
      }
      if (k >= 1) {
        this.projectiles.splice(i, 1);
        if (p.kind === 'paper') this.scene.remove(p.mesh);
        else p.mesh.rotation.set(0, Math.random() * 3, 0);
        p.onLand(p.mesh.position.clone());
      }
    }
  },

  /* ---------------------------------------------------------------------
     Événements aléatoires qui distraient le prof
     --------------------------------------------------------------------- */
  randomEvent() {
    const U = AS.U, L = this.level, R = this.room;
    if (this.qte) return;
    const free = this.teachers.filter((t) => !t.busy && t.state !== 'suspicious');
    if (!free.length) return;
    const t = U.pick(free);
    const list = L.events.filter((e) => (e !== 'snore' || this.dormeur) && (e !== 'clumsy' || this.maladroit) && (e !== 'fire' || Math.random() < 0.3) && (e !== 'sick' || this.students.some((s) => s.role === 'normal')));
    const ev = U.pick(list.filter((e) => e !== 'question' || !this.dialog));
    const titleShort = t.title.startsWith('Madame') ? 'Madame' : 'Monsieur';
    switch (ev) {
      case 'question': this.askQuestion(t); break;
      case 'phone':
        AS.Audio.play('ring', t._vol() + 0.2);
        this.ui.toast('Le téléphone du prof sonne !');
        t.distract({ type: 'phone', dur: 6, rangeFactor: 0.2, lookDown: true, bubble: U.pick(['Allô ? Oui, je suis en contrôle, là !', 'Oh non, pas maintenant…', 'Allô ? Je te rappelle !']), endBubble: 'Bon. Où en étais-je ?' });
        break;
      case 'door':
        AS.Audio.play('knock', 0.9);
        this.ui.toast('Quelqu’un frappe à la porte !');
        t.distract({ type: 'door', node: R.nodeDoor, dur: 7, lookPoint: R.doorPoint, bubble: 'Oui ? Ah, bonjour !', onArrive: () => { R.doorOpen = 1; }, onEnd: () => { R.doorOpen = 0; }, endBubble: 'Bon, on reprend !' });
        break;
      case 'sick': {
        const s = U.pick(this.students.filter((x) => x.role === 'normal'));
        s.bubble(titleShort + '… je me sens pas bien…', 2.8);
        t.distract({ type: 'sick', node: R.nodeNear(s.seat.x, s.seat.z), dur: 5, lookPoint: s.headPos, bubble: 'Oh là là… Respire, ça va aller.' });
        break;
      }
      case 'snore':
        this.dormeur.snore();
        t.distract({ type: 'snore', node: R.nodeNear(this.dormeur.seat.x, this.dormeur.seat.z), dur: 3, lookPoint: this.dormeur.headPos, bubble: 'ON SE RÉVEILLE !', onEnd: () => this.dormeur.wake() });
        break;
      case 'clumsy':
        this.maladroit.drop();
        this.noise(this.maladroit.headPos, 9, { attention: 3 });
        break;
      case 'fire':
        AS.Audio.play('alarm', 0.7);
        this.ui.toast('ALARME INCENDIE !');
        this.students.forEach((s) => { if (Math.random() < 0.4) s.bubble(U.pick(['Au feu !', 'On sort ?!', 'Trop bien !', 'Mes affaires !']), 2); });
        this.teachers.forEach((tt) => tt.distract({ type: 'fire', dur: 8, lookPoint: R.doorPoint, node: tt === t ? R.nodeDoor : null, rangeFactor: 0.6, bubble: 'Restez assis ! Je vérifie !', endBubble: 'Fausse alerte ! On reprend.' }));
        break;
    }
  },

  /* ---------------------------------------------------------------------
     Interrogation : le prof te pose une question, tu choisis vite (1/2/3)
     --------------------------------------------------------------------- */
  askQuestion(t) {
    if (this.dialog || this.state !== 'playing') return;
    const U = AS.U, Q = AS.QUESTIONS;
    const pool = (Q[this.level.id] || []).concat(Q.all);
    const q = U.pick(pool);
    const answers = q.a.slice().sort(() => Math.random() - 0.5);
    const ok = t.distract({ type: 'question', dur: 9, lookPoint: this.player.headPos.clone(), rangeFactor: 1.25, bubble: q.q });
    if (!ok) return;
    this.questionT = 0;
    AS.Audio.play('alert', 0.7);
    this.dialog = { teacher: t, q, answers, left: 6, max: 6 };
    this.ui.showDialog(this.dialog);
  },
  answerDialog(idx) {
    const d = this.dialog;
    if (!d) return;
    this.dialog = null;
    this.ui.hideDialog();
    const t = d.teacher, U = AS.U;
    const kind = idx < 0 ? 'none' : d.answers[idx][1];
    if (idx >= 0) this.ui.worldText(new THREE.Vector3(this.player.headPos.x, this.player.headPos.y - 0.1, this.player.headPos.z - 0.6), '« ' + d.answers[idx][0] + ' »');
    if (kind === 'good') {
      this.susp.add(t, -18);
      this.stats.goodAnswer = true;
      t.bubble(U.pick(['Très bien. Continue.', 'Parfait.', 'Bon, au travail.']), 2);
      AS.Audio.play('win', 0.5);
    } else if (kind === 'funny') {
      this.susp.add(t, 8);
      t.bubble(U.pick(['Très drôle…', 'Ha. Ha. Ha.', 'On se calme !']), 2, 'huh');
      this.students.slice().sort(() => Math.random() - 0.5).slice(0, 6).forEach((s) => s.bubble(U.pick(['Hahaha !', 'Mdr', 'Hihi', 'PFFF !']), 1.8));
    } else if (kind === 'bad') {
      this.susp.add(t, 20);
      t.bubble(U.pick(['Hmm… je t’ai à l’œil.', 'Ah oui ? Intéressant…']), 2, 'huh');
    } else {
      this.susp.add(t, 25);
      t.bubble('Tu dors ou quoi ?!', 2, 'alert');
    }
    if (t.state === 'distracted' && t.dis && t.dis.type === 'question') t.disT = Math.min(t.disT, 1.2);
  },

  /* ---------------------------------------------------------------------
     Lever la main (F) : une fois par contrôle, le prof vient donner un indice
     --------------------------------------------------------------------- */
  raiseHand() {
    if (this.handUsed) { this.ui.toast('Tu as déjà demandé de l’aide pendant ce contrôle.'); return; }
    const head = this.player.headPos;
    const free = this.teachers.filter((t) => !t.busy && t.state !== 'suspicious').sort((a, b) => AS.U.dist2D(a.pos, head) - AS.U.dist2D(b.pos, head));
    if (!free.length) { this.ui.toast('Le prof est occupé, réessaie plus tard.'); return; }
    this.handUsed = true;
    this.ui.worldText(new THREE.Vector3(head.x + 0.2, head.y + 0.1, head.z - 0.5), '*lève la main*');
    free[0].goHelp();
    this.ui.toast('Tu lèves la main. Range tout avant qu’il arrive !');
  },
  onHelpGiven() {
    const gain = Math.min(0.08, 1 - this.cheat.progress);
    this.cheat.progress += gain;
    this.stats.help = true;
    this.ui.toast('Indice obtenu : +8 % de réponses, en toute légalité !');
  },

  /* ---------------------------------------------------------------------
     Défis du niveau (+0,5 point chacun)
     --------------------------------------------------------------------- */
  checkDefis(atEnd) {
    for (const id of this.level.defis || []) {
      if (this.defisDone.has(id)) continue;
      const d = AS.DEFIS[id];
      if (!d || (d.atEnd && !atEnd)) continue;
      if (d.check(this)) {
        this.defisDone.add(id);
        if (!atEnd) { this.ui.toast('Défi réussi : ' + d.text + ' (+0,5)'); AS.Audio.play('win', 0.5); }
      }
    }
  },

  /* ---------------------------------------------------------------------
     Réactions spéciales
     --------------------------------------------------------------------- */
  onDenounce(student) {
    const t = this.nearestTeacher(student.char.group.position);
    if (!t) return;
    this.susp.add(t, 35);
    t.goAlert();
    this.ui.toast('Le rapporteur t’a dénoncé !');
  },
  onHideSpam() {
    const head = this.player.headPos;
    this.susp.addAll(12);
    const t = this.nearestTeacher(head);
    if (t) { t.goSuspicious(head, 2.2, 'Qu’est-ce que tu caches, toi ?'); }
  },

  /* ---------------------------------------------------------------------
     Fin de partie
     --------------------------------------------------------------------- */
  caught(t) {
    if (this.state !== 'playing') return;
    this.state = 'ended';
    this.endInfo = { caught: true, by: t };
    t.caught();
    t.bubble('PRIS ! Tu viens me voir à la fin du cours !', 4, 'alert');
    AS.Audio.stopMusic();
    AS.Audio.play('caught');
    this.player.shake = 1;
    AS.Input.releaseLock();
    this.ui.hideHUD();
    const r = this.result(true);
    setTimeout(() => this.ui.showEnd(r), 2700);
  },
  endLevel() {
    if (this.state !== 'playing') return;
    this.state = 'ended';
    this.endInfo = { caught: false };
    AS.Audio.stopMusic();
    AS.Audio.play('bell');
    AS.Input.releaseLock();
    this.ui.toast('DRIIIING ! Posez vos stylos, le contrôle est terminé.');
    this.ui.hideHUD();
    const r = this.result(false);
    setTimeout(() => { AS.Audio.play('win'); this.ui.showEnd(r); }, 1600);
  },
  /** Note sur 20, étoiles, bonus Fantôme + sauvegarde de la progression */
  result(caught) {
    const U = AS.U, L = this.level;
    if (this.dialog) { this.dialog = null; this.ui.hideDialog(); }
    if (this.qte) { this.qte = null; this.ui.hideQte(); }
    if (!caught) this.checkDefis(true);
    const p = this.cheat.written; // seules les réponses RECOPIÉES comptent
    const fantome = !caught && this.susp.maxEver <= 30;
    const defis = (L.defis || []).map((id) => ({ id, text: AS.DEFIS[id].text, done: !caught && this.defisDone.has(id) }));
    const bonus = defis.filter((d) => d.done).length * 0.5;
    const note = caught ? 0 : U.roundHalf(Math.min(20, 3 + 17 * p + (fantome ? 2 : 0) + bonus));
    const stars = caught ? 0 : note >= 17 ? 3 : note >= 14 ? 2 : note >= 10 ? 1 : 0;
    const prev = this.save.best[L.id] || { note: 0, stars: 0, fantome: false };
    this.save.best[L.id] = { note: Math.max(prev.note, note), stars: Math.max(prev.stars, stars), fantome: prev.fantome || fantome };
    if (stars >= 1 && L.id >= this.save.unlocked && L.id < AS.LEVELS.length) this.save.unlocked = L.id + 1;
    this.persist();
    return { caught, note, stars, fantome, progress: p, found: this.cheat.progress, defis, bonus, maxSusp: this.susp.maxEver, level: L, by: caught ? this.endInfo.by : null };
  },
  saveScore(name, r) {
    const id = r.level.id;
    const list = this.save.board[id] || [];
    list.push({ name, note: r.note, fantome: r.fantome, date: new Date().toLocaleDateString('fr-FR') });
    list.sort((a, b) => b.note - a.note);
    this.save.board[id] = list.slice(0, 5);
    this.save.name = name;
    this.persist();
  },

  updateTuto(dt) {
    const T = this.tuto;
    if (T.i >= AS.TUTO.length) return;
    if (T.wait > 0) { T.wait -= dt; return; }
    const step = AS.TUTO[T.i];
    if (!T.shown) { const tx = AS.Input.touch && step.touch ? step.touch : step.text; this.ui.showHint(typeof tx === 'function' ? tx(this) : tx); T.shown = true; T.t = 0; }
    T.t += dt;
    if (T.t > 3 && step.until(this, T.t)) {
      T.i++; T.shown = false; T.wait = 1.2;
      this.ui.hideHint();
    }
  },
};
