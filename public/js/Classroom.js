/* =========================================================================
   Classroom.js — construction de la salle 3D low-poly + fabrique de personnages
   -------------------------------------------------------------------------
   AS.Classroom.build(scene, level) crée la salle et renvoie un objet « room » :
     room.seats[]        toutes les places élèves {x,y,z,col,row,side,paper}
     room.playerSeat     la place du joueur
     room.nodes / path() graphe de déplacement du prof (allées)
     room.floorY(z)      hauteur du sol (amphithéâtre en gradins)
     room.updateClock()  met à jour l'horloge murale
   AS.makeCharacter(opts) fabrique un personnage caricatural à grosse tête.
   ========================================================================= */
window.AS = window.AS || {};

/* ---------- Matériaux mis en cache (moins d'objets = plus rapide) ---------- */
(function () {
  const cacheL = {}, cacheF = {};
  AS.Mat = (color, opts) => {
    const k = color + (opts ? JSON.stringify(opts) : '');
    if (!cacheL[k]) {
      cacheL[k] = new THREE.MeshLambertMaterial(Object.assign({ color }, opts || {}));
      cacheL[k].userData.mergeable = !opts; // décor uni : peut être fusionné (voir AS.mergeStatic)
    }
    return cacheL[k];
  };
  // Matériau « facettes » pour le look low-poly des personnages
  AS.MatF = (color) => cacheF[color] || (cacheF[color] = new THREE.MeshPhongMaterial({ color, flatShading: true, shininess: 8 }));
})();

function asMesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}
function asBox(w, h, d, mat, x, y, z) { return asMesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z); }

/**
 * Fusionne les petits objets fixes du décor qui partagent le même matériau :
 * des centaines de pieds de table deviennent un seul objet (indispensable sur mobile).
 * keep = objets à laisser séparés (visée, jets de gomme…).
 */
AS.mergeStatic = function (scene, keep) {
  const groups = new Map();
  for (const m of scene.children) {
    if (!m.isMesh || !m.material.userData.mergeable || keep.has(m)) continue;
    if (!groups.has(m.material)) groups.set(m.material, []);
    groups.get(m.material).push(m);
  }
  groups.forEach((list, mat) => {
    if (list.length < 2) return;
    const pos = [], nor = [];
    for (const m of list) {
      m.updateMatrix();
      const src = m.geometry;
      const g = src.index ? src.toNonIndexed() : src.clone();
      g.applyMatrix4(m.matrix);
      const p = g.attributes.position.array, n = g.attributes.normal.array;
      for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); }
      scene.remove(m); src.dispose(); g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    scene.add(new THREE.Mesh(out, mat));
  });
};

/** Ombre portée : un disque dégradé partagé par tous les personnages */
let SHADOW_MAT = null;
AS.makeShadow = function (r) {
  if (!SHADOW_MAT) {
    const t = AS.canvasTex(64, 64, (c, w) => {
      const g = c.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2);
      g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(0, 0, w, w);
    });
    SHADOW_MAT = new THREE.MeshBasicMaterial({ map: t.tex, transparent: true, depthWrite: false });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), SHADOW_MAT);
  m.rotation.x = -Math.PI / 2; m.position.y = 0.014; m.renderOrder = 1;
  return m;
};

/** Crée une texture à partir d'un canvas dessiné par draw(ctx, w, h). */
AS.canvasTex = function (w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return { tex, canvas: c, ctx };
};

const HAND_FONT = '"Caveat", "Comic Sans MS", cursive';

/* Feuille de copie (petits carreaux bleus + marge rouge) partagée */
let PAPER_TEX = null, NOTE_TEX = null;
function paperTex() {
  if (PAPER_TEX) return PAPER_TEX;
  PAPER_TEX = AS.canvasTex(128, 180, (c, w, h) => {
    c.fillStyle = '#fbfbf6'; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(80,120,200,0.35)';
    for (let y = 12; y < h; y += 8) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    c.strokeStyle = 'rgba(220,40,60,0.6)'; c.beginPath(); c.moveTo(18, 0); c.lineTo(18, h); c.stroke();
    c.fillStyle = 'rgba(30,50,120,0.75)';
    for (let y = 20; y < h - 10; y += 16) c.fillRect(24, y, 30 + Math.random() * 60, 2);
  }).tex;
  return PAPER_TEX;
}
AS.paperTexture = paperTex;

/** Antisèche : papier jaune couvert de minuscules formules */
AS.noteTex = function () {
  if (NOTE_TEX) return NOTE_TEX;
  NOTE_TEX = AS.canvasTex(128, 128, (c, w, h) => {
    c.fillStyle = '#ffe66d'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#1d3557'; c.font = '13px ' + HAND_FONT;
    const bits = ['x = 5', '(a+b)²', '1789 !', 'U=RI', 'π≈3,14', 'DDHC', 'a²+b²=c²', 'P=UI', 'ex3: 5/6', 'Robespierre'];
    for (let y = 14; y < h; y += 13) c.fillText(AS.U.pick(bits) + '  ' + AS.U.pick(bits), 4, y);
  }).tex;
  return NOTE_TEX;
};

