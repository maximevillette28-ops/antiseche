/* =========================================================================
   PlayerController.js — l'élève (toi) : caméra, posture, visée
   -------------------------------------------------------------------------
   AS.Input        : lit clavier + souris (AZERTY et QWERTY)
   PlayerController: tête (souris), pencher (Q/D), sous la table (S),
                     faire semblant d'écrire (Espace), visée des cachettes.

   Commandes :
     Souris        tourner la tête          Clic gauche (maintenu)  tricher
     Q / D         se pencher               Clic droit ou R         Cacher
     S             regarder sous la table   Espace (maintenu)       faire semblant d'écrire
     Maj           mouvement discret (pas de grincement de chaise)
     Z             plisser les yeux (zoom)  F                       lever la main
     4             papier au complice
     1 / 2 / 3     gomme / livre / éternuer   Échap ou P            pause
   Espace sert aussi à RECOPIER sur ta copie les réponses trouvées.
   ========================================================================= */
window.AS = window.AS || {};

AS.Input = {
  keys: {}, use: false, mouseDX: 0, mouseDY: 0, mouseX: 0.5, mouseY: 0.45,
  locked: false, onAction: null, canvas: null,

  init(canvas) {
    this.canvas = canvas;
    const HOLD = ['lean_l', 'lean_r', 'under', 'write', 'discreet', 'use_key', 'zoom'];
    const name = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return null; // laisse passer Ctrl+R, Ctrl+F…
      const k = (e.key || '').toLowerCase();
      if (k === 'z' || k === 'w') return 'zoom';
      if (k === 'f') return 'hand';
      if (k === 'q' || k === 'a' || e.code === 'ArrowLeft') return 'lean_l';
      if (k === 'd' || e.code === 'ArrowRight') return 'lean_r';
      if (k === 's' || e.code === 'ArrowDown') return 'under';
      if (k === ' ' || e.code === 'Space') return 'write';
      if (k === 'shift') return 'discreet';
      if (k === 'e') return 'use_key';
      if (k === 'r') return 'hide';
      if (e.code === 'Digit1' || e.code === 'Numpad1' || k === '&') return 'd1';
      if (e.code === 'Digit2' || e.code === 'Numpad2' || k === 'é') return 'd2';
      if (e.code === 'Digit3' || e.code === 'Numpad3' || k === '"') return 'd3';
      if (e.code === 'Digit4' || e.code === 'Numpad4' || k === "'") return 'd4';
      if (/^Digit[5-8]$/.test(e.code)) return 'c' + (+e.code[5] - 4); // messages rapides (en ligne)
      if (k === 'p' || k === 'escape') return 'pause';
      return null;
    };
    document.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      const a = name(e);
      if (!a) return;
      // Hors partie, on laisse le clavier aux menus (Entrée, Espace, flèches…)
      const gs = AS.Game.state;
      if (gs !== 'playing' && gs !== 'net' && !(a === 'pause' && gs === 'paused')) return;
      e.preventDefault();
      if (HOLD.includes(a)) {
        if (!this.keys[a]) {
          this.keys[a] = true;
          if (a === 'use_key') { this.use = true; this.onAction && this.onAction('use_press'); }
        }
        return;
      }
      if (!e.repeat && this.onAction) this.onAction(a);
    });
    document.addEventListener('keyup', (e) => {
      const a = name(e);
      if (a && HOLD.includes(a)) {
        this.keys[a] = false;
        if (a === 'use_key') this.use = false;
      }
    });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) { this.use = true; this.onAction && this.onAction('use_press'); }
      if (e.button === 2) this.onAction && this.onAction('hide');
    });
    document.addEventListener('mouseup', (e) => { if (e.button === 0) this.use = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (this.locked) { this.mouseDX += e.movementX || 0; this.mouseDY += e.movementY || 0; }
      this.mouseX = e.clientX / window.innerWidth;
      this.mouseY = e.clientY / window.innerHeight;
    });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === canvas;
      if (was && !this.locked && this.onAction) this.onAction('lock_lost');
    });
    window.addEventListener('blur', () => {
      this.keys = {}; this.use = false;
      document.querySelectorAll('[data-toggle].on, [data-hold].on').forEach((b) => b.classList.remove('on'));
    });
  },
  /* ---------------------------------------------------------------------
     MOBILE : glisser le doigt = tourner la tête ; boutons à l'écran.
     Boutons HTML : data-hold="clé" (maintenu), data-tap="action" (appui),
     data-toggle="clé" (interrupteur, ex. « Discret »).
     --------------------------------------------------------------------- */
  touch: false,
  initTouch() {
    if (this._touchBound) { this.touch = true; document.body.classList.add('touch'); return; }
    this._touchBound = true;
    this.touch = true;
    document.body.classList.add('touch');
    const canvas = this.canvas;
    let lookId = null, lx = 0, ly = 0;
    canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (lookId === null) { const t = e.changedTouches[0]; lookId = t.identifier; lx = t.clientX; ly = t.clientY; }
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier !== lookId) continue;
        this.mouseDX += (t.clientX - lx) * 2; this.mouseDY += (t.clientY - ly) * 2;
        lx = t.clientX; ly = t.clientY;
      }
    }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null; };
    canvas.addEventListener('touchend', end);
    canvas.addEventListener('touchcancel', end);

    document.querySelectorAll('[data-hold]').forEach((b) => {
      const k = b.dataset.hold;
      const down = (e) => {
        e.preventDefault();
        try { b.setPointerCapture(e.pointerId); } catch (err) { /* rien */ }
        b.classList.add('on');
        if (k === 'use') { this.use = true; if (this.onAction) this.onAction('use_press'); } else this.keys[k] = true;
      };
      const up = () => { b.classList.remove('on'); if (k === 'use') this.use = false; else this.keys[k] = false; };
      b.addEventListener('pointerdown', down);
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => b.addEventListener(ev, up));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });
    document.querySelectorAll('[data-tap]').forEach((b) => b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 150);
      if (this.onAction) this.onAction(b.dataset.tap);
    }));
    document.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const k = b.dataset.toggle;
      this.keys[k] = !this.keys[k];
      b.classList.toggle('on', !!this.keys[k]);
    }));
  },
  disableTouch() { this.touch = false; document.body.classList.remove('touch'); },
  /** Plein écran + paysage sur mobile (si le navigateur l'autorise). */
  goFullscreen() {
    if (!this.touch) return;
    try {
      const el = document.documentElement;
      const p = el.requestFullscreen ? el.requestFullscreen() : null;
      const lock = () => { try { const o = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (o && o.catch) o.catch(() => {}); } catch (e) { /* rien */ } };
      if (p && p.then) p.then(lock, () => {}); else lock();
    } catch (e) { /* rien */ }
  },

  /** Capture la souris (si le navigateur l'autorise ; sinon mode « souris libre »). */
  requestLock() {
    if (this.touch) return;
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* mode souris libre */ }
  },
  releaseLock() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* rien */ } },
};

