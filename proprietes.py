# Importe json pour charger les participations financières depuis proprietaire.json
import json
# Importe os pour manipuler les chemins de fichiers
import os
# Importe sys pour charger python_packages si NetworkX n'est pas installé globalement
import sys

# Tente d'importer NetworkX depuis l'environnement Python du système
try:
    # Importe NetworkX sous l'alias nx
    import networkx as nx
# En cas d'absence, charge la copie locale située dans python_packages
except ImportError:
    # Construit le chemin vers python_packages à côté de ce fichier
    _pkg_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "python_packages")
    # Vérifie l'existence du dossier avant de modifier sys.path
    if os.path.isdir(_pkg_dir) and _pkg_dir not in sys.path:
        # Ajoute python_packages en première position dans sys.path
        sys.path.insert(0, _pkg_dir)
    # Importe NetworkX depuis la copie locale
    import networkx as nx


# Analyse complète des graphes de propriétés G_P, G_P orienté et graphe réduit pour l'interface
def analyser_proprietes_dict(chemin_json: str = "proprietaire.json") -> dict:
    """Calcule via NetworkX l'analyse complète de G_P, G_P_vec et du graphe réduit pour l'UI."""
    # Ouvre le fichier JSON des propriétaires et centres en UTF-8
    with open(chemin_json, "r", encoding="utf-8") as f:
        # Parse le contenu JSON en dictionnaire Python
        data = json.load(f)

    # Extrait la liste officielle des centres commerciaux (sommets du graphe G_P)
    centres = data["centres"]
    # Extrait la liste des participations {proprietaire, centre, part}
    proprietes = data["proprietes"]

    # Regroupe les centres et parts détenus par chaque propriétaire foncier
    portefeuilles = {}
    # Parcourt chaque ligne de participation
    for item in proprietes:
        # Récupère le nom du propriétaire
        p = item["proprietaire"]
        # Récupère le nom du centre commercial
        c = item["centre"]
        # Ajoute cette participation au portefeuille du propriétaire p
        portefeuilles.setdefault(p, []).append({"centre": c, "part": item["part"]})

    # Crée le graphe non orienté G_P = (C, E_P) représentant les co-propriétés entre centres
    G_P = nx.Graph()
    # Ajoute tous les centres commerciaux comme sommets de G_P
    G_P.add_nodes_from(centres)

    # Calcule la borne supérieure théorique du nombre d'arêtes issue des cliques de chaque propriétaire
    clique_edge_bound = 0
    # Parcourt chaque propriétaire et la liste de ses centres
    for p, liste_centres in portefeuilles.items():
        # Nombre k de centres détenus par le propriétaire p
        k = len(liste_centres)
        # Ajoute C(k, 2) = k*(k-1)//2 à la borne théorique des arêtes
        clique_edge_bound += (k * (k - 1)) // 2
        # Extrait la liste des noms de centres de ce portefeuille
        noms = [item["centre"] for item in liste_centres]
        # Relie chaque paire distincte de centres détenus par p
        for i in range(len(noms)):
            # Boucle sur les indices j > i pour éviter les doublons dans le même portefeuille
            for j in range(i + 1, len(noms)):
                # Ajoute l'arête si elle n'a pas encore été créée par un autre co-propriétaire
                if not G_P.has_edge(noms[i], noms[j]):
                    # Crée l'arête non orientée avec le nom du propriétaire en attribut
                    G_P.add_edge(noms[i], noms[j], proprietaire=p)

    # Teste si le graphe non orienté G_P est d'un seul tenant (connexe)
    connexe = nx.is_connected(G_P)
    # Liste les composantes connexes triées alphabétiquement
    composantes = [sorted(list(comp)) for comp in nx.connected_components(G_P)]
    # Identifie les points d'articulation dont le retrait déconnecterait G_P
    articulations = sorted(list(nx.articulation_points(G_P)))

    # Sérialise les arêtes non orientées pour le rendu SVG de l'onglet Propriétés
    undirected_edges = [
        {"u": u, "v": v, "proprietaire": attr.get("proprietaire", "")}
        for u, v, attr in G_P.edges(data=True)
    ]

    # Construit le graphe orienté G_P_vec où un actionnaire majoritaire (> 50 %) pointe vers ses autres actifs
    G_vec = nx.DiGraph()
    # Ajoute tous les centres comme sommets du graphe orienté
    G_vec.add_nodes_from(centres)

    # Liste des arcs orientés sérialisés pour l'interface
    directed_edges = []
    # Parcourt chaque portefeuille pour établir les relations d'influence majoritaire
    for p, liste_centres in portefeuilles.items():
        # Sélectionne les centres où le propriétaire p détient strictement plus de 50 %
        majoritaires = [item["centre"] for item in liste_centres if item["part"] > 0.5]
        # Liste tous les centres où p possède une participation
        tous_detenus = [item["centre"] for item in liste_centres]
        # Crée un arc c1 -> c2 pour chaque centre majoritaire c1 vers chaque autre centre c2 détenu
        for c1 in majoritaires:
            # Parcourt les centres cibles c2
            for c2 in tous_detenus:
                # Exclut les boucles sur un même centre
                if c1 != c2:
                    # Ajoute l'arc orienté dans NetworkX
                    G_vec.add_edge(c1, c2, proprietaire=p)
                    # Mémorise l'arc pour la sérialisation JSON
                    directed_edges.append({"source": c1, "target": c2, "proprietaire": p})

    # Calcule le graphe réduit (condensation des composantes fortement connexes en DAG)
    G_reduit = nx.condensation(G_vec)
    # Formate chaque composante fortement connexe (CFC) avec son identifiant entier et ses membres
    sccs = [
        {"id": int(n), "members": sorted(list(attr["members"]))}
        for n, attr in G_reduit.nodes(data=True)
    ]
    # Sérialise les arcs entre CFC du graphe réduit
    condensed_edges = [{"from": int(u), "to": int(v)} for u, v in G_reduit.edges()]
    # Identifie les CFC sources (degré entrant nul dans le graphe réduit)
    sources = [int(n) for n, d in G_reduit.in_degree() if d == 0]
    # Identifie les CFC puits (degré sortant nul dans le graphe réduit)
    puits = [int(n) for n, d in G_reduit.out_degree() if d == 0]

    # Retourne l'ensemble structuré des résultats pour l'API et le mode console
    return {
        "centres": centres,
        "proprietes": proprietes,
        "portefeuilles": portefeuilles,
        "undirectedEdges": undirected_edges,
        "isConnected": connexe,
        "connectedComponents": composantes,
        "articulationPoints": articulations,
        "directedEdges": directed_edges,
        "sccs": sccs,
        "condensedEdges": condensed_edges,
        "isCondensedDag": nx.is_directed_acyclic_graph(G_reduit),
        "sources": sources,
        "sinks": puits,
        "cliqueEdgeBound": clique_edge_bound,
    }


