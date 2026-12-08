// Importe les types du graphe orienté et des coordonnées 2D
import { DirectedGraph, Point2D } from './types';

// Géométrie d'une pièce architecturale (magasin, sanitaire, etc.) affichée sur le plan
export interface RoomShape {
  nodeId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'magasin' | 'sanitaire' | 'sortie' | 'escalator' | 'ascenseur' | 'carrefour';
  label: string;
}

// Segment de couloir décoratif optionnel
export interface CorridorSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  isOutdoor?: boolean;
}

// Enveloppe structurelle d'un bâtiment (contour extérieur, atrium et galeries de circulation)
export interface BuildingShell {
  centre: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  atrium?: { x: number; y: number; w: number; h: number };
  galleries: Array<{ x: number; y: number; w: number; h: number }>;
}

// Plan architectural complet d'un étage donné
export interface FloorBlueprint {
  floor: number;
  shells: BuildingShell[];
  positions: Record<string, Point2D>;
  rooms: RoomShape[];
  corridors: CorridorSegment[];
}

// ============================================================================
// COORDONNÉES ARCHITECTURALES PARTAGÉES — GARE SAINT-LAZARE (X: 55..765, Y: 60..690)
// Structure rigoureusement identique sur L1, L0 et L-1 afin de superposer les étages :
//   - Galerie Nord (y=175) : CC3 (230) — C2 (410) — CC4 (590)
//   - Galerie Sud  (y=585) : CC5 (230) — C3 (410) — CC8/CC6 (590)
//   - Galerie Ouest (x=230): CC3 (175) — C1 (380) — CC5 (585)
//   - Galerie Est   (x=590): CC4 (175) — C4 (380) — CC8/CC6 (585)
//   - Atrium Central       : ESC1 (410,260), CC1 (330,380), ESC2 (410,380), CC2 (490,380), ESC3 (410,500)
//   - Noyau Ascenseur      : ASC1 (642,380)
// ============================================================================

// Coque architecturale commune aux trois niveaux de Gare Saint-Lazare
const GSL_SHELL_BASE: BuildingShell = {
  centre: 'Gare Saint-Lazare',
  title: 'Gare Saint-Lazare — Galerie Marchande',
  x: 55,
  y: 60,
  w: 710,
  h: 630,
  // Vide central avec trémie d'escalators
  atrium: { x: 270, y: 215, w: 280, h: 330 },
  // Galeries piétonnes blanches formant l'anneau et la croix centrale
  galleries: [
    { x: 195, y: 150, w: 430, h: 50 },
    { x: 195, y: 560, w: 430, h: 50 },
    { x: 205, y: 150, w: 50, h: 460 },
    { x: 565, y: 150, w: 50, h: 460 },
    { x: 255, y: 356, w: 310, h: 48 },
    { x: 386, y: 200, w: 48, h: 360 },
  ],
};

// ============================================================================
// COORDONNÉES ARCHITECTURALES PARTAGÉES — PASSAGE DU HAVRE (X: 865..1505, Y: 110..650)
// Structure commune aux niveaux L0 et L-1 :
//   - Entrée Ouest / Atrium : C0/C6 (965,460) -> CC0/CC3 (1030,380)
//   - Double galerie        : C1/C7 (1105,295) & C2/C8 (1105,465) -> CC1/CC4 (1185,380)
//   - Galerie centrale      : C3/C9 (1265,380) -> CC2/CC5 (1350,380)
// ============================================================================

// Coque architecturale commune aux deux niveaux du Passage du Havre
const PH_SHELL_BASE: BuildingShell = {
  centre: 'Passage du Havre',
  title: 'Passage du Havre — Galerie Commerciale',
  x: 865,
  y: 110,
  w: 640,
  h: 540,
  // Axe central Est-Ouest et boucle double-nef Ouest
  galleries: [
    { x: 925, y: 356, w: 530, h: 48 },
    { x: 1015, y: 274, w: 185, h: 42 },
    { x: 1015, y: 444, w: 185, h: 42 },
    { x: 1010, y: 274, w: 42, h: 212 },
    { x: 1165, y: 274, w: 42, h: 212 },
  ],
};

