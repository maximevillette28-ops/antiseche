/* Test automatique : npm test  (démarre un vrai serveur + de faux joueurs) */
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const assert = require('assert');
const { io } = require('socket.io-client');
const { AS } = require('../serveur/Donnees');
const { Partie } = require('../serveur/Partie');
const { Salons } = require('../serveur/Salon');
const V = require('../serveur/Validation');

const PORT = 3987, URL = 'http://127.0.0.1:' + PORT;
const U2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0;
const verifier = (nom, cond) => { assert.ok(cond, 'ÉCHEC : ' + nom); ok++; console.log('  ok - ' + nom); };

function client() {
  const s = io(URL, { transports: ['websocket'], forceNew: true, reconnection: false });
  s.evs = []; s.etats = 0;
  s.on('salon', (d) => { s.salon = d; });
  s.on('debut', (d) => { s.debut = d; });
  s.on('etat', (d) => { s.etat = d; s.etats++; });
  s.on('ev', (l) => s.evs.push(...l));
  s.on('fin', (r) => { s.fin = r; });
  s.dem = (ev, ...a) => new Promise((res) => s.emit(ev, ...a, res));
  return new Promise((res) => s.on('connect', () => res(s)));
}

async function unitaires() {
  console.log('Validation');
  verifier('code à 4 chiffres seulement', V.code('0042') === '0042' && !V.code('42') && !V.code(4827) && !V.code('12a4') && !V.code(null));
  verifier('pseudo filtré et coupé à 12', V.pseudo('  Léa<script> ') === 'Léascript' && V.pseudo('abcdefghijklmnop').length === 12 && !V.pseudo('a') && !V.pseudo({}) && !V.pseudo('C0nn4rd'));
  verifier('nombres absurdes neutralisés', V.nombre(NaN, -1, 1) === 0 && V.nombre(1e9, -1, 1) === 1 && V.nombre('9', -1, 1) === 0 && V.point({ x: 1, y: Infinity, z: 0 }) === null);

  console.log('Salons');
  const S = new Salons(), codes = new Set();
  for (let i = 0; i < 300; i++) codes.add(S.creer().code);
  verifier('300 codes uniques, puis « plein »', codes.size === 300 && S.creer() === null);
  S.nettoyer(Date.now() + 4 * 60000); verifier('salon vide gardé 4 min', S.liste.size === 300);
  S.nettoyer(Date.now() + 5 * 60000 + 1000); verifier('salon vide supprimé après 5 min', S.liste.size === 0);

  console.log('Simulation');
  const jeu = (niv, n) => new Partie(niv, Array.from({ length: n }, (_, i) => ({ id: 'j' + i, pseudo: 'J' + i, couleur: V.COULEURS[i], cachette: Object.keys(AS.HIDES)[i % 4] })));
  const aveugle = (P) => P.teachers.forEach((t) => { t.canSee = () => false; t.hear = () => {}; });
  const avancer = (P, n) => { for (let i = 0; i < n && !P.fini; i++) P.tick(0.05); };
  for (let niv = 1; niv <= 5; niv++) {
    const P = jeu(niv, 4), s = new Set([...P.joueurs.values()].map((p) => p.seat));
    verifier('niveau ' + niv + ' : 4 places distinctes, 4 voisins', s.size === 4 && P.eleves.filter((e) => e.role === 'premier').length === 4 && !P.eleves.some((e) => s.has(e.seat)));
  }
  { // lecture puis recopie ; on ne recopie que ce qu'on a trouvé
    const P = jeu(1, 2), p = P.joueurs.get('j0'); aveugle(P); P.eventT = 1e9;
    P.recevoirInput('j0', { use: true, t: 'trousse' }); avancer(P, 200);
    const tr = p.trouve.size; verifier('lire la trousse donne des réponses (' + tr + ')', tr >= 5 && tr <= 8);
    P.recevoirInput('j0', { w: true }); avancer(P, 200);
    verifier('on ne recopie jamais plus que trouvé', p.ecrit === p.trouve.size);
    P.recevoirInput('j0', { use: true, t: 'corrige' }); avancer(P, 20); verifier('cachette absente du niveau refusée', p.active === null);
    P.recevoirInput('j0', { use: true, t: '__proto__' }); avancer(P, 5); verifier('nom piégé (__proto__) refusé', p.active === null);
    P.recevoirInput('j0', { use: true, t: 'voisin' }); avancer(P, 10); verifier('copier sans se pencher refusé', p.active === null);
    P.recevoirInput('j0', { use: true, t: 'voisin', l: -1, d: true }); p.couvert = 0; avancer(P, 20); verifier('copier en se penchant accepté', p.active === 'voisin' || p.couvert > 0);
    // papier
    const q = P.joueurs.get('j1'), avant = p.trouve.size;
    P.recevoirInput('j0', {}); P.recevoirAction('j0', { type: 'papier', vers: 'j1' }); avancer(P, 60);
    verifier('le papier arrive (5 réponses max)', q.papierRecu.length > 0 && q.papierRecu.length <= 5);
    P.recevoirInput('j1', { use: true, t: 'papierRecu' }); avancer(P, 120);
    verifier('le coéquipier lit le papier', q.trouve.size > 0 && q.trouve.size <= 5 && q.papierRecu.length === 0);
    P.recevoirAction('j1', { type: 'papier', vers: 'j0' }); avancer(P, 60);
    verifier('renvoyer les mêmes réponses ne crée rien', p.trouve.size === avant && p.papierRecu.length === 0);
    const reste = p.papiers; P.recevoirAction('j0', { type: 'papier', vers: 'j0' }); P.recevoirAction('j0', { type: 'papier', vers: 'inconnu' });
    verifier('papier à soi-même ou à un inconnu refusé', p.papiers === reste);
  }
  { // interception
    const P = jeu(1, 2), p = P.joueurs.get('j0'); aveugle(P); p.trouve.add(1); p.trouve.add(2);
    P.teachers[0].canSee = () => true; P.recevoirAction('j0', { type: 'papier', vers: 'j1' }); avancer(P, 3);
    verifier('papier intercepté : perdu, suspicion sur l’envoyeur', !P.vols.length && P.evs.some((e) => e.t === 'intercepte') && p.suspMax >= 25 && !P.joueurs.get('j1').papierRecu.length);
  }
  { // un joueur pris rend le prof plus méfiant envers les autres
    const P = jeu(1, 3), p = P.joueurs.get('j0'), q = P.joueurs.get('j1'), t = P.teachers[0];
    P.recevoirInput('j0', { use: true, t: 'trousse' }); avancer(P, 5);
    p.susp[0] = 100; p.suspT[0] = P.time; avancer(P, 1);
    verifier('joueur pris : seul lui est éliminé', p.attrape && !q.attrape && !P.fini && t.state !== 'caught');
    verifier('joueur pris : méfiance accrue pour les autres', P.mefiance > 1 && q.susp[0] > 10 && q.memoire[0] === 1);
    P.recevoirAction('j0', { type: 'gomme', cible: { x: 0, y: 1, z: -3 } }); verifier('un joueur pris ne peut plus agir', p.items.gomme === 3);
    q.susp[0] = 100; q.suspT[0] = P.time; avancer(P, 1); const r2 = P.joueurs.get('j2'); r2.susp[0] = 100; r2.suspT[0] = P.time; avancer(P, 2);
    verifier('tout le monde pris : fin', P.fini && P.resultat().moyenne === 0);
  }
  { // suspicion séparée
    const P = jeu(1, 2); P.eventT = 1e9; const t = P.teachers[0]; t._desk = () => { t.rangeFactor = 2; t.desiredGaze = t.gazeYaw = Math.PI; };
    t.canSee = (pt) => Math.abs(pt.x - P.joueurs.get('j0').headPos.x) < 0.3;
    P.recevoirInput('j0', { use: true, t: 'trousse' }); P.recevoirInput('j1', { use: true, t: 'manche' }); avancer(P, 30);
    verifier('chacun sa suspicion', P.joueurs.get('j0').suspMax > 10 && P.joueurs.get('j1').suspMax === 0);
  }
  { // entrées folles
    const P = jeu(5, 4);
    const fous = [null, undefined, 5, 'x', [], {}, { l: 'a', yaw: 'NaN', t: {} }, { type: 'gomme', cible: { x: 1e99, y: 0, z: 0 } }, { type: 'gomme' }, { type: 'papier', vers: {} }, { type: {} }, { type: 'constructor' }, { yaw: Infinity, pitch: -Infinity }];
    for (let i = 0; i < 400; i++) { for (const f of fous) { P.recevoirInput('j0', f); P.recevoirAction('j1', f); P.recevoirChat('j2', f); P.recevoirInput('personne', f); } P.tick(0.05); }
    verifier('400 salves de messages absurdes sans plantage', [...P.joueurs.values()].every((p) => Number.isFinite(p.headPos.x) && Number.isFinite(p.stress)));
  }
  { // parties complètes jouées par des robots
    const res = [];
    for (let niv = 1; niv <= 5; niv++) for (const n of [2, 4]) {
      // Robot prudent : réagit en 0,4 s, range tout (une fois) quand on le regarde, écrit, partage
      const P = jeu(niv, n); let i = 0, max = 0;
      while (!P.fini && i++ < 20000) {
        if (i % 8 === 0) for (const p of P.joueurs.values()) {
          const vu = P.teachers.some((t) => t.canSee(p.headPos) || (t.state === 'alert' && t.cible === p) || U2(t.pos, p.headPos) < 3);
          const aEcrire = p.trouve.size - p.ecrit > 3 || p.trouve.size >= 40;
          const cible = p.papierRecu.length ? 'papierRecu' : [p.hide, 'voisin', 'calculatrice', 'stylo'].find((id) => p.spots[id] && p.spots[id].remaining > 0.001) || null;
          const lire = !vu && !aEcrire && cible;
          if (vu && !p.vuAvant && Object.values(p.spots).some((s) => s.out)) P.recevoirAction(p.id, { type: 'cacher' });
          p.vuAvant = vu;
          P.recevoirInput(p.id, { use: !!lire, w: !lire, t: cible, l: lire && cible === 'voisin' && p.couvert <= 0 ? p.dirVoisin : 0, d: true, yaw: 0, pitch: -0.4 });
          if (!vu && Math.random() < 0.01) P.recevoirAction(p.id, { type: 'papier', vers: 'j' + AS.U.randInt(0, n - 1) });
        }
        P.tick(0.05); P.prendreEvenements(); max = Math.max(max, JSON.stringify(P.etatCommun()).length);
      }
      const r = P.resultat();
      assert.ok(P.fini && r.joueurs.length === n && r.joueurs.every((x) => x.note >= 0 && x.note <= 20 && x.part <= 1), 'partie ' + niv);
      res.push('N' + niv + '×' + n + ' : ' + r.moyenne + '/20, pris ' + r.joueurs.filter((x) => x.attrape).length + '/' + n + ', état ' + max + ' o');
    }
    verifier('10 parties complètes de robots', true); res.forEach((x) => console.log('       ' + x));
  }
}

