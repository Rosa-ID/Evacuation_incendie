# Importe argparse pour gérer les options en ligne de commande (--port, --no-browser)
import argparse
# Importe json pour décoder les requêtes API et encoder les réponses JSON
import json
# Importe math pour vérifier que les nombres reçus sont finis (ni NaN ni infini)
import math
# Importe mimetypes pour deviner le type MIME des fichiers statiques non listés explicitement
import mimetypes
# Importe os pour manipuler les chemins de fichiers de manière sécurisée
import os
# Importe re pour valider strictement les identifiants de session et de nœuds
import re
# Importe socket pour trouver un port local libre si le port par défaut est occupé
import socket
# Importe sys pour ajuster sys.path, quitter proprement et inspecter les exceptions réseau
import sys
# Importe threading pour le verrou d'accès au moteur Python et l'ouverture différée du navigateur
import threading
# Importe urllib.parse pour extraire et décoder proprement les URLs des requêtes HTTP
import urllib.parse
# Importe webbrowser pour ouvrir automatiquement la simulation dans le navigateur par défaut
import webbrowser
# Importe HTTPStatus pour utiliser des codes de statut HTTP standards et lisibles
from http import HTTPStatus
# Importe les classes HTTP standard de Python (zéro dépendance externe requise)
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# Détermine le dossier racine du projet où se trouve lancer.py
ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
# Détermine le chemin vers le dossier python/ contenant le moteur NetworkX
PYTHON_DIR = os.path.join(ROOT_DIR, "python")
# Liste les emplacements possibles contenant l'interface React/SVG déjà compilée
DIST_CANDIDATES = [
    # Priorité 1 : le dossier dist/ généré par npm run build en cas de compilation locale
    os.path.realpath(os.path.join(ROOT_DIR, "dist")),
    # Priorité 2 : le miroir précompilé python/ui_build/ inclus pour fonctionner sans Node.js
    os.path.realpath(os.path.join(PYTHON_DIR, "ui_build")),
]
# Sélectionne le premier dossier existant contenant index.html
STATIC_DIR = next(
    (d for d in DIST_CANDIDATES if os.path.isfile(os.path.join(d, "index.html"))),
    DIST_CANDIDATES[0],
)

# Ajoute python/ au sys.path afin d'importer worker.py et les modules NetworkX
if PYTHON_DIR not in sys.path:
    # Insère PYTHON_DIR en tête des chemins d'import Python
    sys.path.insert(0, PYTHON_DIR)

# Importe directement le routeur de commandes JSON du moteur Python
from worker import handle_request  # noqa: E402

# Taille maximale autorisée pour le corps JSON d'une requête POST (64 Ko)
MAX_BODY_BYTES = 65_536

# Regex stricte autorisant uniquement lettres, chiffres, tirets et underscores pour sessionId
SESSION_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
# Regex stricte autorisant uniquement lettres, chiffres et underscores pour les IDs de nœuds
NODE_ID_RE = re.compile(r"^[A-Za-z0-9_]{1,64}$")

# Verrou global protégeant l'état partagé SESSIONS et les graphes NetworkX contre les accès concurrents
ENGINE_LOCK = threading.Lock()

# Table MIME explicite évitant le bug Windows où .js peut être servi en text/plain
EXPLICIT_MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
}


# Valide un identifiant de session fourni par le navigateur
def parse_session_id(raw_value: object) -> str:
    """Valide l'identifiant de session client ou bascule sur 'default'."""
    # Accepte uniquement une chaîne respectant le motif alphanumérique sûr
    if isinstance(raw_value, str) and SESSION_ID_RE.match(raw_value):
        # Retourne l'identifiant validé tel quel
        return raw_value
    # Retourne l'identifiant par défaut si absent ou invalide
    return "default"


# Vérifie qu'une valeur reçue en JSON est bien un nombre réel fini (hors booléens)
def is_finite_number(value: object) -> bool:
    """Vérifie qu'une valeur JSON est un nombre réel fini (hors booléens, NaN et infini)."""
    # Exclut explicitement bool (sous-classe de int en Python) ainsi que NaN et +/-inf
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


