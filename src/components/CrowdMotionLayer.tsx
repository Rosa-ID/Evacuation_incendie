// Importe React et le hook de mémoïsation
import React, { useMemo } from 'react';
// Importe la définition géométrique d'une pièce architecturale
import { RoomShape } from '../simulation/floorplan';
// Importe le type d'un point en cours de transit
import { MovingPersonDot } from '../simulation/stepAnimation';
// Importe les types généraux du graphe orienté et du mode de simulation
import { DirectedGraph, Point2D, SimulationMode } from '../simulation/types';

// Propriétés attendues par la couche SVG d'animation des personnes
interface CrowdMotionLayerProps {
  graph: DirectedGraph;
  positions: Record<string, Point2D>;
  rooms: RoomShape[];
  layoutMode: 'plan_etage' | 'empile' | 'grille';
  activeFloor: number;
  centreFilter: string | 'all';
  mode: SimulationMode;
  displayedOccupations: Record<string, number>;
  movingDots: MovingPersonDot[];
  idlePhase: number;
}

// Générateur pseudo-aléatoire déterministe (FNV-1a) pour disperser les points dans une pièce
function hashSeed(str: string, index: number): number {
  let h = 2166136261 ^ index;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

// Retourne la polyligne extérieure suivie par les passerelles reliant Saint-Lazare et Passage du Havre
function getInterCentreWaypoints(
  fromId: string,
  toId: string,
  positions: Record<string, Point2D>
): Point2D[] {
  // Trie les deux extrémités pour reconnaître la liaison quel que soit le sens de parcours
  const pair = [fromId, toId].sort().join('::');

  // Passerelle Nord : contourne les deux bâtiments par le haut (y = 82)
  if (pair === 'GSL_L0_E4::PH_L0_E1') {
    const gslPt = positions['GSL_L0_E4'];
    const phPt = positions['PH_L0_E1'];
    if (!gslPt || !phPt) return [];
    const pts: Point2D[] = [
      gslPt,
      { x: 810, y: gslPt.y },
      { x: 810, y: 82 },
      { x: 1526, y: 82 },
      { x: 1526, y: phPt.y },
      phPt,
    ];
    // Inverse la polyligne si le déplacement part de Passage du Havre vers Saint-Lazare
    return fromId === 'GSL_L0_E4' ? pts : [...pts].reverse();
  }

  // Passerelle Sud : contourne les deux bâtiments par le bas (y = 678)
  if (pair === 'GSL_L0_E3::PH_L0_E2') {
    const gslPt = positions['GSL_L0_E3'];
    const phPt = positions['PH_L0_E2'];
    if (!gslPt || !phPt) return [];
    const pts: Point2D[] = [
      gslPt,
      { x: 818, y: gslPt.y },
      { x: 818, y: 678 },
      { x: 1526, y: 678 },
      { x: 1526, y: phPt.y },
      phPt,
    ];
    // Inverse le chemin si le trajet s'effectue de PH_L0_E2 vers GSL_L0_E3
    return fromId === 'GSL_L0_E3' ? pts : [...pts].reverse();
  }

  // Cas général : segment droit entre deux nœuds internes
  const p1 = positions[fromId];
  const p2 = positions[toId];
  if (!p1 || !p2) return [];
  return [p1, p2];
}

// Interpole à vitesse curviligne constante un point le long d'une polyligne pour t dans [0, 1]
function interpolatePolyline(pts: Point2D[], t: number): Point2D {
  if (pts.length === 0) return { x: 0, y: 0 };
  if (pts.length === 1) return pts[0];
  // Cas rapide d'un segment simple à deux points
  if (pts.length === 2) {
    return {
      x: pts[0].x + (pts[1].x - pts[0].x) * t,
      y: pts[0].y + (pts[1].y - pts[0].y) * t,
    };
  }
  // Calcule la longueur de chaque segment et la longueur totale de la polyligne
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    segLens.push(len);
    total += len;
  }
  if (total <= 0) return pts[0];
  // Repère le segment correspondant à la distance cible t * total
  let target = t * total;
  for (let i = 0; i < segLens.length; i++) {
    if (target <= segLens[i] || i === segLens.length - 1) {
      const localT = segLens[i] > 0 ? target / segLens[i] : 0;
      return {
        x: pts[i].x + (pts[i + 1].x - pts[i].x) * localT,
        y: pts[i].y + (pts[i + 1].y - pts[i].y) * localT,
      };
    }
    target -= segLens[i];
  }
  return pts[pts.length - 1];
}

