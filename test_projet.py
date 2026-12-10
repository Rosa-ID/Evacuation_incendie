# Importe os pour localiser les fichiers JSON et python_packages
import os
# Importe sys pour ajuster sys.path si NetworkX n'est pas installé dans le système
import sys
# Importe time pour mesurer avec précision la durée d'exécution de chaque test unitaire
import time
# Importe unittest pour définir et exécuter la suite de tests officielle du projet
import unittest

# Tente d'importer NetworkX depuis l'environnement Python global
try:
    # Importe NetworkX sous l'alias standard nx
    import networkx as nx
# En cas d'absence globale, charge la copie locale embarquée dans python_packages
except ImportError:
    # Construit le chemin vers python_packages dans le même répertoire
    _pkg_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "python_packages")
    # Vérifie que ce dossier existe avant de l'ajouter à sys.path
    if os.path.isdir(_pkg_dir) and _pkg_dir not in sys.path:
        # Insère python_packages en première position dans sys.path
        sys.path.insert(0, _pkg_dir)
    # Importe NetworkX depuis le dossier local
    import networkx as nx

# Importe la fonction de chargement du graphe depuis graph.py
from graph import charger_graphe
# Importe les fonctions de couleur, de calcul Dijkstra et de simulation de flux depuis flux.py
from flux import (
    couleur_occupation,
    calculer_chemins_vers_sorties,
    pas_de_simulation_flux,
)
# Importe les fonctions de déclenchement, progression et réinitialisation d'incendie depuis incendie.py
from incendie import (
    declencher_incendie,
    pas_de_simulation_incendie,
    reinitialiser_incendie,
)

# Répertoire racine du dossier python/ contenant zone_commerciale.json
BASE_DIR = os.path.dirname(os.path.abspath(__file__))


# Classe regroupant les 5 tests unitaires imposés pour valider le moteur Python
class TestSimulationZoneCommerciale(unittest.TestCase):
    """Suite officielle des 5 tests unitaires du projet (test_projet.py)."""

    # Prépare un graphe neuf avant l'exécution de chacun des 5 tests
    def setUp(self):
        """Exécuté automatiquement avant chaque test : charge un graphe propre."""
        # Recharge intégralement zone_commerciale.json afin d'isoler chaque test
        self.G = charger_graphe(os.path.join(BASE_DIR, "zone_commerciale.json"))

    # Test 1 : contrôle le chargement non vide et la forte connexité du réseau commercial
    def test_01_chargement_et_integrite_graphe(self):
        """Vérifie que le graphe est non vide, fortement connexe et valide."""
        # Vérifie qu'au moins un nœud a été chargé
        self.assertGreater(self.G.number_of_nodes(), 0)
        # Vérifie qu'au moins un arc orienté a été chargé
        self.assertGreater(self.G.number_of_edges(), 0)
        # Vérifie que tout nœud est atteignable depuis tout autre nœud
        self.assertTrue(nx.is_strongly_connected(self.G))

    # Test 2 : contrôle les trois seuils de couleur associés au taux d'occupation
    def test_02_couleurs_occupation(self):
        """Vérifie les 3 seuils de couleur imposés par la section 2.5."""
        # Taux 10 % (< 40 %) -> vert
        self.assertEqual(couleur_occupation(10, 100), "green")
        # Taux 50 % (entre 40 % et 80 %) -> orange
        self.assertEqual(couleur_occupation(50, 100), "orange")
        # Taux 80 % (>= 80 %) -> rouge
        self.assertEqual(couleur_occupation(80, 100), "red")

    # Test 3 : vérifie le respect des bornes de capacité sur 10 pas de flux normal
    def test_03_respect_capacites_flux(self):
        """Vérifie que o_v(t) <= c_v et flux_e(t) <= c_e * dt à chaque pas de temps."""
        # Enchaîne 10 tours avec un flux entrant soutenu
        for _ in range(10):
            # Exécute un pas de simulation de flux normal
            pas_de_simulation_flux(self.G, dt=1.0, mode="normal", flux_entrant=5)
            # Vérifie chaque nœud pour confirmer 0 <= occupation <= capacite_max
            for n, d in self.G.nodes(data=True):
                # Contrôle que l'occupation ne devient jamais négative
                self.assertGreaterEqual(d["occupation"], 0, f"Occupation négative sur {n}")
                # Contrôle que la capacité maximale du nœud n'est jamais dépassée
                self.assertLessEqual(d["occupation"], d["capacite_max"], f"Capacité dépassée sur {n}")
            # Vérifie chaque arête pour confirmer flux <= capacite_max
            for u, v, d in self.G.edges(data=True):
                # Contrôle que le flux instantané respecte le débit maximal de l'arc
                self.assertLessEqual(d["flux"], d["capacite_max"], f"Flux > capacité sur {u}->{v}")

    # Test 4 : vérifie qu'un itinéraire PMR n'emprunte jamais d'escalier ou d'arc non-PMR
    def test_04_itineraire_pmr(self):
        """Vérifie qu'un trajet d'évacuation PMR n'emprunte aucune arête non-PMR."""
        # Calcule les prochains sauts d'évacuation en activant le filtre PMR
        sauts_pmr = calculer_chemins_vers_sorties(self.G, pmr_uniquement=True)
        # Inspecte chaque paire (u, prochain_saut v)
        for u, v in sauts_pmr.items():
            # Ignore les sorties finales qui n'ont pas de saut suivant
            if v is not None:
                # Vérifie que l'arête choisie autorise bien l'accès PMR
                self.assertTrue(
                    self.G.edges[u, v]["pmr"],
                    f"L'itinéraire PMR utilise une arête interdite : {u} -> {v}"
                )

    # Test 5 : vérifie diffusion de fumée, blocage, contournement Dijkstra et réinitialisation
    def test_05_propagation_incendie_et_contournement(self):
        """Vérifie la diffusion de fumée, le blocage et le recalcul d'itinéraire."""
        # Déclenche un incendie initial dans la FNAC du Passage du Havre
        foyers = declencher_incendie(self.G, ["PH_L0_MAG_FNAC"])
        # Vérifie que le foyer démarre immédiatement à 100 % de fumée
        self.assertEqual(self.G.nodes["PH_L0_MAG_FNAC"]["niveau_fumee"], 100.0)

        # Fait évoluer l'automate incendie pendant 5 tours successifs
        for t in range(1, 6):
            # Calcule la propagation de fumée au tour t
            pas_de_simulation_incendie(self.G, foyers, tour_actuel=t)

        # Vérifie que le carrefour voisin C4 a bien reçu de la fumée
        self.assertGreater(self.G.nodes["PH_L0_C4"]["niveau_fumee"], 0.0)
        # Vérifie que le foyer d'origine est désormais passé au statut "bloqué"
        self.assertEqual(self.G.nodes["PH_L0_MAG_FNAC"]["statut"], "bloqué")

        # Recalcule les chemins d'évacuation et vérifie qu'aucun ne traverse un nœud bloqué
        sauts = calculer_chemins_vers_sorties(self.G)
        # Parcourt tous les prochains sauts recommandés
        for u, v in sauts.items():
            # Vérifie que la destination v n'est pas bloquée
            if v is not None:
                # Confirme le contournement de la zone bloquée
                self.assertNotEqual(self.G.nodes[v]["statut"], "bloqué")

        # Réinitialise complètement l'état incendie du graphe
        reinitialiser_incendie(self.G)
        # Vérifie que le nœud enflammé retrouve le statut "libre"
        self.assertEqual(self.G.nodes["PH_L0_MAG_FNAC"]["statut"], "libre")
        # Vérifie que son niveau de fumée est bien revenu à 0.0 %
        self.assertEqual(self.G.nodes["PH_L0_MAG_FNAC"]["niveau_fumee"], 0.0)


