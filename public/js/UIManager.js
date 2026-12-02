/* =========================================================================
   UIManager.js — tout ce qui est HTML par-dessus la 3D
   -------------------------------------------------------------------------
   HUD (suspicion, chrono, copie, inventaire), bulles comiques au-dessus des
   personnages, onomatopées, menus (principal, briefing, pause, fin de partie),
   copie notée au stylo rouge, classement des meilleurs scores.
   ========================================================================= */
window.AS = window.AS || {};

AS.ANSWERS = {
  1: ['x = 5', '(x + 2)² = x² + 4x + 4', '1/2 + 1/3 = 5/6', 'Bonus : 42'],
  2: ['14 juillet 1789', 'Un révolutionnaire (la Terreur)', 'Les droits de l’homme et du citoyen', 'Bonus : Louis XVI'],
  3: ['I = U / R = 3 A', 'P = 12 × 3 = 36 W', 'Diffusion de la lumière', 'Bonus : Ohm'],
  4: ['Intro : « Tricher, est-ce se mentir ? »', 'I. Le regard des autres', 'II. La conscience morale', 'Conclusion : ça dépend…'],
  5: ['Réponse A', 'Réponse C', 'Réponse B, évidemment', 'Mme la Proviseure est formidable'],
};

/** Sur mobile, les touches clavier citées dans les textes deviennent les noms des boutons. */
AS.TOUCH_KEYS = {
  'Clic gauche': 'TRICHER', 'Clic': 'TRICHER', 'Clic droit': 'CACHER', 'R': 'CACHER', 'Espace': 'ÉCRIRE',
  'Q': '◀', 'D': '▶', 'S': '⬇ Sous', 'Z': 'ZOOM', 'F': '✋ Main', '1': 'Gomme', '2': 'Livre', '3': 'Atchoum', '4': 'Papier', 'E': 'TRICHER',
  'Maj': 'Discret', 'Échap': '⏸',
};
AS.touchify = function (s) {
  if (!AS.Input.touch || !s) return s;
  const K = AS.TOUCH_KEYS;
  return String(s)
    .replace(/<kbd>([^<]+)<\/kbd>/g, (m, k) => '<kbd>' + (K[k] || k) + '</kbd>')
    .replace(/\[([^\]]+)\]/g, (m, k) => '[' + (K[k] || k) + ']');
};