// Couche SVG affichant exactement les occupants stagnants et les points en transit sur les arêtes
export const CrowdMotionLayer: React.FC<CrowdMotionLayerProps> = ({
  graph,
  positions,
  rooms,
  layoutMode,
  activeFloor,
  centreFilter,
  mode,
  displayedOccupations,
  movingDots,
  idlePhase,
}) => {
  // Indexe les pièces rectangulaires (magasins/sanitaires) par identifiant de nœud
  const roomByNodeId = useMemo(() => {
    const map = new Map<string, RoomShape>();
    rooms.forEach((r) => map.set(r.nodeId, r));
    return map;
  }, [rooms]);

  // 1. Calcule la liste exacte des points stationnaires (1 point = 1 personne dans displayedOccupations)
  const stationaryDots = useMemo(() => {
    const items: Array<{
      key: string;
      cx: number;
      cy: number;
      seedA: number;
      seedB: number;
      isShop: boolean;
      visible: boolean;
    }> = [];

    graph.nodes.forEach((node) => {
      // Les sorties ne retiennent pas d'occupants à l'intérieur
      if (node.type === 'sortie') return;
      const count = displayedOccupations[node.id] ?? 0;
      if (count <= 0) return;
      // En vue plan par étage, n'affiche que les nœuds de l'étage actif
      if (layoutMode === 'plan_etage' && node.etage !== activeFloor) return;

      const visible = centreFilter === 'all' || node.centre === centreFilter;
      const room = layoutMode === 'plan_etage' ? roomByNodeId.get(node.id) : undefined;

      if (room) {
        // Répartit les clients à l'intérieur de la surface du magasin (hors bandeau et barre basse)
        const minX = room.x + 9;
        const maxX = room.x + room.w - 9;
        const minY = room.y + 21;
        const maxY = room.y + room.h - 13;
        for (let i = 0; i < count; i++) {
          const rx = hashSeed(node.id, i * 2);
          const ry = hashSeed(node.id, i * 2 + 1);
          items.push({
            key: `st-${node.id}-${i}`,
            cx: minX + rx * Math.max(8, maxX - minX),
            cy: minY + ry * Math.max(8, maxY - minY),
            seedA: rx * Math.PI * 2,
            seedB: ry * Math.PI * 2,
            isShop: true,
            visible,
          });
        }
      } else {
        // Regroupe en couronne autour du nœud pour les carrefours, couloirs et escalators
        const pt = positions[node.id];
        if (!pt) return;
        for (let i = 0; i < count; i++) {
          const angle = (i / Math.max(1, count)) * Math.PI * 2 + hashSeed(node.id, i) * 0.65;
          const dist = 4 + hashSeed(node.id, i + 100) * 11;
          items.push({
            key: `hub-${node.id}-${i}`,
            cx: pt.x + Math.cos(angle) * dist,
            cy: pt.y + Math.sin(angle) * dist,
            seedA: angle,
            seedB: dist,
            isShop: false,
            visible,
          });
        }
      }
    });

    return items;
  }, [graph, layoutMode, activeFloor, centreFilter, roomByNodeId, positions, displayedOccupations]);

  // 2. Positionne chaque point en déplacement exactement sur son arête selon localT
  const renderedMovingDots = useMemo(() => {
    const result: Array<{
      key: string;
      x: number;
      y: number;
      color: string;
      visible: boolean;
    }> = [];

    for (const dot of movingDots) {
      const uNode = graph.nodes.get(dot.from);
      const vNode = graph.nodes.get(dot.to);
      if (!uNode || !vNode) continue;

      // En vue par étage, ignore les transitions d'autres niveaux
      if (layoutMode === 'plan_etage' && (uNode.etage !== activeFloor || vNode.etage !== activeFloor)) {
        continue;
      }

      const p1 = positions[dot.from];
      const p2 = positions[dot.to];
      if (!p1 || !p2) continue;

      const visible =
        centreFilter === 'all' ||
        uNode.centre === centreFilter ||
        vNode.centre === centreFilter;

      // Utilise les passerelles extérieures pour les liaisons entre Saint-Lazare et Passage du Havre
      const waypoints =
        layoutMode === 'plan_etage' && uNode.centre !== vNode.centre
          ? getInterCentreWaypoints(dot.from, dot.to, positions)
          : [p1, p2];

      if (waypoints.length < 2) continue;
      // Calcule la position exacte le long du tracé à l'instant courant
      const pt = interpolatePolyline(waypoints, dot.localT);

      // Colore le point selon la saturation de l'arête empruntée (Section 2.5) ou en bleu évacuation
      const tau = dot.edgeCapacity > 0 ? dot.edgeFlux / dot.edgeCapacity : 0;
      const color =
        mode === 'evacuation'
          ? '#0284C7'
          : tau >= 0.8
          ? '#DC2626'
          : tau >= 0.4
          ? '#D97706'
          : '#059669';

      result.push({
        key: dot.key,
        x: pt.x,
        y: pt.y,
        color,
        visible,
      });
    }

    return result;
  }, [movingDots, graph, layoutMode, activeFloor, centreFilter, positions, mode]);

  return (
    <g className="pointer-events-none">
      {/* Points stagnants dans les magasins et nœuds (oscillation douce dans les boutiques) */}
      {stationaryDots.map((dot) => {
        const wobbleX = dot.isShop ? Math.sin(idlePhase * 2.1 + dot.seedA) * 1.5 : 0;
        const wobbleY = dot.isShop ? Math.cos(idlePhase * 1.9 + dot.seedB) * 1.5 : 0;
        return (
          <circle
            key={dot.key}
            cx={dot.cx + wobbleX}
            cy={dot.cy + wobbleY}
            r={dot.isShop ? 2.7 : 2.3}
            fill={dot.isShop ? '#0F172A' : '#1E293B'}
            stroke="#FFFFFF"
            strokeWidth={0.8}
            opacity={dot.visible ? (dot.isShop ? 0.8 : 0.72) : 0.12}
          />
        );
      })}

      {/* Points mobiles en transit le long des arêtes vertes, orange, rouges ou bleues */}
      {renderedMovingDots.map((dot) => (
        <circle
          key={dot.key}
          cx={dot.x}
          cy={dot.y}
          r={3.7}
          fill={dot.color}
          stroke="#FFFFFF"
          strokeWidth={1.15}
          opacity={dot.visible ? 0.98 : 0.16}
        />
      ))}
    </g>
  );
};
