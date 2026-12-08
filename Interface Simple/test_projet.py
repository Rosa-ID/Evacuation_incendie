import unittest
import networkx as nx

from graph import charger_graphe
from flux import (
    couleur_occupation,
    calculer_chemins_vers_sorties,
    pas_de_simulation_flux,
)
from incendie import (
    declencher_incendie,
    pas_de_simulation_incendie,
    reinitialiser_incendie,
)


class TestSimulationZoneCommerciale(unittest.TestCase):

    def setUp(self):
        """Exécuté automatiquement avant chaque test : charge un graphe propre."""
        self.G = charger_graphe("zone_commerciale.json")

    def test_01_chargement_et_integrite_graphe(self):
        """Vérifie que le graphe est non vide, fortement connexe et valide."""
        self.assertGreater(self.G.number_of_nodes(), 0)
        self.assertGreater(self.G.number_of_edges(), 0)
        self.assertTrue(nx.is_strongly_connected(self.G))

    def test_02_couleurs_occupation(self):
        """Vérifie les 3 seuils de couleur imposés par la section 2.5."""
        self.assertEqual(couleur_occupation(10, 100), "green")   # tau = 0.1 < 0.4
        self.assertEqual(couleur_occupation(50, 100), "orange")  # tau = 0.5 in [0.4, 0.8[
        self.assertEqual(couleur_occupation(80, 100), "red")     # tau = 0.8 >= 0.8

    def test_03_respect_capacites_flux(self):
        """Vérifie que o_v(t) <= c_v et flux_e(t) <= c_e * dt à chaque pas de temps."""
        for _ in range(10):
            pas_de_simulation_flux(self.G, dt=1.0, mode="normal", flux_entrant=5)
            for n, d in self.G.nodes(data=True):
                self.assertGreaterEqual(d["occupation"], 0, f"Occupation négative sur {n}")
                self.assertLessEqual(d["occupation"], d["capacite_max"], f"Capacité dépassée sur {n}")
            for u, v, d in self.G.edges(data=True):
                self.assertLessEqual(d["flux"], d["capacite_max"], f"Flux > capacité sur {u}->{v}")

    def test_04_itineraire_pmr(self):
        """Vérifie qu'un trajet d'évacuation PMR n'emprunte aucune arête non-PMR."""
        sauts_pmr = calculer_chemins_vers_sorties(self.G, pmr_uniquement=True)
        for u, v in sauts_pmr.items():
            if v is not None:
                self.assertTrue(
                    self.G.edges[u, v]["pmr"],
                    f"L'itinéraire PMR utilise une arête interdite : {u} -> {v}"
                )

    def test_05_propagation_incendie_et_contournement(self):
        """Vérifie la diffusion de fumée, le blocage et le recalcul d'itinéraire."""
        foyers = declencher_incendie(self.G, ["PH_L0_MAG_FNAC"])
        self.assertEqual(self.G.nodes["PH_L0_MAG_FNAC"]["niveau_fumee"], 100.0)

        # Avance de 5 tours pour laisser la fumée se propager aux voisins
        for t in range(1, 6):
            pas_de_simulation_incendie(self.G, foyers, tour_actuel=t)

        # Le couloir voisin PH_L0_C4 doit avoir reçu de la fumée (> 0)
        self.assertGreater(self.G.nodes["PH_L0_C4"]["niveau_fumee"], 0.0)
        # Le foyer doit désormais être bloqué
        self.assertEqual(self.G.nodes["PH_L0_MAG_FNAC"]["statut"], "bloqué")

        # Aucun chemin calculé ne doit passer par un nœud bloqué
        sauts = calculer_chemins_vers_sorties(self.G)
        for u, v in sauts.items():
            if v is not None:
                self.assertNotEqual(self.G.nodes[v]["statut"], "bloqué")

        # Vérifie que la réinitialisation nettoie bien le graphe
        reinitialiser_incendie(self.G)
        self.assertEqual(self.G.nodes["PH_L0_MAG_FNAC"]["statut"], "libre")
        self.assertEqual(self.G.nodes["PH_L0_MAG_FNAC"]["niveau_fumee"], 0.0)


if __name__ == "__main__":
    unittest.main(verbosity=2)