/* =========================================================================
   Fabrique de personnages
   ========================================================================= */
AS.makeCharacter = function (o) {
  o = o || {};
  const g = new THREE.Group();
  const skin = AS.MatF(o.skin != null ? o.skin : 0xf1c27d);
  const shirt = AS.MatF(o.shirt != null ? o.shirt : 0x3a86ff);
  const pants = AS.MatF(o.pants != null ? o.pants : 0x34495e);
  const hairM = AS.MatF(o.hair != null ? o.hair : 0x3b2a1a);
  const dark = AS.MatF(0x1b1b1b), white = AS.MatF(0xffffff);
  const standing = !!o.standing;
  const hipY = standing ? 0.82 : 0.48;
  const body = new THREE.Group(); g.add(body);

  const torso = asBox(0.44, 0.52, 0.26, shirt, 0, hipY + 0.28, 0); body.add(torso);
  if (o.tie) body.add(asBox(0.07, 0.32, 0.02, AS.MatF(o.tie), 0, hipY + 0.33, -0.14));
  if (o.necklace) body.add(asBox(0.22, 0.04, 0.02, AS.MatF(0xfafafa), 0, hipY + 0.47, -0.14));

  // Jambes : articulées si debout (marche), fixes si assis
  let legL = null, legR = null;
  if (standing) {
    const mkLeg = (sx) => {
      const p = new THREE.Group(); p.position.set(sx * 0.11, hipY, 0);
      p.add(asBox(0.16, 0.8, 0.18, pants, 0, -0.4, 0));
      p.add(asBox(0.18, 0.08, 0.28, dark, 0, -0.78, -0.05));
      g.add(p); return p;
    };
    legL = mkLeg(-1); legR = mkLeg(1);
  } else {
    for (const sx of [-1, 1]) {
      g.add(asBox(0.16, 0.15, 0.42, pants, sx * 0.11, hipY, -0.18));
      g.add(asBox(0.15, 0.45, 0.15, pants, sx * 0.11, hipY - 0.24, -0.38));
    }
  }
  // Bras (pivot à l'épaule) : rotation.x positive = bras vers l'avant
  const mkArm = (sx) => {
    const p = new THREE.Group(); p.position.set(sx * 0.29, hipY + 0.5, 0);
    p.add(asBox(0.12, 0.46, 0.13, shirt, 0, -0.21, 0));
    p.add(asMesh(new THREE.IcosahedronGeometry(0.07, 0), skin, 0, -0.46, 0));
    body.add(p); return p;
  };
  const armL = mkArm(-1), armR = mkArm(1);

  // Tête (grosse, c'est un cartoon !)
  const hr = o.headR || (standing ? 0.27 : 0.25);
  const head = new THREE.Group(); head.position.y = hipY + 0.56 + hr * 0.85; body.add(head);
  head.add(asMesh(new THREE.IcosahedronGeometry(hr, 1), skin));
  const eyes = [], brows = [];
  for (const sx of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(sx * hr * 0.36, hr * 0.12, -hr * 0.84);
    e.add(asMesh(new THREE.SphereGeometry(hr * 0.24, 8, 6), white));
    e.add(asMesh(new THREE.SphereGeometry(hr * 0.12, 6, 5), dark, 0, 0, -hr * 0.17));
    head.add(e); eyes.push(e);
    const b = asBox(hr * 0.42, hr * 0.07, hr * 0.06, hairM, sx * hr * 0.36, hr * 0.44, -hr * 0.86);
    head.add(b); brows.push(b);
  }
  head.add(asMesh(new THREE.IcosahedronGeometry(hr * 0.14, 0), skin, 0, -hr * 0.06, -hr * 1.0));
  const mouth = asBox(hr * 0.36, hr * 0.06, 0.02, AS.MatF(0x7a2e2e), 0, -hr * 0.42, -hr * 0.88);
  head.add(mouth);

  // Coiffures
  const cap = () => {
    const c = asMesh(new THREE.SphereGeometry(hr * 1.07, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), hairM, 0, hr * 0.05, 0);
    c.rotation.x = 0.32; head.add(c); return c;
  };
  switch (o.hairStyle || 'short') {
    case 'short': cap(); break;
    case 'long': cap(); head.add(asBox(hr * 1.9, hr * 1.5, hr * 0.5, hairM, 0, -hr * 0.35, hr * 0.6)); break;
    case 'bun': cap(); head.add(asMesh(new THREE.IcosahedronGeometry(hr * 0.42, 1), hairM, 0, hr * 0.85, hr * 0.6)); break;
    case 'pony': cap(); { const t = asBox(hr * 0.3, hr * 1.1, hr * 0.3, hairM, 0, -hr * 0.1, hr * 1.1); t.rotation.x = 0.4; head.add(t); } break;
    case 'curly': cap(); for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; head.add(asMesh(new THREE.IcosahedronGeometry(hr * 0.3, 0), hairM, Math.cos(a) * hr * 0.85, hr * 0.55, Math.sin(a) * hr * 0.75 + hr * 0.15)); } break;
    case 'spiky': cap(); for (let i = 0; i < 6; i++) { const s = asMesh(new THREE.ConeGeometry(hr * 0.18, hr * 0.6, 4), hairM, (i - 2.5) * hr * 0.28, hr * 1.05, hr * 0.1 * (i % 2)); s.rotation.z = (i - 2.5) * 0.18; head.add(s); } break;
    case 'cap': { // casquette : calotte + visière
      const capM = AS.MatF(o.capColor || 0x1d4ed8);
      const c = asMesh(new THREE.SphereGeometry(hr * 1.1, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.45), capM, 0, hr * 0.12, 0);
      c.rotation.x = 0.12; head.add(c);
      const v = asBox(hr * 1.1, hr * 0.08, hr * 0.75, capM, 0, hr * 0.5, -hr * 1.15); v.rotation.x = -0.15; head.add(v);
      head.add(asBox(hr * 1.7, hr * 0.5, hr * 0.3, hairM, 0, hr * 0.0, hr * 0.8));
      break;
    }
    case 'bald': for (const sx of [-1, 1]) head.add(asMesh(new THREE.IcosahedronGeometry(hr * 0.32, 0), hairM, sx * hr * 0.85, hr * 0.05, hr * 0.3)); break;
  }
  if (o.glasses) {
    const fm = AS.MatF(0x222222);
    for (const sx of [-1, 1]) head.add(asMesh(new THREE.TorusGeometry(hr * 0.27, hr * 0.04, 4, 10), fm, sx * hr * 0.36, hr * 0.12, -hr * 1.04));
    head.add(asBox(hr * 0.2, hr * 0.04, 0.02, fm, 0, hr * 0.14, -hr * 1.04));
  }
  if (o.mustache) head.add(asBox(hr * 0.6, hr * 0.12, hr * 0.12, hairM, 0, -hr * 0.27, -hr * 0.95));
  if (o.beard) head.add(asMesh(new THREE.IcosahedronGeometry(hr * 0.5, 0), hairM, 0, -hr * 0.62, -hr * 0.55));

  // Avant-bras + col : un peu plus de détail
  body.add(asBox(0.24, 0.07, 0.2, skin, 0, hipY + 0.56, 0));
  // Stylo dans la main droite des élèves
  if (!standing) {
    const pen = asMesh(new THREE.CylinderGeometry(0.012, 0.008, 0.16, 5), AS.MatF(o.penColor || 0x1d3557), 0, -0.5, -0.05);
    pen.rotation.x = 0.7; armR.add(pen);
  }
  const shadow = AS.makeShadow(standing ? 0.48 : 0.5); g.add(shadow);

  g.scale.setScalar(o.scale || 1);
  return {
    group: g, shadow, body, torso, head, eyes, brows, mouth, armL, armR, legL, legR, hr,
    /** Plisse les yeux (0 = normal, 1 = très méfiant) */
    setSquint(f) {
      eyes.forEach((e) => { e.scale.y = 1 - 0.65 * f; });
      brows[0].rotation.z = -0.4 * f; brows[1].rotation.z = 0.4 * f;
    },
  };
};