# Valide et borne tous les paramètres de configuration envoyés sur /api/sim/config ou /api/sim/step
def parse_config_fields(body: dict) -> dict:
    """Nettoie et borne les paramètres de simulation transmis par l'interface."""
    # Dictionnaire de sortie ne contenant que les champs valides et bornés
    cleaned: dict = {}

    # Accepte uniquement les régimes "normal" ou "evacuation"
    if body.get("mode") in ("normal", "evacuation"):
        # Enregistre le mode validé
        cleaned["mode"] = body["mode"]

    # Vérifie que l'option PMR est bien un booléen
    if isinstance(body.get("pmr"), bool):
        # Enregistre le booléen PMR
        cleaned["pmr"] = body["pmr"]

    # Valide le débit d'entrée extérieur et le borne entre 0 et 50
    if is_finite_number(body.get("fluxEntrant")):
        # Arrondit à l'entier le plus proche dans l'intervalle [0, 50]
        cleaned["fluxEntrant"] = max(0, min(50, round(float(body["fluxEntrant"]))))

    # Récupère l'éventuel sous-objet contenant les paramètres du modèle incendie
    raw_fp = body.get("fireParams")
    # Vérifie que fireParams est bien un dictionnaire JSON
    if isinstance(raw_fp, dict):
        # Dictionnaire des paramètres incendie validés
        fp_out: dict = {}
        # Borne le coefficient de diffusion alpha dans [0.01, 0.99]
        if is_finite_number(raw_fp.get("alpha")):
            # Enregistre alpha borné
            fp_out["alpha"] = max(0.01, min(0.99, float(raw_fp["alpha"])))
        # Borne le seuil d'enfumement theta1 dans [1, 99]
        if is_finite_number(raw_fp.get("theta1")):
            # Enregistre theta1 borné
            fp_out["theta1"] = max(1.0, min(99.0, float(raw_fp["theta1"])))
        # Borne le seuil critique theta2 dans [1, 100]
        if is_finite_number(raw_fp.get("theta2")):
            # Enregistre theta2 borné
            fp_out["theta2"] = max(1.0, min(100.0, float(raw_fp["theta2"])))
        # Borne le retard sans capteur en tours entiers dans [0, 10]
        if is_finite_number(raw_fp.get("retardSansCapteur")):
            # Enregistre retardSansCapteur borné
            fp_out["retardSansCapteur"] = max(0, min(10, round(float(raw_fp["retardSansCapteur"]))))
        # Ajoute fireParams à la configuration nettoyée si au moins un champ est valide
        if fp_out:
            # Stocke les paramètres incendie assainis
            cleaned["fireParams"] = fp_out

    # Retourne la configuration prête à être transmise au moteur Python
    return cleaned


# Résout un chemin d'URL vers un fichier statique en bloquant toute traversée de répertoire
def resolve_dist_file(url_path: str) -> str | None:
    """Résout un chemin statique en vérifiant qu'il reste strictement confiné dans STATIC_DIR."""
    # Rejette tout octet nul brut dans le chemin URL
    if "\x00" in url_path:
        # Refuse l'accès
        return None
    # Décode les séquences URL encodées (%20, etc.)
    decoded = urllib.parse.unquote(url_path)
    # Rejette également tout octet nul apparu après décodage
    if "\x00" in decoded:
        # Refuse l'accès
        return None

    # Supprime le slash initial pour obtenir un chemin relatif
    rel = decoded.lstrip("/")
    # Redirige la racine "/" vers "index.html"
    if not rel:
        # Cible le fichier d'entrée HTML de l'application
        rel = "index.html"

    # Résout les ".." et liens symboliques afin d'obtenir le vrai chemin canonique
    candidate = os.path.realpath(os.path.join(STATIC_DIR, rel))
    # Vérifie que le fichier résolu reste strictement à l'intérieur de STATIC_DIR
    if candidate != STATIC_DIR and not candidate.startswith(STATIC_DIR + os.sep):
        # Bloque toute tentative de sortie hors du dossier statique autorisé
        return None

    # Si le fichier existe effectivement sur le disque, retourne son chemin sûr
    if os.path.isfile(candidate):
        # Retourne le chemin du fichier statique demandé
        return candidate

    # Pour les routes SPA (hors /assets/* introuvable), sert index.html en secours
    if not rel.startswith("assets/"):
        # Résout le chemin canonique de index.html
        index_path = os.path.realpath(os.path.join(STATIC_DIR, "index.html"))
        # Vérifie que index.html appartient bien à STATIC_DIR et existe
        if index_path.startswith(STATIC_DIR + os.sep) and os.path.isfile(index_path):
            # Retourne index.html pour laisser React gérer la route
            return index_path

    # Retourne None si aucune ressource statique ne correspond (donnera 404)
    return None


