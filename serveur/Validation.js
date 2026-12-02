/* =========================================================================
   Validation.js — on ne fait JAMAIS confiance à ce qui vient d'un navigateur
   ========================================================================= */
'use strict';

const COULEURS = ['#ff7f11', '#3a86ff', '#e63946', '#2a9d8f', '#8338ec', '#ffbe0b', '#ef476f', '#495057'];
const MESSAGES = ['Attention !', 'Il arrive !', 'Je fais diversion', 'Merci !'];

// Petite liste de mots refusés dans les pseudos (comparés sans accents ni chiffres-lettres)
const MOTS_INTERDITS = ['connard', 'connasse', 'salope', 'putain', 'pute', 'encule', 'batard', 'nazi', 'hitler', 'fdp', 'ntm', 'negre', 'pedo', 'merde', 'bite', 'couille', 'niquer', 'nique'];

/** Code de partie : exactement 4 chiffres, sinon null. */
function code(v) { return typeof v === 'string' && /^[0-9]{4}$/.test(v) ? v : null; }

/** Pseudo nettoyé (2 à 12 caractères : lettres, chiffres, espace, - et _), sinon null. */
function pseudo(v) {
  if (typeof v !== 'string' || v.length > 60) return null;
  const p = v.normalize('NFKC').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 12).trim();
  if (p.length < 2) return null;
  const brut = cle(p).replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/[^a-z]/g, '');
  if (MOTS_INTERDITS.some((m) => brut.includes(m))) return null;
  return p;
}
/** Forme comparable d'un pseudo (sans accents ni majuscules). */
function cle(p) { return p.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }

const couleur = (v) => (COULEURS.includes(v) ? v : null);
const entier = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null);
/** Nombre fini ramené dans [min, max] ; 0 (ou min) si la valeur est absurde. */
function nombre(v, min, max) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return Math.max(min, Math.min(max, 0));
  return Math.max(min, Math.min(max, v));
}
const objet = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** Point 3D {x,y,z} fini, sinon null. */
function point(v) {
  const o = objet(v);
  return ['x', 'y', 'z'].every((k) => typeof o[k] === 'number' && Number.isFinite(o[k]) && Math.abs(o[k]) < 100) ? { x: o.x, y: o.y, z: o.z } : null;
}

/** Limiteur « seau à jetons » : debit messages/s en moyenne, reserve en rafale. */
class Limiteur {
  constructor(debit, reserve) { this.debit = debit; this.reserve = reserve; this.jetons = reserve; this.t = Date.now(); }
  ok() {
    const now = Date.now();
    this.jetons = Math.min(this.reserve, this.jetons + ((now - this.t) / 1000) * this.debit);
    this.t = now;
    if (this.jetons < 1) return false;
    this.jetons--;
    return true;
  }
}

module.exports = { COULEURS, MESSAGES, code, pseudo, cle, couleur, entier, nombre, objet, point, Limiteur };
