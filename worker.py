# Importe json pour sérialiser et désérialiser les commandes NDJSON entre l'interface et Python
import json
# Importe os pour construire les chemins absolus vers les fichiers JSON du projet
import os
# Importe sys pour ajuster sys.path et lire/écrire sur stdin/stdout en mode worker
import sys

# Détermine le répertoire contenant worker.py et les autres modules Python
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
# Ajoute python/ au PYTHONPATH si absent afin d'importer graph, flux, incendie, proprietes, test_projet
if BASE_DIR not in sys.path:
    # Insère le dossier courant en tête de sys.path
    sys.path.insert(0, BASE_DIR)

# Importe le chargeur de graphe NetworkX
from graph import charger_graphe
# Importe le calcul de chemins Dijkstra et le pas de simulation de flux
from flux import calculer_chemins_complets_vers_sorties, pas_de_simulation_flux
# Importe le déclenchement et l'évolution de l'incendie
from incendie import declencher_incendie, pas_de_simulation_incendie
# Importe l'analyse des graphes de propriétés foncières
from proprietes import analyser_proprietes_dict
# Importe l'exécuteur JSON des 5 tests unitaires
from test_projet import run_tests_json

# Chemin absolu vers le fichier JSON décrivant les deux centres commerciaux
ZONE_JSON_PATH = os.path.join(BASE_DIR, "zone_commerciale.json")
# Chemin absolu vers le fichier JSON décrivant les propriétaires et leurs parts
PROPRIO_JSON_PATH = os.path.join(BASE_DIR, "proprietaire.json")

# Dictionnaire conservant en mémoire l'état de simulation de chaque session (indexé par sessionId)
SESSIONS: dict[str, dict] = {}


# Convertit le graphe NetworkX en dictionnaire JSON compatible avec l'interface React/SVG
def serialize_graph(G) -> dict:
    """Convertit le DiGraph NetworkX en JSON sérialisable pour le frontend React/SVG."""
    # Liste des nœuds sérialisés avec leur identifiant explicite
    nodes = []
    # Parcourt chaque sommet et ses attributs dans le DiGraph
    for nid, attr in G.nodes(data=True):
        # Copie les attributs du nœud dans un nouveau dictionnaire
        node_obj = dict(attr)
        # Ajoute le champ "id" attendu par le client TypeScript
        node_obj["id"] = nid
        # Ajoute le nœud sérialisé à la liste
        nodes.append(node_obj)

    # Liste des arcs orientés sérialisés avec leurs flux instantanés
    edges = []
    # Parcourt chaque arc (u, v) et ses attributs
    for u, v, attr in G.edges(data=True):
        # Copie les attributs de l'arc
        edge_obj = dict(attr)
        # Renseigne le nœud source
        edge_obj["source"] = u
        # Renseigne le nœud cible
        edge_obj["cible"] = v
        # Ajoute l'arc sérialisé à la liste
        edges.append(edge_obj)

    # Retourne la structure complète attendue par deserializePythonGraph côté React
    return {
        "metadata": G.graph.get("metadata", {"zone": "Zone commerciale", "centres": []}),
        "nodes": nodes,
        "edges": edges,
        "rawEdges": G.graph.get("raw_edges", []),
    }


# Crée une session de simulation neuve dans son état initial
def create_fresh_session() -> dict:
    """Initialise une nouvelle session propre à partir de zone_commerciale.json."""
    # Charge un graphe NetworkX neuf depuis zone_commerciale.json
    G = charger_graphe(ZONE_JSON_PATH)
    # Retourne le dictionnaire complet d'état de session avec valeurs par défaut
    return {
        "G": G,
        "tour": 0,
        "tickVersion": 0,
        "foyers": set(),
        "mode": "normal",
        "pmr": False,
        "fluxEntrant": 3,
        "fireParams": {
            "alpha": 0.25,
            "theta1": 25.0,
            "theta2": 75.0,
            "retardSansCapteur": 2,
        },
        "totalEvacuated": 0,
        "lastTransition": None,
    }


# Récupère la session existante pour session_id ou en initialise une nouvelle
def get_session(session_id: str) -> dict:
    """Récupère une session existante ou en crée une nouvelle."""
    # Vérifie si l'identifiant est déjà enregistré en mémoire
    if session_id not in SESSIONS:
        # Crée une nouvelle session propre si absente
        SESSIONS[session_id] = create_fresh_session()
    # Retourne le dictionnaire d'état de la session
    return SESSIONS[session_id]