# Détermine le type MIME exact d'un fichier avant de l'envoyer au navigateur
def guess_mime_type(file_path: str) -> str:
    """Détermine le type MIME exact d'un fichier statique."""
    # Extrait l'extension du fichier en minuscules
    _, ext = os.path.splitext(file_path.lower())
    # Utilise en priorité la table explicite (indispensable pour .js sous Windows)
    if ext in EXPLICIT_MIME_TYPES:
        # Retourne le type MIME explicite
        return EXPLICIT_MIME_TYPES[ext]
    # Sinon interroge le module standard mimetypes
    guessed, _ = mimetypes.guess_type(file_path)
    # Retourne le type deviné ou un flux binaire générique par défaut
    return guessed or "application/octet-stream"


# Gestionnaire HTTP traitant à la fois les fichiers statiques React et l'API Python /api/*
class LocalSimulationHandler(BaseHTTPRequestHandler):
    """Serveur HTTP local servant l'interface compilée et exécutant directement le moteur Python."""

    # Active HTTP/1.1 pour des échanges propres avec fetch() côté navigateur
    protocol_version = "HTTP/1.1"

    # Supprime les logs HTTP verbeux par défaut sur chaque requête
    def log_message(self, format: str, *args) -> None:
        """Allège la console en ne journalisant que les erreurs serveur explicites."""
        # Ne rien afficher dans le terminal pour chaque requête réussie
        return

    # Sérialise et envoie une réponse JSON UTF-8 avec en-têtes de sécurité
    def send_json(self, status: int, payload: object) -> None:
        """Sérialise et envoie une réponse JSON UTF-8 avec en-têtes sécurisés."""
        # Encode l'objet Python en octets JSON UTF-8
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        # Envoie le code de statut HTTP choisi
        self.send_response(status)
        # Spécifie le type MIME JSON UTF-8
        self.send_header("Content-Type", "application/json; charset=utf-8")
        # Indique la taille exacte du corps pour HTTP/1.1
        self.send_header("Content-Length", str(len(raw)))
        # Désactive le cache sur les réponses dynamiques de simulation
        self.send_header("Cache-Control", "no-store")
        # Empêche le navigateur de deviner un autre type MIME
        self.send_header("X-Content-Type-Options", "nosniff")
        # Termine l'envoi des en-têtes HTTP
        self.end_headers()
        # Écrit les octets JSON dans le flux de réponse
        self.wfile.write(raw)

    # Lit, borne en taille et décode le corps JSON d'une requête POST
    def read_json_body(self) -> dict | None:
        """Lit et valide un corps JSON borné en taille ; retourne None si invalide."""
        # Tente de convertir l'en-tête Content-Length en entier
        try:
            # Récupère la taille annoncée (0 par défaut si absente)
            length = int(self.headers.get("Content-Length", "0"))
        # Répond 400 Bad Request si Content-Length n'est pas un entier valide
        except ValueError:
            # Envoie l'erreur JSON de format d'en-tête
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "En-tête Content-Length invalide"})
            # Signale l'échec de lecture à l'appelant
            return None

        # Refuse les tailles négatives ou dépassant la limite MAX_BODY_BYTES (64 Ko)
        if length < 0 or length > MAX_BODY_BYTES:
            # Répond 413 Payload Too Large
            self.send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "Requête JSON trop volumineuse"})
            # Interrompt la lecture
            return None

        # Si aucun corps n'est envoyé, retourne un dictionnaire vide
        if length == 0:
            # Retourne {} sans lire le socket
            return {}

        # Lit exactement le nombre d'octets annoncé
        raw = self.rfile.read(length)
        # Tente de décoder l'UTF-8 et le format JSON
        try:
            # Désérialise la chaîne JSON reçue
            parsed = json.loads(raw.decode("utf-8"))
        # Répond 400 Bad Request si le JSON ou l'encodage est malformé
        except (UnicodeDecodeError, json.JSONDecodeError):
            # Envoie l'erreur JSON explicite
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Corps JSON invalide"})
            # Retourne None pour stopper le traitement de la route
            return None

        # Vérifie que la racine du JSON est bien un objet (dictionnaire Python)
        if not isinstance(parsed, dict):
            # Répond 400 Bad Request si tableau ou primitive
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Objet JSON attendu"})
            # Stoppe le traitement
            return None

        # Retourne le dictionnaire JSON validé
        return parsed

    # Exécute une action sur le moteur Python worker.py sous verrou thread-safe
    def execute_engine(self, payload: dict) -> None:
        """Appelle worker.handle_request sous verrou et renvoie le résultat JSON."""
        # Capture toute exception inattendue pour éviter d'exposer une trace interne
        try:
            # Acquiert le verrou global le temps du calcul Python
            with ENGINE_LOCK:
                # Appelle directement handle_request de worker.py en mémoire
                result = handle_request(payload)
            # Si le moteur a réussi, renvoie les données avec statut 200 OK
            if result.get("ok"):
                # Envoie les données JSON calculées par Python
                self.send_json(HTTPStatus.OK, result["data"])
            # Sinon renvoie une erreur 400 propre
            else:
                # Envoie le message d'erreur métier
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": result.get("error", "Requête refusée")})
        # En cas d'exception Python interne, renvoie une erreur générique 500
        except Exception:
            # Ne divulgue pas de détails techniques internes dans la réponse HTTP
            self.send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": "Erreur interne du moteur Python"})

    # Gère les requêtes HTTP GET (analyse propriétés + fichiers statiques React)
    def do_GET(self) -> None:
        """Sert /api/properties ou les fichiers statiques compilés."""
        # Extrait le chemin d'URL sans la query string
        parsed_url = urllib.parse.urlsplit(self.path)
        # Récupère uniquement la partie chemin
        path = parsed_url.path

        # Route API retournant l'analyse du graphe des propriétés foncières
        if path == "/api/properties":
            # Exécute l'action properties dans Python
            self.execute_engine({"action": "properties"})
            # Termine la requête
            return

        # Toute autre route /api/* en GET est inconnue -> 404
        if path.startswith("/api/"):
            # Renvoie 404 JSON
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Route API introuvable"})
            # Termine la requête
            return

        # Résout le fichier statique demandé en toute sécurité dans STATIC_DIR
        target_file = resolve_dist_file(path)
        # Si aucun fichier valide n'est trouvé, renvoie 404
        if not target_file:
            # Renvoie 404 JSON
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Fichier introuvable"})
            # Termine la requête
            return

        # Tente de lire le contenu binaire du fichier statique
        try:
            # Ouvre le fichier en lecture binaire
            with open(target_file, "rb") as f:
                # Lit tout le contenu du fichier en mémoire
                content = f.read()
        # Si la lecture échoue (droits, disque), renvoie 500
        except OSError:
            # Renvoie une erreur de lecture générique
            self.send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": "Lecture du fichier impossible"})
            # Termine la requête
            return

        # Détermine le type MIME exact (JS, CSS, HTML, SVG, etc.)
        mime = guess_mime_type(target_file)
        # Envoie le statut 200 OK
        self.send_response(HTTPStatus.OK)
        # Définit le Content-Type exact
        self.send_header("Content-Type", mime)
        # Définit la taille exacte du fichier
        self.send_header("Content-Length", str(len(content)))
        # Empêche le MIME sniffing par le navigateur
        self.send_header("X-Content-Type-Options", "nosniff")
        # Clôture les en-têtes HTTP
        self.end_headers()
        # N'envoie le corps du fichier que s'il ne s'agit pas d'une requête HEAD
        if self.command != "HEAD":
            # Écrit les octets du fichier statique dans la réponse
            self.wfile.write(content)

    # Gère les requêtes HTTP HEAD en réutilisant do_GET sans corps de réponse
    def do_HEAD(self) -> None:
        """Prend en charge les requêtes HEAD sur les ressources statiques."""
        # Délègue à do_GET qui omet l'écriture du corps quand self.command == "HEAD"
        self.do_GET()

    # Gère toutes les requêtes HTTP POST vers l'API de simulation Python
    def do_POST(self) -> None:
        """Traite les routes POST /api/* reliées au moteur de simulation Python."""
        # Extrait le chemin d'URL sans query string
        parsed_url = urllib.parse.urlsplit(self.path)
        # Récupère le chemin de la route
        path = parsed_url.path

        # Lit et valide le corps JSON de la requête
        body = self.read_json_body()
        # Si le corps est invalide, read_json_body a déjà envoyé l'erreur HTTP
        if body is None:
            # Interrompt le traitement
            return

        # Route d'exécution de la suite des 5 tests unitaires Python
        if path == "/api/tests/run":
            # Exécute test_projet.py via worker.py
            self.execute_engine({"action": "tests"})
            # Termine la requête
            return

        # Extrait et valide l'identifiant de session client
        session_id = parse_session_id(body.get("sessionId"))

        # Route d'initialisation de session
        if path == "/api/sim/init":
            # Initialise ou recharge la session dans worker.py
            self.execute_engine({"action": "init", "sessionId": session_id})
            # Termine la requête
            return

        # Route de réinitialisation complète de la simulation
        if path == "/api/sim/reset":
            # Réinitialise le graphe, les compteurs et les foyers
            self.execute_engine({"action": "reset", "sessionId": session_id})
            # Termine la requête
            return

        # Route de mise à jour de configuration (mode, PMR, flux entrant, feu)
        if path == "/api/sim/config":
            # Assainit et borne les champs reçus
            config = parse_config_fields(body)
            # Transmet la configuration validée au moteur Python
            self.execute_engine({"action": "config", "sessionId": session_id, **config})
            # Termine la requête
            return

        # Route avançant la simulation d'un pas de temps discret
        if path == "/api/sim/step":
            # Assainit d'éventuels paramètres transmis conjointement
            config = parse_config_fields(body)
            # Exécute le pas de flux + incendie dans Python
            self.execute_engine({"action": "step", "sessionId": session_id, **config})
            # Termine la requête
            return

        # Route déclenchant un incendie sur un ou plusieurs nœuds
        if path == "/api/sim/fire":
            # Vérifie que nodeIds est bien une liste JSON
            raw_ids = body.get("nodeIds") if isinstance(body.get("nodeIds"), list) else []
            # Filtre les identifiants conformes à NODE_ID_RE (max 20 nœuds à la fois)
            node_ids = [
                nid for nid in raw_ids
                if isinstance(nid, str) and NODE_ID_RE.match(nid)
            ][:20]
            # Déclenche le feu côté Python
            self.execute_engine({"action": "fire", "sessionId": session_id, "nodeIds": node_ids})
            # Termine la requête
            return

        # Toute autre route POST /api/* inconnue renvoie 404
        self.send_json(HTTPStatus.NOT_FOUND, {"error": "Route API introuvable"})


