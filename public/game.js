/* =========================================================================
   game.js — partie MULTIJOUEUR côté navigateur
   -------------------------------------------------------------------------
   Ce fichier n'invente rien : il envoie les touches au serveur et dessine
   l'état reçu 20 fois par seconde, avec interpolation (100 ms de retard)
   pour que les mouvements restent fluides.
   Sections : 1) connexion et menus  2) salle d'attente  3) cachettes affichées
              4) partie en cours     5) écran de fin
   ========================================================================= */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const U = AS.U;
  const COULEURS = ['#ff7f11', '#3a86ff', '#e63946', '#2a9d8f', '#8338ec', '#ffbe0b', '#ef476f', '#495057'];
  const CHAT = ['Attention !', 'Il arrive !', 'Je fais diversion', 'Merci !'];
  const RETARD = 100; // ms d'interpolation
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const Net = { socket: null, salon: null, moi: null, pseudo: '', code: '', jeu: null, retour: null };
  AS.Net = Net;

  /* =======================================================================
     1) CONNEXION ET MENUS
     ======================================================================= */
  function initMenus() {
    if (typeof io === 'undefined') return; // ouvert sans serveur : solo uniquement
    $('multi-row').hidden = false;
    let pseudo = '';
    try { pseudo = sessionStorage.getItem('antiseche_pseudo') || AS.Game.save.name || ''; } catch (e) { /* rien */ }
    $('net-pseudo').value = pseudo.slice(0, 12);
    const clic = (id, fn) => $(id).addEventListener('click', () => { AS.Audio.init(); AS.Audio.play('click'); fn(); });
    clic('btn-solo', () => { const b = document.querySelector('.level-card:not(.locked)'); if (b) { b.scrollIntoView({ block: 'center' }); b.focus(); } });
    clic('btn-creer', () => ouvrirFormulaire(true));
    clic('btn-rejoindre', () => ouvrirFormulaire(false));
    clic('btn-net-retour', () => AS.Game.ui.showScreen('menu'));
    $('net-form').addEventListener('submit', (e) => { e.preventDefault(); validerFormulaire(); });
    $('net-code').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
    clic('btn-copier', copierCode);
    clic('btn-pret', () => { const m = moiSalon(); if (m) Net.socket.emit('pret', !m.pret); });
    clic('btn-lancer', () => Net.socket.emit('lancer', (r) => { if (!r.ok) erreur('lobby-erreur', r.erreur); }));
    clic('btn-quitter-salon', quitterTout);
    clic('btn-net-reprendre', () => Net.jeu && Net.jeu.fermerPause());
    clic('btn-net-son', () => { AS.Game.ui._toggleSound(); $('btn-net-son').textContent = AS.Game.save.muted ? 'Son : coupé' : 'Son : activé'; });
    clic('btn-net-quitter', quitterTout);
    clic('btn-fin-salon', () => { afficherSalon(); });
    clic('btn-fin-quitter', quitterTout);
    $('lobby-niveau').addEventListener('change', (e) => Net.socket.emit('config', { niveau: Number(e.target.value) }));
    document.querySelectorAll('[data-chat]').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); envoyerChat(Number(b.dataset.chat)); }));
    $('lobby-niveau').innerHTML = AS.LEVELS.map((L) => `<option value="${L.id}">${L.id}. ${esc(L.title)}</option>`).join('');
  }
  let modeCreer = true;
  function ouvrirFormulaire(creer) {
    modeCreer = creer;
    $('net-titre').textContent = creer ? 'Créer une partie' : 'Rejoindre une partie';
    $('net-code-bloc').hidden = creer;
    $('btn-net-valider').textContent = creer ? 'Créer' : 'Rejoindre';
    erreur('net-erreur', '');
    AS.Game.ui.showScreen('net-join');
    (creer || $('net-pseudo').value.length < 2 ? $('net-pseudo') : $('net-code')).focus();
  }
  function erreur(id, txt) { $(id).textContent = txt || ''; $(id).hidden = !txt; }

  function connecter() {
    if (Net.socket) return;
    const s = Net.socket = io({ reconnection: true, reconnectionDelay: 500, reconnectionDelayMax: 2000 });
    s.on('connect_error', () => erreur('net-erreur', 'Serveur injoignable.'));
    s.on('salon', (d) => { Net.salon = d; Net.moi = d.moi; if (!Net.jeu && !$('net-lobby').hidden) afficherSalon(); });
    s.on('debut', demarrer);
    s.on('etat', (d) => { if (Net.jeu) Net.jeu.recevoirEtat(d); });
    s.on('ev', (l) => { if (Net.jeu) l.forEach((e) => Net.jeu.recevoirEvenement(e)); });
    s.on('fin', (r) => { if (Net.jeu) Net.jeu.terminer(r); });
    s.on('erreur', (t) => { arreterJeu(); afficherSalon(); erreur('lobby-erreur', t); });
    s.on('disconnect', () => {
      if (Net.jeu) { Net.jeu.coupure(true); Net.retour = Date.now(); }
      else if (Net.code) { Net.code = ''; Net.salon = null; AS.Game.toMenu(); AS.Game.ui.showScreen('net-join'); erreur('net-erreur', 'Connexion perdue.'); }
    });
    s.on('connect', () => { if (Net.jeu && Net.retour) tenterRetour(); });
  }
  /** Après une coupure en pleine partie : on redemande sa place pendant 30 s. */
  function tenterRetour() {
    if (!Net.jeu || !Net.retour) return;
    Net.socket.emit('rejoindre', { code: Net.code, pseudo: Net.pseudo }, (r) => {
      if (r.ok) { Net.retour = null; return; } // le serveur renvoie « debut »
      if (Date.now() - Net.retour < 30000 && r.erreur !== 'Code introuvable') { setTimeout(tenterRetour, 2500); return; }
      Net.retour = null; quitterTout();
      AS.Game.ui.showScreen('net-join'); erreur('net-erreur', r.erreur);
    });
  }
  function validerFormulaire() {
    const pseudo = $('net-pseudo').value.trim(), code = $('net-code').value;
    if (!modeCreer && !/^\d{4}$/.test(code)) return erreur('net-erreur', 'Le code doit faire 4 chiffres.');
    connecter();
    erreur('net-erreur', '');
    const fin = (r) => {
      if (!r.ok) return erreur('net-erreur', r.erreur);
      Net.code = r.code; Net.pseudo = pseudo;
      try { sessionStorage.setItem('antiseche_pseudo', pseudo); } catch (e) { /* rien */ }
      if (!r.reprise) afficherSalon();
    };
    if (modeCreer) Net.socket.emit('creer', { pseudo }, fin);
    else Net.socket.emit('rejoindre', { code, pseudo }, fin);
  }
  function copierCode() {
    const b = $('btn-copier'), ok = () => { b.textContent = 'Copié !'; setTimeout(() => { b.textContent = 'Copier'; }, 1500); };
    const secours = () => { const r = document.createRange(); r.selectNodeContents($('lobby-code')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); b.textContent = 'Ctrl+C'; };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(Net.code).then(ok, secours); else secours();
  }
  function arreterJeu() {
    if (Net.jeu) { Net.jeu.detruire(); Net.jeu = null; }
    AS.Input.releaseLock(); AS.Input.keys = {}; AS.Input.use = false;
  }
  function quitterTout() {
    if (Net.socket) Net.socket.emit('quitter');
    Net.salon = null; Net.code = ''; Net.retour = null;
    arreterJeu();
    AS.Game.toMenu();
  }
  function envoyerChat(i) { if (Net.socket && Net.jeu) Net.socket.emit('chat', i); }

  /* =======================================================================
     2) SALLE D'ATTENTE
     ======================================================================= */
  const moiSalon = () => Net.salon && Net.salon.joueurs.find((j) => j.id === Net.salon.moi);
  function afficherSalon() {
    arreterJeu();
    if (AS.Game.state === 'net') AS.Game.toMenu();
    AS.Game.ui.showScreen('net-lobby');
    const S = Net.salon;
    $('lobby-code').textContent = Net.code;
    if (!S) return;
    erreur('lobby-erreur', '');
    const hote = S.hote === S.moi, moi = moiSalon();
    $('lobby-joueurs').innerHTML = S.joueurs.map((j) => `
      <li><span class="pull" style="background:${esc(j.couleur)}"></span><b>${esc(j.pseudo)}</b>${j.id === S.moi ? ' (toi)' : ''}${j.id === S.hote ? ' <em>hôte</em>' : ''}
      <i class="${j.pret || j.id === S.hote ? 'ok' : ''}">${j.id === S.hote ? '' : j.pret ? 'Prêt' : 'Pas prêt'}</i></li>`).join('') +
      Array.from({ length: S.max - S.joueurs.length }, () => '<li class="vide">Place libre</li>').join('');
    const box = $('lobby-couleurs'); box.innerHTML = '';
    COULEURS.forEach((c) => {
      const b = document.createElement('button'), pris = S.joueurs.some((j) => j.couleur === c && j.id !== S.moi);
      b.type = 'button'; b.className = 'coul' + (moi && moi.couleur === c ? ' on' : ''); b.style.background = c; b.disabled = pris;
      b.setAttribute('aria-label', 'Couleur de pull ' + c + (pris ? ' (prise)' : ''));
      b.addEventListener('click', () => Net.socket.emit('profil', { couleur: c }));
      box.appendChild(b);
    });
    const hb = $('lobby-cachettes'); hb.innerHTML = '';
    Object.keys(AS.HIDES).forEach((id) => {
      const h = AS.HIDES[id], b = document.createElement('button');
      b.type = 'button'; b.className = 'hide-card' + (moi && moi.cachette === id ? ' on' : '');
      b.innerHTML = `<b>${h.label}</b><span class="plus">+ ${h.bonus}</span>`;
      b.addEventListener('click', () => Net.socket.emit('profil', { cachette: id }));
      hb.appendChild(b);
    });
    $('lobby-niveau').value = S.niveau; $('lobby-niveau').disabled = !hote;
    $('lobby-mode').disabled = !hote;
    $('btn-lancer').hidden = !hote; $('btn-pret').hidden = hote;
    $('btn-pret').textContent = moi && moi.pret ? 'Je ne suis plus prêt' : 'Prêt !';
    $('lobby-info').textContent = hote
      ? (S.joueurs.length < 2 ? 'Donne le code à tes amis : il faut être au moins 2.' : 'Lance quand tout le monde est prêt.')
      : 'L’hôte lancera la partie.';
  }

  /* =======================================================================
     3) CACHETTES : mêmes objets 3D qu'en solo, pilotés par le serveur
     ======================================================================= */
  class NetCheat extends AS.CheatManager {
    constructor(jeu) {
      super(jeu);
      this._build_papierRecu();
      this.exchanges = 0; this.copying = false;
    }
    canUse(id) {
      const st = this.spots[id], P = this.game.player, me = this.game.prive;
      if (!st || !st.enabled) return 'none';
      const d = st.def;
      if (st.confiscated) return 'Confisquée par le prof…';
      if (id !== 'papierRecu' && st.remaining <= 0.0005) return 'Épuisé : tu as déjà tout lu';
      if (this.progress >= 0.999 && id !== 'papierRecu') return 'Tu as déjà toutes les réponses !';
      if (d.needUnder && P.under < 0.6) return 'Maintiens [S] pour regarder sous la table';
      if (!d.needUnder && P.under > 0.4) return 'Relève-toi d’abord';
      if (d.needLean && P.lean * this.game.dirVoisin < 0.45) return this.game.dirVoisin < 0 ? 'Penche-toi à gauche [Q] pour voir sa copie' : 'Penche-toi à droite [D] pour voir sa copie';
      if (id === 'voisin' && me && me.cv) return 'Il cache sa feuille !';
      if (d.needZoom && P.zoom < 0.7) return 'Trop loin ! Maintiens [Z] pour plisser les yeux';
      if (d.needZoom && this.game.teachers.some((t) => t.sitAmt > 0.5)) return 'Le prof a les coudes posés dessus…';
      return '';
    }
    onPress() {}
    hideAll() { for (const id in this.spots) { const st = this.spots[id]; st.out = false; st.anim = 0; if (st.animFn) st.animFn(0, st); } }
    /** Recopie l'état envoyé par le serveur. */
    appliquer(me) {
      const nb = this.game.nb;
      this.progress = me.tr / nb; this.written = me.ec / nb; this.copying = !!me.cp; this.active = me.a;
      this.exchanges = 3 - me.pap;
      for (const id in me.spots) {
        const st = this.spots[id], v = me.spots[id];
        if (!st) continue;
        st.out = !!v[1]; st.confiscated = !!v[2];
        if (id === 'papierRecu') {
          const actif = me.pq > 0;
          if (actif !== st.enabled) { st.enabled = actif; st.anim = 0; st.animFn(0, st); st.meshes[0].visible = actif; }
          st.remaining = st.def.cap * Math.min(1, me.pq / 5);
        } else st.remaining = v[0];
      }
    }
    update(dt) {
      for (const id in this.spots) {
        const st = this.spots[id];
        st.anim = U.approach(st.anim, st.out ? 1 : 0, dt * 5);
        if (st.enabled && st.animFn) st.animFn(st.anim, st);
      }
      this.penT += dt;
      const w = this.game.player.writing;
      this.pen.position.set(0.05 + (w ? Math.sin(this.penT * 9) * 0.03 : 0), w ? 0.02 + Math.abs(Math.sin(this.penT * 22)) * 0.012 : 0.03, 0.06 + (w ? Math.sin(this.penT * 2) * 0.03 : 0));
    }
  }

  /* =======================================================================
     4) PARTIE EN COURS
     ======================================================================= */
  function demarrer(d) {
    arreterJeu();
    AS.Audio.init(); AS.Audio.startMusic();
    Net.jeu = new Jeu(d);
  }

  class Jeu {
    constructor(d) {
      const G = AS.Game;
      this.d = d; this.nb = d.nbReponses; this.state = 'playing';
      const moi = this.moi = d.joueurs.find((j) => j.id === d.moi);
      this.level = JSON.parse(JSON.stringify(AS.LEVELS[d.niveau - 1]));
      Object.assign(this.level, { spots: d.spots, defis: [], creakChance: 0 });
      this.level.layout.player = { col: moi.c, row: moi.r, side: moi.s };
      this.hide = moi.cachette; this.dirVoisin = moi.dirVoisin;
      // Champs lus par le HUD et la caméra du solo
      this.camera = G.camera; this.ui = G.ui; this.save = G.save;
      this.time = 0; this.stress = 0; this.stressFactor = 1; this.items = Object.assign({}, this.level.items); this.handUsed = false;
      this.maskT = 0; this.closeness = 0; this.nearestDist = 99; this.anySeeing = false; this.qte = null; this.dialog = null; this.defisDone = new Set();
      this.projectiles = []; this.particles = []; this.vols = {}; this.snaps = []; this.prive = null; this.envoiT = 0; this.horlogeT = 0; this.heartT = 0;
      this.papierMode = false; this.enPause = false; this.decalage = null;
      const self = this;
      this.susp = { max: 0, maxEver: 0, top: null, v: [], get(t) { return this.v[t.idx] || 0; } };

      G.ui.clearWorld();
      if (G.scene) { G.disposeScene(); G.scene = null; }
      this.scene = new THREE.Scene();
      this.room = AS.Classroom.build(this.scene, this.level);
      G.state = 'net'; G.net = this; G.ui.g = this;
      this.player = new AS.PlayerController(this);
      this.cheat = new NetCheat(this);
      const siege = (c, r, s) => this.room.seats.find((x) => x.col === c && x.row === r && x.side === s);
      this.siege = siege;

      /* --- Élèves normaux --- */
      const occupes = new Set(d.eleves.map((e) => e.c + '/' + e.r + '/' + e.s));
      this.room.seats.forEach((s) => { if (s.paper && !occupes.has(s.col + '/' + s.row + '/' + s.side)) s.paper.visible = false; });
      this.students = d.eleves.map((e) => {
        const s = siege(e.c, e.r, e.s), monVoisin = e.c === moi.c && e.r === moi.r && e.s === 1 - moi.s;
        const st = new AS.Student(this, s, monVoisin ? 'premier' : e.role === 'dormeur' ? 'dormeur' : 'normal');
        // Même apparence chez tout le monde
        this.scene.remove(st.char.group);
        st.char = AS.makeCharacter(e.look);
        st.char.group.position.set(s.x, s.y, s.z + 0.5);
        this.scene.add(st.char.group);
        if (monVoisin) {
          this.cheat.registerNeighborPaper(s.paper);
          if (st.wall) st.wall.position.x = s.x + 0.2 * -this.dirVoisin;
          st._premier = function (dt) { // c'est le serveur qui décide s'il cache sa copie
            const cv = self.prive && self.prive.cv;
            this.headYawT = cv ? 0.9 * self.dirVoisin : 0;
            this.wall.scale.y = U.approach(this.wall.scale.y, cv ? 1 : 0.01, dt * 5);
            this.wall.visible = this.wall.scale.y > 0.02;
          };
        }
        return st;
      });

      /* --- Coéquipiers --- */
      this.amis = d.joueurs.filter((j) => j.id !== d.moi).map((j) => this._creerAmi(j));

      /* --- Professeurs : on réutilise le dessin et les animations du solo --- */
      this.teachers = this.level.teachers.map((cfg, i) => {
        const t = Object.create(AS.TeacherAI.prototype);
        Object.assign(t, {
          game: this, cfg, idx: i, name: cfg.name, char: AS.makeCharacter(Object.assign({ standing: true }, cfg.look)), pos: new THREE.Vector3(),
          bodyYaw: Math.PI, gazeYaw: Math.PI, moveYaw: 0, range: cfg.range, fov: (cfg.fov * Math.PI) / 180, rangeFactor: 1, headPitch: 0, squint: 0, sitAmt: 0,
          path: [], speedMul: 1, moving: false, walkPhase: 0, stepT: 0, turnBoost: 1, seeingCheat: false, stateT: 0, state: 'desk', sub: '', memory: 0, dis: null,
        });
        this.scene.add(t.char.group);
        t._buildCones();
        G.ui.addHeadBar(t);
        return t;
      });
      this.secCam = this.level.camera ? new AS.SecurityCamera(this) : null;

      G.ui.showHUD();
      $('defis').hidden = true;
      $('net-hud').hidden = false;
      $('net-pause').hidden = true;
      document.body.classList.add('en-ligne');
      this._panneauEquipe();
      AS.Input.keys = {}; AS.Input.use = false;
      AS.Input.goFullscreen(); AS.Input.requestLock();
      G.ui.toast('À vos copies ! Entraidez-vous : touche 4 pour envoyer un papier.');
    }

    _creerAmi(j) {
      const s = this.siege(j.c, j.r, j.s);
      const look = { skin: 0xf1c27d, shirt: parseInt(j.couleur.slice(1), 16), hair: [0x3b2a1a, 0xc9a26b, 0x1a1a1a, 0xa0522d][j.num % 4], hairStyle: ['spiky', 'pony', 'cap', 'curly'][j.num % 4] };
      const char = AS.makeCharacter(look);
      char.group.position.set(s.x, s.y, s.z + 0.5);
      this.scene.add(char.group);
      const meshes = []; char.group.traverse((o) => { if (o.isMesh) meshes.push(o); });
      const el = document.createElement('div');
      el.className = 'nomtag';
      el.innerHTML = `<b style="background:${esc(j.couleur)}">${esc(j.pseudo)}</b><i><u></u></i>`;
      AS.Game.ui.layer.appendChild(el);
      return { j, char, meshes, siege: s, el, fill: el.querySelector('u'), v: null, t: Math.random() * 9 };
    }
    _panneauEquipe() {
      const box = $('equipe');
      box.innerHTML = '<b>Ton équipe</b>';
      this.lignes = {};
      this.d.joueurs.forEach((j) => {
        const el = document.createElement('button');
        el.type = 'button'; el.className = 'eq';
        el.innerHTML = `<span class="pull" style="background:${esc(j.couleur)}"></span><span class="nom">${esc(j.pseudo)}${j.id === this.d.moi ? ' (toi)' : ''}</span><span class="et"></span><i><u class="tr"></u><u class="ec"></u></i>`;
        if (j.id !== this.d.moi) el.addEventListener('pointerdown', (e) => { e.preventDefault(); this.envoyerPapier(j.id); });
        else el.disabled = true;
        box.appendChild(el);
        this.lignes[j.id] = { el, tr: el.querySelector('.tr'), ec: el.querySelector('.ec'), et: el.querySelector('.et') };
      });
    }

    /* ---------- Réception ---------- */
    recevoirEtat(d) {
      const now = performance.now();
      this.snaps.push({ now, c: d.c });
      if (this.snaps.length > 30) this.snaps.shift();
      const me = this.prive = d.m;
      this.dernier = d.c;
      this.stress = me.st; this.stressFactor = me.st <= 0.5 ? 1 : U.lerp(1, 0.4, (me.st - 0.5) / 0.5);
      this.susp.v = me.susp; this.susp.max = Math.max(...me.susp); this.susp.maxEver = me.sm;
      this.susp.top = this.teachers[me.susp.indexOf(this.susp.max)] || this.teachers[0];
      this.items = me.it; this.handUsed = !!me.main; this.maskT = me.mq; this.anySeeing = !!me.vu;
      me.mem.forEach((m, i) => { this.teachers[i].memory = m; });
      this.cheat.appliquer(me);
      if (this.hors) this.coupure(false);
    }
    recevoirEvenement(e) {
      const ui = this.ui;
      switch (e.t) {
        case 'bulle': {
          const a = e.prof !== undefined ? this.teachers[e.prof] && this.teachers[e.prof].char.head : this.students[e.eleve] && this.students[e.eleve].char.head;
          if (a) ui.bubble(a, e.text, e.dur, e.cls || '', e.prof !== undefined ? 0.55 : 0.45);
          break;
        }
        case 'son': {
          let v = 1;
          if (e.x !== undefined) v = U.clamp(1.4 - Math.hypot(e.x - this.player.headPos.x, e.z - this.player.headPos.z) / 8, 0.1, 1);
          AS.Audio.play(e.nom, v);
          break;
        }
        case 'toast': ui.toast(e.text); break;
        case 'texte': {
          const p = new THREE.Vector3(e.x, e.y, e.z);
          ui.worldText(p, e.text);
          if (e.text === '*poc*') AS.Game.burst.call(this, p, 0xff8fab, 10, 1.3);
          if (e.text === '*BADABOUM*') AS.Game.burst.call(this, p, 0xd9c5a0, 18, 2);
          break;
        }
        case 'vol': {
          const f = new THREE.Vector3(...e.from), t = new THREE.Vector3(...e.to);
          AS.Audio.play('whoosh', 0.5);
          AS.Game.throwObj.call(this, e.kind, f, t, e.dur, () => { delete this.vols[e.id]; });
          this.vols[e.id] = this.projectiles[this.projectiles.length - 1];
          break;
        }
        case 'intercepte': {
          const p = this.vols[e.id], i = this.projectiles.indexOf(p);
          if (i >= 0) { this.projectiles.splice(i, 1); this.scene.remove(p.mesh); AS.Game.burst.call(this, p.mesh.position, 0xffffff, 12, 1.4); }
          delete this.vols[e.id];
          break;
        }
        case 'chat': this._bulleJoueur(e.de, e.text); break;
        case 'pris':
          if (e.id === this.d.moi) { this.player.shake = 1.2; this.pris = true; ui.toast('Tu t’es fait prendre ! Tu peux encore encourager ton équipe.'); }
          break;
        default: break;
      }
    }
    _bulleJoueur(id, text) {
      const j = this.d.joueurs.find((x) => x.id === id);
      if (!j) return;
      const a = this.amis.find((x) => x.j.id === id);
      if (a) this.ui.bubble(a.char.head, text, 2.5, 'chat', 0.6);
      const l = document.createElement('div');
      l.className = 'chat-ligne';
      l.innerHTML = `<b style="color:${esc(j.couleur)}">${esc(j.pseudo)}</b> ${esc(text)}`;
      $('chat-fil').appendChild(l);
      while ($('chat-fil').children.length > 4) $('chat-fil').firstChild.remove();
      setTimeout(() => l.remove(), 6000);
    }

    /* ---------- Actions du joueur ---------- */
    playerNoise() { /* les bruits sont décidés par le serveur */ }
    action(o) { if (Net.socket) Net.socket.emit('action', o); }
    onAction(a) {
      if (this.enPause) { if (a === 'pause') this.fermerPause(); return; }
      if (/^c[1-4]$/.test(a)) { envoyerChat(+a[1] - 1); return; }
      if (a === 'pause' || a === 'lock_lost') { this.ouvrirPause(); return; }
      if (this.pris) return;
      if (this.papierMode) {
        const autres = this.d.joueurs.filter((j) => j.id !== this.d.moi);
        if (['d1', 'd2', 'd3'].includes(a)) { const j = autres[+a[1] - 1]; if (j) this.envoyerPapier(j.id); return; }
        if (a === 'use_press') { const j = this._amiVise(); if (j) this.envoyerPapier(j); else this.ui.toast('Vise un coéquipier, ou appuie sur 1, 2 ou 3.'); return; }
        if (a === 'd4') { this._modePapier(false); return; }
      }
      switch (a) {
        case 'use_press': if (!AS.Input.locked) AS.Input.requestLock(); break;
        case 'hide': this.cheat.hideAll(); AS.Audio.play('page', 0.5); this.action({ type: 'cacher' }); break;
        case 'd1': this._lancer('gomme'); break;
        case 'd2': this._lancer('livre'); break;
        case 'd3': this.action({ type: 'eternuer' }); break;
        case 'd4': this._modePapier(true); break;
        case 'hand': this.action({ type: 'main' }); break;
        default: break;
      }
    }
    _modePapier(on) {
      this.papierMode = on;
      $('equipe').classList.toggle('choix', on);
      $('papier-aide').hidden = !on;
    }
    envoyerPapier(id) { if (this.pris) return; this.action({ type: 'papier', vers: id }); this._modePapier(false); }
    /** Coéquipier au centre de l'écran (ou presque). */
    _amiVise() {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(0, 0), this.camera);
      let best = null, bd = 0.2;
      for (const a of this.amis) {
        const v = a.char.head.getWorldPosition(new THREE.Vector3()).sub(this.camera.position).normalize();
        const ang = v.angleTo(ray.ray.direction);
        if (ang < bd) { bd = ang; best = a.j.id; }
      }
      return best;
    }
    _lancer(type) {
      if (this.items[type] <= 0) { this.ui.toast('Plus de ' + type + ' à lancer !'); return; }
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(0, 0), this.camera); ray.far = 14;
      const h = ray.intersectObjects(this.room.solids, false);
      const to = h.length ? h[0].point : ray.ray.at(8, new THREE.Vector3());
      if (to.distanceTo(this.player.headPos) < 1.3) { this.ui.toast('Vise plus loin !'); return; }
      this.action({ type, cible: { x: to.x, y: to.y, z: to.z } });
    }
    ouvrirPause() { // en ligne, le contrôle continue pendant ce menu
      if (this.finie) return;
      this.enPause = true; AS.Input.keys = {}; AS.Input.use = false; AS.Input.releaseLock();
      $('btn-net-son').textContent = AS.Game.save.muted ? 'Son : coupé' : 'Son : activé';
      $('net-pause').hidden = false;
    }
    fermerPause() { this.enPause = false; $('net-pause').hidden = true; AS.Input.requestLock(); }
    coupure(on) { this.hors = on; $('net-coupure').hidden = !on; }

    /* ---------- Envoi des touches (20 fois par seconde) ---------- */
    _envoyer(dt) {
      this.envoiT -= dt;
      if (this.envoiT > 0 || !Net.socket || !Net.socket.connected) return;
      this.envoiT = 0.05;
      const K = this.pris || this.enPause ? {} : AS.Input.keys, P = this.player;
      Net.socket.emit('input', {
        l: (K.lean_l ? -1 : 0) + (K.lean_r ? 1 : 0), u: !!K.under, w: !!K.write, z: !!K.zoom, d: !!K.discreet,
        use: !this.pris && !this.enPause && !this.papierMode && AS.Input.use, t: P.target, yaw: P.yaw, pitch: P.pitch,
      });
    }

    /* ---------- Interpolation ---------- */
    _interpoler() {
      const t = performance.now() - RETARD, S = this.snaps;
      if (!S.length) return null;
      let a = S[0], b = S[S.length - 1];
      for (let i = S.length - 1; i > 0; i--) if (S[i - 1].now <= t) { a = S[i - 1]; b = S[i]; break; }
      const k = b === a ? 1 : U.clamp((t - a.now) / (b.now - a.now), 0, 1);
      return { a: a.c, b: b.c, k };
    }
    _profs(I, dt) {
      const ang = (x, y, k) => x + U.angleDiff(x, y) * k;
      this.teachers.forEach((t, i) => {
        const A = I.a.profs[i], B = I.b.profs[i], k = I.k;
        t.pos.set(U.lerp(A.x, B.x, k), 0, U.lerp(A.z, B.z, k));
        if (B.st !== t.state) t.stateT = 0;
        t.stateT += dt;
        t.state = B.st; t.sub = B.sub; t.squint = B.sq; t.moving = !!B.mv; t.seeingCheat = !!B.vt; t.headPitch = B.hp; t.rangeFactor = U.lerp(A.rf, B.rf, k);
        t.bodyYaw = ang(A.by, B.by, k); t.gazeYaw = ang(A.gy, B.gy, k);
        t.path = B.ar ? [] : [0]; t.dis = B.dt ? { type: B.dt } : null;
        t.speedMul = B.st === 'alert' ? 1.35 : 1;
        t._animate(dt);
        t._updateCones();
      });
    }
    _amis(I, dt) {
      const cam = this.camera, v = new THREE.Vector3();
      for (const a of this.amis) {
        const A = I.a.j.find((x) => x.id === a.j.id), B = I.b.j.find((x) => x.id === a.j.id);
        if (!B) continue;
        const P = A || B, k = I.k, c = a.char;
        a.t += dt; a.v = B;
        const lean = U.lerp(P.l, B.l, k), under = U.lerp(P.u, B.u, k);
        c.group.position.set(a.siege.x + lean * 0.2, a.siege.y - under * 0.3, a.siege.z + 0.5);
        c.group.rotation.z = -lean * 0.25;
        c.body.rotation.x = -under * 0.6;
        c.head.rotation.y = U.clamp(P.y + U.angleDiff(P.y, B.y) * k, -1.5, 1.5);
        c.head.rotation.x = U.clamp(U.lerp(P.p, B.p, k), -0.8, 0.5);
        c.armR.rotation.x = U.lerp(c.armR.rotation.x, B.w ? 1.1 + Math.sin(a.t * 14) * 0.12 : B.a ? 1.5 : 1.05, Math.min(1, dt * 8));
        c.armL.rotation.x = 1;
        c.body.scale.y = 1 + Math.sin(a.t * 1.9) * 0.012;
        // Pseudo et progression au-dessus de la tête
        c.head.getWorldPosition(v); v.y += 0.42;
        const s = this.ui._project(v, cam);
        if (!s) { a.el.style.display = 'none'; continue; }
        a.el.style.display = '';
        a.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
        a.el.classList.toggle('off', !B.cn || !!B.pr);
        a.fill.style.width = ((B.ec / this.nb) * 100).toFixed(0) + '%';
      }
    }
    _majEquipe() {
      this.dernier.j.forEach((x) => {
        const l = this.lignes[x.id];
        if (!l) return;
        l.tr.style.width = (x.tr / this.nb) * 100 + '%';
        l.ec.style.width = (x.ec / this.nb) * 100 + '%';
        const et = x.pr ? 'pris !' : !x.cn ? 'absent' : x.su >= 40 ? 'suspect ' + x.su + ' %' : '';
        if (l.et.textContent !== et) l.et.textContent = et;
        l.el.classList.toggle('off', !!x.pr || !x.cn);
      });
    }

    /* ---------- Une image ---------- */
    frame(dt) {
      const P = this.player;
      if (this.enPause || this.pris) { AS.Input.use = false; if (this.enPause) { AS.Input.mouseDX = AS.Input.mouseDY = 0; } }
      const cles = AS.Input.keys;
      if (this.pris || this.enPause) AS.Input.keys = {};
      P.update(dt);
      AS.Input.keys = cles;
      this.cheat.update(dt);
      this._envoyer(dt);
      this.students.forEach((s) => s.update(dt));
      AS.Game.updateProjectiles.call(Object.assign(this, { state: 'net' }), dt); this.state = 'playing';
      AS.Game.updateParticles.call(this, dt);
      const I = this._interpoler();
      if (I) {
        this._profs(I, dt); this._amis(I, dt); this._majEquipe();
        this.time = this.dernier.t;
        const R = this.room;
        R.door.rotation.y = U.approach(R.door.rotation.y, this.dernier.porte ? 1.3 : 0, dt * 2);
        if (this.secCam) { this.secCam.seeingCheat = this.dernier.cam === 1; this.secCam.t = this.time; this.secCam.update(0); }
        let d = 99;
        this.teachers.forEach((t) => { d = Math.min(d, U.dist2D(t.pos, P.headPos)); });
        this.nearestDist = d; this.closeness = U.clamp(1 - d / 3.6, 0, 1);
        if (d < 3.6 && !this.pris) { this.heartT -= dt; if (this.heartT <= 0) { this.heartT = 0.38 + (d / 3.6) * 0.6; AS.Audio.play('heart', U.clamp(1.3 - d / 3.6, 0.25, 1)); } }
        AS.Audio.setIntensity(this.susp.max / 100);
        this.horlogeT -= dt;
        if (this.horlogeT <= 0) { this.horlogeT = 0.5; R.updateClock(this.time / this.d.duree, this.d.duree - this.time); }
        this.ui.updateHUD(dt);
        // Le stock de papiers en ligne va jusqu'à 4 : on corrige l'affichage du solo
        if (this.prive && this._pap !== this.prive.pap + '/' + this.prive.papT) {
          this._pap = this.prive.pap + '/' + this.prive.papT;
          const txt = 'Papier ×' + this.prive.pap + (this.prive.papT ? ' (' + this.prive.papT + ' s)' : '');
          const sp = $('inv').lastElementChild; if (sp) sp.innerHTML = '<kbd>4</kbd> ' + txt;
          $('tb-d4').textContent = txt;
        }
      }
    }

    /* ---------- Fin ---------- */
    terminer(r) {
      this.finie = true;
      AS.Audio.stopMusic(); AS.Audio.play('bell');
      AS.Input.releaseLock();
      this.ui.toast('DRIIIING ! Le contrôle est terminé.');
      $('net-pause').hidden = true; $('net-coupure').hidden = true;
      setTimeout(() => { if (Net.jeu === this) afficherFin(r, this.d.moi); }, 1500);
    }
    detruire() {
      AS.Audio.stopMusic();
      ['net-hud', 'net-pause', 'net-coupure', 'papier-aide'].forEach((id) => { $(id).hidden = true; });
      $('equipe').classList.remove('choix');
      $('chat-fil').innerHTML = ''; $('defis').hidden = false;
      document.body.classList.remove('en-ligne');
      AS.Game.ui.clearWorld(); AS.Game.ui.hideHUD();
      AS.Game.ui.g = AS.Game; AS.Game.ui._defKey = AS.Game.ui._invKey = null;
      AS.Game.disposeScene.call(this);
      AS.Game.net = null;
      // Le menu a besoin d'une salle à afficher derrière lui
      AS.Game.buildLevel(1); AS.Game.state = 'menu';
    }
  }

  /* =======================================================================
     5) ÉCRAN DE FIN : moyenne de la classe et copies notées
     ======================================================================= */
  function afficherFin(r, moiId) {
    arreterJeu();
    AS.Audio.play('win');
    const L = AS.LEVELS[r.niveau - 1];
    $('fin-titre').textContent = L.title + ' · coopération';
    $('fin-moyenne').innerHTML = `<span>${String(r.moyenne).replace('.', ',')}</span><small>/20</small>`;
    $('fin-commentaire').textContent = r.moyenne >= 15 ? 'Une classe étonnamment brillante…' : r.moyenne >= 10 ? 'Résultats corrects. Copies étrangement similaires.' : 'Conseil de classe extraordinaire convoqué.';
    $('fin-copies').innerHTML = r.joueurs.map((j, i) => `
      <article class="copie${j.attrape ? ' prise' : ''}${j.id === moiId ? ' moi' : ''}" style="--c:${esc(j.couleur)}">
        <header><b>${i + 1}. ${esc(j.pseudo)}</b>${j.id === moiId ? ' (toi)' : ''}</header>
        <div class="note">${U.fmtNote(j.note)}<small>/20</small></div>
        <p>${j.abandon ? 'Parti avant la fin' : j.attrape ? 'FRAUDE !' : 'Recopié : ' + Math.round(j.part * 100) + ' %'}</p>
        <p class="petit">Suspicion max ${j.suspMax} % · papiers envoyés : ${j.papiers}</p>
        ${j.titres.length ? '<ul>' + j.titres.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul>' : ''}
      </article>`).join('');
    AS.Game.ui.showScreen('net-end');
  }

  // Le jeu solo démarre de façon asynchrone (polices) : on attend qu'il soit prêt
  (function attendre() { if (AS.Game.ui) initMenus(); else setTimeout(attendre, 50); })();
})();