# Construit la charge utile JSON complète envoyée à React après chaque action
def build_state_payload(session: dict) -> dict:
    """Assemble l'état complet de la simulation + itinéraires Dijkstra pour le client React."""
    # Récupère la référence au DiGraph NetworkX de la session
    G = session["G"]
    # Calcule les chemins optimaux vers les sorties selon le mode PMR actif
    evac_paths = calculer_chemins_complets_vers_sorties(G, pmr_uniquement=session["pmr"])
    # Retourne tout l'état instantané synchronisé avec l'interface graphique
    return {
        "graph": serialize_graph(G),
        "tour": session["tour"],
        "tickVersion": session["tickVersion"],
        "foyers": sorted(list(session["foyers"])),
        "mode": session["mode"],
        "pmr": session["pmr"],
        "fluxEntrant": session["fluxEntrant"],
        "fireParams": session["fireParams"],
        "totalEvacuated": session["totalEvacuated"],
        "lastTransition": session["lastTransition"],
        "evacuationPaths": evac_paths,
    }


# Traite une commande JSON entrante (appelée par lancer.py en local ou server.ts en mode dev)
def handle_request(req: dict) -> dict:
    """Traite une commande JSON et retourne une réponse JSON structurée."""
    # Extrait le nom de l'action demandée
    action = req.get("action")
    # Extrait l'identifiant de session avec repli sur "default"
    session_id = str(req.get("sessionId") or "default")

    # Route d'analyse du graphe des propriétés foncières G_P
    if action == "properties":
        # Calcule et retourne le résultat de proprietes.py
        return {"ok": True, "data": analyser_proprietes_dict(PROPRIO_JSON_PATH)}

    # Route d'exécution de la suite des 5 tests unitaires
    if action == "tests":
        # Lance unittest et retourne les 5 résultats formatés
        return {"ok": True, "data": run_tests_json()}

    # Route d'initialisation ou de réinitialisation complète d'une session
    if action == "init" or action == "reset":
        # Remplace la session par un état neuf
        SESSIONS[session_id] = create_fresh_session()
        # Retourne l'état initial complet
        return {"ok": True, "data": build_state_payload(SESSIONS[session_id])}

    # Récupère la session en cours pour les actions suivantes
    session = get_session(session_id)
    # Extrait le graphe NetworkX de cette session
    G = session["G"]

    # Route de lecture simple de l'état courant sans modification
    if action == "state":
        # Retourne l'état instantané de la session
        return {"ok": True, "data": build_state_payload(session)}

    # Route de mise à jour des paramètres de simulation (mode, PMR, flux, incendie)
    if action == "config":
        # Met à jour le mode si sa valeur est valide
        if "mode" in req and req["mode"] in ("normal", "evacuation"):
            # Applique le nouveau régime ("normal" ou "evacuation")
            session["mode"] = req["mode"]
        # Met à jour la contrainte d'accessibilité PMR si fournie
        if "pmr" in req:
            # Convertit en booléen strict
            session["pmr"] = bool(req["pmr"])
        # Met à jour le débit d'entrée extérieur borné entre 0 et 50
        if "fluxEntrant" in req:
            # Applique le bornage sur fluxEntrant
            session["fluxEntrant"] = max(0, min(50, int(req["fluxEntrant"])))
        # Met à jour les paramètres de propagation incendie s'ils sont fournis sous forme de dictionnaire
        if "fireParams" in req and isinstance(req["fireParams"], dict):
            # Raccourci vers le dictionnaire reçu
            fp = req["fireParams"]
            # Borne chaque coefficient physique dans sa plage valide
            session["fireParams"] = {
                "alpha": max(0.01, min(0.99, float(fp.get("alpha", session["fireParams"]["alpha"])))),
                "theta1": max(1.0, min(99.0, float(fp.get("theta1", session["fireParams"]["theta1"])))),
                "theta2": max(1.0, min(100.0, float(fp.get("theta2", session["fireParams"]["theta2"])))),
                "retardSansCapteur": max(0, min(10, int(fp.get("retardSansCapteur", session["fireParams"]["retardSansCapteur"])))),
            }
        # Retourne l'état mis à jour (incluant les chemins Dijkstra recalculés si PMR a changé)
        return {"ok": True, "data": build_state_payload(session)}

    # Route exécutant un pas de temps discret complet (flux + incendie éventuel)
    if action == "step":
        # Synchronise d'abord les éventuels réglages envoyés en même temps que le pas
        if "mode" in req and req["mode"] in ("normal", "evacuation"):
            # Applique le régime actif
            session["mode"] = req["mode"]
        # Synchronise l'option PMR si transmise
        if "pmr" in req:
            # Applique le booléen PMR
            session["pmr"] = bool(req["pmr"])
        # Synchronise le flux entrant si transmis
        if "fluxEntrant" in req:
            # Borne fluxEntrant entre 0 et 50
            session["fluxEntrant"] = max(0, min(50, int(req["fluxEntrant"])))
        # Synchronise les paramètres incendie si transmis
        if "fireParams" in req and isinstance(req["fireParams"], dict):
            # Raccourci vers le dictionnaire des paramètres incendie
            fp = req["fireParams"]
            # Borne et sauvegarde chaque paramètre
            session["fireParams"] = {
                "alpha": max(0.01, min(0.99, float(fp.get("alpha", session["fireParams"]["alpha"])))),
                "theta1": max(1.0, min(99.0, float(fp.get("theta1", session["fireParams"]["theta1"])))),
                "theta2": max(1.0, min(100.0, float(fp.get("theta2", session["fireParams"]["theta2"])))),
                "retardSansCapteur": max(0, min(10, int(fp.get("retardSansCapteur", session["fireParams"]["retardSansCapteur"])))),
            }

        # Calcule le numéro du tour suivant et l'identifiant d'animation unique
        next_tour = session["tour"] + 1
        # Incrémente tickVersion pour déclencher l'interpolation fluide côté interface
        next_tick = session["tickVersion"] + 1

        # Exécute un pas de simulation du déplacement des personnes dans flux.py
        stats = pas_de_simulation_flux(
            G,
            dt=1.0,
            mode=session["mode"],
            flux_entrant=session["fluxEntrant"],
            pmr_uniquement=session["pmr"],
        )

        # Si au moins un foyer d'incendie est actif, fait progresser la fumée dans incendie.py
        if session["foyers"]:
            # Récupère les coefficients incendie courants de la session
            fp = session["fireParams"]
            # Exécute un tour d'automate cellulaire incendie
            pas_de_simulation_incendie(
                G,
                session["foyers"],
                tour_actuel=next_tour,
                alpha=fp["alpha"],
                theta_1=fp["theta1"],
                theta_2=fp["theta2"],
                retard_sans_capteur=fp["retardSansCapteur"],
            )

        # Met à jour le compteur de tours de la session
        session["tour"] = next_tour
        # Met à jour la version de tick
        session["tickVersion"] = next_tick
        # Cumule le nombre total de personnes sorties depuis le début de la simulation
        session["totalEvacuated"] += int(stats["sortiesEvacuees"])
        # Enregistre les transferts exacts de ce pas pour animer les points 1:1 en SVG
        session["lastTransition"] = {
            "stepId": next_tick,
            "prevOccupations": stats["prevOccupations"],
            "outgoingByNode": stats["outgoingByNode"],
            "transfers": stats["transfers"],
        }
        # Retourne le nouvel état complet de la simulation
        return {"ok": True, "data": build_state_payload(session)}

    # Route déclenchant un foyer d'incendie sur un ou plusieurs nœuds intérieurs
    if action == "fire":
        # Récupère la liste des identifiants ciblés
        node_ids = req.get("nodeIds") or []
        # Filtre uniquement les identifiants valides existant dans G et qui ne sont pas des sorties
        valid_ids = [
            nid for nid in node_ids
            if isinstance(nid, str) and nid in G and G.nodes[nid].get("type") != "sortie"
        ]
        # Enflamme les nœuds retenus via incendie.py
        new_foyers = declencher_incendie(G, valid_ids)
        # Ajoute ces nouveaux foyers à l'ensemble des foyers actifs de la session
        session["foyers"].update(new_foyers)
        # Bascule automatiquement la simulation en mode évacuation dès qu'un feu démarre
        if valid_ids:
            # Active le régime d'évacuation
            session["mode"] = "evacuation"
        # Incrémente tickVersion pour rafraîchir l'affichage
        session["tickVersion"] += 1
        # Retourne l'état actualisé avec les nouveaux foyers et itinéraires recalculés
        return {"ok": True, "data": build_state_payload(session)}

    # Retourne une erreur explicite si l'action reçue est inconnue
    return {"ok": False, "error": f"Action inconnue : {action}"}


