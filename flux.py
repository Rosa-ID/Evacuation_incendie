# Importe random pour le choix aléatoire de direction en régime normal et le mélange des nœuds
import random
# Importe os pour la gestion des chemins de fichiers
import os
# Importe sys pour charger python_packages si NetworkX n'est pas installé globalement
import sys

# Tente d'importer NetworkX depuis l'environnement Python du système
try:
    # Importe NetworkX sous l'alias nx
    import networkx as nx
# En cas d'absence, ajoute le dossier embarqué python_packages au PYTHONPATH
except ImportError:
    # Construit le chemin vers python_packages à côté de ce script
    _pkg_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "python_packages")
    # Vérifie son existence avant insertion dans sys.path
    if os.path.isdir(_pkg_dir) and _pkg_dir not in sys.path:
        # Place python_packages en priorité dans sys.path
        sys.path.insert(0, _pkg_dir)
    # Importe NetworkX depuis le dossier local
    import networkx as nx

# Importe la fonction charger_graphe pour le test autonome en bas de fichier
from graph import charger_graphe


# Calcule la couleur réglementaire d'un nœud selon son taux d'occupation (Section 2.5)
def couleur_occupation(occupation: int, capacite_max: int) -> str:
    """Retourne la couleur selon le taux d'occupation tau (Section 2.5)."""
    # Évite une division par zéro et retourne gris si la capacité est nulle
    if capacite_max <= 0:
        # Couleur neutre pour capacité nulle ou invalide
        return "gray"
    # Calcule le ratio d'occupation tau = o_v / c_v
    tau = occupation / capacite_max
    # Si moins de 40 % de la capacité est utilisée, le nœud est vert (fluide)
    if tau < 0.4:
        # Retourne vert
        return "green"
    # Entre 40 % inclus et 80 % exclu, le nœud est orange (chargé)
    elif tau < 0.8:
        # Retourne orange
        return "orange"
    # À partir de 80 %, le nœud est rouge (saturé)
    return "red"


# Construit le sous-graphe praticable utilisé pour le calcul des plus courts chemins Dijkstra
def _construire_graphe_navigation(G: nx.DiGraph, pmr_uniquement: bool = False) -> nx.DiGraph:
    """Construit le sous-graphe des nœuds et arcs praticables pour le calcul Dijkstra."""
    # Crée un nouveau graphe orienté contenant uniquement les nœuds et arcs accessibles
    G_nav = nx.DiGraph()
    # Parcourt tous les sommets et leurs attributs dans le graphe principal
    for n, attr in G.nodes(data=True):
        # Exclut les nœuds dont le statut est bloqué par la fumée ou le feu
        if attr["statut"] != "bloqué":
            # Copie le nœud praticable dans G_nav
            G_nav.add_node(n, **attr)

    # Parcourt tous les arcs orientés et leurs attributs
    for u, v, attr in G.edges(data=True):
        # Vérifie que les deux extrémités et l'arc lui-même ne sont pas bloqués
        if u in G_nav and v in G_nav and attr["statut"] != "bloqué":
            # Filtre selon la contrainte PMR si l'option pmr_uniquement est active
            if not pmr_uniquement or attr["pmr"]:
                # Applique un facteur de pénalité x2.5 sur les couloirs enfumés pour les contourner si possible
                poids = attr["longueur"] * (2.5 if attr["statut"] == "enfumé" else 1.0)
                # Ajoute l'arc pondéré au graphe de navigation
                G_nav.add_edge(u, v, weight=poids)
    # Retourne le sous-graphe prêt pour Dijkstra
    return G_nav


