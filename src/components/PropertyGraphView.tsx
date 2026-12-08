// Importe React et les hooks d'état et d'effet pour charger l'analyse Python
import React, { useEffect, useState } from 'react';
// Importe le client API appelant python/proprietes.py (NetworkX)
import { fetchPythonProperties } from '../api/pythonEngine';
// Importe le type du résultat d'analyse des propriétés
import { PropertyAnalysisResult } from '../simulation/types';

// Coordonnées fixes des 5 centres commerciaux pour un tracé lisible des deux graphes
const CENTRE_POS_UNDIRECTED: Record<string, { x: number; y: number }> = {
  'Westfield Forum des Halles': { x: 140, y: 110 },
  'Passage du Havre': { x: 320, y: 110 },
  'Gare Saint-Lazare': { x: 500, y: 110 },
  'Bercy Village': { x: 680, y: 110 },
  'Italie Deux': { x: 410, y: 245 },
};

// Palette de couleurs attribuée à chaque groupe propriétaire
const OWNER_COLORS: Record<string, string> = {
  Altarea: '#0284C7',
  Eurocommercial: '#059669',
  URW: '#7C3AED',
  Hammerson: '#D97706',
};

// Composant affichant l'analyse complète de G_P et G_P⃗ calculée par python/proprietes.py
export const PropertyGraphView: React.FC = () => {
  const [analysis, setAnalysis] = useState<PropertyAnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Charge les résultats NetworkX depuis le backend Python à l'ouverture de l'onglet
  useEffect(() => {
    let active = true;
    fetchPythonProperties()
      .then((res) => {
        if (active) setAnalysis(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Erreur de chargement Python');
      });
    return () => {
      active = false;
    };
  }, []);

  if (error) {
    return (
      <div className="max-w-3xl mx-auto bg-white border border-red-200 rounded-xl p-6 text-sm text-red-700">
        Impossible de récupérer l&apos;analyse Python (`proprietes.py`) : {error}
      </div>
    );
  }

  if (!analysis) {
    return (
      <div className="max-w-7xl mx-auto bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-600">
        Exécution de <span className="font-mono">python/proprietes.py</span> (NetworkX)…
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto w-full space-y-6">
      {/* Cartes de synthèse des 4 questions de la Section 4 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Connexité de G_P</div>
          <div className="text-lg font-semibold text-slate-900 mt-1">
            {analysis.isConnected ? 'Connexe' : 'Non connexe'}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {analysis.connectedComponents.length} composantes connexes
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Points d&apos;articulation</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {analysis.articulationPoints.length}
          </div>
          <div className="text-xs text-slate-500 mt-1 truncate">
            {analysis.articulationPoints.join(' · ') || 'Aucun'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Arêtes / Borne cliques</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {analysis.undirectedEdges.length} / {analysis.cliqueEdgeBound}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            |E_P| ≤ Σ k_p(k_p − 1)/2
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Graphe réduit (CFC)</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {analysis.sccs.length} sommets · DAG
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {analysis.sources.length} sources · {analysis.sinks.length} puits
          </div>
        </div>
      </div>

      {/* Double diagramme SVG : graphe non orienté G_P à gauche et orienté G_P⃗ à droite */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Carte du graphe non orienté G_P */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="mb-3">
            <h2 className="text-base font-semibold text-slate-900">
              Graphe non orienté des propriétés G_P
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Arête entre deux centres si un propriétaire détient une part dans chacun d&apos;eux.
            </p>
          </div>

          <div className="flex-1 bg-slate-50 border border-slate-100 rounded-lg p-2">
            <svg viewBox="0 0 820 310" className="w-full h-full min-h-[260px]">
              {/* Enveloppe de la composante connexe principale (4 centres) */}
              <rect
                x={35}
                y={45}
                width={750}
                height={130}
                rx={14}
                fill="#FFFFFF"
                stroke="#CBD5E1"
                strokeDasharray="5 4"
              />
              <text x={50} y={66} fontSize="11" fill="#64748B" fontWeight="600">
                Composante connexe 1 (4 centres)
              </text>

              {/* Enveloppe de la deuxième composante connexe isolée (Italie Deux) */}
              <rect
                x={280}
                y={195}
                width={260}
                height={95}
                rx={14}
                fill="#FFFFFF"
                stroke="#CBD5E1"
                strokeDasharray="5 4"
              />
              <text x={295} y={215} fontSize="11" fill="#64748B" fontWeight="600">
                Composante 2 (isolée)
              </text>

              {/* Tracé de chaque arête colorée selon le propriétaire commun */}
              {analysis.undirectedEdges.map((e) => {
                const p1 = CENTRE_POS_UNDIRECTED[e.u];
                const p2 = CENTRE_POS_UNDIRECTED[e.v];
                if (!p1 || !p2) return null;
                const color = OWNER_COLORS[e.proprietaire] ?? '#64748B';
                return (
                  <g key={`${e.u}-${e.v}`}>
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke={color}
                      strokeWidth={3}
                    />
                    <text
                      x={(p1.x + p2.x) / 2}
                      y={(p1.y + p2.y) / 2 - 10}
                      textAnchor="middle"
                      fontSize="10.5"
                      fontWeight="600"
                      fill={color}
                    >
                      {e.proprietaire}
                    </text>
                  </g>
                );
              })}

              {/* Tracé des sommets (centres) avec mise en évidence des points d'articulation (PA) */}
              {analysis.centres.map((centre) => {
                const p = CENTRE_POS_UNDIRECTED[centre];
                const isAp = analysis.articulationPoints.includes(centre);
                return (
                  <g key={centre} transform={`translate(${p.x}, ${p.y})`}>
                    <circle
                      r={20}
                      fill={isAp ? '#FEF3C7' : '#FFFFFF'}
                      stroke={isAp ? '#D97706' : '#0F172A'}
                      strokeWidth={isAp ? 2.6 : 1.8}
                    />
                    <text
                      y={34}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="600"
                      fill="#0F172A"
                    >
                      {centre}
                    </text>
                    {isAp && (
                      <text
                        y={4}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill="#B45309"
                      >
                        PA
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Note d'interprétation des points d'articulation */}
          <div className="mt-3 text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
            <span>PA : Point d&apos;articulation ({analysis.articulationPoints.join(', ')})</span>
            <span>·</span>
            <span>Hammerson isole Italie Deux du réseau principal</span>
          </div>
        </section>

        {/* Carte du graphe orienté de contrôle majoritaire G_P⃗ */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="mb-3">
            <h2 className="text-base font-semibold text-slate-900">
              Graphe orienté de contrôle G⃗_P & Graphe réduit
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Arc c₁ → c₂ si un propriétaire majoritaire (&gt; 50%) dans c₁ possède aussi une part dans c₂.
            </p>
          </div>

          <div className="flex-1 bg-slate-50 border border-slate-100 rounded-lg p-2">
            <svg viewBox="0 0 820 310" className="w-full h-full min-h-[260px]">
              {/* Définition de la pointe de flèche orientée */}
              <defs>
                <marker
                  id="arrow-dir"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F172A" />
                </marker>
              </defs>

              {/* Tracé des arcs orientés raccourcis au bord des cercles */}
              {analysis.directedEdges.map((e) => {
                const p1 = CENTRE_POS_UNDIRECTED[e.source];
                const p2 = CENTRE_POS_UNDIRECTED[e.target];
                if (!p1 || !p2) return null;
                const dx = p2.x - p1.x;
                const dy = p2.y - p1.y;
                const dist = Math.hypot(dx, dy);
                const ux = dx / dist;
                const uy = dy / dist;
                const x1 = p1.x + ux * 24;
                const y1 = p1.y + uy * 24;
                const x2 = p2.x - ux * 26;
                const y2 = p2.y - uy * 26;
                const color = OWNER_COLORS[e.proprietaire] ?? '#0F172A';
                return (
                  <g key={`${e.source}->${e.target}`}>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={color}
                      strokeWidth={2.6}
                      markerEnd="url(#arrow-dir)"
                    />
                    <text
                      x={(x1 + x2) / 2}
                      y={(y1 + y2) / 2 - 12}
                      textAnchor="middle"
                      fontSize="10.5"
                      fontWeight="600"
                      fill={color}
                    >
                      {e.proprietaire}
                    </text>
                  </g>
                );
              })}

              {/* Tracé des sommets avec rôle topologique dans le DAG (Source, Interm., Puits, Isolé) */}
              {analysis.centres.map((centre) => {
                const p = CENTRE_POS_UNDIRECTED[centre];
                const hasOut = analysis.directedEdges.some((e) => e.source === centre);
                const hasIn = analysis.directedEdges.some((e) => e.target === centre);
                const role = !hasIn && hasOut ? 'Source' : hasIn && !hasOut ? 'Puits' : !hasIn && !hasOut ? 'Isolé' : 'Interm.';
                return (
                  <g key={centre} transform={`translate(${p.x}, ${p.y})`}>
                    <circle
                      r={20}
                      fill="#FFFFFF"
                      stroke="#0F172A"
                      strokeWidth={1.8}
                    />
                    <text
                      y={4}
                      textAnchor="middle"
                      fontSize="9"
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight="600"
                      fill="#334155"
                    >
                      {role}
                    </text>
                    <text
                      y={34}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="600"
                      fill="#0F172A"
                    >
                      {centre}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Synthèse de la chaîne de contrôle majoritaire observée */}
          <div className="mt-3 text-xs text-slate-600">
            Chaîne de contrôle majoritaire : Westfield (80%) → Passage du Havre (65%) → Gare Saint-Lazare (60%) → Bercy Village.
          </div>
        </section>
      </div>

      {/* Tableau récapitulatif de toutes les participations issues de proprietaire.json */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Relation de propriété R ⊆ P × C (proprietaire.json)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-5 font-semibold">Propriétaire</th>
                <th className="py-2.5 px-5 font-semibold">Centre commercial</th>
                <th className="py-2.5 px-5 font-semibold text-right">Part détenue</th>
                <th className="py-2.5 px-5 font-semibold">Statut dans le centre</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {analysis.proprietes.map((item) => (
                <tr key={`${item.proprietaire}-${item.centre}`} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-5 font-medium text-slate-900">{item.proprietaire}</td>
                  <td className="py-2.5 px-5 text-slate-700">{item.centre}</td>
                  <td className="py-2.5 px-5 font-mono tabular-nums text-right text-slate-900">
                    {(item.part * 100).toFixed(0)}%
                  </td>
                  <td className="py-2.5 px-5 text-slate-600">
                    {item.part > 0.5 ? 'Majoritaire (> 50%)' : 'Minoritaire'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
