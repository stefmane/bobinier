// Serveur Bobinier : interface web + API, un seul processus, une base SQLite dans un fichier.
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ouvrir, remplirDemo, ErreurMetier } from './node.js';
import { PontBambu } from './bambu.js';
import { creerRouteur } from './routeur.js';

const here = dirname(fileURLToPath(import.meta.url));
const env = process.env;

export function creerApp({ svc, pont = null }) {
  const clients = new Set();
  const diffuser = type => { for (const r of clients) r.write(`data: ${JSON.stringify({ type })}\n\n`); };
  svc.surChangement(diffuser);
  const statutImprimante = () => pont ? pont.statut() : { connecte: false, configuree: false };
  const page = () => readFileSync(join(here, '..', 'public', 'index.html'));

  const lireCorps = (req, max = 1e6) => new Promise((ok, ko) => {
    const morceaux = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > max) { ko(new ErreurMetier('Envoi trop gros', 413)); req.destroy(); } else morceaux.push(c); });
    req.on('end', () => ok(Buffer.concat(morceaux)));
    req.on('error', ko);
  });
  const json = async req => { const b = await lireCorps(req); if (!b.length) return {}; try { return JSON.parse(b); } catch { throw new ErreurMetier('JSON invalide'); } };

  const router = creerRouteur({ svc, statutImprimante });

  const serveur = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local');
    const envoyer = (code, corps, type = 'application/json; charset=utf-8') => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(type.startsWith('application/json') ? JSON.stringify(corps) : corps);
    };
    try {
      // Protection contre les requêtes envoyées par un autre site ouvert dans le navigateur (CSRF) :
      // toute écriture doit être en JSON ou en binaire (le navigateur exige alors l'accord du serveur,
      // jamais donné ici), et si l'origine est indiquée, elle doit être celle de Bobinier.
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
        if (type !== 'application/json' && type !== 'application/octet-stream') return envoyer(415, { erreur: 'Type de contenu refusé' });
        const origine = req.headers.origin;
        if (origine && origine !== 'null' && new URL(origine).host !== req.headers.host) return envoyer(403, { erreur: 'Origine refusée' });
        if (origine === 'null') return envoyer(403, { erreur: 'Origine refusée' });
      }
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) return envoyer(200, page(), 'text/html; charset=utf-8');
      const statiques = { '/logo.svg': 'image/svg+xml', '/manifest.webmanifest': 'application/manifest+json' };
      if (req.method === 'GET' && statiques[url.pathname]) return envoyer(200, readFileSync(join(here, '..', 'public', url.pathname.slice(1))), statiques[url.pathname]);
      if (req.method === 'GET' && url.pathname === '/api/flux') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write('retry: 3000\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
      }
      const ctx = { json: () => json(req), brut: max => lireCorps(req, max) };
      const r = await router(req.method, url.pathname, ctx);
      if (r.trouve) return envoyer(200, r.resultat);
      envoyer(404, { erreur: 'Introuvable' });
    } catch (e) {
      if (e instanceof ErreurMetier) return envoyer(e.status, { erreur: e.message });
      console.error(e); envoyer(500, { erreur: 'Erreur interne' });
    }
  });
  return { serveur, diffuser, clients };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dossier = env.BOBINIER_DATA ?? join(here, '..', 'data');
  mkdirSync(dossier, { recursive: true });
  const svc = ouvrir(join(dossier, 'bobinier.sqlite'));
  if ((env.DEMO === '1' || process.argv.includes('--demo')) && svc.etat().bobines.length === 0) remplirDemo(svc);
  let pont = null, app;
  if ((env.BAMBU_HOTE || env.BAMBU_URL) && env.BAMBU_SERIE && env.BAMBU_CODE) {
    pont = new PontBambu({ hote: env.BAMBU_HOTE, url: env.BAMBU_URL, serie: env.BAMBU_SERIE, code: env.BAMBU_CODE, svc,
      surStatut: () => app?.diffuser('imprimante') }).demarrer();
  } else console.log("Imprimante non configurée : renseignez BAMBU_HOTE, BAMBU_SERIE et BAMBU_CODE (voir .env.example).");
  app = creerApp({ svc, pont });
  const port = Number(env.PORT ?? 7920);
  app.serveur.listen(port, env.HOTE ?? '0.0.0.0', async () => {
    const { networkInterfaces } = await import('node:os');
    const ips = Object.values(networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
    console.log(`Bobinier prêt : http://localhost:${port}`);
    for (const ip of ips) console.log(`Depuis le téléphone (même Wi-Fi) : http://${ip}:${port}`);
    console.log('Laissez cette fenêtre ouverte. Pour arrêter : fermez-la.');
  });
  const fin = async () => { await pont?.arreter(); process.exit(0); };
  process.on('SIGINT', fin); process.on('SIGTERM', fin);
}