// Construit les positions et boutiques du Niveau +1 de Gare Saint-Lazare
function buildGslL1(): {
  positions: Record<string, Point2D>;
  rooms: RoomShape[];
} {
  // Coordonnées de chaque sommet de l'étage +1 sur la trame commune
  const positions: Record<string, Point2D> = {
    GSL_L1_CC3: { x: 230, y: 175 },
    GSL_L1_C2: { x: 410, y: 175 },
    GSL_L1_CC4: { x: 590, y: 175 },
    GSL_L1_C1: { x: 230, y: 380 },
    GSL_L1_CC5: { x: 230, y: 585 },
    GSL_L1_C3: { x: 410, y: 585 },
    GSL_L1_CC8: { x: 590, y: 585 },
    GSL_L1_C4: { x: 590, y: 380 },

    GSL_L1_ESCALATOR_1: { x: 410, y: 260 },
    GSL_L1_CC1: { x: 330, y: 380 },
    GSL_L1_ESCALATOR_2: { x: 410, y: 380 },
    GSL_L1_CC2: { x: 490, y: 380 },
    GSL_L1_ESCALATOR_3: { x: 410, y: 500 },
    GSL_L1_ASCENSEUR_1: { x: 642, y: 380 },

    GSL_L1_ESCALATOR_4: { x: 668, y: 175 },
    GSL_L1_E2: { x: 735, y: 175 },

    GSL_L1_CC7: { x: 145, y: 310 },
    GSL_L1_E_METRO: { x: 85, y: 215 },
    GSL_L1_CC6: { x: 145, y: 525 },
    GSL_L1_E1: { x: 85, y: 585 },

    GSL_L1_MAG_MONOPRIX: { x: 410, y: 105 },
    GSL_L1_MAG_MCDONALDS: { x: 410, y: 650 },
    GSL_L1_MAG_PHARMACIE: { x: 702, y: 280 },
    GSL_L1_MAG_PIERRE_HERME: { x: 702, y: 480 },
  };

  // Emprise rectangulaire des boutiques du Niveau +1
  const rooms: RoomShape[] = [
    { nodeId: 'GSL_L1_MAG_MONOPRIX', x: 295, y: 72, w: 230, h: 66, kind: 'magasin', label: 'Monoprix' },
    { nodeId: 'GSL_L1_MAG_MCDONALDS', x: 295, y: 618, w: 230, h: 64, kind: 'magasin', label: "McDonald's" },
    { nodeId: 'GSL_L1_MAG_PHARMACIE', x: 650, y: 238, w: 104, h: 84, kind: 'magasin', label: 'Pharmacie' },
    { nodeId: 'GSL_L1_MAG_PIERRE_HERME', x: 650, y: 438, w: 104, h: 84, kind: 'magasin', label: 'Pierre Hermé' },
  ];

  return { positions, rooms };
}

