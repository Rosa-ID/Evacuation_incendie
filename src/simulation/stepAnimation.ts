// Importe la structure d'un transfert individuel par arête
import { DirectedGraph, EdgeTransfer } from './types';

// Instantané complet d'un pas de simulation permettant d'interpoler points et compteurs
export interface StepTransitionData {
  // Numéro incrémental du pas simulé
  stepId: number;
  // Occupation de chaque nœud juste avant le pas
  prevOccupations: Record<string, number>;
  // Nombre de personnes parties de chaque nœud pendant ce pas
  outgoingByNode: Record<string, number>;
  // Liste des flux effectifs transférés sur chaque arc orienté
  transfers: EdgeTransfer[];
}

// Représentation d'un point en cours de déplacement sur une arête à un instant donné
export interface MovingPersonDot {
  key: string;
  from: string;
  to: string;
  localT: number;
  edgeFlux: number;
  edgeCapacity: number;
}

// État visuel synchronisé à afficher à un avancement stepProgress dans [0, 1]
export interface SynchronizedCrowdState {
  // Nombre exact de personnes encore ou déjà présentes dans chaque nœud
  displayedOccupations: Record<string, number>;
  // Points actuellement en transit entre un nœud source et un nœud cible
  movingDots: MovingPersonDot[];
}

// Calcule simultanément les compteurs par nœud et les points en mouvement pour stepProgress in [0, 1]
export function computeSynchronizedCrowdState(
  graph: DirectedGraph,
  transition: StepTransitionData | null,
  stepProgress: number
): SynchronizedCrowdState {
  const displayedOccupations: Record<string, number> = {};
  const movingDots: MovingPersonDot[] = [];

  // Si aucune transition n'est en cours ou si le pas est terminé, affiche l'état final exact du graphe
  if (!transition || stepProgress >= 0.999) {
    graph.nodes.forEach((node, nid) => {
      displayedOccupations[nid] = node.occupation;
    });
    return { displayedOccupations, movingDots };
  }

  // Initialise chaque compteur avec les personnes qui ne quittent pas le nœud durant ce pas
  graph.nodes.forEach((node, nid) => {
    const prev = transition.prevOccupations[nid] ?? node.occupation;
    const out = transition.outgoingByNode[nid] ?? 0;
    displayedOccupations[nid] = Math.max(0, prev - out);
  });

  // Parcourt chaque transfert pour répartir chaque personne : au départ, en route, ou arrivée
  for (const transfer of transition.transfers) {
    const { from, to, count } = transfer;
    const fromNode = graph.nodes.get(from);
    const toNode = graph.nodes.get(to);
    const edge = graph.edges.get(`${from}->${to}`);
    const edgeFlux = edge?.flux ?? count;
    const edgeCapacity = edge?.capacite_max ?? Math.max(1, count);

    for (let i = 0; i < count; i++) {
      // Échelonne le départ entre t=0 et t=0.28, puis fait voyager le point sur une durée de 0.72
      const stagger = count > 1 ? (i / count) * 0.28 : 0.04;
      const rawT = (stepProgress - stagger) / 0.72;

      if (rawT <= 0) {
        // La personne n'a pas encore quitté le nœud de départ : on la compte encore dedans
        if (fromNode && fromNode.type !== 'sortie') {
          displayedOccupations[from] = (displayedOccupations[from] ?? 0) + 1;
        }
      } else if (rawT >= 1) {
        // La personne vient d'arriver au nœud cible : son compteur augmente immédiatement de 1
        if (toNode && toNode.type !== 'sortie') {
          displayedOccupations[to] = (displayedOccupations[to] ?? 0) + 1;
        }
      } else {
        // La personne est en chemin sur l'arête : elle apparaît comme point mobile (hors des 2 compteurs)
        movingDots.push({
          key: `mv-${transition.stepId}-${from}-${to}-${i}`,
          from,
          to,
          localT: rawT,
          edgeFlux,
          edgeCapacity,
        });
      }
    }
  }

  // Retourne la photo exacte et cohérente à cet instant de l'animation
  return { displayedOccupations, movingDots };
}
