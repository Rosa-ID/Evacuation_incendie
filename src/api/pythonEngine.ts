// Importe les types partagés entre le moteur Python et l'interface React/SVG
import { StepTransitionData } from '../simulation/stepAnimation';
import {
  DirectedGraph,
  EvacuationPathInfo,
  FireParams,
  GraphEdge,
  GraphNode,
  PropertyAnalysisResult,
  RawGraphData,
  RawGraphEdge,
  SimulationMode,
  UnitTestResult,
  edgeKey,
} from '../simulation/types';

// Structure brute du graphe sérialisé envoyée par python/worker.py
export interface SerializedPythonGraph {
  metadata: RawGraphData['metadata'];
  nodes: GraphNode[];
  edges: GraphEdge[];
  rawEdges: RawGraphEdge[];
}

// État complet renvoyé par les endpoints /api/sim/* du serveur relié à Python
export interface PythonSimulationPayload {
  graph: SerializedPythonGraph;
  tour: number;
  tickVersion: number;
  foyers: string[];
  mode: SimulationMode;
  pmr: boolean;
  fluxEntrant: number;
  fireParams: FireParams;
  totalEvacuated: number;
  lastTransition: StepTransitionData | null;
  evacuationPaths: Record<string, EvacuationPathInfo>;
}

// Identifiant unique par onglet de navigateur pour isoler chaque session Python
const TAB_SESSION_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? `tab_${crypto.randomUUID()}`
    : `tab_${Math.random().toString(36).slice(2, 12)}`;

// Convertit les tableaux JSON envoyés par Python en Maps indexées pour GraphViewport.tsx
export function deserializePythonGraph(raw: SerializedPythonGraph): DirectedGraph {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const outEdges = new Map<string, string[]>();
  const inEdges = new Map<string, string[]>();

  for (const n of raw.nodes) {
    nodes.set(n.id, n);
    outEdges.set(n.id, []);
    inEdges.set(n.id, []);
  }

  for (const e of raw.edges) {
    edges.set(edgeKey(e.source, e.cible), e);
    outEdges.get(e.source)?.push(e.cible);
    inEdges.get(e.cible)?.push(e.source);
  }

  return {
    metadata: raw.metadata,
    nodes,
    edges,
    outEdges,
    inEdges,
    rawEdges: raw.rawEdges,
  };
}

// Helper générique pour exécuter les appels JSON vers /api/*
async function postJson<T>(url: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: TAB_SESSION_ID, ...body }),
  });
  if (!res.ok) {
    throw new Error(`Erreur serveur (${res.status})`);
  }
  return (await res.json()) as T;
}

// Initialise une nouvelle session Python à l'ouverture de la page
export function initPythonSimulation(): Promise<PythonSimulationPayload> {
  return postJson<PythonSimulationPayload>('/api/sim/init');
}

// Réinitialise le graphe Python à partir de zone_commerciale.json
export function resetPythonSimulation(): Promise<PythonSimulationPayload> {
  return postJson<PythonSimulationPayload>('/api/sim/reset');
}

// Met à jour la configuration courante dans Python (mode, PMR, flux entrant, paramètres incendie)
export function updatePythonConfig(patch: {
  mode?: SimulationMode;
  pmr?: boolean;
  fluxEntrant?: number;
  fireParams?: FireParams;
}): Promise<PythonSimulationPayload> {
  return postJson<PythonSimulationPayload>('/api/sim/config', patch);
}

// Avance la simulation d'un pas dans Python (flux.py + incendie.py + Dijkstra NetworkX)
export function stepPythonSimulation(patch?: {
  mode?: SimulationMode;
  pmr?: boolean;
  fluxEntrant?: number;
  fireParams?: FireParams;
}): Promise<PythonSimulationPayload> {
  return postJson<PythonSimulationPayload>('/api/sim/step', patch ?? {});
}

// Déclenche un foyer d'incendie sur un ou plusieurs nœuds dans Python (incendie.py)
export function triggerPythonFire(nodeIds: string[]): Promise<PythonSimulationPayload> {
  return postJson<PythonSimulationPayload>('/api/sim/fire', { nodeIds });
}

// Récupère l'analyse du graphe des propriétés calculée par python/proprietes.py
export async function fetchPythonProperties(): Promise<PropertyAnalysisResult> {
  const res = await fetch('/api/properties');
  if (!res.ok) {
    throw new Error(`Erreur serveur (${res.status})`);
  }
  return (await res.json()) as PropertyAnalysisResult;
}

// Exécute les 5 tests unitaires Python de python/test_projet.py
export function runPythonUnitTests(): Promise<UnitTestResult[]> {
  return postJson<UnitTestResult[]>('/api/tests/run');
}