// Construit les positions et boutiques du Niveau 0 (RDC) de Gare Saint-Lazare
function buildGslL0(): {
  positions: Record<string, Point2D>;
  rooms: RoomShape[];
} {
  // Coordonnées de l'anneau et des ailes Ouest/Est alignées sur L1
  const positions: Record<string, Point2D> = {
    GSL_L0_CC3: { x: 230, y: 175 },
    GSL_L0_C2: { x: 410, y: 175 },
    GSL_L0_CC4: { x: 590, y: 175 },
    GSL_L0_C1: { x: 230, y: 380 },
    GSL_L0_CC5: { x: 230, y: 585 },
    GSL_L0_C3: { x: 410, y: 585 },
    GSL_L0_CC8: { x: 590, y: 585 },
    GSL_L0_C4: { x: 590, y: 380 },

    GSL_L0_ESCALATOR_1: { x: 410, y: 260 },
    GSL_L0_CC1: { x: 330, y: 380 },
    GSL_L0_ESCALATOR_2: { x: 410, y: 380 },
    GSL_L0_CC2: { x: 490, y: 380 },
    GSL_L0_ESCALATOR_3: { x: 410, y: 500 },
    GSL_L0_ASCENSEUR_1: { x: 642, y: 380 },

    GSL_L0_CC7: { x: 695, y: 380 },
    GSL_L0_E4: { x: 742, y: 175 },
    GSL_L0_E3: { x: 742, y: 380 },
    GSL_L0_E5: { x: 742, y: 585 },

    GSL_L0_MAG_MANGO: { x: 410, y: 105 },
    GSL_L0_MAG_MERVEILLEUX: { x: 410, y: 650 },
    GSL_L0_MAG_CORDONNIER: { x: 122, y: 280 },
    GSL_L0_MAG_FREDS: { x: 122, y: 380 },
    GSL_L0_MAG_ETAM: { x: 122, y: 480 },
    GSL_L0_MAG_CELIO: { x: 702, y: 280 },
    GSL_L0_MAG_UNDIZ: { x: 702, y: 480 },
  };

  // Emprise des boutiques du RDC de Saint-Lazare
  const rooms: RoomShape[] = [
    { nodeId: 'GSL_L0_MAG_MANGO', x: 295, y: 72, w: 230, h: 66, kind: 'magasin', label: 'Mango' },
    { nodeId: 'GSL_L0_MAG_MERVEILLEUX', x: 295, y: 618, w: 230, h: 64, kind: 'magasin', label: 'Aux Merveilleux' },
    { nodeId: 'GSL_L0_MAG_CORDONNIER', x: 68, y: 238, w: 108, h: 80, kind: 'magasin', label: 'Cordonnier' },
    { nodeId: 'GSL_L0_MAG_FREDS', x: 68, y: 338, w: 108, h: 84, kind: 'magasin', label: "Fred's" },
    { nodeId: 'GSL_L0_MAG_ETAM', x: 68, y: 440, w: 108, h: 80, kind: 'magasin', label: 'Etam' },
    { nodeId: 'GSL_L0_MAG_CELIO', x: 650, y: 238, w: 104, h: 84, kind: 'magasin', label: 'Celio' },
    { nodeId: 'GSL_L0_MAG_UNDIZ', x: 650, y: 438, w: 104, h: 84, kind: 'magasin', label: 'Undiz' },
  ];

  return { positions, rooms };
}

// Construit les positions et boutiques du Niveau -1 de Gare Saint-Lazare
function buildGslLm1(): {
  positions: Record<string, Point2D>;
  rooms: RoomShape[];
} {
  // Coordonnées identiques à L0 et L1 pour les carrefours et noyaux verticaux
  const positions: Record<string, Point2D> = {
    GSL_Lm1_CC3: { x: 230, y: 175 },
    GSL_Lm1_C2: { x: 410, y: 175 },
    GSL_Lm1_CC4: { x: 590, y: 175 },
    GSL_Lm1_C1: { x: 230, y: 380 },
    GSL_Lm1_CC5: { x: 230, y: 585 },
    GSL_Lm1_C3: { x: 410, y: 585 },
    GSL_Lm1_CC6: { x: 590, y: 585 },
    GSL_Lm1_C4: { x: 590, y: 380 },

    GSL_Lm1_ESCALATOR_1: { x: 410, y: 260 },
    GSL_Lm1_CC1: { x: 330, y: 380 },
    GSL_Lm1_ESCALATOR_2: { x: 410, y: 380 },
    GSL_Lm1_CC2: { x: 490, y: 380 },
    GSL_Lm1_ESCALATOR_3: { x: 410, y: 500 },
    GSL_Lm1_ASCENSEUR_1: { x: 642, y: 380 },

    GSL_Lm1_E_METRO: { x: 735, y: 175 },

    GSL_Lm1_MAG_SEPHORA: { x: 410, y: 105 },
    GSL_Lm1_MAG_PANDORA: { x: 410, y: 650 },
    GSL_Lm1_MAG_COIFFEUR: { x: 122, y: 280 },
    GSL_Lm1_MAG_BIJOUTERIE: { x: 122, y: 380 },
    GSL_Lm1_MAG_QUINCAILLERIE: { x: 122, y: 480 },
    GSL_Lm1_MAG_CROISSANTERIE: { x: 702, y: 280 },
    GSL_Lm1_MAG_LUSH: { x: 702, y: 480 },
  };

  // Boutiques du sous-sol -1 alignées sur les cellules du RDC
  const rooms: RoomShape[] = [
    { nodeId: 'GSL_Lm1_MAG_SEPHORA', x: 295, y: 72, w: 230, h: 66, kind: 'magasin', label: 'Sephora' },
    { nodeId: 'GSL_Lm1_MAG_PANDORA', x: 295, y: 618, w: 230, h: 64, kind: 'magasin', label: 'Pandora' },
    { nodeId: 'GSL_Lm1_MAG_COIFFEUR', x: 68, y: 238, w: 108, h: 80, kind: 'magasin', label: 'Coiffeur' },
    { nodeId: 'GSL_Lm1_MAG_BIJOUTERIE', x: 68, y: 338, w: 108, h: 84, kind: 'magasin', label: 'Bijouterie' },
    { nodeId: 'GSL_Lm1_MAG_QUINCAILLERIE', x: 68, y: 440, w: 108, h: 80, kind: 'magasin', label: 'Quincaillerie' },
    { nodeId: 'GSL_Lm1_MAG_CROISSANTERIE', x: 650, y: 238, w: 104, h: 84, kind: 'magasin', label: 'Croissanterie' },
    { nodeId: 'GSL_Lm1_MAG_LUSH', x: 650, y: 438, w: 104, h: 84, kind: 'magasin', label: 'Lush' },
  ];

  return { positions, rooms };
}

