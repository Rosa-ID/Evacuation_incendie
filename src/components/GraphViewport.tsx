// Importe React et ses hooks pour les références DOM, la mémoïsation, l'état et l'animation
import React, { useEffect, useMemo, useRef, useState } from 'react';
// Importe les icônes Lucide pour la bannière incendie, les contrôles de zoom et l'itinéraire
import { Flame, LocateFixed, Minus, Plus, Route } from 'lucide-react';
// Importe les types et constructeurs de plan architectural par étage
import {
  BuildingShell,
  RoomShape,
  getFloorBlueprint,
} from '../simulation/floorplan';
// Importe les types fondamentaux du graphe et helpers d'affichage
import {
  DirectedGraph,
  EvacuationPathInfo,
  GraphNode,
  Point2D,
  SimulationMode,
  couleurOccupation,
  edgeKey,
} from '../simulation/types';
// Importe la couche SVG rendant les points stagnants et en mouvement
import { CrowdMotionLayer } from './CrowdMotionLayer';
// Importe l'orchestrateur de synchronisation exacte des points entre deux pas de simulation
import {
  StepTransitionData,
  computeSynchronizedCrowdState,
} from '../simulation/stepAnimation';

// Modes d'affichage disponibles dans la barre d'outils du canevas
export type LayoutMode = 'plan_etage' | 'empile' | 'grille';

// Propriétés transmises au canevas interactif depuis App.tsx
interface GraphViewportProps {
  graph: DirectedGraph;
  stackedPositions: Record<string, Point2D>;
  gridPositions: Record<string, Point2D>;
  layoutMode: LayoutMode;
  onLayoutModeChange: (mode: LayoutMode) => void;
  foyers: Set<string>;
  pmr: boolean;
  selectedNodeId: string | null;
  onSelectNode: (id: string | null) => void;
  evacuationPaths: Record<string, EvacuationPathInfo>;
  activeFloor: number;
  onActiveFloorChange: (floor: number) => void;
  centreFilter: string | 'all';
  onCentreFilterChange: (centre: string | 'all') => void;
  mode: SimulationMode;
  speedMs: number;
  isPlaying: boolean;
  lastTransition: StepTransitionData | null;
}

// Dimensions de base du viewBox pour la vue plan par étage et pour la vue 3 niveaux / grille
const PLAN_VIEWBOX = { w: 1560, h: 740 };
const STACKED_VIEWBOX = { w: 1660, h: 1090 };

// Cadres visuels délimitant chaque étage de chaque centre dans les vues empilées et grille
const STACKED_FLOOR_ZONES = [
  { centre: 'Gare Saint-Lazare', etage: 1, label: 'Gare Saint-Lazare · Niveau +1', x: 35, y: 25, w: 745, h: 335 },
  { centre: 'Gare Saint-Lazare', etage: 0, label: 'Gare Saint-Lazare · Niveau 0', x: 35, y: 375, w: 745, h: 335 },
  { centre: 'Gare Saint-Lazare', etage: -1, label: 'Gare Saint-Lazare · Niveau -1', x: 35, y: 725, w: 745, h: 335 },
  { centre: 'Passage du Havre', etage: 0, label: 'Passage du Havre · Niveau 0', x: 865, y: 375, w: 745, h: 335 },
  { centre: 'Passage du Havre', etage: -1, label: 'Passage du Havre · Niveau -1', x: 865, y: 725, w: 745, h: 335 },
];

// Détermine la couleur principale d'un nœud (bloqué, enfumé, sortie ou seuil d'occupation)
function getNodeStatusColor(node: GraphNode, occupationOverride?: number): string {
  if (node.statut === 'bloqué') return '#0F172A';
  if (node.statut === 'enfumé') return '#64748B';
  if (node.type === 'sortie') return '#0284C7';
  const occ = couleurOccupation(occupationOverride ?? node.occupation, node.capacite_max);
  if (occ === 'green') return '#10B981';
  if (occ === 'orange') return '#F59E0B';
  if (occ === 'red') return '#EF4444';
  return '#94A3B8';
}

// Détermine la teinte de fond pastel d'une pièce (magasin/sanitaire) selon son taux d'occupation
function getRoomFillTint(node: GraphNode, occupationOverride?: number): string {
  if (node.statut === 'bloqué') return '#1E293B';
  if (node.statut === 'enfumé') return '#CBD5E1';
  const occ = couleurOccupation(occupationOverride ?? node.occupation, node.capacite_max);
  if (occ === 'green') return '#ECFDF5';
  if (occ === 'orange') return '#FEF3C7';
  if (occ === 'red') return '#FEE2E2';
  return '#F8FAFC';
}

// Extrait l'étiquette courte d'un identifiant long (dernier segment après "_")
function getShortLabel(id: string): string {
  const parts = id.split('_');
  return parts[parts.length - 1];
}

