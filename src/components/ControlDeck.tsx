// Importe React pour définir le composant fonctionnel
import React from 'react';
// Importe les icônes Lucide utilisées dans les boutons et sections de contrôle
import {
  Accessibility,
  Flame,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-react';
// Importe les types du graphe, paramètres incendie et seuils couleur (Section 2.5)
import {
  DirectedGraph,
  EvacuationPathInfo,
  FireParams,
  SimulationMode,
  couleurOccupation,
} from '../simulation/types';

// Propriétés reçues depuis App.tsx pour piloter la simulation et inspecter le nœud sélectionné
interface ControlDeckProps {
  graph: DirectedGraph;
  tour: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onStep: () => void;
  onReset: () => void;
  speedMs: number;
  onSpeedChange: (ms: number) => void;
  mode: SimulationMode;
  onModeChange: (mode: SimulationMode) => void;
  pmr: boolean;
  onTogglePmr: () => void;
  fluxEntrant: number;
  onFluxEntrantChange: (val: number) => void;
  foyers: Set<string>;
  onTriggerFnacFire: () => void;
  onToggleFireOnNode: (nodeId: string) => void;
  fireParams: FireParams;
  onFireParamsChange: (params: FireParams) => void;
  selectedNodeId: string | null;
  evacuationPaths: Record<string, EvacuationPathInfo>;
  totalEvacuated: number;
}

// Panneau latéral droit regroupant indicateurs, contrôles, inspecteur et légende
export const ControlDeck: React.FC<ControlDeckProps> = ({
  graph,
  tour,
  isPlaying,
  onTogglePlay,
  onStep,
  onReset,
  speedMs,
  onSpeedChange,
  mode,
  onModeChange,
  pmr,
  onTogglePmr,
  fluxEntrant,
  onFluxEntrantChange,
  foyers,
  onTriggerFnacFire,
  onToggleFireOnNode,
  fireParams,
  onFireParamsChange,
  selectedNodeId,
  evacuationPaths,
  totalEvacuated,
}) => {
  // Agrège en direct le total des occupants présents, nœuds enfumés et nœuds bloqués
  let occupants = 0;
  let enfumes = 0;
  let bloques = 0;
  graph.nodes.forEach((n) => {
    occupants += n.occupation;
    if (n.statut === 'enfumé') enfumes += 1;
    if (n.statut === 'bloqué') bloques += 1;
  });

  // Récupère le nœud sélectionné et son itinéraire d'évacuation Dijkstra associé
  const selectedNode = selectedNodeId ? graph.nodes.get(selectedNodeId) : null;
  const selectedPath = selectedNodeId ? evacuationPaths[selectedNodeId] : undefined;

  return (
    <aside className="flex flex-col gap-4 h-full overflow-y-auto pr-0.5">
      {/* Carte 1 : Indicateurs temps réel de la zone commerciale */}
      <section className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-900">État de la simulation</h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            t = {tour}s · {mode === 'evacuation' ? 'ÉVACUATION' : 'NORMAL'}
          </span>
        </div>
        {/* Grille 2x2 des métriques instantanées */}
        <div className="grid grid-cols-2 gap-3">
          <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-100">
            <div className="text-xs text-slate-500">Occupants actifs</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {occupants}
            </div>
          </div>
          <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-100">
            <div className="text-xs text-slate-500">Sortis cumulés</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-sky-700 mt-0.5">
              {totalEvacuated}
            </div>
          </div>
          <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-100">
            <div className="text-xs text-slate-500">Nœuds enfumés</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-700 mt-0.5">
              {enfumes}
            </div>
          </div>
          <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-100">
            <div className="text-xs text-slate-500">Nœuds bloqués</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-red-600 mt-0.5">
              {bloques}
            </div>
          </div>
        </div>
      </section>

      {/* Carte 2 : Commandes de lecture, choix du régime, PMR, feu et curseurs */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Contrôles & Scénario</h2>

        {/* Boutons Pas +1s, Play/Pause et Reset */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={onStep}
            className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
            Pas +1s
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              isPlaying
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'bg-sky-600 text-white hover:bg-sky-700'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            onClick={onReset}
            className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>

        {/* Sélecteur du régime de déplacement : aléatoire ou évacuation Dijkstra */}
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-slate-700">Régime de déplacement</div>
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => onModeChange('normal')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'normal'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Normal (flux aléatoire)
            </button>
            <button
              type="button"
              onClick={() => onModeChange('evacuation')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'evacuation'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Évacuation (Dijkstra)
            </button>
          </div>
        </div>

        {/* Boutons rapides : filtre PMR et départ de feu scénario FNAC */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onTogglePmr}
            className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              pmr
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Accessibility className="w-3.5 h-3.5 shrink-0" />
            PMR : {pmr ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={onTriggerFnacFire}
            className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Flame className="w-3.5 h-3.5 shrink-0" />
            Feu (FNAC PH)
          </button>
        </div>

        {/* Curseurs de cadence d'animation (ms/pas) et de flux entrant */}
        <div className="space-y-3 pt-2 border-t border-slate-100">
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-slate-600">Cadence d&apos;animation</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {speedMs} ms / pas
              </span>
            </div>
            <input
              type="range"
              min={400}
              max={3500}
              step={50}
              value={speedMs}
              onChange={(e) => onSpeedChange(Number(e.target.value))}
              className="w-full accent-sky-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-slate-600">Flux entrant par accès (mode normal)</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {fluxEntrant} pers/s
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={12}
              step={1}
              value={fluxEntrant}
              onChange={(e) => onFluxEntrantChange(Number(e.target.value))}
              className="w-full accent-sky-600 cursor-pointer"
            />
          </div>
        </div>
      </section>

      {/* Carte 3 : Inspecteur détaillé du nœud sélectionné, ou paramètres incendie par défaut */}
      {selectedNode ? (
        <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {selectedNode.nom || selectedNode.id}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {selectedNode.centre} · Niveau {selectedNode.etage} · {selectedNode.type}
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 shrink-0">{selectedNode.id}</span>
          </div>

          {/* Propriétés temps réel du nœud sélectionné */}
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs pt-2 border-t border-slate-100">
            <span className="text-slate-500">Occupation</span>
            <span className="font-mono tabular-nums text-right text-slate-900 font-medium">
              {selectedNode.occupation} / {selectedNode.capacite_max} (
              {selectedNode.capacite_max > 0
                ? Math.round((selectedNode.occupation / selectedNode.capacite_max) * 100)
                : 0}
              %)
            </span>
            <span className="text-slate-500">Seuil couleur</span>
            <span className="font-mono text-right text-slate-900">
              {couleurOccupation(selectedNode.occupation, selectedNode.capacite_max)}
            </span>
            <span className="text-slate-500">Statut</span>
            <span className="font-mono text-right text-slate-900">{selectedNode.statut}</span>
            <span className="text-slate-500">Niveau fumée</span>
            <span className="font-mono tabular-nums text-right text-slate-900">
              {selectedNode.niveau_fumee.toFixed(1)}%
            </span>
            <span className="text-slate-500">Capteur fumée</span>
            <span className="text-right text-slate-900">
              {selectedNode.capteur_fumee ? 'Présent (0 tour)' : `Absent (+${fireParams.retardSansCapteur} tours)`}
            </span>
          </div>

          {/* Chemin d'évacuation optimal calculé depuis ce nœud */}
          {selectedPath && selectedPath.path.length > 1 && (
            <div className="p-2.5 bg-sky-50 border border-sky-100 rounded-lg text-xs">
              <div className="flex items-center justify-between font-medium text-sky-900 mb-1">
                <span>Sortie la plus proche : {selectedPath.targetExit}</span>
                <span className="font-mono tabular-nums">
                  {selectedPath.distance != null ? selectedPath.distance.toFixed(1) : '∞'}
                </span>
              </div>
              <div className="font-mono text-[11px] text-sky-800 break-words">
                {selectedPath.path.join(' → ')}
              </div>
            </div>
          )}

          {/* Action manuelle pour enflammer le nœud inspecté */}
          {selectedNode.type !== 'sortie' && (
            <button
              type="button"
              onClick={() => onToggleFireOnNode(selectedNode.id)}
              className={`w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                foyers.has(selectedNode.id)
                  ? 'bg-slate-900 text-white hover:bg-slate-800'
                  : 'bg-red-50 text-red-700 border border-red-200 hover:bg-red-100'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              {foyers.has(selectedNode.id)
                ? 'Foyer actif sur ce nœud'
                : 'Déclencher un feu sur ce nœud'}
            </button>
          )}
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <SlidersHorizontal className="w-4 h-4 text-slate-500" />
            <h2>Paramètres incendie (Section 3)</h2>
          </div>
          {/* Curseur du coefficient de diffusion alpha et rappel des seuils theta1, theta2 et delta */}
          <div className="space-y-2.5 text-xs">
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-600">Diffusion α</span>
                <span className="font-mono tabular-nums">{fireParams.alpha.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.5}
                step={0.05}
                value={fireParams.alpha}
                onChange={(e) =>
                  onFireParamsChange({ ...fireParams, alpha: Number(e.target.value) })
                }
                className="w-full accent-red-600 cursor-pointer"
              />
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums text-[11px] text-slate-600">
              <div className="p-2 bg-slate-50 rounded border border-slate-100">
                θ₁ = {fireParams.theta1}%
              </div>
              <div className="p-2 bg-slate-50 rounded border border-slate-100">
                θ₂ = {fireParams.theta2}%
              </div>
              <div className="p-2 bg-slate-50 rounded border border-slate-100">
                δ = {fireParams.retardSansCapteur}s
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Carte 4 : Légende des symboles architecturaux et codes couleur */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 text-xs space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-900">Légende du plan</h2>
        <div className="grid grid-cols-2 gap-y-2 gap-x-3 text-slate-700">
          <div className="flex items-center gap-2">
            <span className="inline-block w-4 h-3 rounded-xs bg-emerald-50 border-2 border-emerald-500 shrink-0" />
            <span>Magasin (pièce)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block w-4 h-3 rounded-full bg-white border-2 border-emerald-500 shrink-0" />
            <span>Carrefour (place)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block w-4 h-2.5 rounded-full bg-emerald-500 shrink-0" />
            <span>Couloir (passage)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block w-4 h-3 rounded-xs bg-sky-600 shrink-0" />
            <span>Sortie / Accès</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-4 h-3 rounded-xs border border-slate-500 text-[8px] font-bold text-slate-700 shrink-0">≡</span>
            <span>Escalator (↕)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-4 h-3 rounded-xs bg-blue-50 border border-blue-600 text-[7px] font-bold text-blue-700 shrink-0">A</span>
            <span>Ascenseur PMR</span>
          </div>
        </div>
        <div className="pt-2 border-t border-slate-100 grid grid-cols-2 gap-y-1.5 gap-x-3 text-slate-700">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            <span>Libre (&lt; 40%)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            <span>Moyen (40–79%)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
            <span>Saturé (≥ 80%)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-500" />
            <span>Enfumé (×2.5)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-900" />
            <span>Bloqué / Feu</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-4 border-t-2 border-sky-600" />
            <span>Trajet Dijkstra</span>
          </div>
        </div>
      </section>
    </aside>
  );
};
