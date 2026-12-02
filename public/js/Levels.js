/* =========================================================================
   Levels.js — données des 5 niveaux
   -------------------------------------------------------------------------
   Un niveau = un objet de configuration. Le code (TeacherAI, Classroom…)
   lit ces valeurs : pour équilibrer le jeu, on ne touche QUE ce fichier.

   Paramètres du professeur (teachers[]) :
     sharpness     multiplicateur de gain de suspicion quand il te voit
     fov / range   angle (degrés) et portée (mètres) du cône de vision
     turn          vitesse de rotation de la tête (rad/s)
     walk          vitesse de marche (m/s)
     deskTime      [min,max] secondes passées à corriger avant de lever les yeux
     tellTime      durée de l'« avertissement » avant de lever les yeux
     feintChance   probabilité de faire semblant de replonger dans ses copies
     patrolChance  probabilité de partir patrouiller au lieu de regarder
     hearing       multiplicateur du rayon d'audition
     board         passe du temps au tableau (dos tourné)
     rearEyes      « yeux derrière la tête » : petit cône arrière
     sweep         balayage « SILENCE ! » longue portée (proviseure)
   ========================================================================= */
window.AS = window.AS || {};

// Disposition standard d'une salle : 3 colonnes de tables doubles × 5 rangs
const CLASSIC = { cols: 3, rows: 5, tiered: false, player: { col: 1, row: 2, side: 1 }, fill: 0.82 };