# Fonction d'affichage console conservée pour l'exécution directe du script
def analyser_proprietes(chemin_json: str = "proprietaire.json"):
    """Affiche en console les résultats de l'analyse NetworkX (usage CLI d'origine)."""
    # Récupère le dictionnaire complet d'analyse NetworkX
    res = analyser_proprietes_dict(chemin_json)
    # Affiche le titre de la section connexité
    print("CONNEXITÉ DE G_P")
    # Indique si le graphe des propriétés est connexe
    print(f"G_P est-il connexe ? {res['isConnected']}")
    # Affiche chaque composante connexe numérotée
    for idx, comp in enumerate(res["connectedComponents"], 1):
        # Affiche l'indice et les centres membres de la composante
        print(f"  Composante {idx} : {comp}")

    # Affiche le titre des points d'articulation
    print("\nPOINTS D'ARTICULATION DE G_P")
    # Récupère la liste des points d'articulation détectés
    arts = res["articulationPoints"]
    # Affiche ces sommets critiques ou 'Aucun'
    print(f"Points d'articulation : {arts if arts else 'Aucun'}")

    # Affiche le titre du graphe orienté et du graphe réduit
    print("\nGRAPHE ORIENTÉ ET GRAPHE RÉDUIT")
    # Extrait les paires (source, cible) pour affichage concis
    arcs = [(e["source"], e["target"]) for e in res["directedEdges"]]
    # Affiche la liste des arcs orientés
    print(f"Arcs de G_P orienté : {arcs}")
    # Confirme l'acyclicité du graphe réduit
    print(f"Graphe réduit acyclique (DAG) ? {res['isCondensedDag']}")
    # Affiche le décompte des CFC, sources et puits
    print(
        f"Nombre de sommets réduits (CFC) : {len(res['sccs'])} "
        f"| Sources : {len(res['sources'])} | Puits : {len(res['sinks'])}"
    )


# Point d'entrée si proprietes.py est exécuté directement
if __name__ == "__main__":
    # Résout le dossier contenant ce script
    base_dir = os.path.dirname(os.path.abspath(__file__))
    # Lance l'analyse sur proprietaire.json situé dans le même répertoire
    analyser_proprietes(os.path.join(base_dir, "proprietaire.json"))
