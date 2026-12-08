import json
import networkx as nx

TYPES_VALIDES = {"magasin", "sanitaire", "carrefour", "sortie"}
STATUTS_NOEUDS_VALIDES = {"libre", "enfumé", "bloqué", "sortie"}
STATUTS_ARETES_VALIDES = {"libre", "enfumé", "bloqué"}


def charger_graphe(chemin_json: str) -> nx.DiGraph:
    """Charge le JSON unifié dans un DiGraph NetworkX et vérifie les contraintes du sujet."""
    with open(chemin_json, "r", encoding="utf-8") as f:
        data = json.load(f)

    G = nx.DiGraph()

    # 1. Ajout et validation des nœuds (Section 2.1)
    for n in data["noeuds"]:
        nid = n["id"]
        assert nid not in G, f"Doublon d'identifiant détecté : {nid}"
        assert n["type"] in TYPES_VALIDES, f"Type invalide sur {nid} : {n['type']}"
        assert n["statut"] in STATUTS_NOEUDS_VALIDES, f"Statut invalide sur {nid} : {n['statut']}"
        assert 0 <= n["occupation"] <= n["capacite_max"], f"Occupation > capacité sur {nid}"
        assert 0 <= n["niveau_fumee"] <= 100, f"Niveau fumée hors [0,100] sur {nid}"

        G.add_node(nid, **n)

    # 2. Ajout et validation des arêtes (Section 2.1)
    for a in data["aretes"]:
        u, v = a["source"], a["cible"]
        assert u in G and v in G, f"Arête reliée à un nœud inexistant : {u} -> {v}"
        assert a["statut"] in STATUTS_ARETES_VALIDES, f"Statut arête invalide : {a['statut']}"

        attrs = {k: val for k, val in a.items() if k not in ("source", "cible")}
        attrs["flux"] = 0  # Flux instantané initialisé à 0 (Section 2.2)

        G.add_edge(u, v, **attrs)
        if a["sens"] == "bidirectionnel":
            G.add_edge(v, u, **attrs.copy())

    return G


if __name__ == "__main__":
    G = charger_graphe("zone_commerciale.json")

    print(f"Graphe chargé avec succès : {G.number_of_nodes()} nœuds et {G.number_of_edges()} arcs orientés.")
    print(f"Graphe fortement connexe (tout point accessible depuis tout autre) : {nx.is_strongly_connected(G)}")

    # Vérification rapide d'un itinéraire inter-centres (GSL Étage 1 -> PH Niveau -1)
    chemin_test = nx.shortest_path(G, source="GSL_L1_MAG_MONOPRIX", target="PH_Lm1_MAG_STARBUCKS", weight="longueur")
    print(f"\nExemple de trajet inter-centres ({len(chemin_test)-1} étapes) :")
    print(" -> ".join(chemin_test))