AS.LEVELS = [
  {
    id: 1, subject: 'Mathématiques', title: 'Contrôle de maths', tag: 'Tutoriel', duration: 180,
    desc: "Mme Bonnefoy est adorable et complètement dans la lune. Le contrôle idéal pour apprendre à tricher.",
    board: ['Contrôle n°3 — Calcul littéral', 'Ex. 1 : Résoudre 3x + 7 = 22', 'Ex. 2 : Développer (x + 2)²', 'Ex. 3 : Calculer 1/2 + 1/3'],
    layout: CLASSIC,
    spots: ['voisin', 'papier'],
    teachers: [{
      name: 'Mme Bonnefoy', title: 'Madame',
      look: { skin: 0xf3c9a5, shirt: 0xe86f9c, pants: 0x5b4b8a, hair: 0xc9a26b, hairStyle: 'bun', glasses: true },
      sharpness: 0.5, fov: 70, range: 8, turn: 2.2, walk: 0.9,
      deskTime: [6, 10], tellTime: 1.4, tellBubble: 'Hmm hmm ♪', tellSound: 'hmm',
      feintChance: 0.05, patrolChance: 0.25, patrolNodes: [2, 3], glanceDur: [2, 3.5], lookAtPlayer: 0.3, hearing: 0.8,
    }],
    suspAt: 45, alertAt: 80, decay: 6, creakChance: 0.25, premierNotice: 0.8, rapporteurEvery: [16, 24],
    events: ['phone', 'door', 'sick', 'snore', 'clumsy', 'question'], eventsEvery: [20, 32],
    defis: ['write50', 'papers1', 'dormeurHit'],
    items: { gomme: 3, livre: 1, eternuer: 2 }, tutorial: true,
  },
  {
    id: 2, subject: 'Histoire', title: "Contrôle d'histoire", tag: 'Patrouilleur', duration: 210,
    desc: "M. Marchal ne tient pas en place : il arpente les allées comme un général avant la bataille.",
    board: ['Contrôle — La Révolution française', '1) Date de la prise de la Bastille ?', '2) Qui était Robespierre ?', '3) Que proclame la DDHC ?'],
    layout: CLASSIC,
    spots: ['voisin', 'papier', 'dessous', 'corrige'],
    defis: ['corrige', 'goodAnswer', 'helpAsked'],
    teachers: [{
      name: 'M. Marchal', title: 'Monsieur',
      look: { skin: 0xe0ac69, shirt: 0x6b8e23, pants: 0x3e3e3e, hair: 0x5a5a5a, hairStyle: 'short', mustache: true, tie: 0x8b1a1a },
      sharpness: 0.7, fov: 65, range: 9, turn: 2.8, walk: 1.2,
      deskTime: [3, 6], tellTime: 0.8, tellBubble: '*tousse*', tellSound: 'hmm',
      feintChance: 0.15, patrolChance: 0.75, patrolNodes: [3, 5], glanceDur: [1.5, 3], lookAtPlayer: 0.35, hearing: 1.0,
      patrolTowardPlayer: 0.35,
    }],
    suspAt: 45, alertAt: 80, decay: 4.5, creakChance: 0.35, premierNotice: 1.0, rapporteurEvery: [13, 20],
    events: ['phone', 'door', 'sick', 'snore', 'clumsy', 'question'], eventsEvery: [24, 36],
    items: { gomme: 3, livre: 1, eternuer: 2 },
  },
  {
    id: 3, subject: 'Physique-Chimie', title: 'Contrôle de physique', tag: 'Yeux derrière la tête', duration: 240,
    desc: "Mme Coulomb écrit au tableau, dos tourné… mais elle a des yeux derrière la tête et se retourne en un éclair.",
    board: ['Contrôle — Électricité', 'U = R × I        P = U × I', 'Calculer I si U = 12 V et R = 4 Ω', 'Bonus : pourquoi le ciel est bleu ?'],
    layout: CLASSIC,
    spots: ['voisin', 'papier', 'dessous', 'corrige', 'telephone'],
    defis: ['papers2', 'noPhone', 'rapporteurHit'],
    teachers: [{
      name: 'Mme Coulomb', title: 'Madame',
      look: { skin: 0x8d5524, shirt: 0xf4f4f4, pants: 0x2f4f4f, hair: 0x1a1a1a, hairStyle: 'curly', glasses: true },
      sharpness: 0.85, fov: 62, range: 9.5, turn: 7, walk: 1.1,
      deskTime: [3, 6], tellTime: 0.35, tellSound: 'page',
      feintChance: 0.3, patrolChance: 0.4, patrolNodes: [2, 4], glanceDur: [1.2, 2.2], lookAtPlayer: 0.4, hearing: 1.1,
      board: true, boardChance: 0.6, boardTime: [3, 6], boardCycles: [2, 4], rearEyes: true,
    }],
    suspAt: 42, alertAt: 78, decay: 4, creakChance: 0.4, premierNotice: 1.1, rapporteurEvery: [12, 18],
    events: ['phone', 'door', 'sick', 'snore', 'clumsy', 'question'], eventsEvery: [24, 36],
    items: { gomme: 3, livre: 1, eternuer: 2 },
  },
  {
    id: 4, subject: 'Bac blanc', title: 'Le bac blanc', tag: 'Amphi + caméra', duration: 270,
    desc: "Grand amphithéâtre, deux surveillants et une caméra qui balaie les rangs. Le vrai test.",
    board: ['BACCALAURÉAT BLANC — Épreuve de philosophie', 'Sujet 1 : Peut-on tricher sans se tromper soi-même ?', 'Sujet 2 : La surveillance rend-elle honnête ?', 'Durée : 4 heures. Téléphones interdits.'],
    layout: { cols: 5, rows: 6, tiered: true, player: { col: 2, row: 3, side: 1 }, fill: 0.72 },
    spots: ['voisin', 'papier', 'dessous', 'corrige', 'telephone', 'stylo', 'calculatrice'],
    defis: ['corrige', 'fullCopy', 'goodAnswer'],
    teachers: [
      {
        name: 'M. Pion', title: 'Monsieur',
        look: { skin: 0xf1c27d, shirt: 0x4682b4, pants: 0x2b2b2b, hair: 0x2b1a0e, hairStyle: 'spiky', beard: true },
        sharpness: 0.75, fov: 64, range: 10, turn: 3, walk: 1.2,
        deskTime: [4, 7], tellTime: 0.6, tellSound: 'page',
        feintChance: 0.25, patrolChance: 0.45, patrolNodes: [2, 4], glanceDur: [1.5, 2.5], lookAtPlayer: 0.3, hearing: 1.1,
      },
      {
        name: 'Mme Grillon', title: 'Madame', start: 'patrol',
        look: { skin: 0xffdbac, shirt: 0x9b59b6, pants: 0x34495e, hair: 0xd35400, hairStyle: 'long' },
        sharpness: 0.75, fov: 60, range: 9, turn: 3.2, walk: 1.3,
        deskTime: [3, 5], tellTime: 0.5, tellSound: 'page',
        feintChance: 0.2, patrolChance: 0.85, patrolNodes: [3, 6], glanceDur: [1.2, 2.2], lookAtPlayer: 0.3, hearing: 1.1,
        patrolTowardPlayer: 0.3,
      },
    ],
    camera: true,
    suspAt: 42, alertAt: 78, decay: 4, creakChance: 0.4, premierNotice: 1.2, rapporteurEvery: [12, 18],
    events: ['phone', 'door', 'sick', 'snore', 'clumsy', 'fire', 'question'], eventsEvery: [22, 34],
    items: { gomme: 4, livre: 1, eternuer: 2 },
  },
  {
    id: 5, subject: 'Épreuve finale', title: 'La proviseure', tag: 'Boss final', duration: 300,
    desc: "Mme Delacroix-Fermet, la proviseure en personne. Elle entend tout, feinte sans arrêt et balaie la salle d'un « SILENCE ! » glaçant.",
    board: ['ÉPREUVE FINALE', 'Surveillance : Mme la Proviseure', 'Toute fraude sera sanctionnée.', '(Oui, toi aussi.)'],
    layout: { cols: 3, rows: 5, tiered: false, player: { col: 1, row: 2, side: 1 }, fill: 0.86 },
    spots: ['voisin', 'papier', 'dessous', 'corrige', 'telephone', 'stylo', 'calculatrice'],
    defis: ['helpAsked', 'corrige', 'ghost'],
    teachers: [{
      name: 'Mme la Proviseure', title: 'Madame la Proviseure',
      look: { skin: 0xf1c27d, shirt: 0x22223b, pants: 0x22223b, hair: 0x9a9a9a, hairStyle: 'bun', glasses: true, necklace: true, scale: 1.1 },
      sharpness: 1.0, fov: 72, range: 11, turn: 4, walk: 1.4,
      deskTime: [2.5, 5], tellTime: 0.25, tellSound: 'page',
      feintChance: 0.4, patrolChance: 0.6, patrolNodes: [3, 5], glanceDur: [1.5, 2.5], lookAtPlayer: 0.45, hearing: 1.5,
      sweep: true, sweepEvery: [22, 32], patrolTowardPlayer: 0.5,
    }],
    suspAt: 40, alertAt: 75, decay: 3.5, creakChance: 0.45, premierNotice: 1.3, rapporteurEvery: [10, 16],
    events: ['phone', 'door', 'sick', 'snore', 'clumsy', 'fire', 'question'], eventsEvery: [22, 32],
    items: { gomme: 3, livre: 1, eternuer: 2 },
  },
];