/** Apparence aléatoire d'un élève */
AS.randomStudentLook = function () {
  const U = AS.U;
  return {
    skin: U.pick([0xffdbac, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xf3c9a5]),
    shirt: U.pick([0xe63946, 0x457b9d, 0x2a9d8f, 0xf4a261, 0x8338ec, 0xffbe0b, 0x3a86ff, 0x06d6a0, 0xef476f, 0x6c757d]),
    pants: U.pick([0x264653, 0x34495e, 0x3d405b, 0x495057]),
    hair: U.pick([0x2b1a0e, 0x3b2a1a, 0x6b4226, 0xc9a26b, 0x1a1a1a, 0xa0522d, 0xe9c46a]),
    hairStyle: U.pick(['short', 'short', 'long', 'curly', 'spiky', 'pony', 'bun', 'cap']),
    capColor: U.pick([0x1d4ed8, 0xb91c1c, 0x166534, 0x111827]),
    penColor: U.pick([0x1d3557, 0xe63946, 0x2a9d8f]),
    glasses: Math.random() < 0.2,
  };
};

/* =========================================================================
   Construction de la salle
   ========================================================================= */
AS.Classroom = {};

/**
 * Géométrie pure (aucun objet 3D) : places, allées, graphe de déplacement.
 * Partagée avec le serveur multijoueur, qui n'a pas Three.js.
 */