AS.UIManager = class {
  constructor(game) {
    this.g = game;
    this.$ = (id) => document.getElementById(id);
    this.layer = this.$('world-layer');
    this.bubbles = []; this.headbars = []; this.texts = [];
    this._v = new THREE.Vector3();
    this._bind();
    this._renderSoundBtn();
    this._renderTouchMode();
  }
  /** Textes qui changent entre clavier/souris et tactile */
  _renderTouchMode() {
    const t = AS.Input.touch;
    this.$('fine-text').textContent = t ? 'Mode tactile : tiens ton téléphone à l’horizontale.' : 'Jeu prévu pour clavier + souris.';
    this.$('btn-touch').textContent = t ? 'Passer en clavier + souris' : 'Passer en mode tactile';
    this.$('exposed').innerHTML = AS.touchify('Antisèche sortie ! <kbd>R</kbd> pour cacher');
  }

  /* ---------- Boutons ---------- */
  _bind() {
    const on = (id, fn) => { const el = this.$(id); if (el) el.addEventListener('click', (e) => { AS.Audio.init(); AS.Audio.play('click'); fn(e); }); };
    const g = this.g;
    on('btn-help', () => this.showScreen('help'));
    on('btn-help-close', () => this.showScreen('menu'));
    on('btn-board', () => { this._renderBoard(); this.showScreen('scores'); });
    on('btn-scores-close', () => this.showScreen('menu'));
    on('btn-sound', () => this._toggleSound());
    on('btn-pause-sound', () => this._toggleSound());
    on('btn-touch', () => {
      if (AS.Input.touch) AS.Input.disableTouch(); else AS.Input.initTouch();
      this._renderTouchMode();
    });
    const qb = this.$('qte-btn');
    if (qb) qb.addEventListener('pointerdown', (e) => { e.preventDefault(); g.qtePress(); });
    on('btn-unlock', () => { g.save.unlocked = AS.LEVELS.length; g.persist(); this.renderLevels(); });
    on('btn-start', () => g.beginPlay());
    on('btn-brief-back', () => g.toMenu());
    on('btn-resume', () => g.resume());
    on('btn-restart', () => g.startLevel(g.level.id));
    on('btn-quit', () => g.toMenu());
    on('btn-retry', () => g.startLevel(g.level.id));
    on('btn-next', () => g.startLevel(g.level.id + 1));
    on('btn-menu', () => g.toMenu());
    on('btn-save', () => {
      const inp = this.$('name-input');
      const name = (inp.value || '').trim().slice(0, 16) || 'Anonyme';
      g.saveScore(name, this._lastResult);
      this.$('name-entry').hidden = true;
      this.$('end-name').textContent = name;
      this._renderLevelBoard(this._lastResult.level.id);
    });
  }
  _toggleSound() {
    const g = this.g;
    g.save.muted = !g.save.muted; g.persist();
    AS.Audio.setMuted(g.save.muted);
    this._renderSoundBtn();
  }
  _renderSoundBtn() {
    const t = this.g.save.muted ? 'Son : coupé' : 'Son : activé';
    ['btn-sound', 'btn-pause-sound'].forEach((id) => { const el = this.$(id); if (el) el.textContent = t; });
  }

  /* ---------- Écrans ---------- */
  showScreen(id) {
    document.querySelectorAll('.screen').forEach((s) => { s.hidden = s.id !== id; });
  }
  showMenu() {
    this.hideHUD();
    this.renderLevels();
    this.showScreen('menu');
  }
  renderLevels() {
    const g = this.g, wrap = this.$('level-list');
    wrap.innerHTML = '';
    AS.LEVELS.forEach((L) => {
      const locked = L.id > g.save.unlocked;
      const best = g.save.best[L.id];
      const b = document.createElement('button');
      b.className = 'level-card' + (locked ? ' locked' : '');
      b.id = 'level-' + L.id;
      b.disabled = locked;
      const stars = [1, 2, 3].map((i) => `<span class="${best && best.stars >= i ? 'on' : ''}">★</span>`).join('');
      b.innerHTML = `
        <span class="lv-num">${L.id}</span>
        <span class="lv-tag">${L.tag}</span>
        <span class="lv-title">${L.title}</span>
        <span class="lv-teacher">${L.teachers.map((t) => t.name).join(' & ')}${L.camera ? ' + caméra' : ''}</span>
        <span class="lv-foot"><span class="stars">${stars}</span><span class="lv-best">${locked ? 'Verrouillé' : best ? 'Record : ' + AS.U.fmtNote(best.note) + '/20' + (best.fantome ? ' · Fantôme' : '') : AS.U.fmtTime(L.duration) + ' min'}</span></span>`;
      if (!locked) b.addEventListener('click', () => { AS.Audio.init(); AS.Audio.play('click'); g.startLevel(L.id); });
      wrap.appendChild(b);
    });
  }
  showBriefing(L) {
    this.hideHUD();
    const prev = L.id > 1 ? AS.LEVELS[L.id - 2].spots : [];
    const fresh = L.spots.filter((s) => !prev.includes(s));
    this.$('brief-num').textContent = 'Niveau ' + L.id + ' · ' + L.tag;
    this.$('brief-title').textContent = L.title;
    this.$('brief-desc').textContent = L.desc;
    this.$('brief-meta').innerHTML = `
      <li><b>Surveillance :</b> ${L.teachers.map((t) => t.name).join(' et ')}${L.camera ? ', plus une caméra' : ''}</li>
      <li><b>Durée :</b> ${AS.U.fmtTime(L.duration)} min</li>
      <li><b>Diversions :</b> ${L.items.gomme} gommes, ${L.items.livre} livre, ${L.items.eternuer} éternuements</li>`;
    this.$('brief-defis').innerHTML = (L.defis || []).map((id) => `<li>${AS.DEFIS[id].text}</li>`).join('');
    // Choix de la cachette de l'antisèche
    const box = this.$('brief-hides');
    box.innerHTML = '';
    Object.keys(AS.HIDES).forEach((id) => {
      const h = AS.HIDES[id], d = AS.SPOT_DEFS[id], on = this.g.hide === id;
      const b = document.createElement('button');
      b.className = 'hide-card' + (on ? ' on' : ''); b.id = 'hide-' + id; b.setAttribute('aria-pressed', on);
      b.innerHTML = `<b>${h.label}</b><span class="plus">+ ${h.bonus}</span><span class="minus">− ${h.risk}</span><i>${Math.round(d.cap * 100)} % de réponses · ${Math.round(d.cap / d.rate)} s de lecture</i>`;
      b.addEventListener('click', () => {
        AS.Audio.init(); AS.Audio.play('click');
        this.g.save.hide = id; this.g.persist();
        this.g.startLevel(L.id);
        const again = this.$('hide-' + id); if (again) again.focus({ preventScroll: true });
      });
      box.appendChild(b);
    });
    this.$('brief-spots').innerHTML = L.spots.map((s) => {
      const d = AS.SPOT_DEFS[s];
      const risk = d.exposure >= 0.8 ? 'Très risqué' : d.exposure >= 0.45 ? 'Risqué' : d.exposure > 0 ? 'Discret' : 'Échange';
      return `<li class="${fresh.includes(s) && L.id > 1 ? 'new' : ''}"><b>${d.name}</b>${fresh.includes(s) && L.id > 1 ? ' <em>nouveau</em>' : ''}<span>${AS.SPOT_INFO[s]}</span><i class="risk r${Math.round(d.exposure * 3)}">${risk}${d.cap ? ' · ' + Math.round(d.cap * 100) + ' %' : ''}</i></li>`;
    }).join('');
    this.showScreen('briefing');
  }
  showHUD() {
    this.showScreen(null);
    this.$('hud').hidden = false;
    document.body.classList.add('playing');
    this.$('hud-subject').textContent = this.g.level.title;
    this._renderTouchMode();
    this._renderInv();
  }
  hideHUD() { this.$('hud').hidden = true; document.body.classList.remove('playing'); this.hideHint(); }
  showPause() { this.$('pause-sub').textContent = this.g.level.title + ' · ' + AS.U.fmtTime(this.g.level.duration - this.g.time) + ' restantes'; this.showScreen('pause'); }
  hidePause() { this.showScreen(null); }

  /* ---------- HUD ---------- */
  _renderInv() {
    const it = this.g.items;
    this.$('inv').innerHTML = `
      <span class="${it.gomme ? '' : 'empty'}"><kbd>1</kbd> Gomme ×${it.gomme}</span>
      <span class="${it.livre ? '' : 'empty'}"><kbd>2</kbd> Livre ×${it.livre}</span>
      <span class="${it.eternuer ? '' : 'empty'}"><kbd>3</kbd> Éternuer ×${it.eternuer}</span>
      <span class="${this.g.cheat.exchanges < 3 ? '' : 'empty'}"><kbd>4</kbd> Papier ×${Math.max(0, 3 - this.g.cheat.exchanges)}</span>`;
    // Boutons tactiles : on affiche les quantités restantes
    const set = (id, txt, n) => { const b = this.$(id); if (b) { b.textContent = txt; b.classList.toggle('empty', n === 0); } };
    set('tb-d1', 'Gomme ×' + it.gomme, it.gomme);
    set('tb-d2', 'Livre ×' + it.livre, it.livre);
    set('tb-d3', 'Atchoum ×' + it.eternuer, it.eternuer);
    const pl = Math.max(0, 3 - this.g.cheat.exchanges);
    set('tb-d4', 'Papier ×' + pl, pl);
    set('tb-hand', this.g.handUsed ? '✋ Utilisé' : '✋ Main', this.g.handUsed ? 0 : 1);
  }
  updateHUD() {
    const g = this.g, U = AS.U, L = g.level;
    const m = g.susp.max, top = g.susp.top;
    const sf = this.$('susp-fill');
    sf.style.width = m.toFixed(1) + '%';
    sf.className = m >= L.alertAt ? 'hot' : m >= L.suspAt ? 'warm' : m > 30 ? 'mild' : '';
    this.$('susp-pct').textContent = Math.round(m) + ' %';
    this.$('susp-name').textContent = 'Suspicion · ' + (top ? top.name : '');
    const rem = L.duration - g.time;
    const tm = this.$('hud-timer');
    tm.textContent = U.fmtTime(rem);
    tm.classList.toggle('urgent', rem < 30);
    // Copie : barre claire = réponses trouvées, barre pleine = réponses recopiées (notées)
    const found = g.cheat.progress, wr = g.cheat.written;
    this.$('copy-found').style.width = (found * 100).toFixed(1) + '%';
    this.$('copy-fill').style.width = (wr * 100).toFixed(1) + '%';
    const toWrite = found - wr > 0.02;
    this.$('copy-label').innerHTML = toWrite ? 'Ta copie · <b class="towrite">' + (AS.Input.touch ? 'ÉCRIRE' : 'Espace') + ' pour recopier ' + Math.round((found - wr) * 100) + ' %</b>' : 'Ta copie';
    this.$('copy-pct').textContent = 'Trouvé ' + Math.round(found * 100) + ' % · écrit ' + Math.round(wr * 100) + ' % · ≈ ' + U.fmtNote(Math.min(20, 3 + 17 * wr + g.defisDone.size * 0.5)) + '/20';
    // Défis
    const dk = [...g.defisDone].join(',');
    if (this._defKey !== dk + L.id) {
      this._defKey = dk + L.id;
      this.$('defis').innerHTML = '<b>Défis</b>' + (L.defis || []).map((id) => `<span class="${g.defisDone.has(id) ? 'done' : ''}">${AS.DEFIS[id].text}</span>`).join('');
    }
    // Stress
    const sb = this.$('stress-fill');
    sb.style.width = (g.stress * 100).toFixed(0) + '%';
    sb.className = g.stress > 0.75 ? 'hot' : g.stress > 0.5 ? 'warm' : '';
    this.$('stress-pct').textContent = g.stress > 0.5 ? 'tu trembles · triche à ' + Math.round(g.stressFactor * 100) + ' %' : Math.round(g.stress * 100) + ' %';
    // Contrôle des trousses
    if (g.qte) {
      this.$('qte-time').style.width = Math.max(0, (g.qte.left / g.qte.max) * 100).toFixed(1) + '%';
      this.$('qte-fill').style.width = Math.min(100, (g.qte.count / g.qte.need) * 100).toFixed(0) + '%';
    }
    // Interrogation : compte à rebours
    if (g.dialog) this.$('dlg-time').style.width = Math.max(0, (g.dialog.left / g.dialog.max) * 100).toFixed(1) + '%';
    this.$('ghost').classList.toggle('lost', g.susp.maxEver > 30);

    // Invite au centre de l'écran
    const P = g.player, C = g.cheat, t = P.target;
    let html = '';
    if (C.active) {
      const st = C.spots[C.active];
      html = `<span class="reading">${st.def.verb === 'Copier' ? 'Copie' : 'Lecture'} en cours… ${Math.round((st.remaining / st.def.cap) * 100)} % restant</span>`;
    } else if (t) {
      const st = C.spots[t], why = C.canUse(t);
      if (why === '') html = `<kbd>${AS.Input.locked ? 'Clic' : 'Clic'}</kbd> ${st.def.verb} ${st.def.label}` + (st.def.cap ? ` <small>(${Math.round((st.remaining / st.def.cap) * 100)} %)</small>` : '');
      else if (why !== 'none') html = `<span class="why">${why}</span>`;
    } else if (P.writing) html = C.copying ? '<span class="reading">Tu recopies tes réponses…</span>' : '<span class="reading">Tu fais semblant d’écrire…</span>';
    else if (P.zoom > 0.5) html = '<span class="why">Tu plisses les yeux…</span>';
    html = AS.touchify(html);
    const pr = this.$('prompt');
    if (pr._h !== html) { pr.innerHTML = html; pr._h = html; }
    this.$('crosshair').classList.toggle('on', !!t);
    this.$('exposed').hidden = !(C.anythingOut && !C.active);
    const mk = this.$('mask');
    mk.hidden = g.maskT <= 0;
    if (g.maskT > 0) mk.textContent = 'Bruits couverts · ' + Math.ceil(g.maskT) + ' s';
    const vg = this.$('vignette');
    vg.style.opacity = Math.max(g.anySeeing ? 0.9 : 0, g.closeness * 0.6).toFixed(2);
    vg.classList.toggle('seen', !!g.anySeeing);
    const ik = JSON.stringify(g.items) + g.handUsed + g.cheat.exchanges;
    if (this._invKey !== ik) { this._invKey = ik; this._renderInv(); }
  }
  showDialog(d) {
    this.$('dlg-who').textContent = d.teacher.name + ' t’interroge !';
    this.$('dlg-q').textContent = '« ' + d.q.q + ' »';
    const box = this.$('dlg-answers');
    box.innerHTML = '';
    d.answers.forEach((a, i) => {
      const b = document.createElement('button');
      b.className = 'dlg-btn'; b.id = 'dlg-a' + i;
      b.innerHTML = `<kbd>${i + 1}</kbd> ${a[0]}`;
      b.addEventListener('click', () => this.g.answerDialog(i));
      box.appendChild(b);
    });
    this.$('dialog').hidden = false;
  }
  showQte(q) {
    this.$('qte-text').innerHTML = AS.touchify('Cache ton antisèche (' + AS.HIDES[this.g.hide].label.toLowerCase() + ') ! Appuie vite sur <kbd>E</kbd> ou clique !');
    this.$('qte-btn').textContent = 'CACHER !';
    this.$('qte-fill').style.width = '0%';
    this.$('qte').hidden = false;
  }
  bumpQte() { const b = this.$('qte-btn'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
  hideQte() { this.$('qte').hidden = true; }
  hideDialog() { this.$('dialog').hidden = true; }
  showHint(html) { const h = this.$('hint'); h.innerHTML = AS.touchify(html); h.hidden = false; h.classList.remove('pop'); void h.offsetWidth; h.classList.add('pop'); }
  hideHint() { this.$('hint').hidden = true; }
  toast(text) {
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = AS.touchify(text);
    this.$('toasts').appendChild(t);
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3200);
  }

  /* ---------- Éléments ancrés dans la 3D ---------- */
  bubble(anchor, text, dur = 2, cls = '', yOff = 0.45) {
    for (const b of this.bubbles) if (b.anchor === anchor) b.life = Math.min(b.life, 0.05);
    const el = document.createElement('div');
    el.className = 'bubble ' + cls;
    el.textContent = text;
    this.layer.appendChild(el);
    this.bubbles.push({ el, anchor, yOff, life: dur });
  }
  worldText(pos, text) {
    const el = document.createElement('div');
    el.className = 'onoma';
    el.textContent = text;
    this.layer.appendChild(el);
    this.texts.push({ el, pos: pos.clone(), life: 1.3, max: 1.3 });
  }
  addHeadBar(t) {
    const el = document.createElement('div');
    el.className = 'headbar';
    el.innerHTML = `<em>!</em><span>${t.name}<u></u></span><i><b></b></i>`;
    this.layer.appendChild(el);
    this.headbars.push({ el, t, fill: el.querySelector('b'), bang: el.querySelector('em'), mem: el.querySelector('u'), m: -1 });
  }
  clearWorld() {
    this.layer.innerHTML = '';
    this.bubbles = []; this.headbars = []; this.texts = [];
  }
  /** Projette un point 3D à l'écran. Renvoie null s'il est derrière la caméra. */
  _project(v, cam) {
    v.project(cam);
    if (v.z > 1 || v.z < -1) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }
  updateWorld(dt, cam) {
    const v = this._v, g = this.g;
    cam.updateMatrixWorld();
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.life -= dt;
      if (b.life <= 0) { b.el.remove(); this.bubbles.splice(i, 1); continue; }
      if (b.anchor.isObject3D) b.anchor.getWorldPosition(v); else v.copy(b.anchor);
      v.y += b.yOff;
      const s = this._project(v, cam);
      if (!s) { b.el.style.display = 'none'; continue; }
      b.el.style.display = '';
      b.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
      b.el.style.opacity = Math.min(1, b.life * 4).toFixed(2);
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      if (t.life <= 0) { t.el.remove(); this.texts.splice(i, 1); continue; }
      v.copy(t.pos); v.y += (t.max - t.life) * 0.35;
      const s = this._project(v, cam);
      if (!s) { t.el.style.display = 'none'; continue; }
      t.el.style.display = '';
      t.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -50%) rotate(-6deg)`;
      t.el.style.opacity = Math.min(1, t.life * 2.5).toFixed(2);
    }
    const showBars = g.state === 'playing';
    for (const h of this.headbars) {
      if (!showBars) { h.el.style.display = 'none'; continue; }
      h.t.char.head.getWorldPosition(v); v.y += 0.62;
      const s = this._project(v, cam);
      if (!s) { h.el.style.display = 'none'; continue; }
      const val = g.susp.get(h.t);
      h.el.style.display = '';
      h.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
      h.fill.style.width = val.toFixed(0) + '%';
      // Le « ! » grossit avec la méfiance
      const wary = h.t.state === 'suspicious' || h.t.state === 'alert';
      const k = Math.max(wary ? 0.45 : 0, Math.min(1, Math.max(0, val - 20) / 80));
      h.bang.style.opacity = k > 0 ? 1 : 0;
      h.bang.style.transform = 'scale(' + (0.6 + k * 1.6).toFixed(2) + ')';
      // Mémoire : il regarde plus souvent vers toi
      if (h.m !== h.t.memory) { h.m = h.t.memory; h.mem.textContent = h.m ? ' · se méfie de toi ×' + h.m : ''; }
      h.fill.className = val >= g.level.alertAt ? 'hot' : val >= g.level.suspAt ? 'warm' : '';
    }
  }

  /* ---------- Fin de partie : la copie notée au stylo rouge ---------- */
  showEnd(r) {
    const U = AS.U, g = this.g, L = r.level;
    this._lastResult = r;
    this.hideHUD();
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const name = g.save.name || '';
    let comment;
    if (r.caught) comment = 'FRAUDE ! Tu viens me voir à la fin du cours !';
    else if (r.note >= 18) comment = 'Excellent… étonnamment excellent.';
    else if (r.note >= 15) comment = 'Très bien. Ces réponses me rappellent quelqu’un…';
    else if (r.note >= 12) comment = 'Bien. Des progrès !';
    else if (r.note >= 10) comment = 'Juste la moyenne. Peut mieux faire.';
    else comment = 'Insuffisant. Il faudrait réviser… ou tricher mieux.';
    const ans = AS.ANSWERS[L.id] || [];
    const good = Math.round(r.progress * ans.length);
    const lines = ans.map((a, i) => `<li><span class="hand">${i + 1}) ${r.caught && i > 1 ? '' : esc(a)}</span>${r.caught ? '' : `<b class="mark">${i < good ? '✓' : '✗'}</b>`}</li>`).join('');
    const inner = `
      <div class="paper-head">
        <div><span class="lbl">Nom :</span> <span class="hand" id="end-name">${esc(name) || '…'}</span></div>
        <div><span class="lbl">Matière :</span> <span class="hand">${esc(L.subject)}</span></div>
      </div>
      <h2 class="paper-title">${esc(L.title)}</h2>
      <div class="grade${r.caught ? ' zero' : ''}"><span>${U.fmtNote(r.note)}</span><small>/20</small></div>
      <ol class="answers">${lines}</ol>
      <p class="red-comment">${comment}${r.fantome ? '<br>Copie d’une discrétion remarquable.' : ''}</p>
      ${r.fantome ? '<div class="stamp">Fantôme<small>+2 pts</small></div>' : ''}`;
    const paper = this.$('end-paper');
    paper.classList.toggle('torn', r.caught);
    paper.innerHTML = r.caught ? `<div class="half left">${inner}</div><div class="half right" aria-hidden="true">${inner}</div>` : inner;
    this.$('end-stars').innerHTML = [1, 2, 3].map((i) => `<span class="${r.stars >= i ? 'on' : ''}">★</span>`).join('');
    this.$('end-stats').textContent = r.caught
      ? `Attrapé·e par ${r.by ? r.by.name : 'le prof'} · copie écrite à ${Math.round(r.progress * 100)} %`
      : `Réponses trouvées ${Math.round(r.found * 100)} % · recopiées ${Math.round(r.progress * 100)} % · suspicion max ${Math.round(r.maxSusp)} %` + (r.fantome ? ' · Fantôme +2' : '');
    this.$('end-defis').innerHTML = (r.defis || []).map((d) => `<li class="${d.done ? 'done' : ''}">${d.text}<b>${d.done ? '+0,5' : '—'}</b></li>`).join('');
    this.$('name-entry').hidden = r.caught;
    this.$('name-input').value = name;
    const next = this.$('btn-next');
    next.hidden = !(L.id < AS.LEVELS.length && L.id + 1 <= g.save.unlocked);
    this._renderLevelBoard(L.id);
    this.showScreen('end');
  }
  _renderLevelBoard(id) {
    const list = this.g.save.board[id] || [];
    this.$('end-board').innerHTML = list.length
      ? '<h3>Meilleurs scores</h3><ol>' + list.map((e) => `<li><span>${e.name.replace(/[<>&]/g, '')}</span><b>${AS.U.fmtNote(e.note)}/20</b>${e.fantome ? '<i>Fantôme</i>' : ''}</li>`).join('') + '</ol>'
      : '<h3>Meilleurs scores</h3><p class="muted">Aucun score enregistré pour ce niveau.</p>';
  }
  _renderBoard() {
    const g = this.g;
    this.$('scores-list').innerHTML = AS.LEVELS.map((L) => {
      const list = g.save.board[L.id] || [];
      return `<section><h3>${L.id}. ${L.title}</h3>` + (list.length
        ? '<ol>' + list.map((e) => `<li><span>${e.name.replace(/[<>&]/g, '')}</span><b>${AS.U.fmtNote(e.note)}/20</b>${e.fantome ? '<i>Fantôme</i>' : ''}</li>`).join('') + '</ol>'
        : '<p class="muted">Pas encore de score.</p>') + '</section>';
    }).join('');
  }
};
