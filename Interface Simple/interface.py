import os
import math
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, Circle
from matplotlib.lines import Line2D
import networkx as nx

# Force le répertoire de travail sur celui du fichier interface.py
os.chdir(os.path.dirname(os.path.abspath(__file__)))

from graph import charger_graphe
from flux import pas_de_simulation_flux, couleur_occupation
from incendie import declencher_incendie, pas_de_simulation_incendie

# Palette inspirée de macOS (Light Mode)
MAC_BG = "#F5F5F7"          # Gris clair fond fenêtres macOS
MAC_CARD = "#FFFFFF"        # Blanc pur panneaux / cartes
MAC_BORDER = "#D1D1D6"      # Bordures subtiles Apple
MAC_TEXT = "#1D1D1F"        # Noir doux typographie Apple
MAC_SUBTEXT = "#6E6E73"     # Gris secondaire Apple
MAC_BLUE = "#007AFF"        # Bleu système macOS
MAC_GREEN = "#34C759"       # Vert système macOS
MAC_ORANGE = "#FF9500"      # Orange système macOS
MAC_RED = "#FF3B30"         # Rouge système macOS


def calculer_positions(G: nx.DiGraph) -> dict:
    """Place les nœuds par centre (GSL à gauche, PH à droite) et par étage."""
    pos = {}
    groupes = {}
    for nid, d in G.nodes(data=True):
        cle = (d["centre"], d["etage"])
        groupes.setdefault(cle, []).append(nid)

    for (centre, etage), noeuds in groupes.items():
        x_base = -9.6 if centre == "Gare Saint-Lazare" else 1.8
        y_base = etage * 6.4

        cols = 6
        for idx, nid in enumerate(sorted(noeuds)):
            col = idx % cols
            ligne = idx // cols
            pos[nid] = (x_base + col * 1.55, y_base + 1.9 - ligne * 0.95)

    return pos


class MacButton:
    """Bouton personnalisé style macOS (rectangulaire arrondi ou rond flottant)."""

    def __init__(self, ax, label, callback, bg="#FFFFFF", fg=MAC_TEXT, border=MAC_BORDER, rond=False):
        self.ax = ax
        self.callback = callback
        self.bg = bg
        self.hover_bg = "#E5E5EA" if bg == "#FFFFFF" else bg
        self.fg = fg
        self.border = border
        self.rond = rond

        self.ax.set_xlim(0, 1)
        self.ax.set_ylim(0, 1)
        self.ax.axis("off")

        if self.rond:
            self.ax.set_aspect("equal")
            self.patch = Circle((0.5, 0.5), radius=0.45, facecolor=self.bg, edgecolor=self.border, linewidth=1.2)
            self.ax.add_patch(self.patch)
            self.txt = self.ax.text(0.5, 0.51, label, ha="center", va="center", fontsize=15, fontweight="bold", color=self.fg)
        else:
            self.patch = FancyBboxPatch(
                (0.03, 0.08), 0.94, 0.84,
                boxstyle="round,pad=0.02,rounding_size=0.22",
                facecolor=self.bg, edgecolor=self.border, linewidth=1.1
            )
            self.ax.add_patch(self.patch)
            self.txt = self.ax.text(0.5, 0.5, label, ha="center", va="center", fontsize=9.2, fontweight="semibold", color=self.fg)

    def contient(self, event) -> bool:
        if event.inaxes != self.ax or event.xdata is None or event.ydata is None:
            return False
        if self.rond:
            return math.hypot(event.xdata - 0.5, event.ydata - 0.5) <= 0.46
        return True

    def set_hover(self, actif: bool):
        self.patch.set_facecolor(self.hover_bg if actif else self.bg)

    def set_text(self, nouveau_texte: str):
        self.txt.set_text(nouveau_texte)


