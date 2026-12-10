// Importe les hooks React nécessaires pour l'état, la mémoïsation, les références et les effets
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// Importe les fonctions de communication avec le moteur Python (/api/sim/*)
import {
  PythonSimulationPayload,
  deserializePythonGraph,
  initPythonSimulation,
  resetPythonSimulation,
  stepPythonSimulation,
  triggerPythonFire,
  updatePythonConfig,
} from './api/pythonEngine';
// Importe le panneau latéral de contrôle et d'inspection des nœuds
import { ControlDeck } from './components/ControlDeck';
// Importe le canevas SVG interactif et le type de vue active
import { GraphViewport, LayoutMode } from './components/GraphViewport';
// Importe l'onglet d'analyse du graphe des propriétés (Section 4)
import { PropertyGraphView } from './components/PropertyGraphView';
// Importe l'onglet d'exécution des tests unitaires
import { TestSuiteView } from './components/TestSuiteView';
// Importe les calculateurs de positions visuelles (Vue 3 niveaux et Grille Python)
import {
  calculerPositionsArchitecturalesEmpilees,
  calculerPositionsGrille,
} from './simulation/floorplan';
// Importe le type des transitions synchronisées
import { StepTransitionData } from './simulation/stepAnimation';
// Importe les types fondamentaux de graphe orienté, paramètres feu et chemins d'évacuation
import {
  DEFAULT_FIRE_PARAMS,
  DirectedGraph,
  EvacuationPathInfo,
  FireParams,
  SimulationMode,
} from './simulation/types';

// Onglets principaux de l'application
type ActiveTab = 'simulation' | 'proprietes' | 'tests';