# Exécute la suite unittest et formate chaque résultat en JSON pour l'interface web
def run_tests_json() -> list[dict]:
    """Exécute la suite unittest Python et formate chaque test pour l'onglet Tests unitaires."""
    # Prépare le chargeur standard de cas de test unittest
    loader = unittest.TestLoader()
    # Charge toutes les méthodes de test de TestSimulationZoneCommerciale
    suite = loader.loadTestsFromTestCase(TestSimulationZoneCommerciale)
    # Liste destinée à contenir les 5 objets résultats sérialisables
    results = []

    # Parcourt et exécute chaque test individuellement pour mesurer sa durée et capturer son statut
    for idx, case in enumerate(suite, 1):
        # Récupère le nom exact de la méthode de test Python
        method_name = case._testMethodName
        # Extrait la docstring descriptive de ce test
        doc = (getattr(case, method_name).__doc__ or "").strip()
        # Crée un collecteur de résultat unittest dédié à ce cas
        test_result = unittest.TestResult()
        # Enregistre l'instant de départ haute résolution
        t0 = time.perf_counter()
        # Exécute le test unitaire
        case.run(test_result)
        # Calcule la durée écoulée en millisecondes arrondie à 2 décimales
        duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        # Détermine si le test a réussi sans erreur ni échec d'assertion
        passed = test_result.wasSuccessful()
        # Prépare le message détaillé affiché dans l'onglet Tests unitaires
        if passed:
            # Message de confirmation en cas de succès
            details = "Assertion Python unittest validée via NetworkX"
        else:
            # Récupère la première trace d'échec ou d'erreur si le test a échoué
            err_list = test_result.failures + test_result.errors
            # Extrait la dernière ligne explicative de la trace d'erreur
            details = err_list[0][1].splitlines()[-1] if err_list else "Échec du test"

        # Ajoute l'objet résultat complet à la liste retournée au frontend
        results.append({
            "id": f"test_{idx:02d}",
            "name": method_name,
            "description": doc,
            "passed": passed,
            "details": details,
            "durationMs": duration_ms,
        })

    # Retourne la liste des 5 résultats de tests
    return results


# Permet de lancer directement la suite de tests en ligne de commande (python3 test_projet.py)
if __name__ == "__main__":
    # Lance le runner standard unittest avec affichage détaillé
    unittest.main(verbosity=2)