// Construit les positions et boutiques du Niveau 0 de Passage du Havre
function buildPhL0(): {
  positions: Record<string, Point2D>;
  rooms: RoomShape[];
} {
  // Coordonnées de la galerie commerciale de Passage du Havre au RDC
  const positions: Record<string, Point2D> = {
    PH_L0_E0: { x: 882, y: 585 },
    PH_L0_C0: { x: 965, y: 460 },
    PH_L0_MAG_SEPHORA: { x: 912, y: 300 },
    PH_L0_MAG_NATURE: { x: 1020, y: 205 },

    PH_L0_CC0: { x: 1030, y: 380 },
    PH_L0_C1: { x: 1105, y: 295 },
    PH_L0_C2: { x: 1105, y: 465 },
    PH_L0_MAG_BIJOUX: { x: 1130, y: 175 },

    PH_L0_CC1: { x: 1185, y: 380 },
    PH_L0_C3: { x: 1265, y: 380 },
    PH_L0_MAG_PRET: { x: 1265, y: 515 },

    PH_L0_CC2: { x: 1350, y: 380 },
    PH_L0_ASCENSEUR: { x: 1350, y: 460 },
    PH_L0_MAG_EXTERIEUR: { x: 1345, y: 185 },

    PH_L0_C4: { x: 1418, y: 295 },
    PH_L0_MAG_FNAC: { x: 1445, y: 175 },
    PH_L0_MAG_YOGURT: { x: 1265, y: 265 },
    PH_L0_E1: { x: 882, y: 175 },

    PH_L0_C5: { x: 1425, y: 465 },
    PH_L0_MAG_DIVERS: { x: 1445, y: 580 },
    PH_L0_E2: { x: 882, y: 380 },
  };

  // Place les sorties E1 (Citadium) et E2 (Rue du Havre) côté Est près de C4 et C5
  positions.PH_L0_E1 = { x: 1482, y: 295 };
  positions.PH_L0_E2 = { x: 1482, y: 465 };

  // Boutiques du Niveau 0 de Passage du Havre (incluant la FNAC)
  const rooms: RoomShape[] = [
    { nodeId: 'PH_L0_MAG_SEPHORA', x: 874, y: 256, w: 86, h: 80, kind: 'magasin', label: 'Sephora 0' },
    { nodeId: 'PH_L0_MAG_NATURE', x: 974, y: 168, w: 96, h: 72, kind: 'magasin', label: 'Nature & Déc' },
    { nodeId: 'PH_L0_MAG_BIJOUX', x: 1084, y: 140, w: 94, h: 68, kind: 'magasin', label: 'Bijouterie 0' },
    { nodeId: 'PH_L0_MAG_PRET', x: 1212, y: 482, w: 106, h: 68, kind: 'magasin', label: 'Pret à manger' },
    { nodeId: 'PH_L0_MAG_YOGURT', x: 1220, y: 232, w: 92, h: 62, kind: 'magasin', label: 'Yogurt Factory' },
    { nodeId: 'PH_L0_MAG_EXTERIEUR', x: 1295, y: 145, w: 102, h: 74, kind: 'magasin', label: 'Espace ext.' },
    { nodeId: 'PH_L0_MAG_FNAC', x: 1404, y: 140, w: 90, h: 76, kind: 'magasin', label: 'FNAC 0' },
    { nodeId: 'PH_L0_MAG_DIVERS', x: 1396, y: 542, w: 98, h: 74, kind: 'magasin', label: 'Magasin' },
  ];

  return { positions, rooms };
}

