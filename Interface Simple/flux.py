import random                      # Permet d'effectuer des choix aléatoires (ex: déplacer les clients au hasard)
import networkx as nx              # Bibliothèque de manipulation de graphes (utilisée ici pour Dijkstra)
from graph import charger_graphe   # Importe notre fonction qui lit le fichier JSON et construit le graphe


def couleur_occupation(occupation: int, capacite_max: int) -> str:
    """Retourne la couleur selon le taux d'occupation tau (Section 2.5)."""
    if capacite_max <= 0:          # Sécurité pour éviter une division par zéro si la capacité est nulle
        return "gray"              # Couleur neutre par défaut
    tau = occupation / capacite_max  # Calcule le taux d'occupation tau = o_v(t) / c_v (entre 0 et 1)
    if tau < 0.4:                  # Si le taux est inférieur à 40 %
        return "green"             # Fréquentation basse -> vert
    elif tau < 0.8:                # Si le taux est compris entre 40 % et 80 %
        return "orange"            # Fréquentation moyenne -> orange
    return "red"                   # Sinon (>= 80 %), fréquentation élevée -> rouge


def calculer_chemins_vers_sorties(G: nx.DiGraph, pmr_uniquement: bool = False) -> dict:
    """
    Calcule le prochain nœud vers la sortie accessible la plus proche (Dijkstra).
    Ignore les nœuds/arêtes bloqués et pénalise les zones enfumées.
    """
    G_nav = nx.DiGraph()           # Crée un graphe temporaire ne contenant que les passages praticables
    for n, attr in G.nodes(data=True):  # Parcourt tous les nœuds du graphe et leurs dictionnaires d'attributs
        if attr["statut"] != "bloqué":  # Vérifie que la salle ou le carrefour n'est pas bloqué par le feu
            G_nav.add_node(n, **attr)   # Ajoute ce nœud praticable au graphe de navigation

    for u, v, attr in G.edges(data=True):  # Parcourt toutes les arêtes (u -> v) du graphe
        # Vérifie que les deux extrémités existent dans G_nav et que le couloir n'est pas bloqué
        if u in G_nav and v in G_nav and attr["statut"] != "bloqué":
            # Si mode PMR activé, vérifie que l'arête est praticable en fauteuil (attr["pmr"] == True)
            if not pmr_uniquement or attr["pmr"]:
                # Calcule le coût de traversée : longueur normale, ou multipliée par 2.5 si enfumé
                poids = attr["longueur"] * (2.5 if attr["statut"] == "enfumé" else 1.0)
                G_nav.add_edge(u, v, weight=poids)  # Ajoute l'arc praticable avec son poids

    # Récupère la liste des identifiants de tous les nœuds de type "sortie" encore accessibles
    sorties = [n for n, attr in G_nav.nodes(data=True) if attr["type"] == "sortie"]
    prochain_saut = {}             # Dictionnaire qui associera chaque nœud au prochain nœud à rejoindre

    for noeud in G_nav.nodes:      # Pour chaque salle/carrefour accessible du bâtiment
        if noeud in sorties:       # Si on est déjà sur une sortie
            prochain_saut[noeud] = None  # Pas besoin de bouger, on est dehors
            continue               # Passe au nœud suivant

        meilleur_chemin = None     # Stockera la liste des nœuds du chemin optimal
        distance_min = float("inf")  # Initialise la distance minimale à l'infini

        for s in sorties:          # Teste toutes les sorties possibles pour trouver la plus proche
            try:                   # Bloc try au cas où aucune route ne mène à cette sortie précise
                # Calcule le coût total du plus court chemin (Dijkstra) entre 'noeud' et la sortie 's'
                dist = nx.shortest_path_length(G_nav, source=noeud, target=s, weight="weight")
                if dist < distance_min:  # Si cette sortie est plus proche que les précédentes testées
                    distance_min = dist  # Met à jour la distance record
                    # Enregistre la liste complète des étapes de ce meilleur chemin
                    meilleur_chemin = nx.shortest_path(G_nav, source=noeud, target=s, weight="weight")
            except nx.NetworkXNoPath:  # Si un incendie coupe tout accès vers cette sortie 's'
                continue           # Ignore cette sortie et teste la suivante

        # Si un chemin existe (au moins 2 nœuds : départ et étape suivante), on retient l'étape n°1
        prochain_saut[noeud] = meilleur_chemin[1] if (meilleur_chemin and len(meilleur_chemin) > 1) else None

    return prochain_saut           # Retourne la table d'orientation complète pour tout le bâtiment


