/**
 * Tests unitaires — eprom.js
 * Framework : Vitest  (compatible Jest)
 * Lancer : npm test
 */

import { describe, it, expect } from 'vitest';
import {
  frameToQuadrantBytes,
  expandSequence,
  validateProject,
  buildEpromImages,
  fitLastFrame,
  serializeProject,
  parseProject,
  crc32,
  buildZip,
} from '../src/eprom.js';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Construit une grille 16×16 à partir d'une fonction booléenne f(x,y). */
function makeGrid(fn) {
  const g = new Uint8Array(256);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      g[y * 16 + x] = fn(x, y) ? 1 : 0;
  return g;
}

/** Grille "croix" : pixel allumé si 6<=x<=9 ou 6<=y<=9. */
const GRID_CROSS = makeGrid((x, y) => x >= 6 && x <= 9 || y >= 6 && y <= 9);

/** Grille entièrement allumée. */
const GRID_FULL = makeGrid(() => true);

/** Grille entièrement éteinte. */
const GRID_EMPTY = makeGrid(() => false);

// ─────────────────────────────────────────────────────────────────────────────
// 1. Test "golden" — trame croix, quadrant HG
// ─────────────────────────────────────────────────────────────────────────────
describe('frameToQuadrantBytes — test golden croix HG', () => {
  /**
   * Quadrant HG : x0=0, y0=0 → colonnes 0..7, lignes 0..7
   * Lignes 0..5 : seules les colonnes 6 et 7 sont allumées (car 6<=x<=7 dans 0..7)
   *   → val = (1<<6)|(1<<7) = 0xC0
   * Lignes 6..7 : toute la ligne est dans la bande y∈{6,7} → toutes les colonnes 0..7
   *   → val = 0xFF
   * Résultat attendu : [0xC0, 0xC0, 0xC0, 0xC0, 0xC0, 0xC0, 0xFF, 0xFF]
   */
  it('lignes 0..5 → 0xC0, lignes 6..7 → 0xFF', () => {
    const bytes = frameToQuadrantBytes(GRID_CROSS, 'HG', { activeHigh: true, mirror: false });
    expect(Array.from(bytes)).toEqual([0xC0, 0xC0, 0xC0, 0xC0, 0xC0, 0xC0, 0xFF, 0xFF]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Longueur des fichiers et périodicité
// ─────────────────────────────────────────────────────────────────────────────
describe('buildEpromImages — taille et périodicité', () => {
  const project = {
    per: 512,
    act: true,
    mir: false,
    frames: [{ g: GRID_CROSS, h: 1 }],
  };

  it('chaque image fait exactement 8192 octets', () => {
    const imgs = buildEpromImages(project);
    for (const q of ['HG', 'HD', 'BG', 'BD']) {
      expect(imgs[q].length).toBe(8192);
    }
  });

  it('buf[a] === buf[a + 8*per] pour tout a valide (périodicité)', () => {
    const imgs = buildEpromImages(project);
    const per = project.per;
    // On vérifie les 8*per premières adresses (une période complète)
    for (const q of ['HG', 'HD', 'BG', 'BD']) {
      const buf = imgs[q];
      for (let a = 0; a < 8 * per; a++) {
        expect(buf[a]).toBe(buf[a + 8 * per]);
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Polarité : act=false → complément à 255
// ─────────────────────────────────────────────────────────────────────────────
describe('frameToQuadrantBytes — polarité', () => {
  it('act=false → chaque octet est le complément de act=true', () => {
    for (const q of ['HG', 'HD', 'BG', 'BD']) {
      const hi = frameToQuadrantBytes(GRID_CROSS, q, { activeHigh: true,  mirror: false });
      const lo = frameToQuadrantBytes(GRID_CROSS, q, { activeHigh: false, mirror: false });
      for (let i = 0; i < 8; i++) {
        expect(hi[i] ^ lo[i]).toBe(0xFF);
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Miroir : mir=true → bits inversés (bit-reverse sur 8 bits)
// ─────────────────────────────────────────────────────────────────────────────
describe('frameToQuadrantBytes — miroir', () => {
  /** Inverse les 8 bits d'un octet : bit 0↔7, 1↔6, etc. */
  function bitReverse(b) {
    let r = 0;
    for (let i = 0; i < 8; i++) r |= ((b >> i) & 1) << (7 - i);
    return r;
  }

  it('mir=true → bit-reverse de mir=false pour chaque octet', () => {
    for (const q of ['HG', 'HD', 'BG', 'BD']) {
      const norm = frameToQuadrantBytes(GRID_CROSS, q, { activeHigh: true, mirror: false });
      const mirr = frameToQuadrantBytes(GRID_CROSS, q, { activeHigh: true, mirror: true  });
      for (let i = 0; i < 8; i++) {
        expect(mirr[i]).toBe(bitReverse(norm[i]));
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Séquence à 2 trames — slots et périodicité
// ─────────────────────────────────────────────────────────────────────────────
describe('buildEpromImages — 2 trames (h=3 et h=5, per=512)', () => {
  /**
   * T = 3 + 5 = 8  ;  per = 512 ;  per % T = 0  → perfectLoop = true
   * seq = [0,0,0,1,1,1,1,1]
   * Pour une adresse a :
   *   balayage = a >> 3
   *   slot = (balayage % 512) % 8
   *   si slot < 3 → trame 0 (GRID_FULL)
   *   si slot >= 3 → trame 1 (GRID_EMPTY)
   */
  const frames = [
    { g: GRID_FULL,  h: 3 },
    { g: GRID_EMPTY, h: 5 },
  ];
  const project = { per: 512, act: true, mir: false, frames };

  // Octets attendus pour GRID_FULL et GRID_EMPTY quadrant HG
  const bytesQuadFull  = frameToQuadrantBytes(GRID_FULL,  'HG', { activeHigh: true, mirror: false });
  const bytesQuadEmpty = frameToQuadrantBytes(GRID_EMPTY, 'HG', { activeHigh: true, mirror: false });

  it('slot < 3 (trame FULL) → octets de GRID_FULL', () => {
    const imgs = buildEpromImages(project);
    // balayage 0 → slot 0 < 3 → trame 0
    for (let ligne = 0; ligne < 8; ligne++) {
      const a = 0 * 8 + ligne; // balayage 0
      expect(imgs['HG'][a]).toBe(bytesQuadFull[ligne]);
    }
  });

  it('slot >= 3 (trame EMPTY) → octets de GRID_EMPTY', () => {
    const imgs = buildEpromImages(project);
    // balayage 3 → slot 3 >= 3 → trame 1
    for (let ligne = 0; ligne < 8; ligne++) {
      const a = 3 * 8 + ligne;
      expect(imgs['HG'][a]).toBe(bytesQuadEmpty[ligne]);
    }
  });

  it('per % T = 0 → perfectLoop = true', () => {
    const result = validateProject(project);
    expect(result.perfectLoop).toBe(true);
    expect(result.total).toBe(8);
    expect(result.errors).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Validation — erreurs et avertissements
// ─────────────────────────────────────────────────────────────────────────────
describe('validateProject', () => {
  it('T > per → erreur', () => {
    const project = {
      per: 8,
      frames: [{ h: 10, g: GRID_EMPTY }],
    };
    const result = validateProject(project);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toContain('trop longue');
  });

  it('per % T ≠ 0 → warning (pas erreur)', () => {
    // T=3, per=8 → 8%3=2≠0
    const project = {
      per: 8,
      frames: [{ h: 3, g: GRID_EMPTY }],
    };
    const result = validateProject(project);
    expect(result.errors).toHaveLength(0);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.perfectLoop).toBe(false);
  });

  it('T > per → buildEpromImages lève une erreur', () => {
    const project = {
      per: 4,
      act: true,
      mir: false,
      frames: [{ h: 10, g: GRID_EMPTY }],
    };
    expect(() => buildEpromImages(project)).toThrow('trop longue');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. fitLastFrame — ajustement de la durée
// ─────────────────────────────────────────────────────────────────────────────
describe('fitLastFrame', () => {
  it('rend T = per', () => {
    const project = {
      per: 10,
      frames: [
        { g: GRID_EMPTY, h: 3 },
        { g: GRID_FULL,  h: 2 },
      ],
    };
    const fitted = fitLastFrame(project);
    const T = fitted.frames.reduce((s, f) => s + f.h, 0);
    expect(T).toBe(10);
    expect(fitted.frames[1].h).toBe(7); // 2 + (10-5) = 7
  });

  it('ne mute pas le projet original', () => {
    const project = {
      per: 10,
      frames: [{ g: GRID_EMPTY, h: 3 }],
    };
    const fitted = fitLastFrame(project);
    expect(project.frames[0].h).toBe(3);
    expect(fitted.frames[0].h).toBe(10);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 8. Sérialisation / désérialisation aller-retour
// ─────────────────────────────────────────────────────────────────────────────
describe('serializeProject / parseProject', () => {
  const original = {
    v:   1,
    per: 512,
    act: true,
    mir: false,
    frames: [
      { g: GRID_CROSS, h: 4 },
      { g: GRID_FULL,  h: 2 },
    ],
  };

  it('aller-retour identique', () => {
    const json    = serializeProject(original);
    const parsed  = parseProject(json);
    expect(parsed.per).toBe(original.per);
    expect(parsed.act).toBe(original.act);
    expect(parsed.mir).toBe(original.mir);
    expect(parsed.frames.length).toBe(2);
    expect(Array.from(parsed.frames[0].g)).toEqual(Array.from(original.frames[0].g));
    expect(parsed.frames[0].h).toBe(4);
  });

  it('refuse un JSON invalide', () => {
    expect(() => parseProject('pas du json')).toThrow();
  });

  it('refuse per invalide', () => {
    expect(() => parseProject(JSON.stringify({ v:1, per:256, act:true, mir:false,
      frames:[{ h:1, g:'0'.repeat(256) }] }))).toThrow('per invalide');
  });

  it('refuse une trame avec g de mauvaise longueur', () => {
    expect(() => parseProject(JSON.stringify({ v:1, per:512, act:true, mir:false,
      frames:[{ h:1, g:'0'.repeat(100) }] }))).toThrow('256');
  });

  it('refuse h hors de [1..128]', () => {
    expect(() => parseProject(JSON.stringify({ v:1, per:512, act:true, mir:false,
      frames:[{ h:0, g:'0'.repeat(256) }] }))).toThrow('h invalide');
  });

  it('refuse g contenant autre chose que 0/1', () => {
    expect(() => parseProject(JSON.stringify({ v:1, per:512, act:true, mir:false,
      frames:[{ h:1, g:'2'.repeat(256) }] }))).toThrow("'0' et '1'");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 9. ZIP — CRC-32 valide et structure correcte
// ─────────────────────────────────────────────────────────────────────────────
describe('buildZip — CRC et structure', () => {
  const project = {
    per: 512,
    act: true,
    mir: false,
    frames: [{ g: GRID_CROSS, h: 1 }],
  };
  const imgs = buildEpromImages(project);

  it('crc32 d\'un tableau vide vaut 0x00000000', () => {
    expect(crc32(new Uint8Array(0))).toBe(0x00000000);
  });

  it('crc32 de [0x31,0x32,0x33,0x34,0x35,0x36,0x37,0x38,0x39] = 0xCBF43926', () => {
    // Vecteur de test standard CRC-32 : "123456789"
    const data = Uint8Array.from([0x31,0x32,0x33,0x34,0x35,0x36,0x37,0x38,0x39]);
    expect(crc32(data)).toBe(0xCBF43926);
  });

  it('buildZip retourne un Blob dont la taille est > 4 × 8192', async () => {
    const blob = buildZip(imgs);
    expect(blob.size).toBeGreaterThan(4 * 8192);
  });

  it('signature ZIP correcte (PK\\x03\\x04 en début)', async () => {
    const blob  = buildZip(imgs);
    const ab    = await blob.arrayBuffer();
    const bytes = new Uint8Array(ab);
    // Signature d'en-tête local : 50 4B 03 04
    expect(bytes[0]).toBe(0x50); // P
    expect(bytes[1]).toBe(0x4B); // K
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
  });

  it('signature EOCD correcte (PK\\x05\\x06 en fin)', async () => {
    const blob  = buildZip(imgs);
    const ab    = await blob.arrayBuffer();
    const bytes = new Uint8Array(ab);
    const end   = bytes.length - 22;
    expect(bytes[end    ]).toBe(0x50);
    expect(bytes[end + 1]).toBe(0x4B);
    expect(bytes[end + 2]).toBe(0x05);
    expect(bytes[end + 3]).toBe(0x06);
  });

  it('CRC des images stocké dans le ZIP est cohérent avec crc32()', async () => {
    const blob  = buildZip(imgs);
    const ab    = await blob.arrayBuffer();
    const view  = new DataView(ab);
    // Offset du CRC dans l'en-tête local du premier fichier : octet 14
    const crcInZip = view.getUint32(14, true);
    expect(crcInZip).toBe(crc32(imgs['HG']));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 10. expandSequence
// ─────────────────────────────────────────────────────────────────────────────
describe('expandSequence', () => {
  it('génère la liste attendue pour 2 trames h=3, h=2', () => {
    const seq = expandSequence([{ h: 3 }, { h: 2 }]);
    expect(seq).toEqual([0, 0, 0, 1, 1]);
  });

  it('longueur totale = somme des h', () => {
    const frames = [{ h: 10 }, { h: 7 }, { h: 3 }];
    expect(expandSequence(frames).length).toBe(20);
  });
});