class SimulationApp:
    def __init__(self, chemin_json: str = "zone_commerciale.json"):
        plt.rcParams["font.sans-serif"] = ["SF Pro Display", "Helvetica Neue", "Arial", "DejaVu Sans"]
        plt.rcParams["axes.edgecolor"] = MAC_BORDER

        self.chemin_json = chemin_json
        self.G = charger_graphe(chemin_json)
        self.pos = calculer_positions(self.G)

        self.tour = 0
        self.en_cours = False
        self.mode = "normal"
        self.foyers = set()
        self.pmr = False

        # État de navigation (Zoom / Pan) et de survol
        self.noeud_survole = None
        self.pan_actif = False
        self.pan_debut = None
        self.xlim_courant = (-13.2, 12.2)
        self.ylim_courant = (-9.2, 10.2)

        # Fenêtre principale style macOS (sans aucun footer)
        self.fig = plt.figure(figsize=(16.5, 9.5), facecolor=MAC_BG)

        # Barre de titre macOS en haut
        self._dessiner_barre_titre_macos()

        # Zone principale du graphe étendue jusqu'en bas (bottom=0.03)
        self.ax = self.fig.add_axes([0.02, 0.03, 0.75, 0.89], facecolor=MAC_CARD)

        # Panneau latéral droit (Légende) étendu jusqu'en bas
        self.ax_legende = self.fig.add_axes([0.785, 0.03, 0.195, 0.89], facecolor=MAC_CARD)
        self._construire_legende()

        # Boutons flottants à gauche + boutons ronds flottants + et - en bas à droite de la carte
        self.boutons = []
        self._creer_controles()

        # Timer d'avancement automatique (800 ms)
        self.timer = self.fig.canvas.new_timer(interval=800)
        self.timer.add_callback(self._tick_auto)

        # Événements souris
        self.fig.canvas.mpl_connect("scroll_event", self._on_scroll)
        self.fig.canvas.mpl_connect("button_press_event", self._on_press)
        self.fig.canvas.mpl_connect("button_release_event", self._on_release)
        self.fig.canvas.mpl_connect("motion_notify_event", self._on_motion)

        self.dessiner()
        plt.show()

    def _dessiner_barre_titre_macos(self):
        """Simule l'en-tête d'une fenêtre macOS avec les 3 pastilles colorées."""
        ax_top = self.fig.add_axes([0.02, 0.935, 0.96, 0.045], facecolor=MAC_BG)
        ax_top.set_xlim(0, 1)
        ax_top.set_ylim(0, 1)
        ax_top.axis("off")

        for idx, couleur in enumerate(["#FF5F56", "#FFBD2E", "#27C93F"]):
            ax_top.add_patch(Circle((0.012 + idx * 0.016, 0.5), radius=0.0045, transform=ax_top.transAxes,
                                    facecolor=couleur, edgecolor="none", clip_on=False))

        self.titre_barre = ax_top.text(
            0.5, 0.5,
            "Zone Commerciale Saint-Lazare — Passage du Havre  |  t = 0s  |  Mode : NORMAL",
            ha="center", va="center", fontsize=11.5, fontweight="bold", color=MAC_TEXT
        )

    def _construire_legende(self):
        """Affiche une légende claire et permanente dans une carte style macOS."""
        self.ax_legende.clear()
        self.ax_legende.set_xticks([])
        self.ax_legende.set_yticks([])
        for spine in self.ax_legende.spines.values():
            spine.set_edgecolor(MAC_BORDER)
            spine.set_linewidth(1.0)

        self.ax_legende.set_title("Légende & Symboles", fontsize=11, fontweight="bold", color=MAC_TEXT, pad=10)

        elements = [
            Line2D([0], [0], color="none", label="TYPES DE NŒUDS"),
            Line2D([0], [0], marker="^", color="w", label="Sortie / Accès", markerfacecolor=MAC_BLUE, markeredgecolor=MAC_TEXT, markersize=10),
            Line2D([0], [0], marker="s", color="w", label="Magasin", markerfacecolor="#E5E5EA", markeredgecolor=MAC_TEXT, markersize=9.5),
            Line2D([0], [0], marker="o", color="w", label="Carrefour / Couloir", markerfacecolor="#E5E5EA", markeredgecolor=MAC_TEXT, markersize=9),
            Line2D([0], [0], marker="D", color="w", label="Sanitaire", markerfacecolor="#E5E5EA", markeredgecolor=MAC_TEXT, markersize=8.5),
            Line2D([0], [0], color="none", label=" "),
            Line2D([0], [0], color="none", label="ÉTAT DES NŒUDS"),
            Line2D([0], [0], marker="o", color="w", label="Libre (τ < 40%)", markerfacecolor=MAC_GREEN, markersize=9.5),
            Line2D([0], [0], marker="o", color="w", label="Moyen (40% ≤ τ < 80%)", markerfacecolor=MAC_ORANGE, markersize=9.5),
            Line2D([0], [0], marker="o", color="w", label="Saturé (τ ≥ 80%)", markerfacecolor=MAC_RED, markersize=9.5),
            Line2D([0], [0], marker="o", color="w", label="Enfumé (seuil θ1)", markerfacecolor="#636366", markersize=9.5),
            Line2D([0], [0], marker="o", color="w", label="Bloqué / Feu (θ2)", markerfacecolor="#1C1C1E", markersize=9.5),
            Line2D([0], [0], color="none", label=" "),
            Line2D([0], [0], color="none", label="ÉTAT DES COULOIRS"),
            Line2D([0], [0], color=MAC_GREEN, lw=2.2, label="Couloir libre"),
            Line2D([0], [0], color=MAC_RED, lw=2.6, label="Flux actif (φ > 0)"),
            Line2D([0], [0], color="#636366", lw=2.4, label="Couloir enfumé (×2.5)"),
            Line2D([0], [0], color="#1C1C1E", lw=2.2, linestyle="--", label="Couloir bloqué"),
            Line2D([0], [0], color="none", label=" "),
            Line2D([0], [0], color="none", label="ZONES & NAVIGATION"),
            Line2D([0], [0], color=MAC_BLUE, lw=1.5, linestyle="--", label="Périmètre d'un centre"),
            Line2D([0], [0], color="none", label="• + / - ou Molette : Zoom"),
            Line2D([0], [0], color="none", label="• Clic glissé : Déplacer"),
            Line2D([0], [0], color="none", label="• Survol : Infos détaillées"),
        ]
        leg = self.ax_legende.legend(
            handles=elements, loc="upper left", frameon=False, fontsize=8.4, labelcolor=MAC_TEXT
        )
        for text in leg.get_texts():
            if text.get_text().isupper() and len(text.get_text()) > 3:
                text.set_weight("bold")
                text.set_color(MAC_SUBTEXT)

    def _creer_controles(self):
        """Crée la palette flottante de boutons à gauche de l'écran et les boutons + / - à droite."""
        # Fond semi-transparent style barre d'outils flottante macOS à gauche
        ax_dock = self.fig.add_axes([0.028, 0.45, 0.098, 0.44], facecolor="none", zorder=20)
        ax_dock.set_xlim(0, 1)
        ax_dock.set_ylim(0, 1)
        ax_dock.axis("off")
        ax_dock.add_patch(FancyBboxPatch(
            (0.02, 0.02), 0.96, 0.96,
            boxstyle="round,pad=0.02,rounding_size=0.08",
            facecolor="#F5F5F7", edgecolor=MAC_BORDER, linewidth=1.1, alpha=0.92
        ))

        specs = [
            ("Pas +1s", lambda: self.avancer_un_pas(), "#FFFFFF", MAC_TEXT),
            ("Play / Pause", self._toggle_play, MAC_BLUE, "#FFFFFF"),
            ("Feu (FNAC PH)", self._lancer_feu, MAC_RED, "#FFFFFF"),
            ("Mode PMR : OFF", self._toggle_pmr, "#FFFFFF", MAC_TEXT),
            ("Recentrer", self._recentrer_vue, "#FFFFFF", MAC_TEXT),
            ("Réinitialiser", self._reset, "#FFFFFF", MAC_TEXT),
        ]

        y_depart = 0.815
        pas_y = 0.068
        for idx, (label, cb, bg, fg) in enumerate(specs):
            rect = [0.034, y_depart - idx * pas_y, 0.086, 0.052]
            ax_b = self.fig.add_axes(rect, facecolor="none", zorder=25)
            btn = MacButton(ax_b, label, cb, bg=bg, fg=fg)
            if "PMR" in label:
                self.btn_pmr = btn
            self.boutons.append(btn)

        # Deux boutons ronds flottants + et - en bas à droite de la zone de carte
        ax_plus = self.fig.add_axes([0.715, 0.130, 0.042, 0.065], facecolor="none", zorder=30)
        ax_moins = self.fig.add_axes([0.715, 0.055, 0.042, 0.065], facecolor="none", zorder=30)

        btn_plus = MacButton(ax_plus, "+", lambda: self._zoom_bouton(0.80), bg="#FFFFFF", fg=MAC_TEXT, rond=True)
        btn_moins = MacButton(ax_moins, "−", lambda: self._zoom_bouton(1.25), bg="#FFFFFF", fg=MAC_TEXT, rond=True)
        self.boutons.extend([btn_plus, btn_moins])

    def _zoom_bouton(self, facteur: float):
        x0, x1 = self.ax.get_xlim()
        y0, y1 = self.ax.get_ylim()
        cx, cy = (x0 + x1) / 2.0, (y0 + y1) / 2.0
        demi_l = ((x1 - x0) * facteur) / 2.0
        demi_h = ((y1 - y0) * facteur) / 2.0
        self.xlim_courant = (cx - demi_l, cx + demi_l)
        self.ylim_courant = (cy - demi_h, cy + demi_h)
        self.ax.set_xlim(self.xlim_courant)
        self.ax.set_ylim(self.ylim_courant)
        self.fig.canvas.draw_idle()

    def _recentrer_vue(self):
        self.xlim_courant = (-13.2, 12.2)
        self.ylim_courant = (-9.2, 10.2)
        self.ax.set_xlim(self.xlim_courant)
        self.ax.set_ylim(self.ylim_courant)
        self.fig.canvas.draw_idle()

    def _on_scroll(self, event):
        if event.inaxes != self.ax or event.xdata is None or event.ydata is None:
            return
        facteur = 0.82 if event.button == "up" else 1.22
        x0, x1 = self.ax.get_xlim()
        y0, y1 = self.ax.get_ylim()

        nouvelle_largeur = (x1 - x0) * facteur
        nouvelle_hauteur = (y1 - y0) * facteur
        rel_x = (event.xdata - x0) / (x1 - x0)
        rel_y = (event.ydata - y0) / (y1 - y0)

        self.xlim_courant = (event.xdata - nouvelle_largeur * rel_x, event.xdata + nouvelle_largeur * (1 - rel_x))
        self.ylim_courant = (event.ydata - nouvelle_hauteur * rel_y, event.ydata + nouvelle_hauteur * (1 - rel_y))
        self.ax.set_xlim(self.xlim_courant)
        self.ax.set_ylim(self.ylim_courant)
        self.fig.canvas.draw_idle()

    def _on_press(self, event):
        if event.button != 1:
            return
        for btn in self.boutons:
            if btn.contient(event):
                btn.callback()
                return

        if event.inaxes == self.ax and event.xdata is not None:
            self.pan_actif = True
            self.pan_debut = (event.xdata, event.ydata)

    def _on_release(self, _):
        self.pan_actif = False
        self.pan_debut = None

    def _on_motion(self, event):
        besoin_redraw_boutons = False
        for btn in self.boutons:
            survol = btn.contient(event)
            btn.set_hover(survol)
            besoin_redraw_boutons = True

        if event.inaxes != self.ax or event.xdata is None or event.ydata is None:
            if self.noeud_survole is not None:
                self.noeud_survole = None
                self.dessiner()
            elif besoin_redraw_boutons:
                self.fig.canvas.draw_idle()
            return

        if self.pan_actif and self.pan_debut is not None:
            dx = event.xdata - self.pan_debut[0]
            dy = event.ydata - self.pan_debut[1]
            x0, x1 = self.ax.get_xlim()
            y0, y1 = self.ax.get_ylim()
            self.xlim_courant = (x0 - dx, x1 - dx)
            self.ylim_courant = (y0 - dy, y1 - dy)
            self.ax.set_xlim(self.xlim_courant)
            self.ax.set_ylim(self.ylim_courant)
            self.fig.canvas.draw_idle()
            return

        x0, x1 = self.ax.get_xlim()
        seuil_detection = (x1 - x0) * 0.025
        plus_proche = None
        dist_min = seuil_detection

        for nid, (nx_pos, ny_pos) in self.pos.items():
            d = math.hypot(event.xdata - nx_pos, event.ydata - ny_pos)
            if d < dist_min:
                dist_min = d
                plus_proche = nid

        if plus_proche != self.noeud_survole:
            self.noeud_survole = plus_proche
            self.dessiner()
        elif besoin_redraw_boutons:
            self.fig.canvas.draw_idle()

    def _toggle_play(self):
        self.en_cours = not self.en_cours
        if self.en_cours:
            self.timer.start()
        else:
            self.timer.stop()

    def _tick_auto(self):
        if self.en_cours:
            self.avancer_un_pas()

    def _lancer_feu(self):
        if not self.foyers:
            self.foyers = declencher_incendie(self.G, ["PH_L0_MAG_FNAC"])
            self.mode = "evacuation"
            self.dessiner()

    def _toggle_pmr(self):
        self.pmr = not self.pmr
        self.btn_pmr.set_text(f"Mode PMR : {'ON' if self.pmr else 'OFF'}")
        self.fig.canvas.draw_idle()

    def _reset(self):
        self.en_cours = False
        self.timer.stop()
        self.G = charger_graphe(self.chemin_json)
        self.tour = 0
        self.mode = "normal"
        self.foyers = set()
        self.noeud_survole = None
        self.dessiner()

    def avancer_un_pas(self):
        self.tour += 1
        pas_de_simulation_flux(self.G, dt=1.0, mode=self.mode, pmr_uniquement=self.pmr)
        if self.foyers:
            pas_de_simulation_incendie(self.G, self.foyers, tour_actuel=self.tour)
        self.dessiner()

    def _couleur_du_noeud(self, d: dict) -> str:
        if d["statut"] == "bloqué":
            return "#1C1C1E"
        elif d["statut"] == "enfumé":
            return "#636366"
        elif d["type"] == "sortie":
            return MAC_BLUE
        c = couleur_occupation(d["occupation"], d["capacite_max"])
        return {"green": MAC_GREEN, "orange": MAC_ORANGE, "red": MAC_RED}.get(c, "#8E8E93")

    def _dessiner_perimetres_centres(self):
        """Englobe tous les nœuds et arêtes d'un même centre dans un cadre arrondi en pointillés."""
        configs = [
            ("Gare Saint-Lazare", "#007AFF", "#F0F7FF"),
            ("Passage du Havre", "#5856D6", "#F5F4FF"),
        ]
        for nom_centre, couleur_bord, couleur_fond in configs:
            coords = [self.pos[n] for n, d in self.G.nodes(data=True) if d["centre"] == nom_centre]
            if not coords:
                continue
            xs = [c[0] for c in coords]
            ys = [c[1] for c in coords]
            marge_x, marge_y = 0.85, 0.85
            x_min, x_max = min(xs) - marge_x, max(xs) + marge_x
            y_min, y_max = min(ys) - marge_y, max(ys) + marge_y

            cadre = FancyBboxPatch(
                (x_min, y_min),
                x_max - x_min,
                y_max - y_min,
                boxstyle="round,pad=0.1,rounding_size=0.5",
                facecolor=couleur_fond,
                edgecolor=couleur_bord,
                linestyle="--",
                linewidth=1.6,
                alpha=0.65,
                zorder=0,
            )
            self.ax.add_patch(cadre)
            self.ax.text(
                (x_min + x_max) / 2.0,
                y_max + 0.35,
                nom_centre.upper(),
                ha="center",
                va="bottom",
                fontsize=10.5,
                fontweight="bold",
                color=couleur_bord,
            )

    def dessiner(self):
        self.ax.clear()
        for spine in self.ax.spines.values():
            spine.set_edgecolor(MAC_BORDER)
            spine.set_linewidth(1.0)

        # 1. Cadres en pointillés autour de chaque centre commercial
        self._dessiner_perimetres_centres()

        # 2. Arêtes (couloirs libres en vert, flux actif en rouge, enfumé en gris, bloqué en noir)
        groupes_aretes = {"libre": [], "flux": [], "enfumé": [], "bloqué": []}
        for u, v, d in self.G.edges(data=True):
            if d["statut"] == "bloqué":
                groupes_aretes["bloqué"].append((u, v))
            elif d["statut"] == "enfumé":
                groupes_aretes["enfumé"].append((u, v))
            elif d["flux"] > 0:
                groupes_aretes["flux"].append((u, v))
            else:
                groupes_aretes["libre"].append((u, v))

        nx.draw_networkx_edges(
            self.G, self.pos, edgelist=groupes_aretes["libre"], ax=self.ax,
            edge_color=MAC_GREEN, width=1.3, arrows=False, alpha=0.65
        )
        nx.draw_networkx_edges(
            self.G, self.pos, edgelist=groupes_aretes["flux"], ax=self.ax,
            edge_color=MAC_RED, width=2.4, arrows=False, alpha=0.9
        )
        nx.draw_networkx_edges(
            self.G, self.pos, edgelist=groupes_aretes["enfumé"], ax=self.ax,
            edge_color="#636366", width=2.0, arrows=False, alpha=0.85
        )
        nx.draw_networkx_edges(
            self.G, self.pos, edgelist=groupes_aretes["bloqué"], ax=self.ax,
            edge_color="#1C1C1E", style="dashed", width=1.8, arrows=False, alpha=0.85
        )

        # 3. Nœuds par symbole (forme distincte selon le type)
        formes = {"sortie": "^", "magasin": "s", "carrefour": "o", "sanitaire": "D"}
        for type_noeud, symbole in formes.items():
            sous_liste = [n for n, d in self.G.nodes(data=True) if d["type"] == type_noeud]
            if not sous_liste:
                continue

            couleurs = [self._couleur_du_noeud(self.G.nodes[n]) for n in sous_liste]
            tailles = [
                780 if n == self.noeud_survole else (235 if type_noeud in ("sortie", "magasin") else 135)
                for n in sous_liste
            ]
            bordures = ["#FFD60A" if n == self.noeud_survole else "#FFFFFF" for n in sous_liste]
            epaisseur_bord = [2.8 if n == self.noeud_survole else 0.9 for n in sous_liste]

            nx.draw_networkx_nodes(
                self.G,
                self.pos,
                nodelist=sous_liste,
                ax=self.ax,
                node_shape=symbole,
                node_color=couleurs,
                node_size=tailles,
                edgecolors=bordures,
                linewidths=epaisseur_bord,
            )

        # 4. Étiquettes compactes sur les nœuds
        labels = {
            n: f"{d['id'].split('_')[-1]}\n{d['occupation']}/{d['capacite_max']}"
            for n, d in self.G.nodes(data=True)
        }
        nx.draw_networkx_labels(self.G, self.pos, labels=labels, ax=self.ax, font_size=5.8, font_color=MAC_TEXT)

        # 5. Infobulle style macOS au survol de la souris
        if self.noeud_survole and self.noeud_survole in self.G:
            d = self.G.nodes[self.noeud_survole]
            nx_pos, ny_pos = self.pos[self.noeud_survole]
            tau_pct = int(round((d["occupation"] / d["capacite_max"]) * 100)) if d["capacite_max"] > 0 else 0
            texte_info = (
                f"{d.get('nom', d['id'])}  ({d['type'].capitalize()})\n"
                f"Centre : {d['centre']}  •  Étage {d['etage']}\n"
                f"Occupation : {d['occupation']}/{d['capacite_max']} ({tau_pct}%)  •  Statut : {d['statut']}\n"
                f"Fumée : {d['niveau_fumee']}%  •  Capteur : {'Oui' if d['capteur_fumee'] else 'Non'}"
            )
            self.ax.annotate(
                texte_info,
                xy=(nx_pos, ny_pos),
                xytext=(16, 18),
                textcoords="offset points",
                fontsize=8.5,
                fontweight="medium",
                color=MAC_TEXT,
                bbox=dict(boxstyle="round,pad=0.55,rounding_size=0.4", fc="#FFFFFF", ec=MAC_BORDER, lw=1.2, alpha=0.97),
                zorder=25,
            )

        # 6. Bandeau d'alerte FEU bien visible en haut lorsque le mode feu est activé
        if self.foyers:
            self.ax.text(
                0.5, 0.968,
                "ALERTE FEU — ÉVACUATION EN COURS",
                transform=self.ax.transAxes,
                ha="center", va="top",
                fontsize=12, fontweight="bold", color="#FFFFFF",
                bbox=dict(boxstyle="round,pad=0.45,rounding_size=0.4", fc=MAC_RED, ec="#B30000", lw=1.5),
                zorder=30,
            )

        # 7. Repères discrets des étages à gauche (décalés à droite de la barre de boutons flottants)
        for etage in (1, 0, -1):
            self.ax.text(-10.8, etage * 6.4 + 0.9, f"Niveau {etage}", fontsize=8.5, color=MAC_SUBTEXT, rotation=90, va="center")

        restants = sum(d["occupation"] for _, d in self.G.nodes(data=True))
        etat_titre = "ALERTE FEU" if self.foyers else f"Mode : {self.mode.upper()}"
        self.titre_barre.set_text(
            f"Zone Commerciale Saint-Lazare — Passage du Havre   |   t = {self.tour}s   |   {etat_titre}   |   Occupants : {restants}"
        )
        self.titre_barre.set_color(MAC_RED if self.foyers else MAC_TEXT)

        self.ax.set_xticks([])
        self.ax.set_yticks([])
        self.ax.set_xlim(self.xlim_courant)
        self.ax.set_ylim(self.ylim_courant)
        self.fig.canvas.draw_idle()


if __name__ == "__main__":
    SimulationApp()