# Boucle NDJSON utilisée lorsque worker.py est piloté en sous-processus par server.ts
def main() -> None:
    """Boucle principale lisant une requête JSON par ligne sur stdin."""
    # Lit l'entrée standard ligne par ligne tant que le flux reste ouvert
    for raw_line in sys.stdin:
        # Supprime les espaces et retours à la ligne autour de la ligne
        line = raw_line.strip()
        # Ignore les lignes vides
        if not line:
            # Passe à la ligne suivante
            continue
        # Initialise req_id à None avant le décodage JSON
        req_id = None
        # Tente de décoder et d'exécuter la commande JSON reçue
        try:
            # Parse la requête JSON
            req = json.loads(line)
            # Mémorise l'identifiant de corrélation reqId
            req_id = req.get("reqId")
            # Appelle le routeur de commandes
            resp = handle_request(req)
        # Capture toute exception pour renvoyer une erreur structurée sans planter le worker
        except Exception as exc:
            # Formate la réponse d'erreur JSON
            resp = {"ok": False, "error": str(exc)}
        # Réattache reqId à la réponse pour permettre au client de retrouver sa promesse
        resp["reqId"] = req_id
        # Écrit la réponse JSON suivie d'un saut de ligne sur stdout
        sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
        # Vide immédiatement le tampon stdout pour éviter tout blocage de communication
        sys.stdout.flush()


# Lance la boucle stdin/stdout uniquement si worker.py est exécuté directement
if __name__ == "__main__":
    # Démarre la boucle d'écoute NDJSON
    main()
