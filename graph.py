# Importe le module standard json pour lire le fichier de description du réseau commercial
import json
# Importe os pour manipuler les chemins de fichiers de façon multiplateforme
import os
# Importe sys pour ajuster sys.path si la bibliothèque NetworkX locale doit être chargée
import sys

# Tente d'importer NetworkX depuis l'environnement Python du système
try:
    # Charge le module NetworkX sous l'alias standard nx
    import networkx as nx
# En cas d'absence de NetworkX globalement, bascule sur la copie embarquée dans python_packages
except ImportError:
    # Construit le chemin absolu vers le sous-dossier local python_packages
    _pkg_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "python_packages")
    # Vérifie que ce dossier existe et n'est pas déjà présent dans sys.path
    if os.path.isdir(_pkg_dir) and _pkg_dir not in sys.path:
        # Insère python_packages en tête de sys.path pour permettre l'import
        sys.path.insert(0, _pkg_dir)
    # Importe NetworkX depuis python_packages
    import networkx as nx

# Ensemble des types de nœuds autorisés par le cahier des charges (Section 2.1)
TYPES_VALIDES = {"magasin", "sanitaire", "carrefour", "sortie"}
# Ensemble des statuts possibles pour un nœud du centre commercial
STATUTS_NOEUDS_VALIDES = {"libre", "enfumé", "bloqué", "sortie"}
# Ensemble des statuts possibles pour un arc orienté (couloir/passage)
STATUTS_ARETES_VALIDES = {"libre", "enfumé", "bloqué"}


# Définit la fonction principale de chargement et de validation du graphe depuis le JSON
def charger_graphe(chemin_json: str = "zone_commerciale.json") -> nx.DiGraph:
    """Charge le JSON unifié dans un DiGraph NetworkX et vérifie les contraintes du sujet."""
    # Ouvre le fichier JSON en encodage UTF-8 pour préserver les accents
    with open(chemin_json, "r", encoding="utf-8") as f:
        # Désérialise tout le contenu JSON en dictionnaire Python
        data = json.load(f)

    # Instancie un graphe orienté vide NetworkX
    G = nx.DiGraph()
    # Stocke les métadonnées générales (nom de zone, centres) sur le graphe pour l'interface
    G.graph["metadata"] = data.get("metadata", {"zone": "Zone commerciale", "centres": []})
    # Conserve la liste brute des arêtes JSON pour l'affichage architectural dans l'interface
    G.graph["raw_edges"] = data.get("aretes", [])

    # Parcourt chaque nœud déclaré dans la section "noeuds" du JSON (Section 2.1)
    for n in data["noeuds"]:
        # Extrait l'identifiant unique du nœud
        nid = n["id"]
        # Vérifie l'absence de doublon sur l'identifiant du nœud
        assert nid not in G, f"Doublon d'identifiant détecté : {nid}"
        # Vérifie que le type du nœud appartient aux catégories autorisées
        assert n["type"] in TYPES_VALIDES, f"Type invalide sur {nid} : {n['type']}"
        # Vérifie que le statut initial du nœud est réglementaire
        assert n["statut"] in STATUTS_NOEUDS_VALIDES, f"Statut invalide sur {nid} : {n['statut']}"
        # Vérifie que l'occupation initiale reste comprise entre 0 et la capacité maximale
        assert 0 <= n["occupation"] <= n["capacite_max"], f"Occupation > capacité sur {nid}"
        # Vérifie que le pourcentage de fumée initial est bien dans l'intervalle [0, 100]
        assert 0 <= n["niveau_fumee"] <= 100, f"Niveau fumée hors [0,100] sur {nid}"

        # Ajoute le sommet au DiGraph avec l'ensemble de ses attributs JSON
        G.add_node(nid, **n)

    # Parcourt chaque arête déclarée dans la section "aretes" du JSON (Section 2.1)
    for a in data["aretes"]:
        # Récupère les identifiants du nœud source u et du nœud cible v
        u, v = a["source"], a["cible"]
        # Vérifie que les deux extrémités existent bien dans le graphe
        assert u in G and v in G, f"Arête reliée à un nœud inexistant : {u} -> {v}"
        # Vérifie que le statut de l'arête est valide
        assert a["statut"] in STATUTS_ARETES_VALIDES, f"Statut arête invalide : {a['statut']}"

        # Construit le dictionnaire d'attributs de l'arête sans dupliquer source et cible
        attrs = {k: val for k, val in a.items() if k not in ("source", "cible")}
        # Initialise le flux instantané traversant l'arc à 0 personne
        attrs["flux"] = 0

        # Crée l'arc orienté u -> v dans le DiGraph
        G.add_edge(u, v, **attrs)
        # Si le passage est bidirectionnel, crée également l'arc symétrique v -> u
        if a["sens"] == "bidirectionnel":
            # Utilise une copie indépendante des attributs pour suivre le flux de retour séparément
            G.add_edge(v, u, **attrs.copy())

    # Retourne le graphe orienté validé et prêt pour la simulation
    return G


# Bloc exécuté uniquement si graph.py est lancé directement en ligne de commande
if __name__ == "__main__":
    # Récupère le répertoire contenant ce script Python
    base_dir = os.path.dirname(os.path.abspath(__file__))
    # Charge le graphe complet depuis zone_commerciale.json situé dans le même dossier
    G = charger_graphe(os.path.join(base_dir, "zone_commerciale.json"))

    # Affiche le nombre total de sommets et d'arcs orientés chargés
    print(f"Graphe chargé avec succès : {G.number_of_nodes()} nœuds et {G.number_of_edges()} arcs orientés.")
    # Vérifie et affiche la forte connexité du graphe (tout point mène à tout autre)
    print(f"Graphe fortement connexe (tout point accessible depuis tout autre) : {nx.is_strongly_connected(G)}")

    # Calcule un plus court chemin pondéré par la longueur entre les deux centres commerciaux
    chemin_test = nx.shortest_path(G, source="GSL_L1_MAG_MONOPRIX", target="PH_Lm1_MAG_STARBUCKS", weight="longueur")
    # Affiche le nombre d'étapes du trajet trouvé
    print(f"\nExemple de trajet inter-centres ({len(chemin_test)-1} étapes) :")
    # Affiche la séquence complète des identifiants séparés par des flèches
    print(" -> ".join(chemin_test))