AS.Classroom.geometry = function (L) {
  const U = AS.U, lay = L.layout, cols = lay.cols, rows = lay.rows;
  const colX = [...Array(cols)].map((_, i) => (i - (cols - 1) / 2) * 3);
  const firstRowZ = -2.5, rowSp = 1.5;
  const rowZ = [...Array(rows)].map((_, r) => firstRowZ + r * rowSp);
  const frontZ = firstRowZ - 0.9, backZ = rowZ[rows - 1] + 0.9;
  const halfW = cols * 1.5 + 1.0;
  const boardZ = frontZ - 2.6, backWallZ = backZ + 1.2;
  const deskZ = boardZ + 1.5, seatZ = boardZ + 0.85;
  const step = lay.tiered ? 0.32 : 0;
  const H = lay.tiered ? 4.8 : 3.2;
  const floorY = (z) => {
    if (!lay.tiered || z < firstRowZ - 0.75) return 0;
    return U.clamp(Math.round((z - firstRowZ) / rowSp), 0, rows - 1) * step;
  };
  const R = {
    colX, rowZ, frontZ, backZ, halfW, boardZ, backWallZ, deskZ, seatZ, H, floorY,
    seats: [], blockers: [], solids: [], nodes: [], adj: [],
  };
  R.step = step; R.firstRowZ = firstRowZ; R.rowSp = rowSp;

  /* ---------- Places des élèves ---------- */
  const pl = lay.player;
  for (let r = 0; r < rows; r++) for (let ci = 0; ci < cols; ci++) for (const side of [0, 1]) {
    const z = rowZ[r];
    const seat = { x: colX[ci] + (side === 0 ? -0.35 : 0.35), y: floorY(z), z, col: ci, row: r, side, isPlayer: ci === pl.col && r === pl.row && side === pl.side };
    R.seats.push(seat);
    if (seat.isPlayer) R.playerSeat = seat;
  }

  /* ---------- Graphe de déplacement du prof ---------- */
  const aisles = [];
  for (let i = 0; i <= cols; i++) aisles.push((i - cols / 2) * 3);
  const zl = [frontZ, ...rowZ, backZ];
  const addNode = (n) => { n.id = R.nodes.length; R.nodes.push(n); R.adj.push([]); return n.id; };
  const link = (a, b) => { R.adj[a].push(b); R.adj[b].push(a); };
  const nid = (ai, zi) => ai * zl.length + zi;
  aisles.forEach((x, ai) => zl.forEach((z, zi) => addNode({ x, z, ai, zi, kind: zi === 0 ? 'front' : zi === zl.length - 1 ? 'back' : 'row' })));
  aisles.forEach((x, ai) => {
    for (let zi = 0; zi < zl.length - 1; zi++) link(nid(ai, zi), nid(ai, zi + 1));
    if (ai < aisles.length - 1) { link(nid(ai, 0), nid(ai + 1, 0)); link(nid(ai, zl.length - 1), nid(ai + 1, zl.length - 1)); }
  });
  const aisleIdx = (x) => aisles.reduce((b, ax, i) => (Math.abs(ax - x) < Math.abs(aisles[b] - x) ? i : b), 0);
  R.nodeDesk = addNode({ x: 0, z: seatZ, kind: 'desk' });
  const side = addNode({ x: 1.45, z: seatZ, kind: 'via' });
  link(R.nodeDesk, side); link(side, nid(aisleIdx(1.5), 0));
  R.nodeBoard = addNode({ x: -1.9, z: boardZ + 0.7, kind: 'board' });
  link(R.nodeBoard, R.nodeDesk); link(R.nodeBoard, nid(aisleIdx(-1.5), 0));
  R.nodeDoor = addNode({ x: halfW - 0.75, z: frontZ - 0.7, kind: 'door' });
  link(R.nodeDoor, nid(aisles.length - 1, 0));
  const ps = R.playerSeat;
  R.playerNode = nid(aisleIdx(colX[ps.col] + (ps.side === 1 ? 1.5 : -1.5)), ps.row + 1);

  R.path = function (a, b) {
    if (a === b) return [b];
    const prev = new Array(R.nodes.length).fill(-1);
    prev[a] = a;
    const q = [a];
    while (q.length) {
      const c = q.shift();
      if (c === b) break;
      for (const n of R.adj[c]) if (prev[n] < 0) { prev[n] = c; q.push(n); }
    }
    if (prev[b] < 0) return [b];
    const p = [];
    for (let c = b; c !== a; c = prev[c]) p.push(c);
    return p.reverse();
  };
  R.nearestNode = function (x, z) {
    let best = 0, bd = Infinity;
    R.nodes.forEach((n, i) => { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = i; } });
    return best;
  };
  R.randomAisleNode = function () {
    let n;
    do { n = U.pick(R.nodes); } while (!['row', 'front', 'back'].includes(n.kind));
    return n.id;
  };
  R.nodeNear = (x, z) => {
    // nœud d'allée le plus proche d'une place (pour aller voir un élève)
    let best = 0, bd = Infinity;
    R.nodes.forEach((n, i) => { if (n.kind !== 'row') return; const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = i; } });
    return best;
  };

  /** Nœud d'allée d'où le prof inspecte une place donnée. */
  R.nodeForSeat = (st) => nid(aisleIdx(colX[st.col] + (st.side === 1 ? 1.5 : -1.5)), st.row + 1);
  return R;
};

