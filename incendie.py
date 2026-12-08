# Importe os pour résoudre les chemins vers les fichiers de données et python_packages
import os
# Importe sys pour ajouter python_packages au PYTHONPATH si nécessaire
import sys

# Tente d'importer NetworkX depuis l'installation Python globale
try:
    # Charge NetworkX sous l'alias nx
    import networkx as nx
# En cas d'absence globale, bascule sur la bibliothèque embarquée dans python_packages
except ImportError:
    # Calcule le chemin vers le dossier python_packages voisin
    _pkg_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "python_packages")
    # Vérifie que ce dossier existe et ne figure pas déjà dans sys.path
    if os.path.isdir(_pkg_dir) and _pkg_dir not in sys.path:
        # Insère python_packages en tête des chemins de recherche
        sys.path.insert(0, _pkg_dir)
    # Importe NetworkX localement
    import networkx as nx

# Importe charger_graphe et pas_de_simulation_flux pour le scénario autonome en bas de fichier
from graph import charger_graphe
from flux import pas_de_simulation_flux


# Remet à zéro toutes les grandeurs liées à l'incendie sur un graphe déjà en mémoire
def reinitialiser_incendie(G: nx.DiGraph):
    """Remet à zéro l'état incendie de tout le graphe sans relire le JSON."""
    # Parcourt chaque nœud du graphe pour restaurer son état sain initial
    for _, attr in G.nodes(data=True):
        # Ramène le pourcentage de fumée à 0 %
        attr["niveau_fumee"] = 0.0
        # Restaure le statut "sortie" pour les sorties et "libre" pour les autres nœuds
        attr["statut"] = "sortie" if attr["type"] == "sortie" else "libre"
        # Efface l'éventuel horodatage de franchissement du seuil theta_1
        attr.pop("tour_seuil_franchi", None)
        # Efface l'éventuel horodatage de détection d'incendie
        attr.pop("tour_detection", None)

    # Parcourt toutes les arêtes pour lever les statuts "enfumé" ou "bloqué"
    for _, _, attr in G.edges(data=True):
        # Remet l'arête à l'état "libre"
        attr["statut"] = "libre"


# Déclenche un départ de feu initial à t = 0 sur la liste de nœuds fournie
def declencher_incendie(G: nx.DiGraph, noeuds_feu: list[str]) -> set[str]:
    """Enflamme un ou plusieurs nœuds sources à t = 0 (Section 3.1)."""
    # Ensemble des foyers actifs retourné par la fonction
    foyers = set()
    # Parcourt chaque identifiant de nœud à enflammer
    for nid in noeuds_feu:
        # Vérifie que ce nœud appartient bien au graphe
        if nid in G:
            # Porte immédiatement sa concentration de fumée à 100 %
            G.nodes[nid]["niveau_fumee"] = 100.0
            # Marque le foyer comme "enfumé" à t = 0 avant blocage complet au tour 1
            G.nodes[nid]["statut"] = "enfumé"
            # Enregistre le tour de détection immédiate (0)
            G.nodes[nid]["tour_detection"] = 0
            # Ajoute le nœud à l'ensemble des foyers actifs
            foyers.add(nid)
    # Retourne l'ensemble des foyers allumés
    return foyers


