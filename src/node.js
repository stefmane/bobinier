// Ouverture de la base côté serveur (Node 22.9+, SQLite intégré).
import { DatabaseSync } from 'node:sqlite';
import { initialiser } from './service.js';
export { remplirDemo, ErreurMetier, SLOTS, gParMetre } from './service.js';

export function ouvrir(chemin = ':memory:') {
  const db = new DatabaseSync(chemin);
  if (chemin !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  return initialiser(db);
}
