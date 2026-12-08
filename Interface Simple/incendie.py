import networkx as nx
from graph import charger_graphe
from flux import pas_de_simulation_flux


def reinitialiser_incendie(G: nx.DiGraph):
    """[MODIF] Remet à zéro l'état incendie de tout le graphe sans relire le JSON."""
    for _, attr in G.nodes(data=True):          # Parcourt tous les nœuds
        attr["niveau_fumee"] = 0.0              # Remet la fumée à 0 %
        # Remet le statut initial ("sortie" pour les sorties, "libre" pour le reste)
        attr["statut"] = "sortie" if attr["type"] == "sortie" else "libre"
        attr.pop("tour_seuil_franchi", None)    # Supprime l'attribut temporaire s'il existe
        attr.pop("tour_detection", None)        # Supprime l'instant de détection s'il existe

    for _, _, attr in G.edges(data=True):       # Parcourt toutes les arêtes
        attr["statut"] = "libre"                # Remet toutes les arêtes en état "libre"

def declencher_incendie(G: nx.DiGraph, noeuds_feu: list[str]) -> set[str]:
    """Enflamme un ou plusieurs nœuds sources à t = 0 (Section 3.1)."""
    foyers = set()                              # Ensemble mémorisant les nœuds en feu
    for nid in noeuds_feu:                      # Parcourt la liste des foyers demandés
        if nid in G:                            # Vérifie que le nœud existe bien dans le graphe
            G.nodes[nid]["niveau_fumee"] = 100.0  # Sature immédiatement le foyer en fumée (100 %)
            G.nodes[nid]["statut"] = "enfumé"   # Le foyer en feu devient immédiatement impraticable
            G.nodes[nid]["tour_detection"] = 0  # Marque l'instant de détection à t = 0
            foyers.add(nid)                     # Ajoute l'identifiant aux foyers actifs
    return foyers                               # Retourne l'ensemble des foyers actifs


def pas_de_simulation_incendie(
    G: nx.DiGraph,
    foyers: set[str],
    tour_actuel: int,
    alpha: float = 0.25,
    theta_1: float = 25.0,
    theta_2: float = 75.0,
    retard_sans_capteur: int = 2
):
    """
    Fait progresser la fumée d'un pas de temps et met à jour les statuts (Section 3.2 - 3.4).
    """
    # Fige les niveaux de fumée actuels pour calculer l'état t+1 de manière synchrone
    fumees_t = {n: float(G.nodes[n]["niveau_fumee"]) for n in G.nodes}
    nouvelles_fumees = {}                       # Stockera les niveaux de fumée à t+1

    # 1. Diffusion de la fumée par automate cellulaire sur le graphe (Section 3.2)
    for v in G.nodes:                           # Parcourt chaque nœud v du bâtiment
        # Récupère tous les voisins u reliés à v (entrants ou sortants)
        voisins = set(G.predecessors(v)).union(set(G.successors(v)))

        # Calcule la somme des gradients positifs : sum_{u in N(v)} max(0, f_u(t) - f_v(t))
        apport_voisins = sum(max(0.0, fumees_t[u] - fumees_t[v]) for u in voisins)

        # Terme source s_v(t) : +20 par tour si le nœud est un foyer actif, 0 sinon
        terme_source = 20.0 if v in foyers else 0.0

        # Formule officielle du sujet bornée à 100
        f_suivant = min(100.0, fumees_t[v] + alpha * apport_voisins + terme_source)
        nouvelles_fumees[v] = round(f_suivant, 2)  # Arrondit à 2 décimales pour la lisibilité

    # 2. Application des niveaux et détection avec retard d sans capteur (Section 3.3)
    for v, f_val in nouvelles_fumees.items():   # Parcourt chaque nœud et sa nouvelle fumée
        G.nodes[v]["niveau_fumee"] = f_val      # Met à jour le niveau réel de fumée dans le nœud

        if v in foyers:  
            if tour_actuel >= 1:                       # Si c'est un foyer initial, il reste bloqué
                G.nodes[v]["statut"] = "bloqué"
            continue

        # Vérifie si un seuil d'alerte est franchi (f_val >= theta_1)
        if f_val >= theta_1:
            # Si c'est la première fois que le seuil est dépassé, on note le tour de franchissement
            if "tour_seuil_franchi" not in G.nodes[v]:
                G.nodes[v]["tour_seuil_franchi"] = tour_actuel

            # Calcule le retard : 0 si capteur_fumee=True, sinon retard_sans_capteur (d tours)
            delai = 0 if G.nodes[v]["capteur_fumee"] else retard_sans_capteur

            # La détection officielle n'a lieu qu'une fois le délai écoulé
            if tour_actuel >= G.nodes[v]["tour_seuil_franchi"] + delai:
                if f_val >= theta_2:            # Si le seuil critique theta_2 est atteint
                    G.nodes[v]["statut"] = "bloqué"  # Zone bloquée (infranchissable)
                elif G.nodes[v]["type"] != "sortie":  # Sinon, passe en statut "enfumé"
                    G.nodes[v]["statut"] = "enfumé"

    # 3. Propagation de l'état aux arêtes incidentes pour la navigation (Section 3.4)
    for u, v in G.edges:                        # Parcourt toutes les arêtes du graphe
        statut_u = G.nodes[u]["statut"]         # Récupère le statut du nœud de départ
        statut_v = G.nodes[v]["statut"]         # Récupère le statut du nœud d'arrivée

        if statut_u == "bloqué" or statut_v == "bloqué":  # Si l'une des extrémités est bloquée
            G.edges[u, v]["statut"] = "bloqué"  # L'arête devient bloquée (retirée de Dijkstra)
        elif statut_u == "enfumé" or statut_v == "enfumé":  # Si l'une des extrémités est enfumée
            G.edges[u, v]["statut"] = "enfumé"  # L'arête devient enfumée (pénalisée dans Dijkstra)


if __name__ == "__main__":
    G = charger_graphe("zone_commerciale.json")  # Charge le graphe complet GSL + Passage du Havre
    foyers = declencher_incendie(G, ["PH_L0_MAG_FNAC"])  # Départ de feu à la FNAC (Niveau 0)

    print("Simulation couplée Incendie + Évacuation (Départ de feu : FNAC PH) :")
    for t in range(1, 16):                      # Simule 15 pas de temps
        pas_de_simulation_incendie(G, foyers, tour_actuel=t)  # Propage la fumée
        pas_de_simulation_flux(G, dt=1.0, mode="evacuation")  # Recalcule les chemins et évacue

        restants = sum(d["occupation"] for _, d in G.nodes(data=True))
        enfumes = sum(1 for _, d in G.nodes(data=True) if d["statut"] == "enfumé")
        bloques = sum(1 for _, d in G.nodes(data=True) if d["statut"] == "bloqué")
        print(f"t = {t:2d}s | Restants : {restants:3d} | Nœuds enfumés : {enfumes:2d} | Nœuds bloqués : {bloques:2d}")