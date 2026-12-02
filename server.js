/* =========================================================================
   server.js — serveur ANTISÈCHE (Express + Socket.io)
   -------------------------------------------------------------------------
   Sert le jeu (dossier public/) et fait tourner les parties en ligne.
   Lancer :  npm install   puis   npm start   → http://localhost:3000
   Variables d'environnement (facultatives) :
     PORT        port d'écoute (fourni automatiquement par Render / Railway)
     HOST        adresse d'écoute (défaut 0.0.0.0 = accessible sur le réseau)
     TRUST_PROXY mettre 1 derrière un hébergeur, pour reconnaître les visiteurs
   ========================================================================= */
'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { Salons, MAX_JOUEURS } = require('./serveur/Salon');
const V = require('./serveur/Validation');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public')));
app.get('/sante', (req, res) => res.json({ ok: true, salons: salons.liste.size }));

const serveur = http.createServer(app);
// Messages de 4 Ko maximum : largement assez pour des touches de clavier
const io = new Server(serveur, { maxHttpBufferSize: 4096, pingInterval: 5000, pingTimeout: 8000 });
const salons = new Salons();

/* ---------- Anti-devinette de codes : limite de tentatives par adresse ---------- */
const essais = new Map();
function adresse(socket) {
  if (process.env.TRUST_PROXY === '1') {
    const x = String(socket.handshake.headers['x-forwarded-for'] || '').split(',').pop().trim();
    if (x) return x;
  }
  return socket.handshake.address;
}
function essaiPermis(ip) {
  if (!essais.has(ip)) essais.set(ip, new V.Limiteur(0.5, 40)); // large : toute une école peut partager une adresse
  return essais.get(ip).ok();
}

io.on('connection', (socket) => {
  const ip = adresse(socket);
  const debit = new V.Limiteur(45, 70);     // messages par seconde, tous types
  const parler = new V.Limiteur(0.7, 3);    // messages rapides
  const entrer = new V.Limiteur(0.4, 8);    // créer / rejoindre
  let salon = null, joueur = null, abus = 0;

  // Filtre général : trop de messages → ignorés, et déconnexion si ça continue
  socket.use((paquet, suite) => {
    if (debit.ok()) { abus = Math.max(0, abus - 0.1); return suite(); }
    if (++abus > 200) socket.disconnect(true);
  });
  const reponse = (cb, o) => { if (typeof cb === 'function') cb(o); };
  const refus = (cb, erreur) => reponse(cb, { ok: false, erreur });
  const quitter = (definitif) => {
    if (salon && joueur) salon.partir(joueur.id, definitif);
    salon = null; joueur = null;
  };

  // Une erreur dans un message ne doit jamais faire tomber le serveur
  const sur = (nom, fn) => socket.on(nom, (...args) => { try { fn(...args); } catch (e) { console.error('Message « ' + nom + ' » :', e); } });

  sur('creer', (brut, cb) => {
    if (!entrer.ok() || !essaiPermis(ip)) return refus(cb, 'Trop d’essais, attends un peu.');
    const pseudo = V.pseudo(V.objet(brut).pseudo);
    if (!pseudo) return refus(cb, 'Pseudo refusé : 2 à 12 lettres ou chiffres.');
    quitter(true);
    const s = salons.creer();
    if (!s) return refus(cb, 'Le serveur est plein, réessaie plus tard.');
    salon = s; joueur = s.ajouter(socket, pseudo);
    reponse(cb, { ok: true, code: s.code });
    s.diffuserSalon();
  });

  sur('rejoindre', (brut, cb) => {
    if (!entrer.ok() || !essaiPermis(ip)) return refus(cb, 'Trop d’essais, attends un peu.');
    const o = V.objet(brut), code = V.code(o.code), pseudo = V.pseudo(o.pseudo);
    if (!code) return refus(cb, 'Le code doit faire 4 chiffres.');
    if (!pseudo) return refus(cb, 'Pseudo refusé : 2 à 12 lettres ou chiffres.');
    const s = salons.get(code);
    if (!s) return refus(cb, 'Code introuvable');
    if (salon === s) return refus(cb, 'Tu es déjà dans cette partie.');
    if (s.enJeu) { // retour après une coupure ?
      const j = s.reprendre(socket, pseudo);
      if (!j) return refus(cb, 'Partie déjà commencée');
      quitter(true);
      salon = s; joueur = j;
      reponse(cb, { ok: true, code, reprise: true });
      s.diffuserSalon();
      s.envoyerDebut(j);
      return;
    }
    if (s.joueurs.size >= MAX_JOUEURS) return refus(cb, 'Partie pleine');
    if ([...s.joueurs.values()].some((j) => V.cle(j.pseudo) === V.cle(pseudo))) return refus(cb, 'Ce pseudo est déjà pris.');
    quitter(true);
    salon = s; joueur = s.ajouter(socket, pseudo);
    reponse(cb, { ok: true, code });
    s.diffuserSalon();
  });

  sur('profil', (o) => { if (salon && !salon.enJeu) salon.profil(joueur, o); });
  sur('pret', (v) => { if (salon && !salon.enJeu) { joueur.pret = v === true; salon.diffuserSalon(); } });
  sur('config', (o) => { if (salon) salon.configurer(joueur, o); });
  sur('lancer', (cb) => {
    if (!salon) return refus(cb, 'Tu n’es dans aucune partie.');
    const e = salon.lancer(joueur);
    reponse(cb, e ? { ok: false, erreur: e } : { ok: true });
  });
  sur('input', (o) => { if (salon && salon.enJeu) salon.partie.recevoirInput(joueur.id, o); });
  sur('action', (o) => { if (salon && salon.enJeu) salon.partie.recevoirAction(joueur.id, o); });
  sur('chat', (i) => { if (salon && salon.enJeu && parler.ok()) salon.partie.recevoirChat(joueur.id, i); });
  sur('quitter', () => quitter(true));
  sur('disconnect', () => quitter(false));
});

setInterval(() => salons.tick(), 50);                      // 20 fois par seconde
setInterval(() => { salons.nettoyer(); if (essais.size > 5000) essais.clear(); }, 30000);

serveur.listen(PORT, HOST, () => console.log('ANTISÈCHE en ligne : http://localhost:' + PORT));
