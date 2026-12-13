/**
 * eprom.js — Logique métier pure pour le générateur d'images EPROM 27C64
 * Éditeur « Feu de Pharmacie » 16×16 — Pharmacie du Pipo
 *
 * Aucune dépendance au DOM. Toutes les fonctions sont exportées comme
 * propriétés de l'objet global `Eprom` pour usage direct dans le navigateur
 * (balise <script src="eprom.js">), ou via ESM (import { ... } from './eprom.js').
 *
 * Nomenclature :
 *   g    : tableau plat de 256 valeurs 0/1, index = y*16 + x, y=0 en haut
 *   frame: { g: Uint8Array(256), h: entier 1..128 }
 *   quadrant : 'HG' | 'HD' | 'BG' | 'BD'
 */

'use strict';

// ─────────────────────────────────────────────────────────────────────────────
// 1. Calcul des octets d'un quadrant pour une trame
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Calcule les 8 octets d'un quadrant pour une trame donnée.
 *
 * @param {ArrayLike<number>} g        - Tableau plat 256 valeurs 0/1 (y*16+x)
 * @param {'HG'|'HD'|'BG'|'BD'} quadrant
 * @param {{ activeHigh?: boolean, mirror?: boolean }} opts
 *   activeHigh : true  → LED allumée quand le bit vaut 1 (défaut : true)
 *   mirror     : false → bit dx = colonne x0+dx ; true → bit (7-dx) = colonne x0+dx
 * @returns {Uint8Array} 8 octets, un par ligne du quadrant
 */