/* =========================================================================
   Défis : 3 par niveau (liste « defis » ci-dessus). Chacun rapporte +0,5 pt.
   check(g) est testé en continu ; atEnd = vérifié seulement à la fin.
   ========================================================================= */
AS.DEFIS = {
  write50:       { text: 'Recopier la moitié de ta copie', check: (g) => g.cheat.written >= 0.5 },
  fullCopy:      { text: 'Recopier 90 % de ta copie', check: (g) => g.cheat.written >= 0.9 },
  papers1:       { text: 'Recevoir un papier du complice', check: (g) => g.stats.papers >= 1 },
  papers2:       { text: 'Recevoir 2 papiers du complice', check: (g) => g.stats.papers >= 2 },
  dormeurHit:    { text: 'Réveiller le dormeur avec une gomme', check: (g) => g.stats.dormeurHit },
  rapporteurHit: { text: 'Toucher le rapporteur avec une gomme', check: (g) => g.stats.rapporteurHit },
  corrige:       { text: 'Lire le corrigé sur le bureau du prof', check: (g) => g.stats.corrige >= 0.05 },
  goodAnswer:    { text: 'Bien répondre quand le prof t’interroge', check: (g) => g.stats.goodAnswer },
  helpAsked:     { text: 'Lever la main et obtenir un indice', check: (g) => g.stats.help },
  noPhone:       { text: 'Finir sans toucher au téléphone', atEnd: true, check: (g) => !g.stats.phoneUsed },
  ghost:         { text: 'Ne jamais dépasser 30 % de suspicion', atEnd: true, check: (g) => g.susp.maxEver <= 30 },
};

/* =========================================================================
   Interrogations : le prof te pose une question, tu as quelques secondes.
   good = rassure le prof · bad = il se méfie · funny = la classe rit
   ========================================================================= */
AS.QUESTIONS = {
  all: [
    { q: 'Toi, là ! Tu en es où ?', a: [['J’attaque la dernière question !', 'good'], ['Euh… c’est quoi la question ?', 'bad'], ['Je médite sur le sens de la vie.', 'funny']] },
    { q: 'Pourquoi tu regardes partout comme ça ?', a: [['Je regardais l’horloge, il reste combien ?', 'good'], ['Quoi ? Moi ? Non ! Personne !', 'bad'], ['Je cherche l’inspiration au plafond.', 'funny']] },
    { q: 'Tu veux une feuille en plus ?', a: [['Oui, j’ai beaucoup de choses à dire !', 'good'], ['Non, j’ai même pas fini la première…', 'bad'], ['Une feuille… de réponses ?', 'funny']] },
    { q: 'C’est toi qui fais tout ce bruit ?', a: [['Non, je travaille en silence.', 'good'], ['C’est mon voisin ! Enfin… non.', 'bad'], ['C’est mon cerveau qui chauffe.', 'funny']] },
  ],
  1: [{ q: 'Combien font 7 × 8 ?', a: [['56', 'good'], ['54', 'bad'], ['Une bonne note ?', 'funny']] }],
  2: [{ q: 'En quelle année a eu lieu la prise de la Bastille ?', a: [['1789', 'good'], ['1515', 'bad'], ['L’année dernière ?', 'funny']] }],
  3: [{ q: 'Quelle est l’unité de la résistance électrique ?', a: [['L’ohm', 'good'], ['Le volt', 'bad'], ['La résistance… à la triche ?', 'funny']] }],
  4: [{ q: 'Qui a écrit « Je pense, donc je suis » ?', a: [['Descartes', 'good'], ['Victor Hugo', 'bad'], ['Mon voisin, sur sa copie', 'funny']] }],
  5: [{ q: 'Que dit le règlement sur les téléphones ?', a: [['Éteints et rangés dans le sac !', 'good'], ['Euh… en mode vibreur ?', 'bad'], ['Quel téléphone ?', 'funny']] }],
};