# Cherche si preferred_port est disponible sur localhost, sinon attribue un port libre
def find_available_port(preferred_port: int) -> int:
    """Utilise le port demandé s'il est libre, sinon choisit un port local disponible."""
    # Teste une connexion rapide sur 127.0.0.1:preferred_port
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        # Si connect_ex échoue (!= 0), aucun service n'écoute sur ce port : il est libre
        if s.connect_ex(("127.0.0.1", preferred_port)) != 0:
            # Retourne le port souhaité
            return preferred_port
    # Sinon demande au système d'exploitation un port éphémère libre (port 0)
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        # Lie temporairement la socket au port 0 sur localhost
        s.bind(("127.0.0.1", 0))
        # Retourne le numéro de port attribué par le système
        return int(s.getsockname()[1])


# Sous-classe de serveur HTTP multi-thread filtrant les déconnexions normales de sockets
class QuietThreadingHTTPServer(ThreadingHTTPServer):
    """Serveur multi-thread ignorant silencieusement les fermetures de sockets navigateur."""

    # Permet aux threads de requête de s'arrêter proprement quand le programme principal se ferme
    daemon_threads = True

    # Intercepte les erreurs de socket bénignes liées au keep-alive HTTP/1.1 des navigateurs
    def handle_error(self, request, client_address) -> None:
        """Évite d'afficher des traces inutiles quand le navigateur ferme un socket keep-alive."""
        # Récupère le type de l'exception en cours
        _, exc_value, _ = sys.exc_info()
        # Ignore silencieusement les coupures normales initiées par le client (navigateur)
        if isinstance(exc_value, (ConnectionResetError, BrokenPipeError)):
            # N'imprime aucune trace d'erreur
            return
        # Délègue toute autre erreur réelle au comportement standard
        super().handle_error(request, client_address)