// Composant racine : orchestre l'interface React/SVG pilotée par le moteur Python (NetworkX)
export default function App() {
  // Onglet actuellement affiché à l'écran
  const [activeTab, setActiveTab] = useState<ActiveTab>('simulation');
  // Graphe courant reçu et désérialisé depuis Python (null pendant le chargement initial)
  const [graph, setGraph] = useState<DirectedGraph | null>(null);
  // Erreur éventuelle de communication avec le backend Python
  const [backendError, setBackendError] = useState<string | null>(null);
  // Compteur du temps simulé en secondes (1 pas = 1s)
  const [tour, setTour] = useState(0);
  // Journal exact des déplacements du dernier pas pour animer les points en lockstep
  const [lastTransition, setLastTransition] = useState<StepTransitionData | null>(null);
  // Indique si la boucle de simulation automatique est en lecture
  const [isPlaying, setIsPlaying] = useState(false);
  // Cadence d'animation en millisecondes par pas (1 500 ms par défaut)
  const [speedMs, setSpeedMs] = useState(1500);
  // Mode de déplacement : normal (flux aléatoire) ou evacuation (guidée Dijkstra)
  const [mode, setMode] = useState<SimulationMode>('normal');
  // Filtre d'accessibilité PMR (fauteuil roulant, sans escaliers/escalators)
  const [pmr, setPmr] = useState(false);
  // Nombre de nouveaux visiteurs entrant par chaque accès extérieur en mode normal
  const [fluxEntrant, setFluxEntrant] = useState(3);
  // Ensemble des identifiants de nœuds actuellement en feu
  const [foyers, setFoyers] = useState<Set<string>>(() => new Set());
  // Paramètres physiques du modèle incendie (alpha, seuils theta1/theta2, retard capteur)
  const [fireParams, setFireParams] = useState<FireParams>(DEFAULT_FIRE_PARAMS);
  // Total cumulé des personnes évacuées vers les sorties depuis le début
  const [totalEvacuated, setTotalEvacuated] = useState(0);
  // Itinéraires complets Dijkstra calculés côté Python par NetworkX
  const [evacuationPaths, setEvacuationPaths] = useState<Record<string, EvacuationPathInfo>>({});

  // Mode d'affichage du graphe : plan architectural par étage, 3 niveaux empilés ou grille Python
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('plan_etage');
  // Étage actuellement affiché dans la vue "Plan par étage" (+1, 0 ou -1)
  const [activeFloor, setActiveFloor] = useState<number>(0);
  // Filtre de centre commercial affiché ("all", Saint-Lazare ou Passage du Havre)
  const [centreFilter, setCentreFilter] = useState<string | 'all'>('all');
  // Identifiant du nœud actuellement sélectionné par clic pour inspection/itinéraire
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // Verrou empêchant deux appels simultanés de pas de simulation pendant la lecture automatique
  const stepInFlightRef = useRef(false);

  // Applique un état complet renvoyé par le worker Python à l'état React local
  const applyPythonPayload = useCallback((payload: PythonSimulationPayload) => {
    setGraph(deserializePythonGraph(payload.graph));
    setTour(payload.tour);
    setFoyers(new Set(payload.foyers));
    setMode(payload.mode);
    setPmr(payload.pmr);
    setFluxEntrant(payload.fluxEntrant);
    setFireParams(payload.fireParams);
    setTotalEvacuated(payload.totalEvacuated);
    setLastTransition(payload.lastTransition);
    setEvacuationPaths(payload.evacuationPaths);
    setBackendError(null);
  }, []);

  // Initialise la session Python au chargement de l'interface
  useEffect(() => {
    let active = true;
    initPythonSimulation()
      .then((payload) => {
        if (active) applyPythonPayload(payload);
      })
      .catch((err) => {
        if (active) {
          setBackendError(err instanceof Error ? err.message : 'Erreur de connexion au moteur Python');
        }
      });
    return () => {
      active = false;
    };
  }, [applyPythonPayload]);

  // Positions visuelles précalculées pour les vues "Vue 3 niveaux" et "Grille Python"
  const stackedPositions = useMemo(
    () => (graph ? calculerPositionsArchitecturalesEmpilees(graph) : {}),
    [graph]
  );
  const gridPositions = useMemo(
    () => (graph ? calculerPositionsGrille(graph) : {}),
    [graph]
  );

  // Demande à Python d'avancer d'un pas discret (flux.py + incendie.py + Dijkstra NetworkX)
  const stepSimulation = useCallback(async () => {
    if (stepInFlightRef.current) return;
    stepInFlightRef.current = true;
    try {
      const payload = await stepPythonSimulation({
        mode,
        pmr,
        fluxEntrant,
        fireParams,
      });
      applyPythonPayload(payload);
    } catch (err) {
      setBackendError(err instanceof Error ? err.message : 'Erreur lors du pas Python');
      setIsPlaying(false);
    } finally {
      stepInFlightRef.current = false;
    }
  }, [mode, pmr, fluxEntrant, fireParams, applyPythonPayload]);

  // Déclenche ou stoppe le minuteur automatique lorsque la lecture est active
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      void stepSimulation();
    }, speedMs);
    return () => window.clearInterval(id);
  }, [isPlaying, speedMs, stepSimulation]);

  // Réinitialise complètement la simulation dans Python
  const handleReset = useCallback(async () => {
    setIsPlaying(false);
    setSelectedNodeId(null);
    try {
      const payload = await resetPythonSimulation();
      applyPythonPayload(payload);
    } catch (err) {
      setBackendError(err instanceof Error ? err.message : 'Erreur de réinitialisation Python');
    }
  }, [applyPythonPayload]);

  // Met à jour le mode de déplacement dans Python
  const handleModeChange = useCallback(
    async (nextMode: SimulationMode) => {
      setMode(nextMode);
      try {
        const payload = await updatePythonConfig({ mode: nextMode });
        applyPythonPayload(payload);
      } catch (err) {
        setBackendError(err instanceof Error ? err.message : 'Erreur configuration Python');
      }
    },
    [applyPythonPayload]
  );

  // Active/désactive l'accessibilité PMR et recalcule les trajets Dijkstra dans Python
  const handleTogglePmr = useCallback(async () => {
    const nextPmr = !pmr;
    setPmr(nextPmr);
    try {
      const payload = await updatePythonConfig({ pmr: nextPmr });
      applyPythonPayload(payload);
    } catch (err) {
      setBackendError(err instanceof Error ? err.message : 'Erreur configuration PMR Python');
    }
  }, [pmr, applyPythonPayload]);

  // Met à jour le flux entrant par accès dans Python
  const handleFluxEntrantChange = useCallback(
    async (val: number) => {
      setFluxEntrant(val);
      try {
        const payload = await updatePythonConfig({ fluxEntrant: val });
        applyPythonPayload(payload);
      } catch (err) {
        setBackendError(err instanceof Error ? err.message : 'Erreur configuration flux Python');
      }
    },
    [applyPythonPayload]
  );

  // Met à jour les paramètres incendie dans Python
  const handleFireParamsChange = useCallback(
    async (params: FireParams) => {
      setFireParams(params);
      try {
        const payload = await updatePythonConfig({ fireParams: params });
        applyPythonPayload(payload);
      } catch (err) {
        setBackendError(err instanceof Error ? err.message : 'Erreur paramètres incendie Python');
      }
    },
    [applyPythonPayload]
  );

  // Déclenche le scénario prédéfini d'incendie dans la FNAC via incendie.py
  const handleTriggerFnacFire = useCallback(async () => {
    setActiveFloor(0);
    setSelectedNodeId('PH_L0_MAG_FNAC');
    try {
      const payload = await triggerPythonFire(['PH_L0_MAG_FNAC']);
      applyPythonPayload(payload);
    } catch (err) {
      setBackendError(err instanceof Error ? err.message : 'Erreur incendie FNAC Python');
    }
  }, [applyPythonPayload]);

  // Déclenche un foyer d'incendie manuel sur un nœud choisi via incendie.py
  const handleToggleFireOnNode = useCallback(
    async (nodeId: string) => {
      try {
        const payload = await triggerPythonFire([nodeId]);
        applyPythonPayload(payload);
      } catch (err) {
        setBackendError(err instanceof Error ? err.message : 'Erreur déclenchement feu Python');
      }
    },
    [applyPythonPayload]
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Barre de navigation supérieure (titre, onglets et action principale) */}
      <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-8">
        <a
          href="#simulation"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('simulation');
          }}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Saint-Lazare · Passage du Havre
        </a>

        {/* Sélecteur des trois vues principales de l'application */}
        <nav className="flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('simulation')}
            className={`pb-0.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeTab === 'simulation'
                ? 'text-slate-900 border-sky-600'
                : 'text-slate-500 border-transparent hover:text-slate-900'
            }`}
          >
            Simulation
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('proprietes')}
            className={`pb-0.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeTab === 'proprietes'
                ? 'text-slate-900 border-sky-600'
                : 'text-slate-500 border-transparent hover:text-slate-900'
            }`}
          >
            Propriétés
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tests')}
            className={`pb-0.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeTab === 'tests'
                ? 'text-slate-900 border-sky-600'
                : 'text-slate-500 border-transparent hover:text-slate-900'
            }`}
          >
            Tests unitaires
          </button>
        </nav>

        {/* Bouton d'action rapide pour démarrer ou suspendre la simulation */}
        <div className="shrink-0">
          <button
            type="button"
            disabled={!graph}
            onClick={() => {
              if (activeTab !== 'simulation') {
                setActiveTab('simulation');
              }
              setIsPlaying((p) => !p);
            }}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPlaying ? 'Mettre en pause' : 'Lancer simulation'}
          </button>
        </div>
      </header>

      {/* Contenu principal conditionné par l'onglet actif */}
      <main className="flex-1 p-4 lg:p-6">
        {backendError && (
          <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            Erreur moteur Python : {backendError}
          </div>
        )}

        {activeTab === 'simulation' && (
          graph ? (
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4 lg:h-[calc(100vh-108px)]">
              {/* Plan / Graphe interactif à gauche */}
              <GraphViewport
                graph={graph}
                stackedPositions={stackedPositions}
                gridPositions={gridPositions}
                layoutMode={layoutMode}
                onLayoutModeChange={setLayoutMode}
                foyers={foyers}
                pmr={pmr}
                selectedNodeId={selectedNodeId}
                onSelectNode={setSelectedNodeId}
                evacuationPaths={evacuationPaths}
                activeFloor={activeFloor}
                onActiveFloorChange={setActiveFloor}
                centreFilter={centreFilter}
                onCentreFilterChange={setCentreFilter}
                mode={mode}
                speedMs={speedMs}
                isPlaying={isPlaying}
                lastTransition={lastTransition}
              />
              {/* Panneau de contrôle et d'inspection à droite */}
              <ControlDeck
                graph={graph}
                tour={tour}
                isPlaying={isPlaying}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onStep={() => void stepSimulation()}
                onReset={() => void handleReset()}
                speedMs={speedMs}
                onSpeedChange={setSpeedMs}
                mode={mode}
                onModeChange={(m) => void handleModeChange(m)}
                pmr={pmr}
                onTogglePmr={() => void handleTogglePmr()}
                fluxEntrant={fluxEntrant}
                onFluxEntrantChange={(v) => void handleFluxEntrantChange(v)}
                foyers={foyers}
                onTriggerFnacFire={() => void handleTriggerFnacFire()}
                onToggleFireOnNode={(id) => void handleToggleFireOnNode(id)}
                fireParams={fireParams}
                onFireParamsChange={(p) => void handleFireParamsChange(p)}
                selectedNodeId={selectedNodeId}
                evacuationPaths={evacuationPaths}
                totalEvacuated={totalEvacuated}
              />
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-600">
              Chargement du graphe Python (<span className="font-mono">python/graph.py</span> + NetworkX)…
            </div>
          )
        )}

        {/* Onglet d'analyse des graphes de propriétés (python/proprietes.py) */}
        {activeTab === 'proprietes' && <PropertyGraphView />}
        {/* Onglet de vérification des tests unitaires (python/test_projet.py) */}
        {activeTab === 'tests' && <TestSuiteView />}
      </main>
    </div>
  );
}