# Fait évoluer l'automate cellulaire de fumée d'un tour discret (Section 3.2 - 3.4)
def pas_de_simulation_incendie(
    G: nx.DiGraph,
    foyers: set[str],
    tour_actuel: int,
    alpha: float = 0.25,
    theta_1: float = 25.0,
    theta_2: float = 75.0,
    retard_sans_capteur: int = 2
):
    """Fait progresser la fumée d'un pas de temps et met à jour les statuts (Section 3.2 - 3.4)."""
    # Si aucun foyer n'est actif, aucune diffusion de fumée n'a lieu
    if not foyers:
        # Quitte la fonction sans modifier le graphe
        return

    # Capture un instantané des niveaux de fumée au tour t pour garantir une mise à jour synchrone
    fumees_t = {n: float(G.nodes[n]["niveau_fumee"]) for n in G.nodes}
    # Stocke les nouveaux taux de fumée calculés pour le tour t+1
    nouvelles_fumees = {}

    # 1. Calcule la diffusion de la fumée par automate cellulaire sur chaque sommet (Section 3.2)
    for v in G.nodes:
        # Rassemble tous les voisins entrants et sortants de v (la fumée diffuse dans les deux sens)
        voisins = set(G.predecessors(v)).union(set(G.successors(v)))
        # Additionne uniquement les gradients positifs provenant de voisins plus enfumés
        apport_voisins = sum(max(0.0, fumees_t[u] - fumees_t[v]) for u in voisins)
        # Ajoute une production continue de +20 % si le nœud est un foyer actif
        terme_source = 20.0 if v in foyers else 0.0
        # Calcule le nouveau niveau de fumée plafonné à 100 %
        f_suivant = min(100.0, fumees_t[v] + alpha * apport_voisins + terme_source)
        # Arrondit à deux décimales pour la stabilité numérique
        nouvelles_fumees[v] = round(f_suivant, 2)

    # 2. Met à jour les niveaux de fumée et les statuts en tenant compte des capteurs (Section 3.3)
    for v, f_val in nouvelles_fumees.items():
        # Applique la nouvelle valeur de fumée calculée sur le sommet v
        G.nodes[v]["niveau_fumee"] = f_val

        # Un foyer actif devient immédiatement bloqué dès le tour 1
        if v in foyers:
            # Bloque le nœud foyer à partir du premier tour d'évolution
            if tour_actuel >= 1:
                # Passe le statut du foyer à "bloqué"
                G.nodes[v]["statut"] = "bloqué"
            # Passe au sommet suivant
            continue

        # Vérifie si le seuil d'alerte fumée theta_1 est atteint ou dépassé
        if f_val >= theta_1:
            # Mémorise le tout premier tour où theta_1 a été franchi
            if "tour_seuil_franchi" not in G.nodes[v]:
                # Enregistre l'horodatage de franchissement du seuil
                G.nodes[v]["tour_seuil_franchi"] = tour_actuel

            # Applique un retard nul si un capteur est présent, sinon retard_sans_capteur tours
            delai = 0 if G.nodes[v]["capteur_fumee"] else retard_sans_capteur
            # Bascule le statut uniquement une fois le délai de détection écoulé
            if tour_actuel >= G.nodes[v]["tour_seuil_franchi"] + delai:
                # Si la fumée atteint le seuil critique theta_2, le nœud devient impraticable
                if f_val >= theta_2:
                    # Passe le nœud à l'état "bloqué"
                    G.nodes[v]["statut"] = "bloqué"
                # Sinon, tant qu'il ne s'agit pas d'une sortie, le nœud passe à l'état "enfumé"
                elif G.nodes[v]["type"] != "sortie":
                    # Passe le nœud à l'état "enfumé"
                    G.nodes[v]["statut"] = "enfumé"

    # 3. Propage la dégradation d'état des nœuds aux arêtes incidentes (Section 3.4)
    for u, v in G.edges:
        # Lit le statut actualisé du nœud source u
        statut_u = G.nodes[u]["statut"]
        # Lit le statut actualisé du nœud cible v
        statut_v = G.nodes[v]["statut"]

        # Une arête reliée à un nœud bloqué devient elle-même bloquée
        if statut_u == "bloqué" or statut_v == "bloqué":
            # Marque l'arc (u, v) comme "bloqué"
            G.edges[u, v]["statut"] = "bloqué"
        # Sinon, si l'une des extrémités est enfumée, l'arête devient enfumée
        elif statut_u == "enfumé" or statut_v == "enfumé":
            # Marque l'arc (u, v) comme "enfumé"
            G.edges[u, v]["statut"] = "enfumé"


# Scénario autonome exécuté si incendie.py est lancé directement en ligne de commande
if __name__ == "__main__":
    # Détermine le dossier du script courant
    base_dir = os.path.dirname(os.path.abspath(__file__))
    # Charge le graphe commercial
    G = charger_graphe(os.path.join(base_dir, "zone_commerciale.json"))
    # Déclenche un incendie initial dans le magasin FNAC du Passage du Havre
    foyers = declencher_incendie(G, ["PH_L0_MAG_FNAC"])

    # Affiche l'en-tête du suivi pas à pas
    print("Simulation couplée Incendie + Évacuation (Départ de feu : FNAC PH) :")
    # Exécute 15 tours couplant propagation de fumée et évacuation
    for t in range(1, 16):
        # Fait progresser l'incendie et la fumée d'un tour
        pas_de_simulation_incendie(G, foyers, tour_actuel=t)
        # Fait évacuer les occupants selon les chemins encore praticables
        pas_de_simulation_flux(G, dt=1.0, mode="evacuation")

        # Compte les occupants encore à l'intérieur
        restants = sum(d["occupation"] for _, d in G.nodes(data=True))
        # Compte le nombre de nœuds enfumés
        enfumes = sum(1 for _, d in G.nodes(data=True) if d["statut"] == "enfumé")
        # Compte le nombre de nœuds bloqués
        bloques = sum(1 for _, d in G.nodes(data=True) if d["statut"] == "bloqué")
        # Affiche le résumé de la seconde t
        print(f"t = {t:2d}s | Restants : {restants:3d} | Nœuds enfumés : {enfumes:2d} | Nœuds bloqués : {bloques:2d}")
