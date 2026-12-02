/* =========================================================================
   Salon.js — salles d'attente, codes à 4 chiffres, cycle de vie des parties
   ========================================================================= */
'use strict';
const crypto = require('crypto');
const { AS } = require('./Donnees');
const { Partie } = require('./Partie');
const V = require('./Validation');

const MAX_JOUEURS = 4, MIN_JOUEURS = 2, MAX_SALONS = 300;
const VIDE_MS = 5 * 60 * 1000; // un salon vide est supprimé après 5 minutes
const MODES = ['coop'];        // « competition » et « prof » arriveront à l'étape suivante

class Salon {
  constructor(code) {
    this.code = code; this.joueurs = new Map(); this.hote = null; this.mode = 'coop'; this.niveau = 1;
    this.partie = null; this.videDepuis = Date.now(); this.dernierTick = 0;
  }
  get connectes() { return [...this.joueurs.values()].filter((j) => j.connecte); }

  ajouter(socket, pseudo) {
    const prises = new Set([...this.joueurs.values()].map((j) => j.couleur));
    const j = { id: socket.id, socket, pseudo, couleur: V.COULEURS.find((c) => !prises.has(c)) || V.COULEURS[0], cachette: 'trousse', pret: false, connecte: true };
    this.joueurs.set(j.id, j);
    if (!this.hote) this.hote = j.id;
    this.videDepuis = 0;
    return j;
  }
  /** Départ d'un joueur. En pleine partie, sa place lui est gardée 30 s. */
  partir(id, definitif) {
    const j = this.joueurs.get(id);
    if (!j) return;
    if (this.partie && !this.partie.fini) {
      j.connecte = false; j.socket = null;
      if (definitif) this.partie.abandonner(id); else this.partie.deconnecter(id);
    } else this.joueurs.delete(id);
    this._nouvelHote();
    if (!this.connectes.length) this.videDepuis = Date.now();
    this.diffuserSalon();
  }
  _nouvelHote() {
    const h = this.joueurs.get(this.hote);
    if (h && h.connecte) return;
    const c = this.connectes[0];
    this.hote = c ? c.id : null;
  }
  /** Reprend sa place pendant une partie. */
  reprendre(socket, pseudo) {
    if (!this.partie || this.partie.fini) return null;
    const p = this.partie.reprendre(pseudo, socket.id);
    if (!p) return null;
    for (const [id, j] of this.joueurs) {
      if (j.connecte || V.cle(j.pseudo) !== V.cle(pseudo)) continue;
      this.joueurs.delete(id);
      Object.assign(j, { id: socket.id, socket, connecte: true });
      this.joueurs.set(j.id, j);
      this.videDepuis = 0;
      this._nouvelHote();
      return j;
    }
    return null;
  }
  profil(j, brut) {
    const o = V.objet(brut);
    const c = V.couleur(o.couleur);
    if (c && ![...this.joueurs.values()].some((x) => x !== j && x.couleur === c)) j.couleur = c;
    if (typeof o.cachette === 'string' && Object.prototype.hasOwnProperty.call(AS.HIDES, o.cachette)) j.cachette = o.cachette;
    this.diffuserSalon();
  }
  configurer(j, brut) {
    if (j.id !== this.hote || this.enJeu) return;
    const o = V.objet(brut);
    if (MODES.includes(o.mode)) this.mode = o.mode;
    const n = V.entier(o.niveau, 1, AS.LEVELS.length);
    if (n) this.niveau = n;
    this.diffuserSalon();
  }
  get enJeu() { return !!this.partie && !this.partie.fini; }

  /** Renvoie un message d'erreur, ou null si la partie est lancée. */
  lancer(j) {
    if (j.id !== this.hote) return 'Seul l’hôte peut lancer la partie.';
    if (this.enJeu) return 'Partie déjà commencée';
    const l = this.connectes;
    if (l.length < MIN_JOUEURS) return 'Il faut au moins 2 joueurs.';
    if (l.some((x) => !x.pret && x.id !== this.hote)) return 'Tout le monde n’est pas prêt.';
    this.partie = new Partie(this.niveau, l);
    this.dernierTick = Date.now();
    l.forEach((x) => { x.pret = false; });
    this.diffuserSalon();
    this.envoyerDebut();
    return null;
  }
  envoyerDebut(seul) {
    const d = this.partie.debut();
    (seul ? [seul] : this.connectes).forEach((j) => j.socket.emit('debut', Object.assign({ moi: j.id }, d)));
  }

  /** Un pas de simulation + envoi de l'état (20 fois par seconde). */
  tick() {
    const P = this.partie;
    if (!P || P.fini) return;
    const now = Date.now(), dt = Math.min(0.1, (now - this.dernierTick) / 1000);
    this.dernierTick = now;
    P.tick(dt);
    const commun = P.etatCommun(), evs = P.prendreEvenements();
    for (const j of this.connectes) {
      const p = P.joueurs.get(j.id);
      if (!p) continue;
      j.socket.volatile.emit('etat', { c: commun, m: P.etatPrive(p) });
      const pourMoi = evs.filter((e) => !e.pour || e.pour === j.id);
      if (pourMoi.length) j.socket.emit('ev', pourMoi); // jamais perdu, contrairement à « etat »
    }
    if (P.fini) {
      const r = P.resultat();
      this.connectes.forEach((j) => j.socket.emit('fin', r));
      for (const [id, j] of this.joueurs) if (!j.connecte) this.joueurs.delete(id);
      this._nouvelHote();
      this.diffuserSalon();
    }
  }
  diffuserSalon() {
    const base = {
      code: this.code, hote: this.hote, mode: this.mode, niveau: this.niveau, enJeu: this.enJeu, max: MAX_JOUEURS,
      joueurs: this.connectes.map((j) => ({ id: j.id, pseudo: j.pseudo, couleur: j.couleur, cachette: j.cachette, pret: j.pret })),
    };
    this.connectes.forEach((j) => j.socket.emit('salon', Object.assign({ moi: j.id }, base)));
  }
}

class Salons {
  constructor() { this.liste = new Map(); }
  creer() {
    if (this.liste.size >= MAX_SALONS) return null;
    let code;
    do { code = String(crypto.randomInt(0, 10000)).padStart(4, '0'); } while (this.liste.has(code));
    const s = new Salon(code);
    this.liste.set(code, s);
    return s;
  }
  get(code) { return this.liste.get(code) || null; }
  tick() {
    for (const s of this.liste.values()) {
      try { s.tick(); } catch (e) {
        // Une partie qui plante ne doit pas faire tomber les autres
        console.error('Erreur dans la partie ' + s.code, e);
        if (s.partie) s.partie.fini = true;
        s.connectes.forEach((j) => j.socket.emit('erreur', 'La partie a rencontré un problème.'));
        s.partie = null; s.diffuserSalon();
      }
    }
  }
  nettoyer(maintenant = Date.now()) {
    for (const [c, s] of this.liste) if (s.videDepuis && !s.connectes.length && maintenant - s.videDepuis > VIDE_MS) this.liste.delete(c);
  }
}

module.exports = { Salons, MAX_JOUEURS };
