/* =========================================================================
   NPCBehavior.js — les autres élèves et leurs petites manies
   -------------------------------------------------------------------------
   Rôles :
     premier     premier de la classe, à ta gauche : bon pour copier,
                 mais il cache sa feuille s'il te voit te pencher trop longtemps
     relais      juste derrière toi : fait passer les papiers de table en table
     complice    2 rangs derrière toi : accepte tes papiers et répond
     rapporteur  devant toi : se retourne parfois… et lève la main s'il te voit !
     dormeur     dort (« Zzz »), ronfle → distraction
     maladroit   fait tomber sa trousse → distraction
     normal      écrit, se gratte la tête, soupire…
   ========================================================================= */
window.AS = window.AS || {};

AS.Student = class {
  constructor(game, seat, role) {
    const U = AS.U;
    this.game = game; this.seat = seat; this.role = role;
    const look = AS.randomStudentLook();
    if (role === 'premier') Object.assign(look, { glasses: true, hairStyle: 'short', shirt: 0xffffff, tie: 0x1d3557 });
    if (role === 'rapporteur') Object.assign(look, { hairStyle: 'pony', shirt: 0xf72585 });
    if (role === 'complice') Object.assign(look, { hairStyle: 'spiky', shirt: 0xff7f11 });
    this.char = AS.makeCharacter(look);
    this.char.group.position.set(seat.x, seat.y, seat.z + 0.5);
    game.scene.add(this.char.group);
    this.t = U.rand(0, 10);
    this.headYawT = 0; this.headPitchT = -0.35; this.bodyYawT = 0;
    this.fidgetT = U.rand(2, 8);
    this.chatT = U.rand(15, 45);
    this.armRaise = 0;
    this.state = 'idle';
    this.timer = 0;

    if (role === 'premier') {
      this.notice = 0; this.coverT = 0;
      // Livre dressé comme un mur entre lui et toi quand il cache sa copie
      this.wall = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.26, 0.3), AS.MatF(0xc1121f));
      this.wall.position.set(seat.x + 0.2, seat.y + 0.755 + 0.13, seat.z + 0.03);
      this.wall.scale.y = 0.01; this.wall.visible = false;
      game.scene.add(this.wall);
      game.room.blockers.push(this.wall);
    }
    if (role === 'rapporteur') { this.state = 'front'; this.timer = U.rand(...game.level.rapporteurEvery); }
    if (role === 'dormeur') { this.headPitchT = -0.9; this.zzT = U.rand(1, 4); this.awakeT = 0; }
  }

  get headPos() { return this.char.head.getWorldPosition(new THREE.Vector3()); }
  get covering() { return this.coverT > 0; }
  bubble(text, dur = 2, cls = '') { this.game.ui.bubble(this.char.head, text, dur, cls, 0.45); }
  _vol() { return AS.U.clamp(1.4 - AS.U.dist2D(this.char.group.position, this.game.player.headPos) / 8, 0.08, 1); }

  update(dt) {
    const U = AS.U, g = this.game, c = this.char;
    this.t += dt;
    // Petits mouvements d'ambiance
    this.fidgetT -= dt;
    if (this.fidgetT <= 0 && this.role !== 'dormeur') {
      this.fidgetT = U.rand(2, 7);
      this.headYawT = U.rand(-0.35, 0.35);
      this.headPitchT = U.rand(-0.5, -0.15);
    }
    // Respiration : le corps se gonfle très légèrement
    const br = 1 + Math.sin(this.t * 1.9) * 0.012;
    c.body.scale.set(1, br, 1 + (br - 1) * 1.5);
    // Écrit par petites rafales, puis réfléchit (le stylo s'arrête)
    const writes = Math.sin(this.t * 0.6 + this.seat.x * 3) > -0.35;
    let armR = 1.1 + (writes ? Math.sin(this.t * 9) * 0.07 : 0);
    let armL = 1.0;
    switch (this.role) {
      case 'premier': this._premier(dt); break;
      case 'complice': armR = this._complice(dt, armR); break;
      case 'rapporteur': armR = this._rapporteur(dt, armR); break;
      case 'dormeur': this._dormeur(dt); armR = armL = 1.35; break;
      case 'relais': this._chatter(dt); break;
      default: this._chatter(dt);
    }
    if (this.armRaise > 0) { this.armRaise -= dt; armR = 3.0 + Math.sin(this.t * 14) * 0.15; }
    c.armR.rotation.x = U.lerp(c.armR.rotation.x, armR, Math.min(1, dt * 8));
    c.armL.rotation.x = U.lerp(c.armL.rotation.x, armL, Math.min(1, dt * 8));
    c.head.rotation.y = U.lerp(c.head.rotation.y, this.headYawT, Math.min(1, dt * 4));
    c.head.rotation.x = U.lerp(c.head.rotation.x, this.headPitchT, Math.min(1, dt * 4));
    c.group.rotation.y = U.lerp(c.group.rotation.y, this.bodyYawT, Math.min(1, dt * 5));
  }

  /* ---------- Rôles ---------- */
  _chatter(dt) {
    this.chatT -= dt;
    if (this.chatT <= 0) {
      this.chatT = AS.U.rand(20, 50);
      this.bubble(AS.U.pick(['Euh…', 'C’est quoi la 3 ?', 'Pfff…', 'Hmm…', '*soupir*', 'J’ai pas révisé…', '?!']), 1.8);
    }
  }
  _premier(dt) {
    const P = this.game.player, U = AS.U;
    const leaning = P.lean < -0.4;
    if (leaning) this.notice += dt * this.game.level.premierNotice;
    else this.notice = Math.max(0, this.notice - dt * 0.3);
    if (this.coverT <= 0) {
      if (this.notice > 1.8) {
        this.coverT = U.rand(6, 9); this.notice = 0;
        this.bubble(U.pick(['Eh ! Copie pas !', 'C’est MA copie !', 'Pas touche !']), 2, 'huh');
        this.headYawT = -0.9;
      } else if (Math.random() < dt * 0.025) {
        this.coverT = U.rand(3, 5); // il cache sa feuille de temps en temps, par principe
      }
    } else {
      this.coverT -= dt;
      if (this.coverT <= 0) this.headYawT = 0;
    }
    const target = this.coverT > 0 ? 1 : 0.01;
    this.wall.scale.y = U.approach(this.wall.scale.y, target, dt * 5);
    this.wall.visible = this.wall.scale.y > 0.02;
  }
  _complice(dt, armR) {
    const U = AS.U, g = this.game;
    this.timer -= dt;
    switch (this.state) {
      case 'idle':
        if (Math.random() < dt * 0.05) this.headYawT = 0.8; // jette un œil vers toi
        this._chatter(dt);
        return armR;
      case 'incoming': return armR;
      case 'writing':
        this.headPitchT = -0.5; this.headYawT = 0;
        if (this.timer <= 0) { this.state = 'waiting'; this.calmT = 0; }
        return 1.1 + Math.sin(this.t * 18) * 0.15; // écrit très vite
      case 'waiting': {
        // Malin : il attend que personne ne regarde dans sa direction
        const seen = g.watchers.some((w) => w.canSee(this.char.group.position));
        this.headYawT = 0.6;
        // calmT = depuis combien de temps personne ne le regarde
        if (!seen) { this.calmT += dt; if (this.calmT > 0.6) { g.throwPaperBack(this); this.state = 'cooldown'; this.timer = 4; } }
        else this.calmT = 0;
        return armR;
      }
      case 'cooldown':
        if (this.timer <= 0) {
          if (g.cheat.exchanges >= 3) { this.state = 'tired'; this.bubble('J’ai plus d’encre !', 2); }
          else this.state = 'idle';
        }
        return armR;
      default: return armR;
    }
  }
  /** Appelé quand ton papier lui arrive */
  receive() {
    this.state = 'writing'; this.timer = AS.U.rand(5, 8);
    this.bubble(AS.U.pick(['OK, je t’écris ça…', 'Bien reçu !', 'Je m’en occupe.']), 2);
    AS.Audio.play('crumple', this._vol() * 0.6);
  }
  _rapporteur(dt, armR) {
    const U = AS.U, g = this.game, L = g.level;
    this.timer -= dt;
    switch (this.state) {
      case 'front':
        this.bodyYawT = 0;
        if (this.timer <= 0 && g.state === 'playing') { this.state = 'telegraph'; this.timer = 0.9; this.bubble('…', 1); }
        break;
      case 'telegraph': // il gigote avant de se retourner : ton signal !
        this.bodyYawT = Math.sin(this.t * 20) * 0.08;
        if (this.timer <= 0) { this.state = 'looking'; this.timer = U.rand(2.5, 3.5); this.bubble('👀', 1.2); }
        break;
      case 'looking': {
        const yaw = U.yawTo(this.char.group.position, g.player.headPos);
        this.bodyYawT = U.angleDiff(0, yaw) * 0.75; this.headYawT = U.angleDiff(this.bodyYawT, yaw); this.headPitchT = 0;
        if (Math.abs(this.char.group.rotation.y - this.bodyYawT) < 0.4 && g.getExposure() > 0.25) {
          // DÉNONCIATION !
          this.state = 'denounce'; this.timer = 3; this.armRaise = 3;
          const t = g.nearestTeacher(this.char.group.position);
          this.bubble((t ? t.title : 'Madame') + ' !!! Ça triche derrière !', 2.6, 'alert');
          AS.Audio.play('denounce');
          g.onDenounce(this);
        }
        if (this.timer <= 0) { this.state = 'front'; this.timer = U.rand(...L.rapporteurEvery); this.headYawT = 0; }
        break;
      }
      case 'denounce':
        this.bodyYawT = 0.3; this.headYawT = 0;
        if (this.timer <= 0) { this.state = 'front'; this.timer = U.rand(...L.rapporteurEvery) + 8; }
        break;
    }
    return armR;
  }
  _dormeur(dt) {
    const U = AS.U;
    if (this.awakeT > 0) { this.awakeT -= dt; this.headPitchT = -0.2; if (this.awakeT <= 0) this.bubble('…zz', 1.5); return; }
    // Dodeline : la tête tombe doucement, puis se redresse d'un coup
    const nod = (this.t % 3.2) / 3.2;
    this.headPitchT = nod < 0.8 ? -0.55 - nod * 0.6 : -0.5;
    this.headYawT = 0.3 + Math.sin(this.t * 0.8) * 0.12;
    this.zzT -= dt;
    if (this.zzT <= 0) { this.zzT = U.rand(4, 7); this.bubble('Zzz', 2, 'zzz'); }
  }
  snore() {
    this.bubble('ZZZZRRRR…', 2.5, 'zzz');
    AS.Audio.play('snore', this._vol() + 0.3);
  }
  wake() {
    this.awakeT = 12;
    this.bubble(AS.U.pick(['Hein ?! J’dormais pas !', 'Quoi ? C’est fini ?']), 2.2, 'huh');
  }
  drop() {
    this.bubble(AS.U.pick(['Oups !', 'Ah zut, ma trousse !', 'Pardon…']), 2);
    AS.Audio.play('thud', this._vol());
  }
  /** Touché par une gomme */
  hit() {
    const U = AS.U;
    AS.Audio.play('ouch', this._vol());
    if (this.role === 'rapporteur') {
      this.bubble('Aïe ! Qui a fait ça ?!', 2, 'huh');
      this.state = 'looking'; this.timer = 2.5;
    } else if (this.role === 'dormeur') {
      this.wake();
    } else {
      this.bubble(U.pick(['Aïe !', 'Hé !', 'Ouille !']), 1.6, 'huh');
      this.headYawT = U.pick([-1, 1]) * 0.9;
    }
  }
  /** Tourne la tête vers un bruit (purement visuel, c'est drôle) */
  lookAt(pos) {
    if (this.role === 'dormeur' && this.awakeT <= 0) return;
    if (this.role === 'rapporteur' && this.state !== 'front') return;
    const yaw = AS.U.yawTo(this.char.group.position, pos);
    this.headYawT = AS.U.clamp(AS.U.angleDiff(this.char.group.rotation.y, yaw), -1.3, 1.3);
    this.headPitchT = 0;
    this.fidgetT = 2;
  }
};