function frameToQuadrantBytes(g, quadrant, { activeHigh = true, mirror = false } = {}) {
  // Origine du quadrant dans la grille 16×16
  const x0 = quadrant[1] === 'D' ? 8 : 0;   // 'D' (droite) → colonne 8
  const y0 = quadrant[0] === 'B' ? 8 : 0;   // 'B' (bas)    → ligne 8

  const result = new Uint8Array(8);
  for (let dy = 0; dy < 8; dy++) {
    let val = 0;
    for (let dx = 0; dx < 8; dx++) {
      // Pixel actif ?
      if (g[(y0 + dy) * 16 + (x0 + dx)]) {
        // Position du bit : dx si normal, (7-dx) si miroir
        val |= 1 << (mirror ? 7 - dx : dx);
      }
    }
    // Polarité : actif-bas → complémenter
    result[dy] = activeHigh ? val : (~val & 0xFF);
  }
  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Extension de la séquence (liste de slots)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Construit la liste des indices de trames répétés selon leur durée h.
 * frames[i].h copies de l'index i → tableau de longueur T = Σ h_i
 *
 * @param {Array<{ h: number }>} frames
 * @returns {number[]}
 */
function expandSequence(frames) {
  const seq = [];
  for (let i = 0; i < frames.length; i++) {
    for (let k = 0; k < frames[i].h; k++) {
      seq.push(i);
    }
  }
  return seq;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Validation du projet
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Valide un projet et calcule des métriques utiles.
 *
 * @param {{ per: number, frames: Array<{ h: number }> }} project
 * @returns {{
 *   errors:      string[],
 *   warnings:    string[],
 *   total:       number,   // T = somme des h
 *   perfectLoop: boolean   // per % T === 0
 * }}
 */
function validateProject(project) {
  const errors = [];
  const warnings = [];
  const per = project.per;
  const T = project.frames.reduce((s, f) => s + f.h, 0);

  if (T > per) {
    errors.push(`Séquence trop longue : ${T} / ${per} balayages.`);
  } else if (per % T !== 0) {
    warnings.push(
      `${T} / ${per} balayages : la boucle ne retombe pas juste. ` +
      `Utilisez « Ajuster » ou changez les durées.`
    );
  }

  return {
    errors,
    warnings,
    total: T,
    perfectLoop: T <= per && per % T === 0,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Construction des 4 images EPROM
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Génère les 4 images EPROM 8192 octets.
 *
 * @param {{
 *   per:    number,
 *   act:    boolean,
 *   mir:    boolean,
 *   frames: Array<{ g: ArrayLike<number>, h: number }>
 * }} project
 * @returns {{ HG: Uint8Array, HD: Uint8Array, BG: Uint8Array, BD: Uint8Array }}
 * @throws {Error} si T > per (séquence trop longue)
 */
function buildEpromImages(project) {
  const { per, act, mir, frames } = project;
  const seq = expandSequence(frames);
  const T   = seq.length;

  if (T > per) {
    throw new Error(`Séquence trop longue : ${T} / ${per} balayages.`);
  }

  // Pré-calculer les 8 octets de chaque trame × quadrant
  const opts = { activeHigh: act, mirror: mir };
  const quadrants = ['HG', 'HD', 'BG', 'BD'];
  const precomp = frames.map(f => {
    const row = {};
    for (const q of quadrants) {
      row[q] = frameToQuadrantBytes(f.g, q, opts);
    }
    return row;
  });

  // Remplissage des buffers
  const buffers = {};
  for (const q of quadrants) {
    const buf = new Uint8Array(8192);
    for (let a = 0; a < 8192; a++) {
      const ligne    = a & 7;              // bits 0..2 → ligne 0..7
      const balayage = a >> 3;             // bits 3..12 → n° de balayage
      const slot     = (balayage % per) % T;
      buf[a] = precomp[seq[slot]][q][ligne];
    }
    buffers[q] = buf;
  }

  return buffers;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Ajustement et équilibrage des durées
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Allonge la dernière trame pour que T = per (boucle parfaite).
 * Retourne un nouveau projet (ne mute pas l'original).
 *
 * @param {{ per: number, frames: Array<{ h: number, g: any }> }} project
 * @returns {typeof project}
 */
function fitLastFrame(project) {
  const T = project.frames.reduce((s, f) => s + f.h, 0);
  const delta = project.per - T;
  if (delta <= 0) return project; // rien à faire

  const frames = project.frames.map((f, i) =>
    i === project.frames.length - 1
      ? { ...f, h: f.h + delta }
      : { ...f }
  );
  return { ...project, frames };
}

/**
 * Distribue per balayages équitablement entre toutes les trames.
 * Chaque trame reçoit Math.floor(per / N) balayages ;
 * le reste (per mod N) est ajouté à la dernière trame.
 * Résultat : toutes les trames ont la même durée sauf éventuellement
 * la dernière qui est ≥ aux autres, et T = per exactement.
 *
 * @param {{ per: number, frames: Array<{ h: number, g: any }> }} project
 * @returns {typeof project}
 */
function balanceFrames(project) {
  const N     = project.frames.length;
  const base  = Math.floor(project.per / N);  // durée plancher pour chaque trame
  const reste = project.per - base * N;        // surplus donné à la dernière

  const frames = project.frames.map((f, i) => ({
    ...f,
    h: i === N - 1 ? base + reste : base,
  }));
  return { ...project, frames };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Sérialisation / désérialisation du projet
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Sérialise un projet en chaîne JSON (format de sauvegarde).
 * Les grilles Uint8Array sont converties en chaînes de '0'/'1'.
 *
 * @param {{ v:number, per:number, act:boolean, mir:boolean,
 *            frames: Array<{ h:number, g: ArrayLike<number> }> }} project
 * @returns {string}
 */
function serializeProject(project) {
  return JSON.stringify({
    v:   project.v ?? 1,
    per: project.per,
    act: project.act,
    mir: project.mir,
    frames: project.frames.map(f => ({
      h: f.h,
      g: Array.from(f.g).join(''),
    })),
  });
}

/**
 * Désérialise et valide strictement une chaîne JSON de projet.
 *
 * @param {string} json
 * @returns {{ v:number, per:number, act:boolean, mir:boolean,
 *             frames: Array<{ h:number, g: Uint8Array }> }}
 * @throws {Error} avec message descriptif si le JSON est invalide
 */
function parseProject(json) {
  let raw;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    throw new Error('JSON invalide : ' + e.message);
  }

  // Vérifications structurelles
  if (!raw || typeof raw !== 'object') throw new Error('Le projet doit être un objet JSON.');
  if (![512, 1024].includes(raw.per))  throw new Error(`per invalide : ${raw.per} (attendu 512 ou 1024).`);
  if (!Array.isArray(raw.frames) || raw.frames.length === 0) {
    throw new Error('frames doit être un tableau non vide.');
  }

  const frames = raw.frames.map((f, i) => {
    const prefix = `Trame ${i} :`;
    if (typeof f.h !== 'number' || !Number.isInteger(f.h) || f.h < 1 || f.h > 128) {
      throw new Error(`${prefix} h invalide (${f.h}), attendu entier 1..128.`);
    }
    if (typeof f.g !== 'string' || f.g.length !== 256) {
      throw new Error(`${prefix} g doit être une chaîne de 256 caractères (longueur : ${f.g?.length}).`);
    }
    if (!/^[01]{256}$/.test(f.g)) {
      throw new Error(`${prefix} g contient des caractères autres que '0' et '1'.`);
    }
    return {
      h: f.h,
      g: Uint8Array.from(f.g, c => Number(c)),
    };
  });

  return {
    v:      raw.v ?? 1,
    per:    raw.per,
    act:    raw.act !== false,   // défaut true si absent
    mir:    !!raw.mir,
    frames,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. Export des fichiers .bin (téléchargements directs)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Télécharge les 4 fichiers .bin directement dans le navigateur.
 * Crée un lien <a> temporaire pour chaque fichier.
 *
 * @param {{ HG: Uint8Array, HD: Uint8Array, BG: Uint8Array, BD: Uint8Array }} images
 */
function downloadBinFiles(images) {
  for (const q of ['HG', 'HD', 'BG', 'BD']) {
    const blob = new Blob([images[q]], { type: 'application/octet-stream' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `memoire_${q}.bin`;
    a.click();
    URL.revokeObjectURL(url);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. Export ZIP sans compression (option alternative)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Calcule le CRC-32 (algorithme standard ZIP) d'un Uint8Array.
 *
 * @param {Uint8Array} data
 * @returns {number} CRC-32 non signé
 */
function crc32(data) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) {
    c ^= data[i];
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (c >>> 1) ^ 0xEDB88320 : c >>> 1;
    }
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/**
 * Construit un fichier ZIP sans compression (méthode 0) contenant les 4 .bin.
 *
 * @param {{ HG: Uint8Array, HD: Uint8Array, BG: Uint8Array, BD: Uint8Array }} images
 * @returns {Blob} archive ZIP valide
 */
function buildZip(images) {
  const enc   = new TextEncoder();
  const parts = [];    // entrées locales
  const cd    = [];    // répertoire central
  let   cdOffset = 0; // offset courant dans le flux

  for (const q of ['HG', 'HD', 'BG', 'BD']) {
    const name    = `memoire_${q}.bin`;
    const nameEnc = enc.encode(name);
    const data    = images[q];
    const crc     = crc32(data);
    const size    = data.length; // 8192

    // ── En-tête local (30 octets + nom) ──────────────────────────────
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0,  0x04034B50, true); // signature
    local.setUint16(4,  20,         true); // version minimale
    local.setUint16(6,  0,          true); // flags
    local.setUint16(8,  0,          true); // méthode 0 = stockage
    local.setUint16(10, 0,          true); // heure modif (non utilisée)
    local.setUint16(12, 0,          true); // date modif
    local.setUint32(14, crc,        true); // CRC-32
    local.setUint32(18, size,       true); // taille compressée
    local.setUint32(22, size,       true); // taille non-compressée
    local.setUint16(26, nameEnc.length, true); // longueur du nom
    local.setUint16(28, 0,          true); // extra field length

    parts.push(new Uint8Array(local.buffer));
    parts.push(nameEnc);
    parts.push(data);

    // ── Entrée du répertoire central (46 octets + nom) ────────────────
    const cde = new DataView(new ArrayBuffer(46));
    cde.setUint32(0,  0x02014B50, true); // signature
    cde.setUint16(4,  20,         true); // version créateur
    cde.setUint16(6,  20,         true); // version minimale
    cde.setUint16(8,  0,          true); // flags
    cde.setUint16(10, 0,          true); // méthode
    cde.setUint16(12, 0,          true); // heure
    cde.setUint16(14, 0,          true); // date
    cde.setUint32(16, crc,        true); // CRC-32
    cde.setUint32(20, size,       true); // taille compressée
    cde.setUint32(24, size,       true); // taille non-compressée
    cde.setUint16(28, nameEnc.length, true);
    cde.setUint16(30, 0,          true); // extra
    cde.setUint16(32, 0,          true); // commentaire
    cde.setUint16(34, 0,          true); // disque de départ
    cde.setUint16(36, 0,          true); // attributs internes
    cde.setUint32(38, 0,          true); // attributs externes
    cde.setUint32(42, cdOffset,   true); // offset de l'en-tête local

    cd.push(new Uint8Array(cde.buffer));
    cd.push(nameEnc);

    cdOffset += 30 + nameEnc.length + size;
  }

  // Taille totale du répertoire central
  let cdSize = 0;
  cd.forEach(x => { cdSize += x.length; });

  // ── Fin de répertoire central (22 octets) ────────────────────────────
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0,  0x06054B50, true); // signature
  eocd.setUint16(4,  0,          true); // numéro de disque
  eocd.setUint16(6,  0,          true); // disque du répertoire central
  eocd.setUint16(8,  4,          true); // nb entrées sur ce disque
  eocd.setUint16(10, 4,          true); // nb entrées total
  eocd.setUint32(12, cdSize,     true); // taille du répertoire central
  eocd.setUint32(16, cdOffset,   true); // offset du répertoire central
  eocd.setUint16(20, 0,          true); // longueur commentaire

  return new Blob([...parts, ...cd, new Uint8Array(eocd.buffer)], {
    type: 'application/zip',
  });
}

/**
 * Télécharge le ZIP des 4 fichiers .bin dans le navigateur.
 *
 * @param {{ HG: Uint8Array, HD: Uint8Array, BG: Uint8Array, BD: Uint8Array }} images
 * @param {string} [filename='pharmacie_eprom.zip']
 */
function downloadZip(images, filename = 'pharmacie_eprom.zip') {
  const blob = buildZip(images);
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ─────────────────────────────────────────────────────────────────────────────
// 9. Export (double mode : navigateur et Node/ESM)
// ─────────────────────────────────────────────────────────────────────────────

const EpromAPI = {
  frameToQuadrantBytes,
  expandSequence,
  validateProject,
  buildEpromImages,
  fitLastFrame,
  balanceFrames,
  serializeProject,
  parseProject,
  crc32,
  buildZip,
  downloadBinFiles,
  downloadZip,
};

// CommonJS / Node
if (typeof module !== 'undefined' && module.exports) {
  module.exports = EpromAPI;
}
// Navigateur global
if (typeof globalThis !== 'undefined') {
  globalThis.Eprom = EpromAPI;
}
