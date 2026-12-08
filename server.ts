// Importe Express pour exposer les routes API et servir l'interface web sur le port 3000
import express, { Request, Response } from 'express';
// Importe spawn pour exécuter le worker Python sans passer par un shell
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
// Importe fs, path, readline et fileURLToPath pour résoudre les chemins et lire stdout ligne par ligne
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

// Résout le répertoire racine du projet de façon compatible ESM
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PYTHON_DIR = path.resolve(__dirname, 'python');
const WORKER_PATH = path.resolve(PYTHON_DIR, 'worker.py');
const DIST_DIR = path.resolve(__dirname, 'dist');

// Vérifie que le script worker.py reste strictement confiné dans le dossier python/
if (!WORKER_PATH.startsWith(PYTHON_DIR + path.sep)) {
  throw new Error('Chemin du worker Python invalide');
}

// Type d'une requête en attente de réponse du worker Python
interface PendingRequest {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

// Gère un processus Python persistant communiquant en JSON ligne par ligne (NDJSON)
class PythonWorkerBridge {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private pending = new Map<string, PendingRequest>();
  private nextId = 1;
  private pythonCmd: string = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');

  // Démarre le processus Python si nécessaire et branche les écouteurs stdout/stderr
  private ensureStarted(): ChildProcessWithoutNullStreams {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return this.proc;
    }

    const proc = spawn(this.pythonCmd, ['-u', WORKER_PATH], {
      cwd: PYTHON_DIR,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });

    this.proc = proc;
    this.rl = readline.createInterface({ input: proc.stdout });

    // Chaque ligne reçue sur stdout correspond à la réponse d'une requête reqId
    this.rl.on('line', (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const parsed = JSON.parse(trimmed) as { reqId?: string; ok?: boolean; data?: unknown; error?: string };
        const reqId = parsed.reqId;
        if (!reqId) return;
        const entry = this.pending.get(reqId);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pending.delete(reqId);
        if (parsed.ok) {
          entry.resolve(parsed.data);
        } else {
          entry.reject(new Error(parsed.error || 'Erreur moteur Python'));
        }
      } catch {
        // Ignore toute ligne non JSON éventuelle
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) {
        console.error('[Python worker stderr]', msg);
      }
    });

    // Bascule automatiquement sur "python" si "python3" est introuvable (ex. Windows)
    proc.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT' && this.pythonCmd === 'python3') {
        this.pythonCmd = 'python';
      }
      this.cleanupPending(new Error('Impossible de démarrer Python'));
    });

    proc.on('exit', () => {
      this.proc = null;
      this.rl?.close();
      this.rl = null;
      this.cleanupPending(new Error('Le processus Python s’est arrêté'));
    });

    return proc;
  }

  // Rejette proprement les requêtes encore en attente si le worker s'arrête
  private cleanupPending(err: Error) {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }

  // Envoie une commande JSON au worker Python et attend sa réponse
  call(payload: Record<string, unknown>): Promise<unknown> {
    const proc = this.ensureStarted();
    const reqId = String(this.nextId++);
    const body = JSON.stringify({ ...payload, reqId }) + '\n';

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error('Délai d’attente dépassé pour Python'));
      }, 15000);

      this.pending.set(reqId, { resolve, reject, timer });
      proc.stdin.write(body, 'utf8');
    });
  }

  // Ferme proprement le processus Python à l'arrêt du serveur
  shutdown() {
    this.cleanupPending(new Error('Arrêt du serveur'));
    if (this.proc && !this.proc.killed) {
      this.proc.kill();
    }
  }
}

// Nettoie et valide un identifiant de session fourni par le client
function parseSessionId(raw: unknown): string {
  if (typeof raw === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(raw)) {
    return raw;
  }
  return 'default';
}

// Valide les options de simulation (mode, pmr, fluxEntrant, fireParams)
function parseConfigFields(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (body.mode === 'normal' || body.mode === 'evacuation') {
    out.mode = body.mode;
  }
  if (typeof body.pmr === 'boolean') {
    out.pmr = body.pmr;
  }
  if (typeof body.fluxEntrant === 'number' && Number.isFinite(body.fluxEntrant)) {
    out.fluxEntrant = Math.max(0, Math.min(50, Math.round(body.fluxEntrant)));
  }
  if (body.fireParams && typeof body.fireParams === 'object' && !Array.isArray(body.fireParams)) {
    const fp = body.fireParams as Record<string, unknown>;
    const cleanFp: Record<string, number> = {};
    if (typeof fp.alpha === 'number' && Number.isFinite(fp.alpha)) {
      cleanFp.alpha = Math.max(0.01, Math.min(0.99, fp.alpha));
    }
    if (typeof fp.theta1 === 'number' && Number.isFinite(fp.theta1)) {
      cleanFp.theta1 = Math.max(1, Math.min(99, fp.theta1));
    }
    if (typeof fp.theta2 === 'number' && Number.isFinite(fp.theta2)) {
      cleanFp.theta2 = Math.max(1, Math.min(100, fp.theta2));
    }
    if (typeof fp.retardSansCapteur === 'number' && Number.isFinite(fp.retardSansCapteur)) {
      cleanFp.retardSansCapteur = Math.max(0, Math.min(10, Math.round(fp.retardSansCapteur)));
    }
    if (Object.keys(cleanFp).length > 0) {
      out.fireParams = cleanFp;
    }
  }
  return out;
}