# Calcule les itinéraires complets vers la sortie la plus proche depuis chaque nœud praticable
def calculer_chemins_complets_vers_sorties(G: nx.DiGraph, pmr_uniquement: bool = False) -> dict:
    """
    Calcule le plus court chemin (Dijkstra multi-sources NetworkX) depuis chaque nœud
    praticable vers la sortie accessible la plus proche, avec distance et chemin complet.
    """
    # Construit d'abord le sous-graphe filtré (non bloqué, et PMR si demandé)
    G_nav = _construire_graphe_navigation(G, pmr_uniquement=pmr_uniquement)
    # Liste tous les identifiants de nœuds de type sortie encore accessibles
    sorties = [n for n, attr in G_nav.nodes(data=True) if attr["type"] == "sortie"]

    # Prépare le dictionnaire résultat indexé par identifiant de nœud
    result = {}
    # Si aucune sortie n'est accessible, marque tous les nœuds comme sans issue
    if not sorties:
        # Parcourt chaque nœud de G_nav
        for n in G_nav.nodes:
            # Associe une entrée sans prochain saut ni chemin
            result[n] = {"nextHop": None, "targetExit": None, "distance": float("inf"), "path": []}
        # Retourne immédiatement ce résultat vide
        return result

    # Inverse le sens des arcs de G_nav pour lancer un seul Dijkstra depuis toutes les sorties
    G_rev = G_nav.reverse(copy=False)
    # Exécute multi_source_dijkstra pour obtenir distances minimales et chemins depuis les sorties
    distances, paths_from_exit = nx.multi_source_dijkstra(G_rev, sources=sorties, weight="weight")

    # Reconstruit l'itinéraire orienté nœud -> sortie pour chaque sommet praticable
    for n in G_nav.nodes:
        # Vérifie si le sommet n peut effectivement atteindre au moins une sortie
        if n in distances:
            # Récupère le chemin inversé allant de la sortie vers n
            rev_path = paths_from_exit[n]
            # Retourne la liste afin d'obtenir l'ordre n -> ... -> sortie
            path = list(reversed(rev_path))
            # Enregistre le prochain saut, la sortie visée, le coût total et le chemin complet
            result[n] = {
                "nextHop": path[1] if len(path) > 1 else None,
                "targetExit": path[-1] if path else None,
                "distance": round(float(distances[n]), 4),
                "path": path,
            }
        # Si le nœud est isolé (aucun chemin valide vers une sortie)
        else:
            # Renseigne une distance nulle et aucun saut disponible
            result[n] = {
                "nextHop": None,
                "targetExit": None,
                "distance": None,
                "path": [],
            }
    # Retourne l'ensemble des itinéraires calculés pour l'interface et la simulation
    return result


# Version simplifiée retournant uniquement le prochain nœud vers la sortie pour chaque sommet
def calculer_chemins_vers_sorties(G: nx.DiGraph, pmr_uniquement: bool = False) -> dict:
    """
    Calcule le prochain nœud vers la sortie accessible la plus proche (Dijkstra).
    Ignore les nœuds/arêtes bloqués et pénalise les zones enfumées.
    """
    # Appelle le calcul complet puis ne conserve que le champ nextHop
    complets = calculer_chemins_complets_vers_sorties(G, pmr_uniquement=pmr_uniquement)
    # Construit et retourne le dictionnaire {noeud: prochain_saut}
    return {n: info["nextHop"] for n, info in complets.items()}