def pas_de_simulation_flux(
    G: nx.DiGraph,
    dt: float = 1.0,
    mode: str = "normal",
    flux_entrant: int = 3,
    pmr_uniquement: bool = False
):
    """Exécute un pas de temps dt de déplacement des personnes (Section 2.5)."""
    for u, v in G.edges:           # Parcourt toutes les arêtes du graphe
        G.edges[u, v]["flux"] = 0  # Remet à zéro le compteur de flux instantané pour ce nouveau pas

    # Fige le nombre d'occupants au début du pas dt (pour éviter qu'une personne bouge 2 fois en 1 tour)
    occupations_actuelles = {n: G.nodes[n]["occupation"] for n in G.nodes}
    variations = {n: 0 for n in G.nodes}  # Stocke les entrées (+) et sorties (-) nettes de chaque nœud

    # 1. En mode normal, de nouveaux visiteurs entrent par les accès (sorties libres)
    if mode == "normal":
        # Liste toutes les entrées/sorties qui ne sont pas bloquées
        sorties = [n for n, d in G.nodes(data=True) if d["type"] == "sortie" and d["statut"] != "bloqué"]
        for s in sorties:          # Pour chaque porte d'entrée
            # Trouve les couloirs voisins non bloqués
            voisins = [v for v in G.successors(s) if G.nodes[v]["statut"] != "bloqué"]
            if voisins:            # S'il y a au moins un couloir accessible
                cible = random.choice(voisins)  # Choisit un couloir d'entrée au hasard
                cap_arete = int(G.edges[s, cible]["capacite_max"] * dt)  # Débit max de l'arête (c_e * dt)
                # Place restante dans le nœud cible en tenant compte des gens déjà en route
                place_dispo = G.nodes[cible]["capacite_max"] - (occupations_actuelles[cible] + variations[cible])
                # Le nombre réel d'entrants est limité par le flux, l'arête et la place disponible
                entrees = min(flux_entrant, cap_arete, max(0, place_dispo))
                variations[cible] += entrees       # Ajoute ces nouveaux visiteurs au nœud cible
                G.edges[s, cible]["flux"] += entrees  # Enregistre le trafic sur l'arête

    # 2. Déplacement des occupants présents
    # Si on évacue, on calcule les directions vers les sorties ; sinon dictionnaire vide
    prochains_sauts = calculer_chemins_vers_sorties(G, pmr_uniquement=pmr_uniquement) if mode == "evacuation" else {}

    # Liste tous les nœuds (hors sorties) contenant au moins 1 personne
    noeuds_actifs = [n for n, d in G.nodes(data=True) if d["type"] != "sortie" and occupations_actuelles[n] > 0]
    random.shuffle(noeuds_actifs)  # Mélange l'ordre de traitement pour ne pas toujours prioriser le même nœud

    for u in noeuds_actifs:        # Pour chaque salle/couloir occupé
        nb_personnes = occupations_actuelles[u]  # Nombre de personnes candidates au départ
        if mode == "evacuation":   # En cas d'évacuation :
            v = prochains_sauts.get(u)  # Récupère le prochain nœud vers la sortie la plus proche
            if v is None:          # Si aucun chemin vers une sortie n'existe (personnes piégées)
                continue           # Les personnes restent sur place
            cibles = [v]           # L'unique destination est le nœud recommandé par Dijkstra
        else:                      # En mode shopping normal :
            # Liste les voisins accessibles
            voisins_libres = [v for v in G.successors(u) if G.nodes[v]["statut"] != "bloqué"]
            if not voisins_libres: # Si toutes les issues autour sont bloquées
                continue           # Personne ne bouge
            cibles = [random.choice(voisins_libres)]  # Choisit une destination voisine au hasard
            nb_personnes = max(1, nb_personnes // 3)  # Seul 1/3 des occupants quitte la salle à ce tour

        for v in cibles:           # Pour la destination choisie v
            # Vérifie que l'arc (u, v) existe et n'est pas bloqué
            if not G.has_edge(u, v) or G.edges[u, v]["statut"] == "bloqué":
                continue

            cap_arete = int(G.edges[u, v]["capacite_max"] * dt)  # Débit maximal de l'arête sur dt
            # Capacité encore disponible sur cette arête (si d'autres flux l'ont déjà utilisée)
            flux_restant_arete = cap_arete - G.edges[u, v]["flux"]

            if G.nodes[v]["type"] == "sortie":  # Si la destination est une sortie vers l'extérieur
                # Tout le monde peut sortir dans la limite du débit de la porte
                deplacement = min(nb_personnes, flux_restant_arete)
                variations[u] -= deplacement    # Retire les personnes du nœud u (elles ont quitté le centre)
                G.edges[u, v]["flux"] += deplacement  # Met à jour le flux de l'arête
            else:                  # Si la destination est une salle ou un couloir interne
                # Calcule la place restante dans v : c_v - o_v(t)
                place_dispo = G.nodes[v]["capacite_max"] - (occupations_actuelles[v] + variations[v])
                # Respecte simultanément : nb de candidats, débit de l'arête et capacité du nœud cible
                deplacement = min(nb_personnes, flux_restant_arete, max(0, place_dispo))
                variations[u] -= deplacement    # Déduit les partants de u
                variations[v] += deplacement    # Ajoute les arrivants dans v
                G.edges[u, v]["flux"] += deplacement  # Met à jour le flux de l'arête

    # 3. Mise à jour effective et vérification de l'invariant 0 <= o_v <= c_v
    for n in G.nodes:              # Parcourt tous les nœuds pour appliquer le bilan des mouvements
        G.nodes[n]["occupation"] += variations[n]  # Applique la variation nette d'occupation
        # Vérifie que la contrainte mathématique du sujet (0 <= o_v <= c_v) n'est jamais violée
        assert 0 <= G.nodes[n]["occupation"] <= G.nodes[n]["capacite_max"], f"Dépassement sur {n}"


if __name__ == "__main__":         # Bloc exécuté uniquement si on lance directement ce fichier (python3 flux.py)
    G = charger_graphe("zone_commerciale.json")  # Charge le graphe fusionné GSL + Passage du Havre
    total_init = sum(d["occupation"] for _, d in G.nodes(data=True))  # Somme toutes les personnes présentes à t=0
    print(f"Occupants initiaux (GSL + PH) : {total_init} personnes")  # Affiche l'effectif initial

    for t in range(1, 11):         # Simule 10 secondes (pas de temps de 1 à 10)
        pas_de_simulation_flux(G, dt=1.0, mode="evacuation")  # Avance la simulation d'évacuation de 1s
        restants = sum(d["occupation"] for _, d in G.nodes(data=True))  # Recompte les personnes restantes
        print(f"t = {t:2d}s | Personnes restantes dans la zone : {restants}")  # Affiche la progression