AS.PlayerController = class {
  constructor(game) {
    this.game = game;
    const s = game.room.playerSeat;
    this.base = new THREE.Vector3(s.x, s.y + 1.34, s.z + 0.48); // position des yeux, assis (un peu redressé)
    this.headPos = this.base.clone();
    this.yaw = 0; this.pitch = -0.42;
    this.lean = 0; this.leanTarget = 0; this.under = 0;
    this.writing = false; this.target = null; this.zoom = 0;
    this.ray = new THREE.Raycaster(); this.ray.far = 14;
    this._center = new THREE.Vector2(0, 0);
    this._writeT = 0;
    this.shake = 0;
  }

  update(dt) {
    const U = AS.U, I = AS.Input, K = I.keys, cam = this.game.camera;
    /* ----- Tête : souris capturée (relatif) ou souris libre (absolu) ----- */
    // Plisser les yeux (Z) : zoom ; la souris devient plus précise
    this.zoom = U.approach(this.zoom, K.zoom && this.under < 0.3 ? 1 : 0, dt * 4);
    const fov = U.lerp(72, 24, this.zoom);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    const sens = 0.0024 * (fov / 72);
    if (I.locked || I.touch) {
      this.yaw -= I.mouseDX * sens;
      this.pitch -= I.mouseDY * sens;
    } else {
      const tx = (I.mouseX - 0.5) * 2, ty = (I.mouseY - 0.5) * 2;
      const k = 1 - Math.exp(-dt * 8);
      this.yaw = U.lerp(this.yaw, -tx * 2.5, k);
      this.pitch = U.lerp(this.pitch, -0.35 - ty * 0.85, k);
    }
    I.mouseDX = I.mouseDY = 0;
    this.yaw = U.clamp(this.yaw, -2.7, 2.7);
    this.pitch = U.clamp(this.pitch, -1.3, 0.6);

    /* ----- Se pencher (Q/D). Sans Maj, la chaise peut grincer ! ----- */
    const lt = (K.lean_l ? -1 : 0) + (K.lean_r ? 1 : 0);
    const discreet = !!K.discreet;
    if (lt !== this.leanTarget) {
      if (lt !== 0 && !discreet && Math.random() < this.game.level.creakChance) this.game.playerNoise('creak');
      this.leanTarget = lt;
    }
    this.lean = U.approach(this.lean, lt, dt * (discreet ? 1.6 : 4.5));

    /* ----- Regarder sous la table (S) ----- */
    const ut = K.under ? 1 : 0;
    if (ut && this.under < 0.02 && !this._underCreak) {
      this._underCreak = true;
      if (!discreet && Math.random() < this.game.level.creakChance + 0.1) this.game.playerNoise('creak');
    }
    if (!ut) this._underCreak = false;
    this.under = U.approach(this.under, ut, dt * (discreet ? 1.8 : 3.5));

    /* ----- Faire semblant d'écrire (Espace) ----- */
    this.writing = !!K.write && this.under < 0.2 && !this.game.cheat.active;
    if (this.writing) {
      this._writeT -= dt;
      if (this._writeT <= 0) { this._writeT = 0.11; AS.Audio.play('scratch', 0.8); }
    }

    /* ----- Placement de la caméra ----- */
    const p = this.headPos.copy(this.base);
    p.x += this.lean * 0.36;
    p.y -= this.under * 0.77 + Math.abs(this.lean) * 0.05;
    p.z -= this.under * 0.13;
    if (this.shake > 0) { this.shake -= dt; p.x += (Math.random() - 0.5) * 0.04; p.y += (Math.random() - 0.5) * 0.04; }
    cam.position.copy(p);
    const pitch = U.lerp(this.pitch, 0.35 + this.pitch * 0.3, this.under);
    // Stress : au-delà de 50 %, les mains (et la tête) tremblent
    const tr = Math.max(0, this.game.stress - 0.5) * 2;
    this._trT = (this._trT || 0) + dt;
    const jx = tr * 0.012 * Math.sin(this._trT * 31), jy = tr * 0.012 * Math.sin(this._trT * 27 + 1);
    cam.rotation.set(pitch + jx, this.yaw * (1 - this.under * 0.5) + jy, -this.lean * 0.16);

    /* ----- Visée : quelle cachette est au centre de l'écran ? ----- */
    this.target = null;
    this.ray.setFromCamera(this._center, cam);
    const hits = this.ray.intersectObjects(this.game.cheat.targets.concat(this.game.room.blockers), false);
    for (const h of hits) {
      if (!h.object.visible) continue;
      const id = h.object.userData.spot;
      const st = id && this.game.cheat.spots[id];
      // Les objets proches se visent à moins de 3,6 m ; le corrigé (far) se vise de loin
      if (st && st.enabled && (st.def.far || h.distance < 3.6)) this.target = id;
      break; // le premier objet touché masque les autres (ex. : le plateau de la table)
    }
  }

  /** Attitude louche même sans tricher (penché, sous la table, retourné…) */
  getPostureExposure() {
    let e = Math.max(0, Math.abs(this.lean) - 0.25) * 0.2;
    e += this.under * 0.32;
    if (Math.abs(this.yaw) > 1.9) e += 0.06;
    return e;
  }
  /** Point de départ des objets lancés (la main du joueur). */
  handPos() {
    const v = new THREE.Vector3(0.15, -0.2, -0.3).applyEuler(this.game.camera.rotation);
    return v.add(this.headPos);
  }
};
