/* =========================================================================
   TeacherAI.js — l'IA du professeur (machine à états) + caméra de surveillance
   -------------------------------------------------------------------------
   États :
     desk        assis au bureau : corrige des copies, lève les yeux de temps
                 en temps (sous-états reading → tell → glance, ou feinte)
     board       au tableau, dos tourné (niveau 3) : se retourne très vite
     patrol      marche dans les allées
     suspicious  s'arrête, plisse les yeux, regarde vers un bruit / vers toi
     alert       vient droit sur ta table ; s'il trouve quelque chose → PRIS
     distracted  événement (téléphone, porte, élève malade…)
     returning   retourne à son bureau / au tableau
     sweep       « SILENCE ! » : balayage longue portée (proviseure)
     caught      fin de partie
   Le cône de vision est dessiné au sol :
     vert = tranquille · orange = méfiant · rouge = il te voit tricher
   ========================================================================= */
window.AS = window.AS || {};

AS.TeacherAI = class {
  constructor(game, cfg, idx) {
    const U = AS.U, R = game.room;
    this.game = game; this.cfg = cfg; this.idx = idx;
    this.name = cfg.name; this.title = cfg.title;
    this.char = AS.makeCharacter(Object.assign({ standing: true }, cfg.look));
    game.scene.add(this.char.group);

    const home = cfg.board && Math.random() < 0.5 ? R.nodeBoard : R.nodeDesk;
    const hn = R.nodes[home];
    this.pos = new THREE.Vector3(hn.x + idx * 0.6, 0, hn.z);
    this.bodyYaw = Math.PI; this.gazeYaw = Math.PI; this.desiredGaze = Math.PI;
    this.moveYaw = Math.PI;
    this.range = cfg.range; this.fov = (cfg.fov * Math.PI) / 180;
    this.rangeFactor = 1; this.headPitch = 0; this.squint = 0; this.sitAmt = 0;
    this.sharpness = cfg.sharpness;
    this.path = []; this.onArrive = null; this.speedMul = 1; this.moving = false;
    this.walkPhase = 0; this.stepT = 0; this.suspCooldown = 0; this.turnBoost = 1;
    this.seesPlayer = false; this.seeingCheat = false;
    this.memory = 0; // nombre de fois où il t'a presque attrapé (0 → 5)
    this.sweepT = cfg.sweep ? U.rand(...cfg.sweepEvery) : Infinity;
    this.stateT = 0;
    this._buildCones();
    game.susp.register(this);

    if (cfg.start === 'patrol') this.startPatrol();
    else if (home === R.nodeBoard) this._enterBoard();
    else this._enterDesk();
  }

  /* ---------- Cône de vision au sol ---------- */
  _buildCones() {
    const mk = (fov, color) => {
      const geo = new THREE.CircleGeometry(1, 32, Math.PI / 2 - fov / 2, fov);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = 5;
      this.game.scene.add(m);
      return m;
    };
    this.cone = mk(this.fov, 0x3ddc84);
    if (this.cfg.rearEyes) {
      this.rearFov = (55 * Math.PI) / 180; this.rearRange = 4.2;
      this.rearCone = mk(this.rearFov, 0xb084ff);
    }
  }

  get headWorld() { return this.char.head.getWorldPosition(new THREE.Vector3()); }

  /** Est-ce que le point p (x,z) est dans son champ de vision ? */
  canSee(p) {
    if (this.state === 'caught') return false;
    const U = AS.U;
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z, d = Math.hypot(dx, dz);
    const yaw = Math.atan2(-dx, -dz);
    const r = this.range * this.rangeFactor;
    if (d < r && Math.abs(U.angleDiff(this.gazeYaw, yaw)) < this.fov / 2) return true;
    if (this.rearCone && d < this.rearRange && Math.abs(U.angleDiff(this.gazeYaw + Math.PI, yaw)) < this.rearFov / 2) return true;
    return false;
  }
  bubble(text, dur = 2, cls = '') { this.game.ui.bubble(this.char.head, text, dur, cls, 0.55); }
  _vol() { return AS.U.clamp(1.4 - AS.U.dist2D(this.pos, this.game.player.headPos) / 8, 0.08, 1); }

  /* ---------- Déplacements ---------- */
  walkTo(nodeId, onArrive) {
    const R = this.game.room;
    const start = R.nearestNode(this.pos.x, this.pos.z);
    const sn = R.nodes[start];
    const p = R.path(start, nodeId);
    this.path = Math.hypot(sn.x - this.pos.x, sn.z - this.pos.z) > 0.1 && start !== nodeId ? [start, ...p] : p;
    this.onArrive = onArrive || null;
  }
  _move(dt) {
    this.moving = false;
    if (!this.path.length) return;
    const n = this.game.room.nodes[this.path[0]];
    const dx = n.x - this.pos.x, dz = n.z - this.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.05) {
      this.path.shift();
      if (!this.path.length && this.onArrive) { const f = this.onArrive; this.onArrive = null; f(); }
      return;
    }
    const st = Math.min(d, this.cfg.walk * this.speedMul * dt);
    this.pos.x += (dx / d) * st; this.pos.z += (dz / d) * st;
    this.moveYaw = Math.atan2(-dx, -dz);
    this.moving = true;
    this.bodyYaw = AS.U.approachAngle(this.bodyYaw, this.moveYaw, dt * 6);
  }

  /* ---------- Transitions ---------- */
  _set(state) { this.state = state; this.stateT = 0; }
  _enterDesk() { this._set('desk'); this.sub = 'reading'; this.subT = AS.U.rand(...this.cfg.deskTime); this.desiredGaze = Math.PI; }
  _enterBoard() {
    this._set('board'); this.sub = 'writing'; this.subT = AS.U.rand(...this.cfg.boardTime);
    this.boardCycles = AS.U.randInt(...this.cfg.boardCycles);
  }
  goHome() {
    const R = this.game.room;
    const toBoard = this.cfg.board && Math.random() < (this.cfg.boardChance || 0.5);
    this._set('returning'); this.speedMul = 1; this.squint = 0;
    this.walkTo(toBoard ? R.nodeBoard : R.nodeDesk, () => (toBoard ? this._enterBoard() : this._enterDesk()));
  }
  startPatrol() {
    this._set('patrol'); this.pauseT = 0;
    this.patrolLeft = AS.U.randInt(...this.cfg.patrolNodes);
    this._nextPatrolNode();
  }
  _nextPatrolNode() {
    const U = AS.U, R = this.game.room;
    if (this.patrolLeft <= 0) return this.goHome();
    this.patrolLeft--;
    // Certains profs aiment bien passer près de toi…
    const id = Math.random() < this.visitChance ? R.playerNode : R.randomAisleNode();
    this.walkTo(id, () => { this.pauseT = U.rand(0.8, 2); this.pauseYaw = this.bodyYaw + U.pick([-1, 1]) * U.rand(0.8, 1.7); });
  }
  /** Il se souvient : plus il a failli t'attraper, plus il regarde vers toi. */
  remember() {
    if (this.memory < 5) this.memory++;
  }
  get lookChance() { return Math.min(0.85, this.cfg.lookAtPlayer + this.memory * 0.12); }
  get visitChance() { return Math.min(0.8, (this.cfg.patrolTowardPlayer || 0) + this.memory * 0.1); }
  /** Termine proprement une distraction interrompue (ex. : referme la porte) */
  _endDistraction() {
    if (this.state !== 'distracted' || !this.dis) return;
    const o = this.dis; this.dis = null;
    if (o.onEnd) o.onEnd();
  }
  _snapshot() {
    return { state: this.state, sub: this.sub, subT: this.subT, path: this.path.slice(), onArrive: this.onArrive, pauseT: this.pauseT, patrolLeft: this.patrolLeft };
  }
  _resume() {
    const s = this.resumeData;
    this.resumeData = null; this.squint = 0;
    if (!s || ['suspicious', 'alert', 'caught', 'sweep', 'distracted', 'returning'].includes(s.state)) return this.goHome();
    Object.assign(this, { sub: s.sub, subT: s.subT, path: s.path, onArrive: s.onArrive, pauseT: s.pauseT, patrolLeft: s.patrolLeft });
    this._set(s.state);
    if ((s.state === 'desk' || s.state === 'board') && this.sub === 'glance') { this.sub = s.state === 'desk' ? 'reading' : 'writing'; this.subT = 1.5; }
  }

  /** S'arrête et regarde un point (bruit, mouvement louche…) */
  goSuspicious(point, dur, text) {
    if (['alert', 'caught'].includes(this.state)) return;
    this._endDistraction();
    if (this.state !== 'suspicious') { this.resumeData = this._snapshot(); this.path = []; this.onArrive = null; }
    this._set('suspicious');
    this.suspDur = dur; this.suspPoint = point.clone();
    if (text) this.bubble(text, 1.5, 'huh');
    AS.Audio.play('huh', this._vol());
    this.suspCooldown = 6;
  }
  /** Vient directement à ta table */
  goAlert() {
    if (this.state === 'alert' || this.state === 'caught') return;
    const U = AS.U;
    this._endDistraction();
    this.remember();
    this._set('alert'); this.squint = 1; this.speedMul = 1.35; this.inspectT = -1;
    this.bubble(U.pick(['Toi, là-bas !', 'Attends voir…', 'Qu’est-ce que tu fabriques ?']), 2, 'alert');
    AS.Audio.play('alert');
    this.walkTo(this.game.room.playerNode, () => { this.inspectT = 1.3; });
  }
  /** Distraction (événement aléatoire) */
  distract(o) {
    if (['alert', 'caught', 'distracted', 'sweep'].includes(this.state)) return false;
    this._set('distracted'); this.dis = o; this.disT = o.dur; this.squint = 0;
    this.path = []; this.onArrive = null;
    if (o.node != null) {
      this.disWalking = true;
      this.walkTo(o.node, () => { this.disWalking = false; if (o.bubble) this.bubble(o.bubble, 2.6); if (o.onArrive) o.onArrive(); });
    } else {
      this.disWalking = false;
      if (o.bubble) this.bubble(o.bubble, 2.6);
      if (o.onArrive) o.onArrive();
    }
    return true;
  }
  get busy() { return ['alert', 'caught', 'distracted', 'sweep', 'helping'].includes(this.state); }

  /** Tu as levé la main : il vient t'aider… et regarde ta table de près ! */
  goHelp() {
    if (this.busy || this.state === 'suspicious') return false;
    this._set('helping'); this.squint = 0; this.speedMul = 1.1; this.helpT = -1;
    this.path = []; this.onArrive = null;
    this.bubble(AS.U.pick(['Oui ? J’arrive.', 'Une question ? J’arrive !']), 1.8);
    this.walkTo(this.game.room.playerNode, () => {
      this.helpT = 3.6;
      this.bubble('Alors, qu’est-ce qui te pose problème ?', 2.4);
    });
    return true;
  }
  _helping(dt) {
    const g = this.game, U = AS.U;
    this.rangeFactor = 1.1;
    this.desiredGaze = U.yawTo(this.pos, g.player.headPos);
    this.headPitch = this.path.length ? 0 : -0.35;
    if (this.path.length || this.helpT <= 0) return;
    const before = this.helpT;
    this.helpT -= dt;
    // En arrivant, il jette un œil à ta table
    if (before > 3.2 && this.helpT <= 3.2 && g.getExposure() > 0.08) { g.caught(this); return; }
    if (this.helpT <= 0) {
      this.bubble(U.pick(['Relis bien l’énoncé, la réponse est dedans.', 'Indice : pense à la formule du cours.', 'Commence par la question la plus simple.']), 2.6);
      g.onHelpGiven(this);
      this.speedMul = 1;
      this.goHome();
    }
  }

  /** Réaction à un bruit */
  hear(pos, radius, o) {
    if (['alert', 'caught', 'sweep', 'helping'].includes(this.state)) return;
    if (this.state === 'distracted' && !o.loud) return;
    if (AS.U.dist2D(this.pos, pos) > radius * this.cfg.hearing) return;
    if (o.fromPlayer && o.susp) this.game.susp.add(this, o.susp);
    if (o.sneeze) { this.goSuspicious(pos, 1.3, AS.U.pick(['À vos souhaits !', 'À tes souhaits…'])); return; }
    this.goSuspicious(pos, o.attention || 2.2, o.fromPlayer ? 'Hein ?!' : AS.U.pick(['Hein ?!', 'Qu’est-ce que… ?', 'Hmm ?']));
  }

  caught() {
    this._set('caught'); this.path = []; this.squint = 1;
    this.desiredGaze = AS.U.yawTo(this.pos, this.game.player.headPos);
  }

  /* ---------- Boucle principale ---------- */
  update(dt) {
    const g = this.game, L = g.level, U = AS.U;
    this.stateT += dt;
    this.suspCooldown -= dt;
    const s = g.susp.get(this);
    if (g.state === 'playing' && this.state !== 'caught') {
      if (s >= 100) { g.caught(this); }
      else if (s >= L.alertAt && this.state !== 'alert') this.goAlert();
      else if (s >= L.suspAt && !this.busy && this.state !== 'suspicious' && this.suspCooldown <= 0) this.goSuspicious(g.player.headPos, 2.5, 'Hein ?!');
    }
    // Balayage « SILENCE ! » de la proviseure
    if ((this.state === 'desk' || this.state === 'patrol') && g.state === 'playing') {
      this.sweepT -= dt;
      if (this.sweepT <= 0) this._startSweep();
    }

    switch (this.state) {
      case 'desk': this._desk(dt); break;
      case 'board': this._board(dt); break;
      case 'patrol': this._patrol(dt); break;
      case 'suspicious': this._suspicious(dt); break;
      case 'alert': this._alert(dt); break;
      case 'distracted': this._distracted(dt); break;
      case 'returning': this.rangeFactor = 1; this.headPitch = 0; this.desiredGaze = this.moveYaw; if (!this.path.length && !this.onArrive) this._enterDesk(); break;
      case 'sweep': this._sweep(dt); break;
      case 'helping': this._helping(dt); break;
      case 'caught': this.rangeFactor = 1; this.desiredGaze = U.yawTo(this.pos, g.player.headPos); this.headPitch = -0.1; break;
    }
    this._move(dt);
    // Rotation du regard (limitée par la vitesse de rotation du prof)
    this.gazeYaw = U.approachAngle(this.gazeYaw, this.desiredGaze, this.cfg.turn * this.turnBoost * dt);
    this.turnBoost = U.approach(this.turnBoost, 1, dt * 2);
    this._animate(dt);
    this._updateCones();
  }

  _desk(dt) {
    const c = this.cfg, U = AS.U;
    this.subT -= dt;
    switch (this.sub) {
      case 'reading': // corrige des copies : ne regarde que son bureau
        this.rangeFactor = 0.18; this.headPitch = -0.55;
        this.desiredGaze = Math.PI + Math.sin(this.stateT * 0.7) * 0.15;
        if (this.subT <= 0) {
          if (Math.random() < c.patrolChance) return this.startPatrol();
          this.sub = 'tell'; this.subT = c.tellTime;
          if (c.tellBubble) this.bubble(c.tellBubble, c.tellTime + 0.3, 'tell');
          AS.Audio.play(c.tellSound || 'hmm', this._vol());
        }
        break;
      case 'tell': // petit signe avant de lever les yeux
        this.rangeFactor = 0.18; this.headPitch = -0.3;
        if (this.subT <= 0) {
          if (Math.random() < c.feintChance) { this.sub = 'feint'; this.subT = 0.45; }
          else this._startGlance(false);
        }
        break;
      case 'feint': // fait semblant de lever la tête…
        this.rangeFactor = 0.4; this.headPitch = -0.2;
        if (this.subT <= 0) { this.sub = 'fakeRead'; this.subT = U.rand(0.7, 1.6); }
        break;
      case 'fakeRead': // … replonge… puis lève BRUSQUEMENT les yeux
        this.rangeFactor = 0.18; this.headPitch = -0.55;
        if (this.subT <= 0) { this._startGlance(true); this.bubble('Ha !', 1, 'huh'); }
        break;
      case 'glance':
        this.rangeFactor = 1; this.headPitch = 0;
        this._glanceUpdate(dt);
        if (this.subT <= 0) { this.sub = 'reading'; this.subT = U.rand(...c.deskTime); }
        break;
    }
  }
  _startGlance(sudden) {
    const U = AS.U, c = this.cfg;
    this.sub = 'glance'; this.subT = U.rand(...c.glanceDur);
    const n = U.randInt(2, 3);
    this.glancePts = [];
    const center = this.state === 'board' ? Math.PI : Math.PI;
    for (let i = 0; i < n; i++) {
      this.glancePts.push(Math.random() < this.lookChance ? U.yawTo(this.pos, this.game.player.headPos) : center + U.rand(-1, 1));
    }
    this.glanceIdx = 0; this.glanceSwitch = this.subT / n; this.glanceTimer = this.glanceSwitch;
    if (sudden) this.turnBoost = 2.5;
  }
  _glanceUpdate(dt) {
    this.glanceTimer -= dt;
    if (this.glanceTimer <= 0 && this.glanceIdx < this.glancePts.length - 1) { this.glanceIdx++; this.glanceTimer = this.glanceSwitch; }
    this.desiredGaze = this.glancePts[this.glanceIdx];
  }

  _board(dt) {
    const c = this.cfg, U = AS.U;
    this.subT -= dt;
    switch (this.sub) {
      case 'writing': // dos tourné, écrit au tableau
        this.rangeFactor = 0.5; this.headPitch = 0.15; this.desiredGaze = 0;
        this._chalkT = (this._chalkT || 0) - dt;
        if (this._chalkT <= 0) { this._chalkT = U.rand(0.15, 0.35); AS.Audio.play('chalk', this._vol()); }
        if (this.subT <= 0) { this.sub = 'tell'; this.subT = c.tellTime; AS.Audio.play('page', this._vol()); }
        break;
      case 'tell':
        this.rangeFactor = 0.5; this.desiredGaze = 0;
        if (this.subT <= 0) { this._startGlance(true); this.turnBoost = 1.5; }
        break;
      case 'glance':
        this.rangeFactor = 1; this.headPitch = 0;
        this._glanceUpdate(dt);
        if (this.subT <= 0) {
          this.boardCycles--;
          if (this.boardCycles <= 0) return Math.random() < c.patrolChance ? this.startPatrol() : this.goHome();
          this.sub = 'writing'; this.subT = U.rand(...c.boardTime);
        }
        break;
    }
  }
  _patrol(dt) {
    this.rangeFactor = 1; this.headPitch = 0;
    if (this.path.length) this.desiredGaze = this.moveYaw + Math.sin(this.stateT * 1.1) * 0.7;
    else if (this.pauseT > 0) { this.pauseT -= dt; this.desiredGaze = this.pauseYaw; if (this.pauseT <= 0) this._nextPatrolNode(); }
    else this._nextPatrolNode();
  }
  _suspicious() {
    this.rangeFactor = 1.1; this.headPitch = 0; this.squint = 1;
    this.desiredGaze = AS.U.yawTo(this.pos, this.suspPoint);
    if (this.stateT > this.suspDur) this._resume();
  }
  _alert(dt) {
    const g = this.game, U = AS.U;
    this.rangeFactor = 1.2;
    this.desiredGaze = U.yawTo(this.pos, g.player.headPos);
    this.headPitch = this.path.length ? 0 : -0.3;
    if (!this.path.length && this.inspectT > 0) {
      this.inspectT -= dt;
      if (this.inspectT <= 0) {
        if (g.getExposure() > 0.08) { g.caught(this); return; }
        // Rien trouvé : il repart, mais garde un œil sur toi
        this.bubble(U.pick(['Hmm… Je t’ai à l’œil.', 'Bon… Mais je te surveille.', 'Ça ira pour cette fois.', 'Je me souviendrai de toi…']), 2.4);
        g.susp.add(this, -35);
        this.suspCooldown = 8;
        this.goHome();
      }
    }
  }
  _distracted(dt) {
    const o = this.dis;
    if (!o) return this.goHome();
    if (this.disWalking) { this.rangeFactor = 1; this.headPitch = 0; this.desiredGaze = this.moveYaw; return; }
    this.disT -= dt;
    this.rangeFactor = o.rangeFactor != null ? o.rangeFactor : 1;
    this.headPitch = o.lookDown ? -0.6 : 0;
    if (o.lookPoint) this.desiredGaze = AS.U.yawTo(this.pos, o.lookPoint);
    else if (o.lookYaw != null) this.desiredGaze = o.lookYaw;
    if (this.disT <= 0) {
      this.dis = null;
      if (o.endBubble) this.bubble(o.endBubble, 2);
      if (o.onEnd) o.onEnd();
      this.goHome();
    }
  }
  _startSweep() {
    this.sweepT = AS.U.rand(...this.cfg.sweepEvery);
    this.resumeData = this._snapshot();
    this.path = []; this.onArrive = null;
    this._set('sweep');
    this.sweepCenter = AS.U.yawTo(this.pos, new THREE.Vector3(0, 0, (this.game.room.frontZ + this.game.room.backZ) / 2));
    this.bubble('SILENCE !', 1.6, 'alert');
    AS.Audio.play('alert');
  }
  _sweep() {
    // 1 s d'avertissement, puis balayage de gauche à droite avec une portée accrue
    const t = this.stateT;
    this.headPitch = 0; this.squint = 1;
    if (t < 1) { this.rangeFactor = 0.6; this.desiredGaze = this.sweepCenter - 1.2; return; }
    this.rangeFactor = 1.45;
    this.desiredGaze = this.sweepCenter - 1.2 + Math.min(1, (t - 1) / 3) * 2.4;
    this.turnBoost = 3;
    if (t > 4.3) { this.squint = 0; this._resume(); }
  }

  /* ---------- Animation du modèle ---------- */
  _animate(dt) {
    const c = this.char, U = AS.U, R = this.game.room;
    const sitting = this.state === 'desk' && !this.moving;
    this.sitAmt = U.approach(this.sitAmt, sitting ? 1 : 0, dt * 3);
    let y = R.floorY(this.pos.z) - this.sitAmt * 0.32;
    // Le corps suit le regard quand la tête est trop tournée
    let rel = U.angleDiff(this.bodyYaw, this.gazeYaw);
    if (!this.moving && Math.abs(rel) > 0.9) { this.bodyYaw = U.approachAngle(this.bodyYaw, this.gazeYaw, dt * Math.max(3, this.cfg.turn * this.turnBoost * 0.8)); rel = U.angleDiff(this.bodyYaw, this.gazeYaw); }
    c.head.rotation.y = U.clamp(rel, -1.2, 1.2);
    c.head.rotation.x = U.lerp(c.head.rotation.x, this.headPitch, Math.min(1, dt * 6));
    if (this.moving) {
      this.walkPhase += dt * this.cfg.walk * this.speedMul * 6;
      const sw = Math.sin(this.walkPhase) * 0.5;
      c.legL.rotation.x = sw; c.legR.rotation.x = -sw;
      c.armL.rotation.x = -sw * 0.8; c.armR.rotation.x = sw * 0.8;
      y += Math.abs(Math.sin(this.walkPhase)) * 0.04;
      this.stepT -= dt;
      if (this.stepT <= 0) { this.stepT = 0.45 / this.speedMul; AS.Audio.play('step', this._vol() * 0.8); }
    } else {
      c.legL.rotation.x = U.lerp(c.legL.rotation.x, 0, dt * 8);
      c.legR.rotation.x = U.lerp(c.legR.rotation.x, 0, dt * 8);
      let aL = 0, aR = 0;
      if (this.state === 'desk') { aL = aR = 1.2 * this.sitAmt; }
      if (this.state === 'board' && this.sub === 'writing') { aR = 2.6 + Math.sin(this.stateT * 9) * 0.1; }
      if (this.state === 'distracted' && this.dis && this.dis.type === 'phone') { aR = 2.4; }
      if ((this.state === 'alert' || this.state === 'helping') && !this.path.length) { aR = 1.4; }
      if (this.state === 'distracted' && this.dis && this.dis.type === 'question') { aR = 1.6 + Math.sin(this.stateT * 6) * 0.15; }
      if (this.state === 'caught') { aR = 2.8 + Math.sin(this.stateT * 12) * 0.2; }
      c.armL.rotation.x = U.lerp(c.armL.rotation.x, aL, dt * 8);
      c.armR.rotation.x = U.lerp(c.armR.rotation.x, aR, dt * 8);
    }
    // Balancement des épaules en marchant ; l'ombre reste au sol même assis
    c.group.rotation.z = U.lerp(c.group.rotation.z, this.moving ? Math.sin(this.walkPhase) * 0.055 : 0, Math.min(1, dt * 8));
    const br = 1 + Math.sin(this.stateT * 1.7) * 0.01;
    c.body.scale.set(1, br, 1);
    c.shadow.position.y = 0.014 + this.sitAmt * 0.32;
    c.group.position.set(this.pos.x, y, this.pos.z);
    c.group.rotation.y = this.bodyYaw;
    c.setSquint(this.squint);
  }
  _updateCones() {
    const g = this.game, s = g.susp.get(this);
    const y = g.room.floorY(this.pos.z) + 0.03;
    const r = Math.max(0.3, this.range * this.rangeFactor);
    this.cone.position.set(this.pos.x, y, this.pos.z);
    this.cone.rotation.y = this.gazeYaw;
    this.cone.scale.set(r, 1, r);
    let col = 0x3ddc84;
    if (this.state === 'suspicious' || this.state === 'alert' || this.state === 'sweep' || s >= g.level.suspAt) col = 0xffa630;
    if (this.seeingCheat || this.state === 'caught') col = 0xff3b3b;
    this.cone.material.color.setHex(col);
    this.cone.material.opacity = this.seeingCheat ? 0.42 : this.rangeFactor < 0.3 ? 0.14 : 0.28;
    if (this.rearCone) {
      this.rearCone.position.copy(this.cone.position);
      this.rearCone.rotation.y = this.gazeYaw + Math.PI;
      this.rearCone.scale.set(this.rearRange, 1, this.rearRange);
      this.rearCone.material.color.setHex(this.seeingCheat ? 0xff3b3b : 0xb084ff);
    }
  }
};

