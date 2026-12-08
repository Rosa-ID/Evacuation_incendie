// Types possibles pour un nœud du centre commercial (Section 2.1 du cahier des charges)
export type NodeType = 'magasin' | 'sanitaire' | 'carrefour' | 'sortie';
// États possibles d'un nœud face à l'incendie ou à sa fonction de sortie
export type NodeStatus = 'libre' | 'enfumé' | 'bloqué' | 'sortie';
// États possibles d'une arête (couloir/passage) lors de la propagation de fumée
export type EdgeStatus = 'libre' | 'enfumé' | 'bloqué';
// Sens de circulation autorisé sur une arête du graphe
export type EdgeSens = 'bidirectionnel' | 'unique';
// Régime de simulation actif : déplacement aléatoire ou évacuation guidée par Dijkstra
export type SimulationMode = 'normal' | 'evacuation';
// Palette de couleur réglementaire issue du taux d'occupation (Section 2.5)
export type OccupationColor = 'green' | 'orange' | 'red' | 'gray';

// Structure brute d'un nœud tel que sérialisé dans zone_commerciale.json
export interface RawGraphNode {
  id: string;
  nom?: string;
  centre: string;
  etage: number;
  type: NodeType;
  categorie?: string;
  capacite_max: number;
  occupation: number;
  capteur_fumee: boolean;
  niveau_fumee: number;
  statut: NodeStatus;
}

// Structure brute d'une arête telle que sérialisée dans zone_commerciale.json
export interface RawGraphEdge {
  source: string;
  cible: string;
  capacite_max: number;
  longueur: number;
  statut: EdgeStatus;
  sens: EdgeSens;
  pmr: boolean;
  largeur?: number;
}

// Format global du fichier JSON décrivant la zone commerciale complète
export interface RawGraphData {
  metadata: {
    zone: string;
    centres: string[];
    convention?: string;
  };
  noeuds: RawGraphNode[];
  aretes: RawGraphEdge[];
}

// Nœud enrichi avec les horodatages de détection d'incendie calculés par Python
export interface GraphNode extends RawGraphNode {
  tour_seuil_franchi?: number;
  tour_detection?: number;
}

// Arête orientée avec suivi du flux instantané calculé par Python
export interface GraphEdge {
  source: string;
  cible: string;
  capacite_max: number;
  longueur: number;
  statut: EdgeStatus;
  sens: EdgeSens;
  pmr: boolean;
  largeur?: number;
  flux: number;
}

// Représentation indexée côté interface des données retournées par Python
export interface DirectedGraph {
  metadata: RawGraphData['metadata'];
  nodes: Map<string, GraphNode>;
  edges: Map<string, GraphEdge>;
  outEdges: Map<string, string[]>;
  inEdges: Map<string, string[]>;
  rawEdges: RawGraphEdge[];
}

// Coordonnée cartésienne 2D dans le repère SVG
export interface Point2D {
  x: number;
  y: number;
}

// Ligne de participation financière d'un propriétaire dans un centre commercial
export interface ProprieteItem {
  proprietaire: string;
  centre: string;
  part: number;
}

// Structure complète du fichier proprietaire.json
export interface RawProprietesData {
  centres: string[];
  proprietes: ProprieteItem[];
}

// Détails d'un itinéraire d'évacuation calculé par Dijkstra côté Python
export interface EvacuationPathInfo {
  nextHop: string | null;
  targetExit: string | null;
  distance: number | null;
  path: string[];
}

// Transfert de personnes sur un arc orienté pendant un pas de simulation Python
export interface EdgeTransfer {
  from: string;
  to: string;
  count: number;
}

// Paramètres configurables du modèle d'incendie (Section 3)
export interface FireParams {
  alpha: number;
  theta1: number;
  theta2: number;
  retardSansCapteur: number;
}

// Valeurs par défaut des paramètres incendie
export const DEFAULT_FIRE_PARAMS: FireParams = {
  alpha: 0.25,
  theta1: 25.0,
  theta2: 75.0,
  retardSansCapteur: 2,
};

// Résultat d'un test unitaire exécuté par python/test_projet.py
export interface UnitTestResult {
  id: string;
  name: string;
  description: string;
  passed: boolean;
  details: string;
  durationMs: number;
}

// Arête non orientée de G_P
export interface UndirectedEdge {
  u: string;
  v: string;
  proprietaire: string;
}

// Arc orienté de G_P⃗
export interface DirectedEdge {
  source: string;
  target: string;
  proprietaire: string;
}

// Sommet du graphe réduit regroupant les membres d'une CFC
export interface SccNode {
  id: number;
  members: string[];
}

// Résultat complet retourné par python/proprietes.py
export interface PropertyAnalysisResult {
  centres: string[];
  proprietes: ProprieteItem[];
  portefeuilles: Record<string, Array<{ centre: string; part: number }>>;
  undirectedEdges: UndirectedEdge[];
  isConnected: boolean;
  connectedComponents: string[][];
  articulationPoints: string[];
  directedEdges: DirectedEdge[];
  sccs: SccNode[];
  condensedEdges: Array<{ from: number; to: number }>;
  isCondensedDag: boolean;
  sources: number[];
  sinks: number[];
  cliqueEdgeBound: number;
}

// Construit la clé textuelle unique d'un arc orienté source -> cible pour l'UI
export function edgeKey(source: string, cible: string): string {
  return `${source}->${cible}`;
}

// Détermine la couleur d'affichage selon le taux d'occupation tau (Section 2.5)
export function couleurOccupation(occupation: number, capaciteMax: number): OccupationColor {
  if (capaciteMax <= 0) return 'gray';
  const tau = occupation / capaciteMax;
  if (tau < 0.4) return 'green';
  if (tau < 0.8) return 'orange';
  return 'red';
}