// Construit les positions, boutiques et sanitaires du Niveau -1 de Passage du Havre
function buildPhLm1(): {
  positions: Record<string, Point2D>;
  rooms: RoomShape[];
} {
  // Coordonnées de la galerie inférieure alignées sur la trame du RDC
  const positions: Record<string, Point2D> = {
    PH_Lm1_C6: { x: 965, y: 460 },
    PH_Lm1_MAG_FLEURISTE: { x: 912, y: 300 },
    PH_Lm1_MAG_NATURE: { x: 1020, y: 205 },

    PH_Lm1_CC3: { x: 1030, y: 380 },
    PH_Lm1_C7: { x: 1105, y: 295 },
    PH_Lm1_C8: { x: 1105, y: 465 },
    PH_Lm1_MAG_BIJOUX: { x: 1130, y: 175 },

    PH_Lm1_CC4: { x: 1185, y: 380 },
    PH_Lm1_C9: { x: 1248, y: 380 },
    PH_Lm1_MAG_ADOPT: { x: 1245, y: 515 },

    PH_Lm1_CC5: { x: 1300, y: 380 },
    PH_Lm1_C10: { x: 1345, y: 295 },
    PH_Lm1_C11: { x: 1345, y: 465 },
    PH_Lm1_MAG_PULLBEAR: { x: 1320, y: 175 },
    PH_Lm1_MAG_STARBUCKS: { x: 1350, y: 575 },

    PH_Lm1_CC6: { x: 1395, y: 380 },
    PH_Lm1_C12: { x: 1445, y: 380 },
    PH_Lm1_MAG_NORMAL: { x: 1435, y: 215 },
    PH_Lm1_MAG_SOSTRENE: { x: 1445, y: 505 },
    PH_Lm1_SAN_1: { x: 1445, y: 590 },
    PH_Lm1_E_METRO: { x: 1490, y: 380 },
  };

  // Pièces du sous-sol -1 (magasins et bloc sanitaire)
  const rooms: RoomShape[] = [
    { nodeId: 'PH_Lm1_MAG_FLEURISTE', x: 874, y: 256, w: 86, h: 80, kind: 'magasin', label: 'Fleuriste' },
    { nodeId: 'PH_Lm1_MAG_NATURE', x: 974, y: 168, w: 96, h: 72, kind: 'magasin', label: 'Nature & Déc' },
    { nodeId: 'PH_Lm1_MAG_BIJOUX', x: 1084, y: 140, w: 94, h: 68, kind: 'magasin', label: 'Bijouterie -1' },
    { nodeId: 'PH_Lm1_MAG_ADOPT', x: 1196, y: 482, w: 96, h: 66, kind: 'magasin', label: 'Adopt' },
    { nodeId: 'PH_Lm1_MAG_PULLBEAR', x: 1272, y: 140, w: 96, h: 72, kind: 'magasin', label: 'Pull & Bear' },
    { nodeId: 'PH_Lm1_MAG_NORMAL', x: 1392, y: 180, w: 92, h: 72, kind: 'magasin', label: 'Normal' },
    { nodeId: 'PH_Lm1_MAG_STARBUCKS', x: 1300, y: 540, w: 96, h: 68, kind: 'magasin', label: 'Starbucks' },
    { nodeId: 'PH_Lm1_MAG_SOSTRENE', x: 1402, y: 470, w: 92, h: 66, kind: 'magasin', label: 'Sostrene' },
    { nodeId: 'PH_Lm1_SAN_1', x: 1406, y: 556, w: 82, h: 62, kind: 'sanitaire', label: 'Sanitaires' },
  ];

  return { positions, rooms };
}