/* =========================================================================
   Caméra de surveillance (bac blanc) : balaie la salle, signale aux surveillants
   ========================================================================= */
AS.SecurityCamera = class {
  constructor(game) {
    const R = game.room;
    this.game = game; this.isCamera = true; this.name = 'Caméra';
    this.mount = R.cameraMount.clone();
    this.pos = new THREE.Vector3(this.mount.x, 0, this.mount.z);
    this.baseYaw = AS.U.yawTo(this.pos, new THREE.Vector3(0, 0, (R.frontZ + R.backZ) / 2));
    this.gazeYaw = this.baseYaw; this.range = 15; this.fov = (26 * Math.PI) / 180;
    this.sharpness = 0.45; this.t = 0; this.seeingCheat = false;
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.36), AS.MatF(0xeeeeee)));
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 10), AS.MatF(0x111111));
    lens.rotation.x = Math.PI / 2; lens.position.z = -0.2; grp.add(lens);
    this.ledM = new THREE.MeshBasicMaterial({ color: 0xff0000 });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 5), this.ledM); led.position.set(0.07, 0.06, -0.18); grp.add(led);
    grp.position.copy(this.mount); game.scene.add(grp); this.mesh = grp;
    const geo = new THREE.CircleGeometry(1, 24, Math.PI / 2 - this.fov / 2, this.fov); geo.rotateX(-Math.PI / 2);
    this.cone = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x4cc9f0, transparent: true, opacity: 0.16, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
    this.cone.renderOrder = 4; game.scene.add(this.cone);
    this.cone.scale.set(this.range, 1, this.range);
  }
  canSee(p) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z, d = Math.hypot(dx, dz);
    return d < this.range && Math.abs(AS.U.angleDiff(this.gazeYaw, Math.atan2(-dx, -dz))) < this.fov / 2;
  }
  update(dt) {
    this.t += dt;
    this.gazeYaw = this.baseYaw + Math.sin(this.t * 0.32) * 0.8;
    this.mesh.rotation.set(-0.45, this.gazeYaw, 0, 'YXZ');
    this.cone.position.set(this.pos.x, 0.04, this.pos.z);
    this.cone.rotation.y = this.gazeYaw;
    this.cone.material.color.setHex(this.seeingCheat ? 0xff3b3b : 0x4cc9f0);
    this.ledM.color.setHex(Math.sin(this.t * 6) > 0 || this.seeingCheat ? 0xff0000 : 0x330000);
  }
};