async function startServer() {
  const app = express();
  const bridge = new PythonWorkerBridge();

  // Limite la taille des requêtes JSON entrantes
  app.use(express.json({ limit: '64kb' }));

  // Initialise ou récupère l'état de la simulation Python
  app.post('/api/sim/init', async (req: Request, res: Response) => {
    try {
      const sessionId = parseSessionId(req.body?.sessionId);
      const data = await bridge.call({ action: 'init', sessionId });
      res.json(data);
    } catch (err) {
      console.error('/api/sim/init error:', err);
      res.status(500).json({ error: 'Erreur lors de l’initialisation Python' });
    }
  });

  // Réinitialise complètement la simulation Python
  app.post('/api/sim/reset', async (req: Request, res: Response) => {
    try {
      const sessionId = parseSessionId(req.body?.sessionId);
      const data = await bridge.call({ action: 'reset', sessionId });
      res.json(data);
    } catch (err) {
      console.error('/api/sim/reset error:', err);
      res.status(500).json({ error: 'Erreur lors de la réinitialisation Python' });
    }
  });

  // Met à jour la configuration (mode, PMR, flux entrant, paramètres incendie)
  app.post('/api/sim/config', async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const sessionId = parseSessionId(body.sessionId);
      const config = parseConfigFields(body);
      const data = await bridge.call({ action: 'config', sessionId, ...config });
      res.json(data);
    } catch (err) {
      console.error('/api/sim/config error:', err);
      res.status(500).json({ error: 'Erreur lors de la mise à jour de configuration Python' });
    }
  });

  // Avance la simulation d'un pas de temps discret dans Python
  app.post('/api/sim/step', async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const sessionId = parseSessionId(body.sessionId);
      const config = parseConfigFields(body);
      const data = await bridge.call({ action: 'step', sessionId, ...config });
      res.json(data);
    } catch (err) {
      console.error('/api/sim/step error:', err);
      res.status(500).json({ error: 'Erreur lors du calcul du pas Python' });
    }
  });

  // Déclenche un foyer d'incendie sur un ou plusieurs nœuds dans Python
  app.post('/api/sim/fire', async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const sessionId = parseSessionId(body.sessionId);
      const rawIds = Array.isArray(body.nodeIds) ? body.nodeIds : [];
      const nodeIds = rawIds
        .filter((id): id is string => typeof id === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(id))
        .slice(0, 20);
      const data = await bridge.call({ action: 'fire', sessionId, nodeIds });
      res.json(data);
    } catch (err) {
      console.error('/api/sim/fire error:', err);
      res.status(500).json({ error: 'Erreur lors du déclenchement d’incendie Python' });
    }
  });

  // Retourne l'analyse du graphe des propriétés calculée par python/proprietes.py (NetworkX)
  app.get('/api/properties', async (_req: Request, res: Response) => {
    try {
      const data = await bridge.call({ action: 'properties' });
      res.json(data);
    } catch (err) {
      console.error('/api/properties error:', err);
      res.status(500).json({ error: 'Erreur lors de l’analyse Python des propriétés' });
    }
  });

  // Exécute la suite unittest python/test_projet.py et retourne les 5 résultats
  app.post('/api/tests/run', async (_req: Request, res: Response) => {
    try {
      const data = await bridge.call({ action: 'tests' });
      res.json(data);
    } catch (err) {
      console.error('/api/tests/run error:', err);
      res.status(500).json({ error: 'Erreur lors de l’exécution des tests Python' });
    }
  });

  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(path.join(DIST_DIR, 'index.html')));

  if (!isProd) {
    // En développement, monte Vite en middleware pour servir React/TS/Tailwind avec /api
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // En production, sert le bundle compilé dans dist/
    app.use(express.static(DIST_DIR));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  const PORT = 3000;
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Serveur simulation Python + React prêt sur http://localhost:${PORT}`);
  });

  // Ferme proprement le worker Python lors des signaux d'arrêt
  const shutdown = () => {
    bridge.shutdown();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Échec du démarrage serveur:', err);
  process.exit(1);
});