# Point d'entrée principal du lanceur local 100 % Python
def main() -> None:
    """Point d'entrée local : vérifie l'interface compilée, démarre le serveur Python et ouvre le navigateur."""
    # Crée l'analyseur d'arguments CLI
    parser = argparse.ArgumentParser(description="Lanceur local 100 % Python de la simulation.")
    # Option --port permettant de choisir un autre port local que 8000
    parser.add_argument("--port", type=int, default=8000, help="Port local (par défaut : 8000)")
    # Option --no-browser utile pour démarrer en tâche de fond ou en test automatisé
    parser.add_argument("--no-browser", action="store_true", help="Ne pas ouvrir automatiquement le navigateur")
    # Parse les arguments passés au script
    args = parser.parse_args()

    # Vérifie que index.html existe bien dans dist/ ou python/ui_build/
    index_file = os.path.join(STATIC_DIR, "index.html")
    # Si aucun build n'est présent, affiche les instructions et quitte proprement
    if not os.path.isfile(index_file):
        # Indique l'absence du dossier compilé
        print("Le dossier compilé de l'interface ('dist/' ou 'python/ui_build/') est absent.")
        # Explique comment régénérer le build en cas de modification des sources React
        print("Si vous modifiez les sources React, exécutez une seule fois :")
        # Commande d'installation Node
        print("  npm install")
        # Commande de compilation Vite
        print("  npm run build")
        # Quitte avec code d'erreur 1
        sys.exit(1)

    # Choisit le port local disponible (8000 par défaut)
    port = find_available_port(args.port)
    # Démarre le serveur HTTP uniquement sur l'interface locale 127.0.0.1 (jamais exposé au réseau)
    server = QuietThreadingHTTPServer(("127.0.0.1", port), LocalSimulationHandler)

    # Construit l'URL locale d'accès à l'interface
    url = f"http://127.0.0.1:{port}"
    # Affiche la bannière d'information dans le terminal
    print("=" * 60)
    # Titre du mode local pur Python
    print("Simulation Zone Commerciale — Mode local 100 % Python")
    # URL à ouvrir (ou déjà ouverte automatiquement)
    print(f"Interface ouverte sur : {url}")
    # Rappel du raccourci d'arrêt
    print("Appuyez sur Ctrl+C pour arrêter.")
    # Ligne de séparation visuelle
    print("=" * 60)

    # Ouvre automatiquement le navigateur par défaut sauf si --no-browser est passé
    if not args.no_browser:
        # Attend 0,6 s que le serveur écoute avant d'ouvrir l'onglet navigateur
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    # Lance la boucle infinie de traitement des requêtes HTTP jusqu'à Ctrl+C
    try:
        # Sert les requêtes entrantes
        server.serve_forever()
    # Intercepte Ctrl+C pour fermer proprement sans pile d'exception
    except KeyboardInterrupt:
        # Message propre de fermeture
        print("\nArrêt propre du serveur local.")
    # Ferme toujours le socket serveur avant de quitter
    finally:
        # Libère le port réseau
        server.server_close()


# Exécute main() uniquement lorsque lancer.py est lancé directement
if __name__ == "__main__":
    # Démarre le lanceur local
    main()
