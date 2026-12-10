# Simulation de Zone Commerciale — Saint-Lazare · Passage du Havre

POUR LANCER : 

```bash
python3 lancer.py
```

Projet combinant un **moteur de simulation en Python (`networkx`)** et une **interface graphique interactive en React / TypeScript / SVG**.

## Architecture du projet

- `lancer.py` : **lanceur Python en local** (aucun besoin de Node.js ni Express une fois `dist/` compilé) — sert l'interface et appelle directement le moteur Python
- `python/` : moteur de simulation Python d'origine
  - `graph.py` : chargement et validation du graphe orienté (`nx.DiGraph`)
  - `flux.py` : calcul des plus courts chemins Dijkstra multi-sources et simulation du flux de personnes
  - `incendie.py` : automate cellulaire de diffusion de fumée, détection avec/sans capteur et blocage
  - `proprietes.py` : graphe des propriétés $G_P$, points d'articulation et graphe réduit ($G_P$ orienté)
  - `test_projet.py` : suite des 5 tests unitaires `unittest`
  - `worker.py` : pont JSON unifié appelé par `lancer.py` (et par `server.ts` en mode dev)
- `dist/` : interface React/SVG compilée prête à être servie directement par `lancer.py`
- `src/` : code source de l'interface graphique React + Tailwind + SVG
- `server.ts` : passerelle Express utilisée uniquement si vous modifiez l'interface en développement (`npm run dev`)

---


### Prérequis
- **Python 3.10+** (aucune installation Node.js requise si le dossier `dist/` est présent)

### 1. Installer la bibliothèque Python (optionnel : un exemplaire local est déjà inclus dans `python/python_packages`)

```bash
pip install -r python/requirements.txt
```

## Installer séparément les paquet demandé mathlib et netwokx avec ces commandes dans votre terminal. 

python -m pip install networkx 
python -m pip install matplotlib

### 2. Démarrer l'application complète

```bash
python3 lancer.py
```

Le script démarre sur `http://127.0.0.1:8000` et ouvre automatiquement votre navigateur.

*(L'interface déjà compilée est incluse dans `python/ui_build/`, donc aucune installation de Node.js ou `npm` n'est nécessaire en local.)*

---

Si jamais le fichier build est introuvable 

```bash
npm install
```

Puis ouvrez **http://localhost:3000**.

## Exécuter les scripts Python seuls en ligne de commande (optionnel)

```bash
cd python
python3 graph.py
python3 flux.py
python3 incendie.py
python3 proprietes.py
python3 test_projet.py
```