// Construit le chemin SVG extérieur reliant les deux centres commerciaux sans traverser les bâtiments
function buildInterCentrePath(u: string, v: string, p1: Point2D, p2: Point2D): string {
  const pair = [u, v].sort().join('::');
  // Passerelle Nord contournant par y = 82
  if (pair === 'GSL_L0_E4::PH_L0_E1') {
    return `M ${p1.x} ${p1.y} L 810 ${p1.y} L 810 82 L 1526 82 L 1526 ${p2.y} L ${p2.x} ${p2.y}`;
  }
  // Passerelle Sud contournant par y = 678
  if (pair === 'GSL_L0_E3::PH_L0_E2') {
    return `M ${p1.x} ${p1.y} L 818 ${p1.y} L 818 678 L 1526 678 L 1526 ${p2.y} L ${p2.x} ${p2.y}`;
  }
  // Ligne droite par défaut
  return `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
}

// Composant principal affichant le plan interactif, les couches incendie, flux et points synchronisés
export const GraphViewport: React.FC<GraphViewportProps> = ({
  graph,
  stackedPositions,
  gridPositions,
  layoutMode,
  onLayoutModeChange,
  foyers,
  pmr,
  selectedNodeId,
  onSelectNode,
  evacuationPaths,
  activeFloor,
  onActiveFloorChange,
  centreFilter,
  onCentreFilterChange,
  mode,
  speedMs,
  isPlaying,
  lastTransition,
}) => {
  // Référence vers l'élément SVG pour convertir les coordonnées souris en coordonnées viewBox
  const svgRef = useRef<SVGSVGElement | null>(null);
  // Identifiant du nœud actuellement survolé par la souris
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  // Avancement normalisé [0..1] de l'animation du pas courant
  const [stepProgress, setStepProgress] = useState(1);
  // Phase continue utilisée pour la légère oscillation des points stagnants dans les boutiques
  const [idlePhase, setIdlePhase] = useState(0);

  // Horodatage de départ du pas en cours et identifiant du dernier pas animé
  const stepStartRef = useRef<number>(0);
  const lastStepIdRef = useRef<number | null>(null);

  // Boucle requestAnimationFrame pilotant la progression des points le long des arêtes
  useEffect(() => {
    // Respecte la préférence système de réduction des mouvements si activée
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    // Sans transition active (état initial ou reset), fige la progression à 1
    if (!lastTransition) {
      lastStepIdRef.current = null;
      setStepProgress(1);
      return;
    }

    // Lorsqu'un nouveau pas démarre, réinitialise le chronomètre à 0
    if (lastTransition.stepId !== lastStepIdRef.current) {
      lastStepIdRef.current = lastTransition.stepId;
      stepStartRef.current = performance.now();
      setStepProgress(prefersReduced ? 1 : 0);
    }

    if (prefersReduced) return;

    // Durée du trajet des points = 90 % de la cadence choisie (bornée entre 550 ms et 2 800 ms)
    const animDurationMs = Math.max(550, Math.min(speedMs * 0.9, 2800));
    let rafId = 0;
    let prevNow = performance.now();

    // Fonction exécutée à chaque image d'animation (~60 FPS)
    const frame = (now: number) => {
      const dt = (now - prevNow) / 1000;
      prevNow = now;
      setIdlePhase((p) => (p + dt * 0.5) % 1000);

      const elapsed = now - stepStartRef.current;
      const progress = Math.min(1, elapsed / animDurationMs);
      setStepProgress(progress);

      // Continue la boucle tant que le pas n'est pas terminé ou que la lecture auto tourne
      if (progress < 1 || isPlaying) {
        rafId = window.requestAnimationFrame(frame);
      }
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [lastTransition, speedMs, isPlaying]);

  // Calcule à chaque image les compteurs synchronisés et la liste des points mobiles
  const { displayedOccupations, movingDots } = useMemo(
    () => computeSynchronizedCrowdState(graph, lastTransition, stepProgress),
    [graph, lastTransition, stepProgress]
  );

  // Dimensions de référence selon la vue active et état du zoom/panoramique SVG
  const baseVb = layoutMode === 'plan_etage' ? PLAN_VIEWBOX : STACKED_VIEWBOX;
  const [viewBox, setViewBox] = useState({ x: 0, y: 0, w: PLAN_VIEWBOX.w, h: PLAN_VIEWBOX.h });
  const [isPanning, setIsPanning] = useState(false);
  const panStart = useRef<{ clientX: number; clientY: number; vbX: number; vbY: number } | null>(null);
  const didDrag = useRef(false);

  // Plan architectural (coques, pièces, positions) de l'étage actif
  const blueprint = useMemo(() => getFloorBlueprint(activeFloor), [activeFloor]);

  // Dictionnaire de positions retenu selon le mode d'affichage choisi
  const activePositions = useMemo(() => {
    if (layoutMode === 'plan_etage') return blueprint.positions;
    if (layoutMode === 'empile') return stackedPositions;
    return gridPositions;
  }, [layoutMode, blueprint, stackedPositions, gridPositions]);

  // Bascule de mode d'affichage et réinitialise le cadrage SVG correspondant
  const handleLayoutChange = (nextMode: LayoutMode) => {
    onLayoutModeChange(nextMode);
    const target = nextMode === 'plan_etage' ? PLAN_VIEWBOX : STACKED_VIEWBOX;
    setViewBox({ x: 0, y: 0, w: target.w, h: target.h });
  };

  // Le chemin Dijkstra affiché correspond au nœud survolé en priorité, sinon au nœud sélectionné
  const activeNodeId = hoveredNodeId ?? selectedNodeId;
  const activePathInfo = activeNodeId ? evacuationPaths[activeNodeId] : undefined;

  // Ensemble des paires d'arêtes appartenant à l'itinéraire d'évacuation actif
  const activePathEdges = useMemo(() => {
    const set = new Set<string>();
    if (activePathInfo && activePathInfo.path.length > 1) {
      for (let i = 0; i < activePathInfo.path.length - 1; i++) {
        const a = activePathInfo.path[i];
        const b = activePathInfo.path[i + 1];
        set.add(`${a}::${b}`);
        set.add(`${b}::${a}`);
      }
    }
    return set;
  }, [activePathInfo]);

  // Indique si un nœud doit être pleinement visible sur le plan de l'étage actif
  const isNodeVisibleInPlan = (node: GraphNode) => {
    if (node.etage !== activeFloor) return false;
    if (centreFilter !== 'all' && node.centre !== centreFilter) return false;
    return true;
  };

  // Indique si un nœud correspond au filtre de centre dans les vues multi-niveaux
  const isNodeVisibleInStacked = (node: GraphNode) => {
    if (centreFilter !== 'all' && node.centre !== centreFilter) return false;
    return true;
  };

  // Gère le zoom à la molette centré sous le curseur de la souris
  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;

    const factor = e.deltaY < 0 ? 0.86 : 1.16;
    const newW = Math.max(380, Math.min(baseVb.w * 1.6, viewBox.w * factor));
    const newH = Math.max(240, Math.min(baseVb.h * 1.6, viewBox.h * factor));

    const pointerX = viewBox.x + relX * viewBox.w;
    const pointerY = viewBox.y + relY * viewBox.h;

    setViewBox({
      x: pointerX - relX * newW,
      y: pointerY - relY * newH,
      w: newW,
      h: newH,
    });
  };

  // Applique un facteur de zoom centré via les boutons +/-
  const zoomBy = (factor: number) => {
    const cx = viewBox.x + viewBox.w / 2;
    const cy = viewBox.y + viewBox.h / 2;
    const newW = Math.max(380, Math.min(baseVb.w * 1.6, viewBox.w * factor));
    const newH = Math.max(240, Math.min(baseVb.h * 1.6, viewBox.h * factor));
    setViewBox({ x: cx - newW / 2, y: cy - newH / 2, w: newW, h: newH });
  };

  // Recentre le canevas sur les dimensions par défaut
  const resetView = () => {
    setViewBox({ x: 0, y: 0, w: baseVb.w, h: baseVb.h });
  };

  // Démarre un glisser-déposer (panoramique) lors d'un clic gauche sur le canevas
  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    setIsPanning(true);
    didDrag.current = false;
    panStart.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      vbX: viewBox.x,
      vbY: viewBox.y,
    };
  };

  // Déplace la fenêtre viewBox proportionnellement au déplacement du pointeur
  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isPanning || !panStart.current || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const dxPx = e.clientX - panStart.current.clientX;
    const dyPx = e.clientY - panStart.current.clientY;
    if (Math.hypot(dxPx, dyPx) > 4) didDrag.current = true;
    const dx = (dxPx / rect.width) * viewBox.w;
    const dy = (dyPx / rect.height) * viewBox.h;
    setViewBox((vb) => ({
      ...vb,
      x: panStart.current!.vbX - dx,
      y: panStart.current!.vbY - dy,
    }));
  };

  // Termine le glisser-déposer
  const handlePointerUp = () => {
    setIsPanning(false);
    panStart.current = null;
  };

  // Données du nœud survolé pour l'infobulle et pourcentage de zoom courant
  const hoveredNode = hoveredNodeId ? graph.nodes.get(hoveredNodeId) : null;
  const zoomPct = Math.round((baseVb.w / viewBox.w) * 100);

  // Table de correspondance rapide nodeId -> RoomShape pour savoir quels nœuds sont rendus en pièces
  const roomByNodeId = useMemo(() => {
    const map = new Map<string, RoomShape>();
    blueprint.rooms.forEach((r) => map.set(r.nodeId, r));
    return map;
  }, [blueprint]);

  return (
    <div className="relative flex flex-col h-full bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Barre d'outils : choix de la vue, sélecteur d'étage, filtre centre et zoom */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 bg-slate-50/70">
        <div className="flex flex-wrap items-center gap-2">
          {/* Boutons de sélection du mode de rendu */}
          <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => handleLayoutChange('plan_etage')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layoutMode === 'plan_etage'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Plan par étage
            </button>
            <button
              type="button"
              onClick={() => handleLayoutChange('empile')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layoutMode === 'empile'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Vue 3 niveaux
            </button>
            <button
              type="button"
              onClick={() => handleLayoutChange('grille')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layoutMode === 'grille'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Grille Python
            </button>
          </div>

          {/* Sélecteur d'étage visible uniquement en mode Plan par étage */}
          {layoutMode === 'plan_etage' && (
            <div className="flex items-center gap-1 p-0.5 bg-sky-100/80 rounded-lg">
              {(
                [
                  [1, 'Niveau +1'],
                  [0, 'Niveau 0 (RDC)'],
                  [-1, 'Niveau -1'],
                ] as const
              ).map(([fl, label]) => (
                <button
                  key={fl}
                  type="button"
                  onClick={() => onActiveFloorChange(fl)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeFloor === fl
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-sky-900 hover:bg-sky-200/60'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {/* Filtre permettant d'isoler un centre commercial */}
          <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
            {(
              [
                ['all', '2 Centres'],
                ['Gare Saint-Lazare', 'Saint-Lazare'],
                ['Passage du Havre', 'Passage du Havre'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => onCentreFilterChange(val)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  centreFilter === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Pourcentage de zoom actuel */}
        <span className="text-xs font-mono tabular-nums text-slate-500">{zoomPct}%</span>
      </div>

      {/* Bannière rouge d'alerte incendie affichée dès qu'un foyer est actif */}
      {foyers.size > 0 && (
        <div className="flex items-center justify-between px-4 py-2 bg-red-600 text-white text-xs font-semibold">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 shrink-0" />
            <span>
              ALERTE INCENDIE — Évacuation active · Foyers : {Array.from(foyers).join(', ')}
            </span>
          </div>
          <span className="font-mono tabular-nums opacity-90">Recalcul Dijkstra actif</span>
        </div>
      )}

      {/* Zone de dessin SVG interactive */}
      <div className="relative flex-1 min-h-[540px] bg-[#F1F5F9]">
        <svg
          ref={svgRef}
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
          className={`w-full h-full select-none ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onClick={() => {
            if (!didDrag.current) onSelectNode(null);
          }}
        >
          {/* Définitions SVG : trame architecturale, hachures d'atrium et flèche Dijkstra */}
          <defs>
            <pattern id="architectural-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="#CBD5E1"
                strokeWidth="0.5"
                opacity="0.45"
              />
            </pattern>
            <pattern id="atrium-void" width="16" height="16" patternUnits="userSpaceOnUse">
              <path
                d="M 0 16 L 16 0"
                fill="none"
                stroke="#CBD5E1"
                strokeWidth="0.7"
                opacity="0.6"
              />
            </pattern>
            <marker
              id="arrow-path"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284C7" />
            </marker>
          </defs>

          {/* Arrière-plan quadrillé couvrant toute la zone navigable */}
          <rect x="-800" y="-800" width="3400" height="2800" fill="url(#architectural-grid)" />

          {/* ================================================================ */}
          {/* MODE 1 : PLAN ARCHITECTURAL RÉALISTE PAR ÉTAGE                   */}
          {/* ================================================================ */}
          {layoutMode === 'plan_etage' && (
            <>
              {/* 1. Enveloppe des bâtiments, galeries de circulation et atrium */}
              {blueprint.shells.map((shell: BuildingShell) => {
                const visible = centreFilter === 'all' || centreFilter === shell.centre;
                return (
                  <g key={shell.centre} opacity={visible ? 1 : 0.18}>
                    {/* Ombre portée douce du bâtiment */}
                    <rect
                      x={shell.x + 4}
                      y={shell.y + 6}
                      width={shell.w}
                      height={shell.h}
                      rx={14}
                      fill="#0F172A"
                      opacity={0.05}
                    />
                    {/* Dalle extérieure du centre commercial */}
                    <rect
                      x={shell.x}
                      y={shell.y}
                      width={shell.w}
                      height={shell.h}
                      rx={14}
                      fill="#E2E8F0"
                      stroke="#475569"
                      strokeWidth={2.5}
                    />
                    {/* Titre du centre et de l'étage au-dessus du bâtiment */}
                    <text
                      x={shell.x + 14}
                      y={shell.y - 12}
                      fontSize="13"
                      fontWeight="700"
                      fill="#0F172A"
                    >
                      {shell.title} — Niveau {activeFloor > 0 ? `+${activeFloor}` : activeFloor}
                    </text>

                    {/* Galeries blanches matérialisant les axes piétons */}
                    {shell.galleries.map((g, i) => (
                      <rect
                        key={i}
                        x={g.x}
                        y={g.y}
                        width={g.w}
                        height={g.h}
                        rx={8}
                        fill="#FFFFFF"
                        stroke="#94A3B8"
                        strokeWidth={1.2}
                      />
                    ))}

                    {/* Trémie centrale hachurée de l'atrium (Gare Saint-Lazare) */}
                    {shell.atrium && (
                      <g>
                        <rect
                          x={shell.atrium.x}
                          y={shell.atrium.y}
                          width={shell.atrium.w}
                          height={shell.atrium.h}
                          rx={14}
                          fill="url(#atrium-void)"
                          stroke="#94A3B8"
                          strokeDasharray="4 3"
                          strokeWidth={1}
                        />
                        <rect
                          x={shell.atrium.x + 45}
                          y={shell.atrium.y + 135}
                          width={190}
                          height={60}
                          rx={12}
                          fill="#FFFFFF"
                          stroke="#94A3B8"
                          strokeWidth={1}
                        />
                        <rect
                          x={shell.atrium.x + 115}
                          y={shell.atrium.y + 20}
                          width={50}
                          height={290}
                          rx={10}
                          fill="#FFFFFF"
                          stroke="#94A3B8"
                          strokeWidth={1}
                        />
                        <text
                          x={shell.atrium.x + 12}
                          y={shell.atrium.y + 20}
                          fontSize="9.5"
                          fontWeight="600"
                          fill="#64748B"
                        >
                          ATRIUM CENTRAL
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Encart explicatif lorsque l'on consulte le Niveau +1 où Passage du Havre n'existe pas */}
              {activeFloor === 1 && (
                <g opacity={0.8}>
                  <rect
                    x={865}
                    y={110}
                    width={640}
                    height={540}
                    rx={14}
                    fill="#F8FAFC"
                    stroke="#CBD5E1"
                    strokeWidth={1.5}
                    strokeDasharray="6 6"
                  />
                  <text
                    x={1185}
                    y={372}
                    textAnchor="middle"
                    fontSize="14"
                    fontWeight="600"
                    fill="#64748B"
                  >
                    Passage du Havre — Niveaux 0 et -1 uniquement
                  </text>
                  <text
                    x={1185}
                    y={394}
                    textAnchor="middle"
                    fontSize="11.5"
                    fill="#94A3B8"
                  >
                    Sélectionnez le Niveau 0 ou -1 pour afficher la galerie Passage du Havre
                  </text>
                </g>
              )}

              {/* 2. Couloirs architecturaux blancs entre nœuds de circulation et passerelles extérieures */}
              {graph.rawEdges.map((rawEdge, idx) => {
                const uNode = graph.nodes.get(rawEdge.source)!;
                const vNode = graph.nodes.get(rawEdge.cible)!;
                if (uNode.etage !== activeFloor || vNode.etage !== activeFloor) return null;
                const p1 = blueprint.positions[rawEdge.source];
                const p2 = blueprint.positions[rawEdge.cible];
                if (!p1 || !p2) return null;

                const visible = isNodeVisibleInPlan(uNode) || isNodeVisibleInPlan(vNode);
                const interCentre = uNode.centre !== vNode.centre;
                if (interCentre) {
                  // Cheminement piéton extérieur entre Saint-Lazare et Passage du Havre
                  const d = buildInterCentrePath(rawEdge.source, rawEdge.cible, p1, p2);
                  return (
                    <path
                      key={`walkway-ext-${idx}`}
                      d={d}
                      fill="none"
                      stroke="#CBD5E1"
                      strokeWidth={22}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={visible ? 0.65 : 0.15}
                    />
                  );
                }

                // Les liaisons courtes vers l'intérieur des boutiques n'ont pas de grand couloir
                const isShopLink =
                  uNode.type === 'magasin' ||
                  vNode.type === 'magasin' ||
                  uNode.type === 'sanitaire' ||
                  vNode.type === 'sanitaire';
                if (isShopLink) return null;

                return (
                  <g key={`walkway-${idx}`} opacity={visible ? 1 : 0.2}>
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke="#CBD5E1"
                      strokeWidth={34}
                      strokeLinecap="round"
                    />
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke="#FFFFFF"
                      strokeWidth={30}
                      strokeLinecap="round"
                    />
                  </g>
                );
              })}

              {/* 3. Plages noires (fumée) et rouges (feu/blocage) à bords nets sans contour progressif */}
              <g className="pointer-events-none">
                {/* Plage noire uniforme matérialisant la propagation de la fumée */}
                <g opacity={0.32}>
                  {graph.rawEdges.map((rawEdge, idx) => {
                    const uNode = graph.nodes.get(rawEdge.source)!;
                    const vNode = graph.nodes.get(rawEdge.cible)!;
                    if (uNode.etage !== activeFloor || vNode.etage !== activeFloor) return null;
                    if (!isNodeVisibleInPlan(uNode) && !isNodeVisibleInPlan(vNode)) return null;
                    const maxSmoke = Math.max(uNode.niveau_fumee, vNode.niveau_fumee);
                    const isEdgeBlocked =
                      uNode.statut === 'bloqué' ||
                      vNode.statut === 'bloqué' ||
                      rawEdge.statut === 'bloqué';
                    if (maxSmoke <= 3 && !isEdgeBlocked) return null;

                    const p1 = blueprint.positions[rawEdge.source];
                    const p2 = blueprint.positions[rawEdge.cible];
                    if (!p1 || !p2) return null;
                    const interCentre = uNode.centre !== vNode.centre;
                    const d = interCentre
                      ? buildInterCentrePath(rawEdge.source, rawEdge.cible, p1, p2)
                      : `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;

                    return (
                      <path
                        key={`smoke-edge-${idx}`}
                        d={d}
                        fill="none"
                        stroke="#0F172A"
                        strokeWidth={34 + (maxSmoke / 100) * 32}
                        strokeLinecap="round"
                      />
                    );
                  })}
                  {Array.from(graph.nodes.values()).map((node) => {
                    if (node.etage !== activeFloor) return null;
                    if (!isNodeVisibleInPlan(node)) return null;
                    const isFoyer = foyers.has(node.id);
                    const smoke = node.niveau_fumee;
                    if (!isFoyer && smoke <= 2 && node.statut !== 'bloqué') return null;

                    const p = blueprint.positions[node.id];
                    if (!p) return null;
                    const smokeRadius = 46 + (smoke / 100) * 88;
                    return (
                      <circle
                        key={`smoke-node-${node.id}`}
                        cx={p.x}
                        cy={p.y}
                        r={smokeRadius}
                        fill="#0F172A"
                      />
                    );
                  })}
                </g>

                {/* Plage rouge uniforme matérialisant les foyers et zones bloquées */}
                <g opacity={0.34}>
                  {graph.rawEdges.map((rawEdge, idx) => {
                    const uNode = graph.nodes.get(rawEdge.source)!;
                    const vNode = graph.nodes.get(rawEdge.cible)!;
                    if (uNode.etage !== activeFloor || vNode.etage !== activeFloor) return null;
                    if (!isNodeVisibleInPlan(uNode) && !isNodeVisibleInPlan(vNode)) return null;
                    const isFireZone =
                      foyers.has(rawEdge.source) ||
                      foyers.has(rawEdge.cible) ||
                      (uNode.statut === 'bloqué' && vNode.statut === 'bloqué');
                    if (!isFireZone) return null;

                    const p1 = blueprint.positions[rawEdge.source];
                    const p2 = blueprint.positions[rawEdge.cible];
                    if (!p1 || !p2) return null;
                    const interCentre = uNode.centre !== vNode.centre;
                    const d = interCentre
                      ? buildInterCentrePath(rawEdge.source, rawEdge.cible, p1, p2)
                      : `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;

                    return (
                      <path
                        key={`fire-edge-${idx}`}
                        d={d}
                        fill="none"
                        stroke="#DC2626"
                        strokeWidth={28}
                        strokeLinecap="round"
                      />
                    );
                  })}
                  {Array.from(graph.nodes.values()).map((node) => {
                    if (node.etage !== activeFloor) return null;
                    if (!isNodeVisibleInPlan(node)) return null;
                    const isFoyer = foyers.has(node.id);
                    if (!isFoyer && node.statut !== 'bloqué') return null;

                    const p = blueprint.positions[node.id];
                    if (!p) return null;
                    const fireRadius = isFoyer ? 84 : 62;
                    return (
                      <circle
                        key={`fire-node-${node.id}`}
                        cx={p.x}
                        cy={p.y}
                        r={fireRadius}
                        fill="#DC2626"
                      />
                    );
                  })}
                </g>
              </g>

              {/* 4. Salles rectangulaires des magasins et sanitaires */}
              {blueprint.rooms.map((room) => {
                const node = graph.nodes.get(room.nodeId);
                if (!node) return null;
                const visible = isNodeVisibleInPlan(node);
                const isHovered = hoveredNodeId === node.id;
                const isSelected = selectedNodeId === node.id;
                const isFoyer = foyers.has(node.id);
                // Utilise l'occupation synchronisée avec les points en transit
                const dispOcc = displayedOccupations[node.id] ?? node.occupation;
                const statusColor = getNodeStatusColor(node, dispOcc);
                const roomFill = getRoomFillTint(node, dispOcc);
                const tau = node.capacite_max > 0 ? dispOcc / node.capacite_max : 0;

                return (
                  <g
                    key={`room-${room.nodeId}`}
                    opacity={visible ? 1 : 0.16}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredNodeId(node.id)}
                    onMouseLeave={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!didDrag.current) onSelectNode(node.id);
                    }}
                  >
                    {/* Surface de la boutique */}
                    <rect
                      x={room.x}
                      y={room.y}
                      width={room.w}
                      height={room.h}
                      rx={5}
                      fill={roomFill}
                      fillOpacity={0.9}
                      stroke={isFoyer ? '#DC2626' : isSelected || isHovered ? '#0284C7' : statusColor}
                      strokeWidth={isSelected || isHovered || isFoyer ? 2.8 : 1.8}
                    />
                    {/* Bandeau d'enseigne en haut de la pièce */}
                    <rect
                      x={room.x}
                      y={room.y}
                      width={room.w}
                      height={17}
                      rx={4}
                      fill={
                        isFoyer
                          ? '#DC2626'
                          : room.kind === 'sanitaire'
                          ? '#64748B'
                          : statusColor
                      }
                      opacity={0.94}
                    />
                    <text
                      x={room.x + room.w / 2}
                      y={room.y + 12}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="700"
                      fill="#FFFFFF"
                    >
                      {room.kind === 'sanitaire' ? 'WC · SANITAIRE' : room.label}
                    </text>

                    {/* Jauge horizontale de taux d'occupation en pied de pièce */}
                    <rect
                      x={room.x + 8}
                      y={room.y + room.h - 9}
                      width={Math.max(8, room.w - 16)}
                      height={4.5}
                      rx={2}
                      fill="#CBD5E1"
                      opacity={0.65}
                    />
                    <rect
                      x={room.x + 8}
                      y={room.y + room.h - 9}
                      width={Math.max(0, (room.w - 16) * Math.min(1, tau))}
                      height={4.5}
                      rx={2}
                      fill={statusColor}
                    />
                  </g>
                );
              })}

              {/* 5. Arêtes du graphe orienté colorées selon flux/capacité et statut incendie */}
              {graph.rawEdges.map((rawEdge, idx) => {
                const uNode = graph.nodes.get(rawEdge.source)!;
                const vNode = graph.nodes.get(rawEdge.cible)!;
                if (uNode.etage !== activeFloor || vNode.etage !== activeFloor) return null;

                const p1 = blueprint.positions[rawEdge.source];
                const p2 = blueprint.positions[rawEdge.cible];
                if (!p1 || !p2) return null;

                const bothVisible = isNodeVisibleInPlan(uNode) && isNodeVisibleInPlan(vNode);
                const forward = graph.edges.get(edgeKey(rawEdge.source, rawEdge.cible));
                const backward =
                  rawEdge.sens === 'bidirectionnel'
                    ? graph.edges.get(edgeKey(rawEdge.cible, rawEdge.source))
                    : undefined;

                const fluxTotal = (forward?.flux ?? 0) + (backward?.flux ?? 0);
                const statut = forward?.statut ?? rawEdge.statut;
                const isOnEvacPath = activePathEdges.has(`${rawEdge.source}::${rawEdge.cible}`);
                const blockedByPmr = pmr && !rawEdge.pmr;
                const interCentre = uNode.centre !== vNode.centre;

                // Couleur de base verte atténuée lorsqu'aucun flux n'a circulé sur le pas
                let stroke = '#6EE7B7';
                let strokeWidth = interCentre ? 2.2 : 1.7;
                let dashArray: string | undefined = interCentre ? '6 4' : undefined;
                let opacity = bothVisible ? 0.65 : 0.14;

                if (statut === 'bloqué') {
                  stroke = '#0F172A';
                  strokeWidth = 2.8;
                  dashArray = '5 4';
                  opacity = bothVisible ? 0.92 : 0.18;
                } else if (statut === 'enfumé') {
                  stroke = '#475569';
                  strokeWidth = 3.2;
                  opacity = bothVisible ? 0.9 : 0.2;
                } else if (blockedByPmr) {
                  // Pointillés orange épaissis pour bien repérer les passages inaccessibles en PMR
                  stroke = '#D97706';
                  strokeWidth = 4.2;
                  dashArray = '5 8';
                  opacity = bothVisible ? 0.92 : 0.18;
                } else if (fluxTotal > 0) {
                  // Seuils Section 2.5 appliqués à l'arête : vert (<0.4), orange (0.4-0.8), rouge (>=0.8)
                  const tauEdge = fluxTotal / Math.max(1, rawEdge.capacite_max);
                  stroke = tauEdge >= 0.8 ? '#EF4444' : tauEdge >= 0.4 ? '#F59E0B' : '#10B981';
                  strokeWidth = Math.min(5.2, 2.3 + tauEdge * 2.9);
                  dashArray = undefined;
                  opacity = bothVisible ? 0.95 : 0.22;
                }

                // Surligne en bleu ciel si l'arête fait partie du chemin Dijkstra sélectionné
                if (isOnEvacPath) {
                  stroke = '#0284C7';
                  strokeWidth = 4.4;
                  dashArray = undefined;
                  opacity = 1;
                }

                const d = interCentre
                  ? buildInterCentrePath(rawEdge.source, rawEdge.cible, p1, p2)
                  : `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;

                return (
                  <g key={`plan-edge-${idx}`}>
                    <path
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                      strokeDasharray={dashArray}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={opacity}
                    />
                  </g>
                );
              })}

              {/* Flèches directionnelles indiquant le sens vers la sortie sur le trajet Dijkstra */}
              {activePathInfo && activePathInfo.path.length > 1 && (
                <g>
                  {activePathInfo.path.slice(0, -1).map((fromId, i) => {
                    const toId = activePathInfo.path[i + 1];
                    const n1 = graph.nodes.get(fromId);
                    const n2 = graph.nodes.get(toId);
                    if (!n1 || !n2 || n1.etage !== activeFloor || n2.etage !== activeFloor) return null;
                    const p1 = blueprint.positions[fromId];
                    const p2 = blueprint.positions[toId];
                    if (!p1 || !p2) return null;
                    if (n1.centre !== n2.centre) return null;
                    const mx = p1.x + (p2.x - p1.x) * 0.62;
                    const my = p1.y + (p2.y - p1.y) * 0.62;
                    return (
                      <line
                        key={`plan-evac-${fromId}-${toId}`}
                        x1={p1.x}
                        y1={p1.y}
                        x2={mx}
                        y2={my}
                        stroke="#0284C7"
                        strokeWidth={3.4}
                        markerEnd="url(#arrow-path)"
                      />
                    );
                  })}
                </g>
              )}

              {/* 6. Couche animée des points représentant les personnes (1:1 avec les compteurs) */}
              <CrowdMotionLayer
                graph={graph}
                positions={blueprint.positions}
                rooms={blueprint.rooms}
                layoutMode={layoutMode}
                activeFloor={activeFloor}
                centreFilter={centreFilter}
                mode={mode}
                displayedOccupations={displayedOccupations}
                movingDots={movingDots}
                idlePhase={idlePhase}
              />

              {/* 7. Badges numériques de comptage au centre de chaque magasin/sanitaire */}
              {blueprint.rooms.map((room) => {
                const node = graph.nodes.get(room.nodeId);
                if (!node) return null;
                const dispOcc = displayedOccupations[node.id] ?? node.occupation;
                const visible = isNodeVisibleInPlan(node);
                const cx = room.x + room.w / 2;
                const cy = room.y + room.h / 2 + 4;
                return (
                  <g
                    key={`room-count-${room.nodeId}`}
                    opacity={visible ? 1 : 0.16}
                    className="pointer-events-none"
                  >
                    <rect
                      x={cx - 28}
                      y={cy - 12}
                      width={56}
                      height={20}
                      rx={4}
                      fill="#FFFFFF"
                      fillOpacity={0.92}
                      stroke="#CBD5E1"
                      strokeWidth={0.9}
                    />
                    <text
                      x={cx}
                      y={cy + 3}
                      textAnchor="middle"
                      fontSize="13.5"
                      fontWeight="700"
                      fontFamily="IBM Plex Mono, monospace"
                      fill="#0F172A"
                    >
                      {dispOcc}/{node.capacite_max}
                    </text>
                  </g>
                );
              })}

              {/* 8. Nœuds carrefours, couloirs, escalators, ascenseurs PMR et sorties */}
              {Array.from(graph.nodes.values()).map((node) => {
                if (node.etage !== activeFloor) return null;
                const p = blueprint.positions[node.id];
                if (!p) return null;
                // Les magasins et sanitaires sont déjà dessinés en tant que pièces
                if (roomByNodeId.has(node.id)) return null;

                const visible = isNodeVisibleInPlan(node);
                const isHovered = hoveredNodeId === node.id;
                const isSelected = selectedNodeId === node.id;
                const isFoyer = foyers.has(node.id);
                const dispOcc = displayedOccupations[node.id] ?? node.occupation;
                const statusColor = getNodeStatusColor(node, dispOcc);

                const isCarrefour = node.categorie === 'carrefour';
                const isEscalator = node.categorie === 'escalator';
                const isAscenseur = node.categorie === 'ascenseur';
                const isSortie = node.type === 'sortie' || node.categorie === 'connexion_externe';

                const strokeColor = isFoyer
                  ? '#DC2626'
                  : isSelected || isHovered
                  ? '#0284C7'
                  : '#FFFFFF';

                return (
                  <g
                    key={`plan-node-${node.id}`}
                    transform={`translate(${p.x}, ${p.y})`}
                    opacity={visible ? 1 : 0.16}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredNodeId(node.id)}
                    onMouseLeave={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!didDrag.current) onSelectNode(node.id);
                    }}
                  >
                    {/* Anneau externe de sélection ou de départ de feu */}
                    {(isSelected || isFoyer) && (
                      <circle
                        r={isSortie ? 25 : isCarrefour ? 24 : 19}
                        fill="none"
                        stroke={isFoyer ? '#EF4444' : '#0284C7'}
                        strokeWidth={2.2}
                        strokeDasharray={isFoyer ? '3 2' : undefined}
                      />
                    )}

                    {/* Symbole architectural de sortie / accès extérieur */}
                    {isSortie && (
                      <g>
                        <rect
                          x={-23}
                          y={-15}
                          width={46}
                          height={30}
                          rx={6}
                          fill={node.statut === 'bloqué' ? '#0F172A' : '#0284C7'}
                          stroke={strokeColor}
                          strokeWidth={isSelected || isHovered ? 2.6 : 1.6}
                        />
                        <polygon points="0,-9 7,3 -7,3" fill="#FFFFFF" />
                        <text y={11} textAnchor="middle" fontSize="7" fontWeight="700" fill="#E0F2FE">
                          SORTIE
                        </text>
                        <text y={27} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#0369A1">
                          {node.nom || getShortLabel(node.id)}
                        </text>
                      </g>
                    )}

                    {/* Symbole architectural d'escalator inter-étages */}
                    {!isSortie && isEscalator && (
                      <g>
                        <rect
                          x={-16}
                          y={-12}
                          width={32}
                          height={24}
                          rx={4}
                          fill="#FFFFFF"
                          stroke={statusColor}
                          strokeWidth={2.2}
                        />
                        <path
                          d="M -9 -6 L 9 -6 M -9 -2 L 9 -2 M -9 2 L 9 2 M -9 6 L 9 6"
                          stroke={statusColor}
                          strokeWidth={1.6}
                        />
                        <text y={-16} textAnchor="middle" fontSize="8" fontWeight="700" fill="#475569">
                          ESC ↕
                        </text>
                        <rect x={-21} y={14} width={42} height={16} rx={3} fill="#FFFFFF" fillOpacity={0.92} stroke="#CBD5E1" strokeWidth={0.8} />
                        <text
                          y={26}
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="700"
                          fontFamily="IBM Plex Mono, monospace"
                          fill="#0F172A"
                        >
                          {dispOcc}/{node.capacite_max}
                        </text>
                      </g>
                    )}

                    {/* Symbole architectural d'ascenseur accessible PMR */}
                    {!isSortie && isAscenseur && (
                      <g>
                        <rect
                          x={-14}
                          y={-14}
                          width={28}
                          height={28}
                          rx={4}
                          fill="#EFF6FF"
                          stroke={statusColor}
                          strokeWidth={2.2}
                        />
                        <text y={3} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1D4ED8">
                          ASC
                        </text>
                        <text y={-18} textAnchor="middle" fontSize="8" fontWeight="600" fill="#1D4ED8">
                          PMR ↕
                        </text>
                        <rect x={-21} y={16} width={42} height={16} rx={3} fill="#FFFFFF" fillOpacity={0.92} stroke="#CBD5E1" strokeWidth={0.8} />
                        <text
                          y={28}
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="700"
                          fontFamily="IBM Plex Mono, monospace"
                          fill="#0F172A"
                        >
                          {dispOcc}/{node.capacite_max}
                        </text>
                      </g>
                    )}

                    {/* Symbole circulaire de carrefour principal */}
                    {!isSortie && !isEscalator && !isAscenseur && isCarrefour && (
                      <g>
                        <circle r={18} fill="#FFFFFF" stroke={statusColor} strokeWidth={3.4} />
                        <circle r={11.5} fill={statusColor} opacity={0.18} />
                        <text y={3.5} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#0F172A">
                          {getShortLabel(node.id)}
                        </text>
                        <rect x={-23} y={20} width={46} height={17} rx={3.5} fill="#FFFFFF" fillOpacity={0.94} stroke="#CBD5E1" strokeWidth={0.9} />
                        <text
                          y={32.5}
                          textAnchor="middle"
                          fontSize="11.5"
                          fontFamily="IBM Plex Mono, monospace"
                          fontWeight="700"
                          fill="#0F172A"
                        >
                          {dispOcc}/{node.capacite_max}
                        </text>
                      </g>
                    )}

                    {/* Symbole oblong de tronçon de couloir */}
                    {!isSortie && !isEscalator && !isAscenseur && !isCarrefour && (
                      <g>
                        <rect
                          x={-15}
                          y={-10}
                          width={30}
                          height={20}
                          rx={10}
                          fill={statusColor}
                          stroke={strokeColor}
                          strokeWidth={1.8}
                        />
                        <text y={3.5} textAnchor="middle" fontSize="9" fontWeight="700" fill="#FFFFFF">
                          {getShortLabel(node.id)}
                        </text>
                        <rect x={-22} y={13} width={44} height={16} rx={3.5} fill="#FFFFFF" fillOpacity={0.94} stroke="#CBD5E1" strokeWidth={0.9} />
                        <text
                          y={25}
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="700"
                          fontFamily="IBM Plex Mono, monospace"
                          fill="#0F172A"
                        >
                          {dispOcc}/{node.capacite_max}
                        </text>
                      </g>
                    )}

                    {/* Croix rouge indiquant qu'un nœud est bloqué par l'incendie */}
                    {node.statut === 'bloqué' && (
                      <path
                        d="M -6 -6 L 6 6 M 6 -6 L -6 6"
                        stroke="#F87171"
                        strokeWidth={2.4}
                        strokeLinecap="round"
                      />
                    )}
                  </g>
                );
              })}
            </>
          )}

          {/* ================================================================ */}
          {/* MODE 2 & 3 : VUE 3 NIVEAUX EMPILÉS OU GRILLE PYTHON              */}
          {/* ================================================================ */}
          {layoutMode !== 'plan_etage' && (
            <>
              {/* Cadres de zone délimitant les niveaux de Saint-Lazare et Passage du Havre */}
              {STACKED_FLOOR_ZONES.map((zone) => {
                const visible = centreFilter === 'all' || centreFilter === zone.centre;
                const isGsl = zone.centre === 'Gare Saint-Lazare';
                return (
                  <g key={`${zone.centre}-${zone.etage}`} opacity={visible ? 1 : 0.2}>
                    <rect
                      x={zone.x}
                      y={zone.y}
                      width={zone.w}
                      height={zone.h}
                      rx={14}
                      fill={isGsl ? '#F0F9FF' : '#F5F3FF'}
                      fillOpacity={0.58}
                      stroke={isGsl ? '#0284C7' : '#6366F1'}
                      strokeOpacity={0.35}
                      strokeWidth={1.4}
                      strokeDasharray="6 4"
                    />
                    <text
                      x={zone.x + 16}
                      y={zone.y + 22}
                      fill={isGsl ? '#0369A1' : '#4338CA'}
                      fontSize="12"
                      fontWeight="600"
                    >
                      {zone.label}
                    </text>
                  </g>
                );
              })}

              {/* Plages uniformes de fumée et d'incendie sur la vue 3 niveaux */}
              <g className="pointer-events-none">
                <g opacity={0.3}>
                  {Array.from(graph.nodes.values()).map((node) => {
                    if (!isNodeVisibleInStacked(node)) return null;
                    const isFoyer = foyers.has(node.id);
                    const smoke = node.niveau_fumee;
                    if (!isFoyer && smoke <= 3 && node.statut !== 'bloqué') return null;
                    const p = activePositions[node.id];
                    if (!p) return null;
                    return (
                      <circle
                        key={`st-smoke-${node.id}`}
                        cx={p.x}
                        cy={p.y}
                        r={24 + (smoke / 100) * 42}
                        fill="#0F172A"
                      />
                    );
                  })}
                </g>
                <g opacity={0.34}>
                  {Array.from(graph.nodes.values()).map((node) => {
                    if (!isNodeVisibleInStacked(node)) return null;
                    const isFoyer = foyers.has(node.id);
                    if (!isFoyer && node.statut !== 'bloqué') return null;
                    const p = activePositions[node.id];
                    if (!p) return null;
                    return (
                      <circle
                        key={`st-fire-${node.id}`}
                        cx={p.x}
                        cy={p.y}
                        r={isFoyer ? 42 : 30}
                        fill="#DC2626"
                      />
                    );
                  })}
                </g>
              </g>

              {/* Arêtes entre tous les niveaux en vue empilée ou grille */}
              {graph.rawEdges.map((rawEdge, idx) => {
                const p1 = activePositions[rawEdge.source];
                const p2 = activePositions[rawEdge.cible];
                if (!p1 || !p2) return null;

                const uNode = graph.nodes.get(rawEdge.source)!;
                const vNode = graph.nodes.get(rawEdge.cible)!;
                const bothVisible = isNodeVisibleInStacked(uNode) && isNodeVisibleInStacked(vNode);
                const forward = graph.edges.get(edgeKey(rawEdge.source, rawEdge.cible));
                const backward =
                  rawEdge.sens === 'bidirectionnel'
                    ? graph.edges.get(edgeKey(rawEdge.cible, rawEdge.source))
                    : undefined;

                const fluxTotal = (forward?.flux ?? 0) + (backward?.flux ?? 0);
                const statut = forward?.statut ?? rawEdge.statut;
                const isOnEvacPath = activePathEdges.has(`${rawEdge.source}::${rawEdge.cible}`);
                const blockedByPmr = pmr && !rawEdge.pmr;

                let stroke = '#6EE7B7';
                let strokeWidth = 1.6;
                let dashArray: string | undefined;
                let opacity = bothVisible ? 0.55 : 0.14;

                if (statut === 'bloqué') {
                  stroke = '#0F172A';
                  strokeWidth = 2.0;
                  dashArray = '5 4';
                  opacity = bothVisible ? 0.85 : 0.15;
                } else if (statut === 'enfumé') {
                  stroke = '#64748B';
                  strokeWidth = 2.4;
                  opacity = bothVisible ? 0.85 : 0.18;
                } else if (blockedByPmr) {
                  // Pointillés orange épaissis en vue 3 niveaux et grille pour les liaisons non-PMR
                  stroke = '#D97706';
                  strokeWidth = 3.6;
                  dashArray = '4 7';
                  opacity = bothVisible ? 0.88 : 0.14;
                } else if (fluxTotal > 0) {
                  const tauEdge = fluxTotal / Math.max(1, rawEdge.capacite_max);
                  stroke = tauEdge >= 0.8 ? '#EF4444' : tauEdge >= 0.4 ? '#F59E0B' : '#10B981';
                  strokeWidth = Math.min(5, 2.2 + tauEdge * 2.8);
                  opacity = bothVisible ? 0.92 : 0.2;
                }

                if (isOnEvacPath) {
                  stroke = '#0284C7';
                  strokeWidth = 4.2;
                  dashArray = undefined;
                  opacity = 1;
                }

                return (
                  <g key={`st-edge-${idx}`}>
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                      strokeDasharray={dashArray}
                      strokeLinecap="round"
                      opacity={opacity}
                    />
                  </g>
                );
              })}

              {/* Flèches du chemin d'évacuation actif sur la vue 3 niveaux */}
              {activePathInfo && activePathInfo.path.length > 1 && (
                <g>
                  {activePathInfo.path.slice(0, -1).map((fromId, i) => {
                    const toId = activePathInfo.path[i + 1];
                    const p1 = activePositions[fromId];
                    const p2 = activePositions[toId];
                    if (!p1 || !p2) return null;
                    const mx = p1.x + (p2.x - p1.x) * 0.62;
                    const my = p1.y + (p2.y - p1.y) * 0.62;
                    return (
                      <line
                        key={`st-evac-${fromId}-${toId}`}
                        x1={p1.x}
                        y1={p1.y}
                        x2={mx}
                        y2={my}
                        stroke="#0284C7"
                        strokeWidth={3.2}
                        markerEnd="url(#arrow-path)"
                      />
                    );
                  })}
                </g>
              )}

              {/* Points synchronisés sur la vue 3 niveaux / grille */}
              <CrowdMotionLayer
                graph={graph}
                positions={activePositions}
                rooms={[]}
                layoutMode={layoutMode}
                activeFloor={activeFloor}
                centreFilter={centreFilter}
                mode={mode}
                displayedOccupations={displayedOccupations}
                movingDots={movingDots}
                idlePhase={idlePhase}
              />

              {/* Sommets géométriques (triangle=sortie, carré=magasin, cercle=carrefour, losange=sanitaire) */}
              {Array.from(graph.nodes.values()).map((node) => {
                const p = activePositions[node.id];
                if (!p) return null;
                const visible = isNodeVisibleInStacked(node);
                const isHovered = hoveredNodeId === node.id;
                const isSelected = selectedNodeId === node.id;
                const isFoyer = foyers.has(node.id);
                const dispOcc = displayedOccupations[node.id] ?? node.occupation;
                const fill = getNodeStatusColor(node, dispOcc);
                const r = node.type === 'sortie' || node.type === 'magasin' ? 11 : 8.5;
                const strokeColor = isFoyer
                  ? '#DC2626'
                  : isSelected || isHovered
                  ? '#0284C7'
                  : '#FFFFFF';

                return (
                  <g
                    key={`st-node-${node.id}`}
                    transform={`translate(${p.x}, ${p.y})`}
                    opacity={visible ? 1 : 0.16}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredNodeId(node.id)}
                    onMouseLeave={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!didDrag.current) onSelectNode(node.id);
                    }}
                  >
                    {node.type === 'sortie' && (
                      <polygon
                        points={`0,${-r - 2} ${r + 1},${r} ${-r - 1},${r}`}
                        fill={fill}
                        stroke={strokeColor}
                        strokeWidth={2}
                      />
                    )}
                    {node.type === 'magasin' && (
                      <rect
                        x={-r}
                        y={-r}
                        width={r * 2}
                        height={r * 2}
                        rx={3}
                        fill={fill}
                        stroke={strokeColor}
                        strokeWidth={1.8}
                      />
                    )}
                    {node.type === 'carrefour' && (
                      <circle r={r} fill={fill} stroke={strokeColor} strokeWidth={1.8} />
                    )}
                    {node.type === 'sanitaire' && (
                      <polygon
                        points={`0,${-r - 1} ${r + 1},0 0,${r + 1} ${-r - 1},0`}
                        fill={fill}
                        stroke={strokeColor}
                        strokeWidth={1.8}
                      />
                    )}
                    {/* Étiquette courte et compteur d'occupation synchronisé */}
                    <text y={r + 11} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#0F172A">
                      {getShortLabel(node.id)} ({dispOcc})
                    </text>
                  </g>
                );
              })}
            </>
          )}
        </svg>

        {/* Boutons flottants Zoom + / Zoom - / Recentrage en bas à droite */}
        <div className="absolute bottom-4 right-4 flex flex-col gap-1.5 bg-white border border-slate-200 rounded-lg p-1 shadow-xs">
          <button
            type="button"
            onClick={() => zoomBy(0.8)}
            title="Zoomer"
            aria-label="Zoomer"
            className="w-9 h-9 flex items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(1.25)}
            title="Dézoomer"
            aria-label="Dézoomer"
            className="w-9 h-9 flex items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={resetView}
            title="Recentrer la vue"
            aria-label="Recentrer la vue"
            className="w-9 h-9 flex items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <LocateFixed className="w-4 h-4" />
          </button>
        </div>

        {/* Bandeau d'itinéraire Dijkstra affiché lorsqu'un nœud est survolé ou sélectionné */}
        {activeNodeId && activePathInfo && activePathInfo.path.length > 1 && (
          <div className="absolute bottom-4 left-4 max-w-md bg-white/95 border border-slate-200 rounded-lg px-3.5 py-2.5 shadow-xs text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-sky-700 mb-1">
              <Route className="w-3.5 h-3.5 shrink-0" />
              <span>
                Itinéraire Dijkstra {pmr ? '(PMR)' : ''} vers {activePathInfo.targetExit}
              </span>
              <span className="font-mono tabular-nums text-slate-500 ml-auto">
                coût {activePathInfo.distance != null ? activePathInfo.distance.toFixed(1) : '∞'}
              </span>
            </div>
            <p className="font-mono text-[11px] text-slate-600 truncate">
              {activePathInfo.path.join(' → ')}
            </p>
          </div>
        )}

        {/* Infobulle détaillée au survol d'un nœud */}
        {hoveredNode && (
          <div className="pointer-events-none absolute top-3 left-3 bg-white/95 border border-slate-200 rounded-lg px-3.5 py-2.5 shadow-sm text-xs max-w-xs">
            <div className="font-semibold text-slate-900">
              {hoveredNode.nom || hoveredNode.id}
            </div>
            <div className="text-slate-500 mt-0.5">
              {hoveredNode.centre} · Niveau {hoveredNode.etage} · {hoveredNode.categorie || hoveredNode.type}
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 mt-2 pt-2 border-t border-slate-100 font-mono tabular-nums text-[11px]">
              <span className="text-slate-500">Occupation</span>
              <span className="text-right font-medium text-slate-900">
                {displayedOccupations[hoveredNode.id] ?? hoveredNode.occupation}/{hoveredNode.capacite_max} (
                {hoveredNode.capacite_max > 0
                  ? Math.round(
                      ((displayedOccupations[hoveredNode.id] ?? hoveredNode.occupation) /
                        hoveredNode.capacite_max) *
                        100
                    )
                  : 0}
                %)
              </span>
              <span className="text-slate-500">Statut</span>
              <span className="text-right font-medium text-slate-900">{hoveredNode.statut}</span>
              <span className="text-slate-500">Fumée</span>
              <span className="text-right font-medium text-slate-900">
                {hoveredNode.niveau_fumee.toFixed(1)}%
              </span>
              <span className="text-slate-500">Capteur</span>
              <span className="text-right font-medium text-slate-900">
                {hoveredNode.capteur_fumee ? 'Oui (0s)' : 'Non (retard δ)'}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