# Fait avancer le déplacement des personnes d'un pas de temps discret dt
def pas_de_simulation_flux(
    G: nx.DiGraph,
    dt: float = 1.0,
    mode: str = "normal",
    flux_entrant: int = 3,
    pmr_uniquement: bool = False
) -> dict:
    """Exécute un pas de temps dt de déplacement des personnes (Section 2.5) et retourne les transferts."""
    # Réinitialise le flux instantané à 0 sur toutes les arêtes au début du pas
    for u, v in G.edges:
        # Remet l'attribut flux de l'arc (u, v) à zéro
        G.edges[u, v]["flux"] = 0

    # Fige les occupations actuelles o_v(t) afin d'empêcher qu'une même personne bouge deux fois
    occupations_actuelles = {n: G.nodes[n]["occupation"] for n in G.nodes}
    # Accumule les variations nettes d'occupation par nœud pendant ce tour
    variations = {n: 0 for n in G.nodes}
    # Compte le nombre exact de personnes sortant de chaque nœud pour l'animation synchronisée
    outgoing_by_node = {n: 0 for n in G.nodes}
    # Regroupe les transferts nets par paire (u, v) pour animer les points le long des bonnes arêtes
    transfer_map = {}

    # Helper interne pour cumuler un transfert de count personnes de u vers v
    def record_transfer(u: str, v: str, count: int) -> None:
        # Ignore tout transfert nul ou négatif
        if count <= 0:
            # Sortie anticipée si personne ne se déplace
            return
        # Clé d'arc orienté (source, cible)
        key = (u, v)
        # Ajoute count au total déjà enregistré sur cet arc
        transfer_map[key] = transfer_map.get(key, 0) + count

    # Compteurs statistiques du pas courant
    entrees_totales = 0
    sorties_evacuees = 0
    deplacements_internes = 0

    # 1. En régime normal, fait entrer de nouveaux visiteurs par les sorties ouvertes
    if mode == "normal" and flux_entrant > 0:
        # Sélectionne toutes les sorties qui ne sont pas bloquées
        sorties = [n for n, d in G.nodes(data=True) if d["type"] == "sortie" and d["statut"] != "bloqué"]
        # Pour chaque sortie ouverte
        for s in sorties:
            # Recherche les successeurs directs praticables (et compatibles PMR si actif)
            voisins = [
                v for v in G.successors(s)
                if G.nodes[v]["statut"] != "bloqué"
                and G.edges[s, v]["statut"] != "bloqué"
                and (not pmr_uniquement or G.edges[s, v]["pmr"])
            ]
            # Si au moins un voisin est accessible depuis cette sortie
            if voisins:
                # Choisit aléatoirement un couloir d'entrée disponible
                cible = random.choice(voisins)
                # Calcule la capacité de passage de l'arête sur la durée dt
                cap_arete = int(G.edges[s, cible]["capacite_max"] * dt)
                # Calcule la place encore libre dans le nœud cible
                place_dispo = G.nodes[cible]["capacite_max"] - (occupations_actuelles[cible] + variations[cible])
                # Détermine le nombre de nouveaux arrivants limité par flux_entrant, arête et nœud
                entrees = min(flux_entrant, cap_arete, max(0, place_dispo))
                # Enregistre l'ajout de personnes sur le nœud cible
                variations[cible] += entrees
                # Met à jour le flux instantané porté par l'arc (s, cible)
                G.edges[s, cible]["flux"] += entrees
                # Cumule dans le total des entrées du pas
                entrees_totales += entrees
                # Enregistre ce transfert pour faire apparaître les points mobiles côté interface
                record_transfer(s, cible, entrees)

    # 2. En régime d'évacuation, pré-calcule le prochain saut optimal pour chaque nœud
    prochains_sauts = calculer_chemins_vers_sorties(G, pmr_uniquement=pmr_uniquement) if mode == "evacuation" else {}

    # Liste tous les nœuds intérieurs contenant au moins une personne au début du tour
    noeuds_actifs = [n for n, d in G.nodes(data=True) if d["type"] != "sortie" and occupations_actuelles[n] > 0]
    # Mélange l'ordre de traitement afin d'éviter qu'un nœud capte toujours la capacité avant les autres
    random.shuffle(noeuds_actifs)

    # Traite le déplacement sortant pour chacun des nœuds occupés
    for u in noeuds_actifs:
        # Récupère le nombre d'occupants présents en u au début du pas
        nb_personnes = occupations_actuelles[u]
        # En mode évacuation, suit le prochain saut Dijkstra vers la sortie
        if mode == "evacuation":
            # Consulte le prochain nœud recommandé depuis u
            v = prochains_sauts.get(u)
            # Si aucune sortie n'est joignable, les occupants restent bloqués sur place
            if v is None:
                # Passe au nœud actif suivant
                continue
            # Définit l'unique cible recommandée
            cibles = [v]
        # En mode normal, déplace une fraction des personnes aléatoirement vers un voisin libre
        else:
            # Filtre les successeurs non bloqués et conformes au mode PMR
            voisins_libres = [
                v for v in G.successors(u)
                if G.nodes[v]["statut"] != "bloqué"
                and G.edges[u, v]["statut"] != "bloqué"
                and (not pmr_uniquement or G.edges[u, v]["pmr"])
            ]
            # Si aucun voisin n'est praticable, personne ne bouge depuis u
            if not voisins_libres:
                # Passe au nœud actif suivant
                continue
            # Tire au hasard un nœud voisin accessible
            cibles = [random.choice(voisins_libres)]
            # En régime normal, environ un tiers des occupants quitte la pièce à chaque pas
            nb_personnes = max(1, nb_personnes // 3)

        # Tente le transfert vers la ou les cibles choisies
        for v in cibles:
            # Double vérification de l'existence et de l'état non bloqué de l'arête
            if not G.has_edge(u, v) or G.edges[u, v]["statut"] == "bloqué":
                # Ignore cet arc s'il est devenu bloqué
                continue

            # Calcule la capacité de débit restante sur l'arête (u, v) pour ce pas dt
            cap_arete = int(G.edges[u, v]["capacite_max"] * dt)
            # Déduit le flux déjà engagé sur cet arc pendant ce même tour
            flux_restant_arete = cap_arete - G.edges[u, v]["flux"]
            # Si l'arc est saturé, aucun mouvement supplémentaire n'est possible dessus
            if flux_restant_arete <= 0:
                # Passe à la cible suivante
                continue

            # Si le nœud cible v est une sortie extérieure, les personnes quittent définitivement le graphe
            if G.nodes[v]["type"] == "sortie":
                # Volume évacué borné uniquement par la capacité restante de l'arête
                deplacement = min(nb_personnes, flux_restant_arete)
                # Retire ces personnes du nœud source u
                variations[u] -= deplacement
                # Incrémente le compteur de départs de u
                outgoing_by_node[u] += deplacement
                # Ajoute au flux de l'arête (u, v)
                G.edges[u, v]["flux"] += deplacement
                # Cumule le nombre total de personnes évacuées
                sorties_evacuees += deplacement
                # Enregistre le transfert vers la sortie pour l'animation des points
                record_transfer(u, v, deplacement)
            # Sinon v est un nœud intérieur ayant sa propre capacité maximale c_v
            else:
                # Calcule le nombre de places encore disponibles en v
                place_dispo = G.nodes[v]["capacite_max"] - (occupations_actuelles[v] + variations[v])
                # Borne le transfert par la demande, le débit d'arête et la capacité restante de v
                deplacement = min(nb_personnes, flux_restant_arete, max(0, place_dispo))
                # Retire ces personnes de u
                variations[u] -= deplacement
                # Ajoute ces personnes en v
                variations[v] += deplacement
                # Enregistre le volume sortant de u
                outgoing_by_node[u] += deplacement
                # Met à jour le flux sur l'arc (u, v)
                G.edges[u, v]["flux"] += deplacement
                # Cumule dans les déplacements internes du pas
                deplacements_internes += deplacement
                # Enregistre le transfert pour l'animation synchronisée 1:1
                record_transfer(u, v, deplacement)

    # 3. Applique les variations nettes sur tous les nœuds et vérifie l'invariant de capacité
    for n in G.nodes:
        # Met à jour l'occupation du nœud n
        G.nodes[n]["occupation"] += variations[n]
        # Vérifie qu'aucun nœud ne devient négatif ou en sur-capacité
        assert 0 <= G.nodes[n]["occupation"] <= G.nodes[n]["capacite_max"], f"Dépassement sur {n}"

    # Retourne le bilan du pas et les détails nécessaires à l'animation exacte des points
    return {
        "entreesTotales": entrees_totales,
        "sortiesEvacuees": sorties_evacuees,
        "deplacementsInternes": deplacements_internes,
        "prevOccupations": occupations_actuelles,
        "outgoingByNode": outgoing_by_node,
        "transfers": [
            {"from": u, "to": v, "count": c}
            for (u, v), c in transfer_map.items()
        ],
    }


# Bloc de test autonome exécuté si flux.py est lancé directement en terminal
if __name__ == "__main__":
    # Localise le dossier contenant ce script
    base_dir = os.path.dirname(os.path.abspath(__file__))
    # Charge le graphe commercial initial
    G = charger_graphe(os.path.join(base_dir, "zone_commerciale.json"))
    # Calcule le nombre total de personnes au départ
    total_init = sum(d["occupation"] for _, d in G.nodes(data=True))
    # Affiche la population initiale
    print(f"Occupants initiaux (GSL + PH) : {total_init} personnes")

    # Simule 10 secondes d'évacuation continue
    for t in range(1, 11):
        # Exécute un pas d'évacuation
        pas_de_simulation_flux(G, dt=1.0, mode="evacuation")
        # Compte les personnes encore présentes à l'intérieur
        restants = sum(d["occupation"] for _, d in G.nodes(data=True))
        # Affiche l'avancement seconde par seconde
        print(f"t = {t:2d}s | Personnes restantes dans la zone : {restants}")