AS.Classroom.build = function (scene, L) {
  const U = AS.U, lay = L.layout, cols = lay.cols, rows = lay.rows;
  const R = AS.Classroom.geometry(L);
  const { colX, rowZ, frontZ, backZ, halfW, boardZ, backWallZ, deskZ, seatZ, H, floorY, step, firstRowZ, rowSp } = R;

  /* ---------- Lumières ---------- */
  scene.background = new THREE.Color(0xcfe3f0);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f74, 0.75));
  const sun = new THREE.DirectionalLight(0xfff2dd, 0.55);
  sun.position.set(-8, 10, 3); scene.add(sun);

  /* ---------- Sol, murs, plafond ---------- */
  const depth = backWallZ - boardZ, midZ = (backWallZ + boardZ) / 2;
  const floor = asBox(halfW * 2, 0.1, depth, AS.Mat(0xb98b5e), 0, -0.05, midZ);
  scene.add(floor); R.solids.push(floor);
  // Lattes du parquet (bandes plus foncées)
  for (let x = -halfW + 0.5; x < halfW; x += 1) scene.add(asBox(0.02, 0.005, depth, AS.Mat(0x9c7148), x, 0.003, midZ));
  // Gradins de l'amphithéâtre
  if (lay.tiered) {
    for (let r = 1; r < rows; r++) {
      const z0 = rowZ[r] - rowSp / 2, z1 = r === rows - 1 ? backWallZ : rowZ[r] + rowSp / 2;
      const p = asBox(halfW * 2, r * step, z1 - z0, AS.Mat(0x8f6a45), 0, (r * step) / 2, (z0 + z1) / 2);
      scene.add(p); R.solids.push(p);
      scene.add(asBox(halfW * 2, 0.03, 0.06, AS.Mat(0xf2c14e), 0, r * step + 0.01, z0 + 0.03)); // nez de marche
    }
  }
  const wallM = AS.Mat(0xf2e6c9), wallLow = AS.Mat(0x8fb8a8);
  const wall = (w, h, x, y, z, ry) => { const m = asMesh(new THREE.PlaneGeometry(w, h), wallM, x, y, z); m.rotation.y = ry; scene.add(m); return m; };
  wall(halfW * 2, H, 0, H / 2, boardZ, 0);                 // mur du tableau
  wall(halfW * 2, H, 0, H / 2, backWallZ, Math.PI);         // mur du fond
  wall(depth, H, -halfW, H / 2, midZ, Math.PI / 2);         // mur des fenêtres
  wall(depth, H, halfW, H / 2, midZ, -Math.PI / 2);         // mur de la porte
  // Soubassement peint (typique des salles de classe)
  scene.add(asBox(halfW * 2, 0.9, 0.02, wallLow, 0, 0.45, backWallZ - 0.01));
  scene.add(asBox(0.02, 0.9, depth, wallLow, -halfW + 0.01, 0.45, midZ));
  scene.add(asBox(0.02, 0.9, depth, wallLow, halfW - 0.01, 0.45, midZ));
  const ceil = asMesh(new THREE.PlaneGeometry(halfW * 2, depth), AS.Mat(0xf7f7f2), 0, H, midZ);
  ceil.rotation.x = Math.PI / 2; scene.add(ceil);

  // Néons
  const neonM = new THREE.MeshBasicMaterial({ color: 0xfdfdf0 });
  for (let z = boardZ + 1.5; z < backWallZ - 0.5; z += 3) {
    for (const x of [-halfW / 2, halfW / 2]) {
      scene.add(asBox(1.3, 0.06, 0.18, AS.Mat(0xdddddd), x, H - 0.04, z));
      scene.add(asBox(1.2, 0.03, 0.08, neonM, x, H - 0.08, z));
    }
  }

  // Fenêtres + radiateurs (mur gauche)
  const skyM = new THREE.MeshBasicMaterial({ color: 0xbfe3ff });
  const frameM = AS.Mat(0xffffff), radM = AS.Mat(0xe8e8e0), radD = AS.Mat(0xc9c9bf);
  for (let z = frontZ + 0.5; z < backZ; z += 3) {
    const win = asMesh(new THREE.PlaneGeometry(1.9, 1.4), skyM, -halfW + 0.02, 1.75 + (lay.tiered ? 1 : 0), z);
    win.rotation.y = Math.PI / 2; scene.add(win);
    scene.add(asBox(0.06, 0.06, 1.95, frameM, -halfW + 0.03, 1.75 + (lay.tiered ? 1 : 0), z));
    scene.add(asBox(0.06, 1.45, 0.06, frameM, -halfW + 0.03, 1.75 + (lay.tiered ? 1 : 0), z));
    const ry = floorY(z);
    scene.add(asBox(0.12, 0.55, 1.3, radM, -halfW + 0.1, ry + 0.45, z));
    for (let k = -0.55; k <= 0.56; k += 0.11) scene.add(asBox(0.14, 0.5, 0.02, radD, -halfW + 0.1, ry + 0.45, z + k));
  }

  /* ---------- Tableau vert ---------- */
  const board = AS.canvasTex(1024, 384, (c, w, h) => {
    c.fillStyle = '#2f5d3a'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) { // traces d'effaceur
      c.fillStyle = 'rgba(255,255,255,0.025)';
      c.beginPath(); c.ellipse(Math.random() * w, Math.random() * h, 60 + Math.random() * 120, 15 + Math.random() * 30, Math.random(), 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = 'rgba(245,245,235,0.92)';
    let date = '';
    try { date = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); } catch (e) { date = ''; }
    c.font = '34px ' + HAND_FONT; c.textAlign = 'right'; c.fillText(date, w - 30, 46);
    c.textAlign = 'left';
    (L.board || []).forEach((line, i) => {
      c.font = (i === 0 ? 'bold 62px ' : '48px ') + HAND_FONT;
      c.fillText(line, 50, 110 + i * 78);
    });
  });
  const bw = Math.min(6, halfW * 1.1);
  scene.add(asBox(bw + 0.2, 1.7, 0.06, AS.Mat(0x7a5230), 0, 1.75, boardZ + 0.03));
  scene.add(asMesh(new THREE.PlaneGeometry(bw, 1.5), new THREE.MeshLambertMaterial({ map: board.tex }), 0, 1.75, boardZ + 0.07));
  scene.add(asBox(bw, 0.05, 0.12, AS.Mat(0x7a5230), 0, 0.98, boardZ + 0.1)); // rebord à craies

  /* ---------- Horloge murale (affiche le temps restant) ---------- */
  const clock = AS.canvasTex(256, 256, () => {});
  R.updateClock = function (frac, remaining) {
    const c = clock.ctx, w = 256, cx = 128, cy = 128;
    c.clearRect(0, 0, w, w);
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(cx, cy, 120, 0, Math.PI * 2); c.fill();
    c.lineWidth = 10; c.strokeStyle = '#222'; c.stroke();
    c.fillStyle = '#222';
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; c.fillRect(cx + Math.sin(a) * 100 - 3, cy - Math.cos(a) * 100 - 8, 6, 16); }
    // L'aiguille des minutes fait un tour complet pendant le contrôle (10h → 11h)
    const mA = frac * Math.PI * 2, hA = ((10 + frac) / 12) * Math.PI * 2;
    c.lineCap = 'round';
    c.lineWidth = 10; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(hA) * 55, cy - Math.cos(hA) * 55); c.stroke();
    c.lineWidth = 6; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(mA) * 88, cy - Math.cos(mA) * 88); c.stroke();
    c.fillStyle = remaining < 30 ? '#e63946' : '#1d3557';
    c.font = 'bold 40px "Baloo 2", sans-serif'; c.textAlign = 'center';
    c.fillText(U.fmtTime(remaining), cx, cy + 64);
    clock.tex.needsUpdate = true;
  };
  R.updateClock(0, L.duration);
  const clockM = asMesh(new THREE.CircleGeometry(0.32, 24), new THREE.MeshBasicMaterial({ map: clock.tex }), bw / 2 + 0.7, 2.55, boardZ + 0.05);
  scene.add(clockM);

  /* ---------- Bureau du prof ---------- */
  const wood = AS.Mat(0xa0703c), woodD = AS.Mat(0x7d5229);
  const tDesk = asBox(1.8, 0.75, 0.8, woodD, 0, 0.375, deskZ); scene.add(tDesk); R.solids.push(tDesk);
  scene.add(asBox(1.9, 0.05, 0.9, wood, 0, 0.775, deskZ));
  for (let i = 0; i < 5; i++) scene.add(asBox(0.3, 0.02, 0.42, AS.Mat(0xfafafa), -0.4 + (i % 2) * 0.02, 0.81 + i * 0.022, deskZ + 0.05));
  scene.add(asMesh(new THREE.CylinderGeometry(0.05, 0.045, 0.11, 10), AS.Mat(0xe63946), 0.55, 0.855, deskZ - 0.1)); // mug
  scene.add(asBox(0.45, 0.06, 0.45, AS.Mat(0x333333), 0, 0.5, seatZ + 0.05)); // chaise prof
  scene.add(asBox(0.45, 0.6, 0.05, AS.Mat(0x333333), 0, 0.85, seatZ - 0.2));
  R.blockers.push(tDesk);

  /* ---------- Porte (mur droit) ---------- */
  const doorPivot = new THREE.Group();
  doorPivot.position.set(halfW - 0.03, 0, frontZ - 0.2);
  const doorM = asBox(0.06, 2.1, 1.0, AS.Mat(0x8b5a2b), 0, 1.05, -0.5);
  doorPivot.add(doorM);
  doorPivot.add(asMesh(new THREE.SphereGeometry(0.04, 6, 5), AS.Mat(0xd4af37), -0.06, 1.0, -0.88));
  scene.add(doorPivot);
  const doorHole = asMesh(new THREE.PlaneGeometry(1.0, 2.1), new THREE.MeshBasicMaterial({ color: 0x3a3a3a }), halfW - 0.005, 1.05, frontZ - 0.7);
  doorHole.rotation.y = -Math.PI / 2; scene.add(doorHole);
  R.door = doorPivot; R.doorOpen = 0;
  R.doorPoint = new THREE.Vector3(halfW + 1, 1.6, frontZ - 0.7);

  /* ---------- Mur du fond : affiches + armoire ---------- */
  const posters = [['Pythagore', 'a² + b² = c²', '#ffd166'], ['SILENCE', 'pendant les contrôles', '#ef476f'], ['La Marianne', 'Liberté · Égalité · Fraternité', '#8ecae6']];
  posters.forEach((p, i) => {
    const t = AS.canvasTex(256, 320, (c, w, h) => {
      c.fillStyle = p[2]; c.fillRect(0, 0, w, h);
      c.fillStyle = '#1d3557'; c.textAlign = 'center';
      c.font = 'bold 44px "Luckiest Guy", "Baloo 2", sans-serif'; c.fillText(p[0], w / 2, 120);
      c.font = '30px ' + HAND_FONT; c.fillText(p[1], w / 2, 190);
    });
    const m = asMesh(new THREE.PlaneGeometry(0.8, 1.0), new THREE.MeshLambertMaterial({ map: t.tex }), -halfW + 1.5 + i * 1.3, 1.9 + floorY(backWallZ), backWallZ - 0.02);
    m.rotation.y = Math.PI; scene.add(m);
  });
  scene.add(asBox(2.4, 1.9, 0.5, AS.Mat(0xd8b07a), halfW - 1.8, floorY(backWallZ) + 0.95, backWallZ - 0.26));

  /* ---------- Tables doubles + chaises élèves ---------- */
  const topM = AS.Mat(0xd9a066), legM = AS.Mat(0x555555), chairM = AS.Mat(0x2a9d8f);
  const pTex = paperTex();
  for (let r = 0; r < rows; r++) {
    for (let ci = 0; ci < cols; ci++) {
      const x = colX[ci], z = rowZ[r], y = floorY(z);
      const top = asBox(1.4, 0.04, 0.6, topM, x, y + 0.735, z); scene.add(top); R.solids.push(top);
      for (const lx of [-0.65, 0.65]) for (const lz of [-0.25, 0.25]) scene.add(asBox(0.04, 0.72, 0.04, legM, x + lx, y + 0.36, z + lz));
      scene.add(asBox(1.36, 0.25, 0.02, AS.Mat(0xc48a52), x, y + 0.6, z - 0.29)); // panneau avant
      for (const side of [0, 1]) {
        const sx = x + (side === 0 ? -0.35 : 0.35);
        // Chaise (assise + dossier + pieds)
        scene.add(asBox(0.42, 0.04, 0.4, chairM, sx, y + 0.45, z + 0.52));
        scene.add(asBox(0.42, 0.35, 0.03, chairM, sx, y + 0.72, z + 0.72));
        for (const lx of [-0.18, 0.18]) for (const lz of [0.35, 0.69]) scene.add(asBox(0.03, 0.45, 0.03, legM, sx + lx, y + 0.22, z + lz));
        const seat = R.seats[(r * cols + ci) * 2 + side];
        if (!seat.isPlayer) {
          const paper = asMesh(new THREE.PlaneGeometry(0.21, 0.29), new THREE.MeshLambertMaterial({ map: pTex }), sx, y + 0.757, z + 0.03);
          paper.rotation.x = -Math.PI / 2; paper.rotation.z = U.rand(-0.15, 0.15);
          scene.add(paper); seat.paper = paper;
          const pen = asMesh(new THREE.CylinderGeometry(0.007, 0.007, 0.14, 5), AS.Mat(U.pick([0x1d3557, 0xe63946, 0x2a9d8f])), sx + 0.13, y + 0.765, z);
          pen.rotation.z = Math.PI / 2; pen.rotation.y = U.rand(-1, 1); scene.add(pen);
        }
        // Sac posé au pied de la table (côté allée), sauf de temps en temps
        if (Math.random() < 0.7) {
          const bx = x + (side === 0 ? -0.82 : 0.82), col = U.pick([0x264653, 0x9d0208, 0x3a5a40, 0x5a189a, 0xbc6c25]);
          scene.add(asBox(0.24, 0.32, 0.18, AS.Mat(col), bx, y + 0.16, z + 0.25));
          scene.add(asBox(0.18, 0.14, 0.06, AS.Mat(0x2b2d42), bx, y + 0.11, z + 0.37));
          scene.add(asBox(0.1, 0.05, 0.03, AS.Mat(0x2b2d42), bx, y + 0.345, z + 0.25));
        }
        if (seat.isPlayer) R.blockers.push(top);
      }
    }
  }

  /* ---------- Décor : craies, éponge, plante, poubelle, affiche, rayons de soleil ---------- */
  [[-1.6, 0xffffff], [-1.45, 0xffd166], [-1.3, 0x8ecae6], [1.2, 0xffffff]].forEach(([cx, col]) => {
    const ch = asMesh(new THREE.CylinderGeometry(0.014, 0.014, 0.1, 6), AS.Mat(col), cx, 1.02, boardZ + 0.12);
    ch.rotation.z = Math.PI / 2; scene.add(ch);
  });
  scene.add(asBox(0.22, 0.07, 0.1, AS.Mat(0xe9c46a), 0.7, 1.04, boardZ + 0.12));   // éponge
  scene.add(asBox(0.22, 0.025, 0.1, AS.Mat(0x6b705c), 0.7, 1.085, boardZ + 0.12));
  const plX = -halfW + 0.55, plZ = boardZ + 0.6;                                    // plante verte
  scene.add(asMesh(new THREE.CylinderGeometry(0.2, 0.15, 0.36, 8), AS.Mat(0xb5532a), plX, 0.18, plZ));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, leaf = asMesh(new THREE.ConeGeometry(0.07, 0.62, 4), AS.Mat(i % 2 ? 0x2d6a4f : 0x40916c), plX + Math.cos(a) * 0.15, 0.64, plZ + Math.sin(a) * 0.15);
    leaf.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); scene.add(leaf);
  }
  scene.add(asMesh(new THREE.CylinderGeometry(0.17, 0.13, 0.36, 10), AS.Mat(0x495057), -1.35, 0.18, deskZ)); // poubelle
  for (let i = 0; i < 3; i++) scene.add(asMesh(new THREE.IcosahedronGeometry(0.06, 0), AS.Mat(0xf8f9fa), -1.35 + (i - 1) * 0.08, 0.37, deskZ + (i % 2) * 0.06));
  const rules = AS.canvasTex(256, 320, (c, w, h) => {                                // affiche près de la porte
    c.fillStyle = '#fefae0'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#d7263d'; c.textAlign = 'center'; c.font = 'bold 34px "Baloo 2", sans-serif'; c.fillText('RÈGLEMENT', w / 2, 52);
    c.fillStyle = '#1d3557'; c.font = '30px ' + HAND_FONT;
    ['1. On ne triche pas.', '2. On ne triche pas.', '3. Voir 1 et 2.'].forEach((s, i) => c.fillText(s, w / 2, 120 + i * 60));
  });
  const rulesM = asMesh(new THREE.PlaneGeometry(0.75, 0.94), new THREE.MeshLambertMaterial({ map: rules.tex }), halfW - 0.02, 1.8, frontZ + 1.2);
  rulesM.rotation.y = -Math.PI / 2; scene.add(rulesM);
  // Lumière des fenêtres : faisceau en biais + tache claire au sol
  const beamM = new THREE.MeshBasicMaterial({ color: 0xfff1c1, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const spotM = new THREE.MeshBasicMaterial({ color: 0xfff1c1, transparent: true, opacity: 0.2, depthWrite: false });
  for (let z = frontZ + 0.5; z < backZ; z += 3) {
    const wy = 1.75 + (lay.tiered ? 1 : 0), fy = floorY(z), x0 = -halfW + 0.05, x1 = -halfW + 1.2, x2 = -halfW + 2.9;
    const A = [x0, wy + 0.7], B = [x0, wy - 0.7], C = [x1, fy + 0.02], D = [x2, fy + 0.02];
    for (const dz of [-0.9, 0.9]) { // deux voiles latéraux suffisent à suggérer le volume
      const zz = z + dz, g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([A[0], A[1], zz, B[0], B[1], zz, C[0], C[1], zz, A[0], A[1], zz, C[0], C[1], zz, D[0], D[1], zz], 3));
      scene.add(new THREE.Mesh(g, beamM));
    }
    const patch = asMesh(new THREE.PlaneGeometry(x2 - x1, 1.8), spotM, (x1 + x2) / 2, fy + 0.012, z);
    patch.rotation.x = -Math.PI / 2; scene.add(patch);
  }

  /* ---------- Fusion du décor fixe (performances) ---------- */
  AS.mergeStatic(scene, new Set([...R.solids, ...R.blockers]));

  // Support de la caméra de surveillance (niveau 4)
  R.cameraMount = new THREE.Vector3(halfW - 0.35, H - 0.45, frontZ - 0.6);
  return R;
};
