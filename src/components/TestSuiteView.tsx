// Importe React et les hooks pour exécuter et afficher les tests Python unittest
import React, { useCallback, useEffect, useState } from 'react';
// Importe les icônes de validation, d'échec et de relance
import { CheckCircle2, Play, XCircle } from 'lucide-react';
// Importe l'appel vers python/test_projet.py
import { runPythonUnitTests } from '../api/pythonEngine';
// Importe le type de résultat de test unitaire
import { UnitTestResult } from '../simulation/types';

// Composant affichant et relançant les 5 tests unittest Python (python/test_projet.py)
export const TestSuiteView: React.FC = () => {
  const [results, setResults] = useState<UnitTestResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Lance la suite Python unittest côté serveur et met à jour les résultats
  const executeTests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await runPythonUnitTests();
      setResults(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur exécution tests Python');
    } finally {
      setLoading(false);
    }
  }, []);

  // Exécute les 5 tests dès l'ouverture de l'onglet
  useEffect(() => {
    void executeTests();
  }, [executeTests]);

  const passedCount = results.filter((r) => r.passed).length;

  return (
    <div className="max-w-5xl mx-auto w-full space-y-5">
      {/* En-tête récapitulatif avec bouton de relance */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Suite de tests unitaires & invariants (python/test_projet.py)
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {loading
              ? 'Exécution de unittest sur le moteur Python (NetworkX)…'
              : `Exécution directe via Python unittest : ${passedCount} / ${results.length} tests validés.`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void executeTests()}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Play className="w-3.5 h-3.5" />
          Relancer les 5 tests
        </button>
      </div>

      {error && (
        <div className="bg-white border border-red-200 rounded-xl p-4 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Liste détaillée de chaque test unitaire avec son statut et son temps d'exécution */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
        {results.map((t) => (
          <div key={t.id} className="p-4 flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              {/* Icône verte si le test réussit, rouge sinon */}
              {t.passed ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-mono text-xs font-semibold text-slate-900">
                  {t.name}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">{t.description}</p>
                <p className="font-mono text-[11px] text-slate-500 mt-1.5">{t.details}</p>
              </div>
            </div>
            {/* Verdict textuel et durée en millisecondes */}
            <div className="text-right shrink-0">
              <div
                className={`text-xs font-semibold ${
                  t.passed ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {t.passed ? 'SUCCÈS' : 'ÉCHEC'}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-400 mt-0.5">
                {t.durationMs.toFixed(2)} ms
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
