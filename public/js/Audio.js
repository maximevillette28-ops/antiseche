/* =========================================================================
   Audio.js — musique jazzy procédurale + bruitages (Web Audio API)
   -------------------------------------------------------------------------
   Aucun fichier son : tout est synthétisé en temps réel.
   - AS.Audio.init()            à appeler après un clic (règle des navigateurs)
   - AS.Audio.startMusic()      lance la boucle « jazz d'infiltration »
   - AS.Audio.setIntensity(0-1) accélère la musique quand la suspicion monte
   - AS.Audio.play('creak', volume) joue un bruitage
   ========================================================================= */
window.AS = window.AS || {};

AS.Audio = (function () {
  const A = {
    ctx: null, master: null, music: null, sfx: null,
    muted: false, intensity: 0, musicOn: false,
    _timer: null, _next: 0, _step: 0, _noise: null,
  };
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  A.init = function () {
    if (A.ctx) { if (A.ctx.state === 'suspended') A.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    A.ctx = new AC();
    A.master = A.ctx.createGain();
    A.master.gain.value = A.muted ? 0 : 0.8;
    A.master.connect(A.ctx.destination);
    A.music = A.ctx.createGain(); A.music.gain.value = 0.42; A.music.connect(A.master);
    A.sfx = A.ctx.createGain(); A.sfx.gain.value = 0.9; A.sfx.connect(A.master);
    // Un tampon de bruit blanc réutilisé par tous les sons « bruités »
    const len = A.ctx.sampleRate * 2;
    const buf = A.ctx.createBuffer(1, len, A.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    A._noise = buf;
  };

  A.setMuted = function (m) {
    A.muted = m;
    if (A.master) A.master.gain.value = m ? 0 : 0.8;
  };
  A.setIntensity = function (x) { A.intensity = AS.U.clamp(x, 0, 1); };

  /* ---------- Primitives ---------- */
  function tone(type, freq, t, dur, vol, o = {}) {
    const c = A.ctx;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    const at = Math.min(o.attack || 0.005, dur * 0.8);
    vol = Math.max(0.0002, vol);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + at);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = osc;
    if (o.lp) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = o.lp;
      osc.connect(f); node = f;
    }
    node.connect(g); g.connect(o.dest || A.sfx);
    osc.start(t); osc.stop(t + dur + 0.05);
    return osc;
  }
  function noise(t, dur, vol, type, freq, q, dest) {
    const c = A.ctx;
    const s = c.createBufferSource(); s.buffer = A._noise;
    const f = c.createBiquadFilter();
    f.type = type || 'bandpass'; f.frequency.value = freq || 1000; f.Q.value = q || 1;
    const g = c.createGain();
    vol = Math.max(0.0002, vol);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || A.sfx);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
    return f;
  }

  /* ---------- Musique : grille Dm7 | Bb7 | A7 | Dm7 (ambiance film d'espion) ---------- */
  const BASS = [38, 41, 45, 47, 46, 45, 43, 44, 45, 49, 52, 39, 38, 40, 41, 37];
  const CHORDS = [[53, 57, 60, 64], [50, 53, 56, 58], [52, 55, 57, 61], [53, 57, 60, 64]];
  const MELO = [74, null, 72, 69, null, 67, 69, null]; // petit motif de vibraphone

  function playStep(step, t, beat) {
    const bar = Math.floor(step / 8), s = step % 8, I = A.intensity, M = A.music;
    // Charleston aux balais (croches swing)
    noise(t, 0.05, (s % 2 === 0 ? 0.04 : 0.07) * (0.7 + I), 'highpass', 7000, 0.7, M);
    if (I > 0.55 && s % 2 === 1) noise(t + beat * 0.18, 0.03, 0.04, 'highpass', 8000, 0.7, M);
    // Caisse claire balayée sur les temps 2 et 4
    if (s === 2 || s === 6) noise(t, 0.18, 0.05 + I * 0.05, 'bandpass', 2500, 0.6, M);
    // Grosse caisse feutrée
    if (s === 0 || (I > 0.6 && s === 4)) tone('sine', 70, t, 0.25, 0.25, { to: 40, dest: M });
    // Walking bass (une note par temps)
    if (s % 2 === 0) {
      const n = BASS[bar * 4 + s / 2];
      tone('triangle', mtof(n), t, beat * 0.9, 0.34, { lp: 700, dest: M, attack: 0.01 });
    }
    // Accords « piano » sur les contretemps
    if (s === 3 || (s === 5 && bar % 2 === 1)) {
      CHORDS[bar].forEach((n) => tone('triangle', mtof(n), t, beat * 0.35, 0.05, { dest: M, lp: 2200 }));
    }
    // Vibraphone discret quand tout va bien, note stridente quand ça chauffe
    if (I < 0.45 && bar % 2 === 0 && MELO[s]) tone('sine', mtof(MELO[s]), t, beat * 0.8, 0.05, { dest: M });
    if (I > 0.7 && s === 7) tone('square', mtof(bar % 2 ? 82 : 81), t, beat * 0.4, 0.025, { dest: M, lp: 3000 });
  }

  function sched() {
    if (!A.musicOn || !A.ctx) return;
    const c = A.ctx;
    if (A._next < c.currentTime - 0.5) A._next = c.currentTime + 0.05; // rattrapage (onglet en veille)
    while (A._next < c.currentTime + 0.12) {
      const bpm = 100 + 80 * A.intensity; // la musique accélère avec la suspicion
      const beat = 60 / bpm;
      playStep(A._step, A._next, beat);
      A._next += beat * (A._step % 2 === 0 ? 0.62 : 0.38); // swing
      A._step = (A._step + 1) % 32;
    }
  }
  A.startMusic = function () {
    if (!A.ctx) return;
    A.musicOn = true; A._next = A.ctx.currentTime + 0.1; A._step = 0;
    if (!A._timer) A._timer = setInterval(sched, 25);
  };
  A.stopMusic = function () { A.musicOn = false; };

  /* ---------- Bruitages ---------- */
  A.play = function (name, v = 1) {
    if (!A.ctx || A.muted || v <= 0.01) return;
    const t = A.ctx.currentTime;
    switch (name) {
      case 'creak': { const f0 = AS.U.rand(250, 420); tone('sawtooth', f0, t, 0.45, 0.13 * v, { to: f0 * 0.6, lp: 1500, attack: 0.06 }); break; }
      case 'crumple': for (let i = 0; i < 7; i++) noise(t + i * 0.05 + Math.random() * 0.03, 0.05, 0.25 * v, 'highpass', 2500 + Math.random() * 3000, 1); break;
      case 'vibrate': for (let i = 0; i < 2; i++) tone('sawtooth', 110, t + i * 0.35, 0.25, 0.3 * v, { lp: 300, attack: 0.01 }); break;
      case 'clac': noise(t, 0.05, 0.4 * v, 'bandpass', 2200, 1.5); tone('square', 420, t, 0.05, 0.12 * v, { to: 200 }); break;
      case 'zip': { const f = noise(t, 0.3, 0.15 * v, 'bandpass', 3000, 3); f.frequency.exponentialRampToValueAtTime(6000, t + 0.3); break; }
      case 'step': tone('sine', 90, t, 0.1, 0.25 * v, { to: 50 }); noise(t, 0.06, 0.1 * v, 'lowpass', 500, 1); break;
      case 'knock': [0, 0.18, 0.36].forEach((d) => { tone('sine', 160, t + d, 0.12, 0.5 * v, { to: 70 }); noise(t + d, 0.05, 0.3 * v, 'lowpass', 800, 1); }); break;
      case 'ring': for (let k = 0; k < 2; k++) for (let i = 0; i < 24; i++) tone('square', i % 2 ? 1100 : 880, t + k * 1.6 + i * 0.05, 0.05, 0.05 * v, { lp: 3000 }); break;
      case 'alarm': for (let i = 0; i < 16; i++) tone('square', i % 2 ? 950 : 700, t + i * 0.25, 0.24, 0.07 * v, { lp: 2500, attack: 0.01 }); break;
      case 'sneeze': tone('sine', 300, t, 0.45, 0.15 * v, { to: 800, attack: 0.25 }); noise(t + 0.45, 0.3, 0.5 * v, 'bandpass', 1800, 0.8); break;
      case 'thud': tone('sine', 75, t, 0.35, 0.6 * v, { to: 40 }); noise(t, 0.15, 0.4 * v, 'lowpass', 400, 1); break;
      case 'pop': tone('sine', 700, t, 0.08, 0.3 * v, { to: 300 }); break;
      case 'whoosh': { const f = noise(t, 0.45, 0.12 * v, 'bandpass', 600, 2); f.frequency.exponentialRampToValueAtTime(3000, t + 0.45); break; }
      case 'hmm': tone('triangle', 294, t, 0.25, 0.12 * v, { attack: 0.05 }); tone('triangle', 370, t + 0.25, 0.3, 0.12 * v, { attack: 0.05 }); break;
      case 'huh': tone('triangle', 330, t, 0.25, 0.2 * v, { to: 520, attack: 0.02 }); break;
      case 'alert': tone('square', 520, t, 0.12, 0.12 * v); tone('square', 780, t + 0.12, 0.22, 0.12 * v); break;
      case 'denounce': tone('square', 660, t, 0.12, 0.15 * v); tone('square', 990, t + 0.14, 0.3, 0.15 * v); break;
      case 'caught': [55, 54, 53, 52].forEach((n, i) => tone('sawtooth', mtof(n), t + i * 0.42, i === 3 ? 1.3 : 0.38, 0.2 * v, { lp: 900, attack: 0.03 })); break;
      case 'bell': tone('sine', 880, t, 1.6, 0.3 * v); tone('sine', 1320, t, 1.2, 0.15 * v); tone('sine', 660, t + 0.5, 1.6, 0.25 * v); break;
      case 'win': [60, 64, 67, 72, 76].forEach((n, i) => tone('triangle', mtof(n), t + i * 0.09, 0.45, 0.2 * v)); break;
      case 'click': tone('sine', 900, t, 0.05, 0.1 * v); break;
      case 'scratch': noise(t, 0.07, 0.05 * v, 'bandpass', 3500 + Math.random() * 1500, 2); break;
      case 'chalk': noise(t, 0.09, 0.07 * v, 'bandpass', 5000, 4); break;
      case 'ouch': tone('square', 600, t, 0.15, 0.08 * v, { to: 900 }); break;
      case 'snore': noise(t, 1.0, 0.2 * v, 'lowpass', 300, 6); tone('sawtooth', 70, t, 1.0, 0.08 * v, { lp: 250, attack: 0.3 }); break;
      case 'heart': tone('sine', 58, t, 0.12, 0.5 * v, { to: 40 }); tone('sine', 58, t + 0.16, 0.12, 0.4 * v, { to: 40 }); break;
      case 'page': noise(t, 0.2, 0.12 * v, 'bandpass', 1500, 0.7); break;
      case 'shutter': noise(t, 0.04, 0.2 * v, 'highpass', 3000, 1); noise(t + 0.08, 0.04, 0.2 * v, 'highpass', 3000, 1); break;
      case 'gain': tone('sine', 1200, t, 0.06, 0.04 * v); break;
    }
  };
  return A;
})();