async function reseau() {
  console.log('Réseau (vrai serveur)');
  const a = await client(), b = await client(), c = await client();
  verifier('code inexistant', (await b.dem('rejoindre', { code: '0000', pseudo: 'Bob' })).erreur === 'Code introuvable');
  verifier('code mal formé', /4 chiffres/.test((await b.dem('rejoindre', { code: '12', pseudo: 'Bob' })).erreur));
  const r = await a.dem('creer', { pseudo: 'Alice' });
  verifier('créer → code à 4 chiffres (' + r.code + ')', r.ok && /^\d{4}$/.test(r.code));
  verifier('pseudo déjà pris (accents/majuscules ignorés)', /déjà pris/.test((await b.dem('rejoindre', { code: r.code, pseudo: 'ÀLICE' })).erreur));
  verifier('rejoindre', (await b.dem('rejoindre', { code: r.code, pseudo: 'Bob' })).ok);
  await pause(50);
  verifier('couleurs différentes', a.salon.joueurs[0].couleur !== a.salon.joueurs[1].couleur);
  b.emit('profil', { couleur: a.salon.joueurs[0].couleur }); await pause(50);
  verifier('couleur déjà prise refusée', a.salon.joueurs[0].couleur !== a.salon.joueurs[1].couleur);
  b.emit('config', { niveau: 3 }); await pause(50); verifier('un invité ne change pas le niveau', a.salon.niveau === 1);
  a.emit('config', { niveau: 2 }); await pause(50); verifier('l’hôte change le niveau', b.salon.niveau === 2);
  verifier('un invité ne lance pas', !(await b.dem('lancer')).ok);
  verifier('pas prêt → pas de lancement', /prêt/.test((await a.dem('lancer')).erreur));
  const d = await client(), e = await client();
  await c.dem('rejoindre', { code: r.code, pseudo: 'Chloé' }); await d.dem('rejoindre', { code: r.code, pseudo: 'Dan' });
  verifier('5e joueur : partie pleine', (await e.dem('rejoindre', { code: r.code, pseudo: 'Eve' })).erreur === 'Partie pleine');
  d.emit('quitter'); c.emit('quitter'); await pause(80);
  verifier('départ de la salle d’attente', a.salon.joueurs.length === 2);
  b.emit('pret', true); await pause(50);
  verifier('lancement', (await a.dem('lancer')).ok);
  await pause(1100);
  verifier('début reçu par les deux', a.debut && b.debut && a.debut.joueurs.length === 2 && a.debut.moi === a.id);
  verifier('environ 20 états par seconde (' + a.etats + ')', a.etats >= 14 && a.etats <= 26);
  verifier('les infos privées ne concernent que soi', a.etat.m.id === a.id && b.etat.m.id === b.id);
  verifier('partie commencée', (await e.dem('rejoindre', { code: r.code, pseudo: 'Eve' })).erreur === 'Partie déjà commencée');
  a.emit('chat', 1); a.emit('chat', 99); a.emit('chat', 'insulte'); await pause(150);
  verifier('chat : message prédéfini seulement', b.evs.filter((x) => x.t === 'chat').length === 1 && b.evs.find((x) => x.t === 'chat').text === 'Il arrive !');
  for (let i = 0; i < 12; i++) a.emit('chat', 0); await pause(200);
  verifier('chat limité contre le spam', b.evs.filter((x) => x.t === 'chat').length <= 4);
  a.emit('input', { use: true, t: 'trousse' }); await pause(2500);
  verifier('tricher en ligne donne des réponses', a.etat.m.tr >= 1);
  a.emit('input', { tr: 40, ec: 40, trouve: 40, ecrit: 40 }); await pause(200);
  verifier('impossible de s’inventer des réponses', a.etat.m.tr < 10 && a.etat.m.ec < 1);
  const avant = a.etat.m.tr;
  b.disconnect(); await pause(300);
  verifier('coupure : la partie continue, place en « absent »', a.etat.c.j.some((j) => j.cn === 0) && a.evs.some((x) => /perdu la connexion/.test(x.text || '')));
  verifier('un autre pseudo ne vole pas la place', !(await e.dem('rejoindre', { code: r.code, pseudo: 'Zoé' })).ok);
  const b2 = await client();
  verifier('retour avec le même pseudo', (await b2.dem('rejoindre', { code: r.code, pseudo: 'bob' })).reprise === true);
  await pause(300);
  verifier('place récupérée', b2.debut && b2.etat && b2.etat.m.id === b2.id && a.etat.c.j.every((j) => j.cn === 1));
  a.disconnect(); await pause(300);
  verifier('l’hôte part : nouvel hôte', b2.salon.hote === b2.id);
  const a2 = await client(); await a2.dem('rejoindre', { code: r.code, pseudo: 'Alice' }); await pause(300);
  verifier('réponses conservées au retour', a2.etat.m.tr >= avant);
  a2.emit('quitter'); await pause(200);
  const a3 = await client();
  verifier('départ volontaire : pas de retour', (await a3.dem('rejoindre', { code: r.code, pseudo: 'Alice' })).erreur === 'Partie déjà commencée');
  // Spam violent : le serveur coupe le tricheur, les autres continuent
  let coupe = false; e.on('disconnect', () => { coupe = true; });
  for (let i = 0; i < 1500; i++) e.emit('input', { x: i }); await pause(800);
  verifier('spammeur déconnecté', coupe);
  const n = b2.etats; await pause(500); verifier('le serveur tourne toujours', b2.etats > n);
  [a2, a3, b2, c, d].forEach((s) => s.disconnect());
}

(async () => {
  await unitaires();
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1' }) });
  let sortie = '';
  srv.stderr.on('data', (x) => { sortie += x; });
  await new Promise((res) => srv.stdout.once('data', res));
  try { await reseau(); assert.strictEqual(sortie, '', 'erreurs serveur : ' + sortie); console.log('\n' + ok + ' vérifications réussies.'); }
  catch (e) { console.error(e.message, sortie); process.exitCode = 1; }
  finally { srv.kill(); }
})().catch((e) => { console.error(e); process.exit(1); });