// Retourne le plan architectural complet (coques, positions, pièces) pour un étage donné
export function getFloorBlueprint(floor: number): FloorBlueprint {
  // Au niveau +1, seule Gare Saint-Lazare possède un étage
  if (floor === 1) {
    const gsl = buildGslL1();
    return {
      floor: 1,
      shells: [GSL_SHELL_BASE],
      positions: gsl.positions,
      rooms: gsl.rooms,
      corridors: [],
    };
  }

  // Au niveau 0 (RDC), les deux centres sont juxtaposés
  if (floor === 0) {
    const gsl = buildGslL0();
    const ph = buildPhL0();
    return {
      floor: 0,
      shells: [GSL_SHELL_BASE, PH_SHELL_BASE],
      positions: { ...gsl.positions, ...ph.positions },
      rooms: [...gsl.rooms, ...ph.rooms],
      corridors: [],
    };
  }

  // Au niveau -1 (sous-sol), les deux centres partagent la même empreinte architecturale
  const gsl = buildGslLm1();
  const ph = buildPhLm1();
  return {
    floor: -1,
    shells: [GSL_SHELL_BASE, PH_SHELL_BASE],
    positions: { ...gsl.positions, ...ph.positions },
    rooms: [...gsl.rooms, ...ph.rooms],
    corridors: [],
  };
}

// Calcule les coordonnées empilées des 3 niveaux en mettant à l'échelle les plans d'étage
export function calculerPositionsArchitecturalesEmpilees(
  G: DirectedGraph
): Record<string, Point2D> {
  // Dictionnaire final des positions 2D pour la vue "Vue 3 niveaux"
  const pos: Record<string, Point2D> = {};
  // Facteurs de réduction et décalages verticaux par étage
  const floorOffsets: Record<number, { scaleX: number; scaleY: number; offsetX: number; offsetY: number }> = {
    1: { scaleX: 0.9, scaleY: 0.48, offsetX: 30, offsetY: 18 },
    0: { scaleX: 0.9, scaleY: 0.48, offsetX: 30, offsetY: 368 },
    [-1]: { scaleX: 0.9, scaleY: 0.48, offsetX: 30, offsetY: 718 },
  };

  // Projette chaque étage (+1, 0, -1) dans son bandeau respectif
  for (const f of [1, 0, -1]) {
    const bp = getFloorBlueprint(f);
    const cfg = floorOffsets[f];
    Object.entries(bp.positions).forEach(([nid, pt]) => {
      if (G.nodes.has(nid)) {
        pos[nid] = {
          x: cfg.offsetX + pt.x * cfg.scaleX,
          y: cfg.offsetY + pt.y * cfg.scaleY,
        };
      }
    });
  }

  return pos;
}

// Calcule une disposition en grille régulière par centre et étage pour la vue "Grille Python"
export function calculerPositionsGrille(G: DirectedGraph): Record<string, Point2D> {
  const pos: Record<string, Point2D> = {};
  const groupes = new Map<string, string[]>();

  G.nodes.forEach((d, nid) => {
    const cle = `${d.centre}::${d.etage}`;
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle)!.push(nid);
  });

  groupes.forEach((noeuds, cle) => {
    const [centre, etageStr] = cle.split('::');
    const etage = Number(etageStr);
    const xBase = centre === 'Gare Saint-Lazare' ? 110 : 940;
    const yBase = etage === 1 ? 150 : etage === 0 ? 520 : 890;

    const sorted = [...noeuds].sort();
    const cols = 6;
    sorted.forEach((nid, idx) => {
      const col = idx % cols;
      const ligne = Math.floor(idx / cols);
      pos[nid] = {
        x: xBase + col * 124,
        y: yBase - 65 + ligne * 72,
      };
    });
  });

  return pos;
}

