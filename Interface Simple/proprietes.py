import json
import networkx as nx


def analyser_proprietes(chemin_json: str = "proprietaire.json"):
    with open(chemin_json, "r", encoding="utf-8") as f:
        data = json.load(f)

    centres = data["centres"]
    proprietes = data["proprietes"]

    # Regroupe les centres détenus par chaque propriétaire
    portefeuilles = {}
    for item in proprietes:
        p = item["proprietaire"]
        c = item["centre"]
        portefeuilles.setdefault(p, []).append((c, item["part"]))

    # Construction du graphe non orienté G_P = (C, E_P)
    G_P = nx.Graph()
    G_P.add_nodes_from(centres)

    for p, liste_centres in portefeuilles.items():
        noms = [c for c, _ in liste_centres]
        # Ajoute une arête entre chaque paire de centres d'un même propriétaire (clique)
        for i in range(len(noms)):
            for j in range(i + 1, len(noms)):
                G_P.add_edge(noms[i], noms[j], proprietaire=p)

    print("CONNEXITÉ DE G_P")
    connexe = nx.is_connected(G_P)
    print(f"G_P est-il connexe ? {connexe}")
    composantes = list(nx.connected_components(G_P))
    for idx, comp in enumerate(composantes, 1):
        print(f"  Composante {idx} : {sorted(comp)}")

    print("\nPOINTS D'ARTICULATION DE G_P")
    articulations = list(nx.articulation_points(G_P))
    print(f"Points d'articulation : {articulations if articulations else 'Aucun'}")

    # Construction du graphe orienté G_P_vec et de son graphe réduit
    # Arc c1 -> c2 s'il existe p détenant la majorité de c1 (> 0.5) et une part de c2
    G_vec = nx.DiGraph()
    G_vec.add_nodes_from(centres)

    for p, liste_centres in portefeuilles.items():
        majoritaires = [c for c, part in liste_centres if part > 0.5]
        tous_detenus = [c for c, _ in liste_centres]
        for c1 in majoritaires:
            for c2 in tous_detenus:
                if c1 != c2:
                    G_vec.add_edge(c1, c2, proprietaire=p)

    # Graphe réduit (quotient par les composantes fortement connexes)
    G_reduit = nx.condensation(G_vec)

    print("\nGRAPHE ORIENTÉ ET GRAPHE RÉDUIT")
    print(f"Arcs de G_P orienté : {list(G_vec.edges())}")
    print(f"Graphe réduit acyclique (DAG) ? {nx.is_directed_acyclic_graph(G_reduit)}")
    sources = [n for n, d in G_reduit.in_degree() if d == 0]
    puits = [n for n, d in G_reduit.out_degree() if d == 0]
    print(f"Nombre de sommets réduits (CFC) : {G_reduit.number_of_nodes()} | Sources : {len(sources)} | Puits : {len(puits)}")


if __name__ == "__main__":
    analyser_proprietes("proprietaire.json")