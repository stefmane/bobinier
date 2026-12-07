// Bobinier sur Android : la même logique que le serveur, mais la base SQLite tourne dans le téléphone
// (WebAssembly) et elle est sauvegardée dans le stockage privé de l'appli.
import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { App } from '@capacitor/app';
import { initialiser, remplirDemo, ErreurMetier } from '../src/service.js';
import { creerRouteur } from '../src/routeur.js';

const FICHIER = 'bobinier.sqlite';
const natif = Capacitor.isNativePlatform();

// ---------- stockage du fichier de base ----------
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const deB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const idb = () => new Promise((ok, ko) => {
  const r = indexedDB.open('bobinier', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('f');
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
const stockage = {
  async lire() {
    if (natif) {
      try { return deB64((await Filesystem.readFile({ path: FICHIER, directory: Directory.Data })).data); } catch { return null; }
    }
    const db = await idb();
    return new Promise(ok => { const r = db.transaction('f').objectStore('f').get(FICHIER); r.onsuccess = () => ok(r.result ?? null); r.onerror = () => ok(null); });
  },
  async ecrire(u8) {
    if (natif) return Filesystem.writeFile({ path: FICHIER, directory: Directory.Data, data: b64(u8) });
    const db = await idb();
    return new Promise((ok, ko) => { const t = db.transaction('f', 'readwrite'); t.objectStore('f').put(u8, FICHIER); t.oncomplete = ok; t.onerror = () => ko(t.error); });
  }
};

// ---------- adaptateur : sql.js présenté comme node:sqlite (exec, prepare().get/all/run) ----------
const valeurs = a => a.map(v => v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
function adapter(sql) {
  return {
    exec: q => sql.exec(q),
    prepare: q => ({
      get: (...a) => { const st = sql.prepare(q); try { st.bind(valeurs(a)); return st.step() ? st.getAsObject() : undefined; } finally { st.free(); } },
      all: (...a) => { const st = sql.prepare(q); const out = []; try { st.bind(valeurs(a)); while (st.step()) out.push(st.getAsObject()); return out; } finally { st.free(); } },
      run: (...a) => { sql.run(q, valeurs(a)); return { lastInsertRowid: sql.exec('SELECT last_insert_rowid()')[0].values[0][0], changes: sql.getRowsModified() }; }
    })
  };
}

// ---------- démarrage ----------
const pret = (async () => {
  const SQL = await initSqlJs({ locateFile: f => f });
  const octets = await stockage.lire();
  const sql = new SQL.Database(octets ?? undefined);
  const svc = initialiser(adapter(sql));
  let minuterie = null, enCours = Promise.resolve();
  const sauver = () => {
    clearTimeout(minuterie);
    minuterie = setTimeout(() => {
      enCours = enCours.then(async () => {
        const data = sql.export();                 // sql.js rouvre la base : on remet la clé étrangère
        sql.exec('PRAGMA foreign_keys = ON;');
        await stockage.ecrire(data);
      }).catch(e => console.error('Sauvegarde impossible', e));
    }, 150);
  };
  svc.surChangement(() => { sauver(); window.dispatchEvent(new Event('bobinier-change')); });
  if (!octets) sauver();
  const routeur = creerRouteur({ svc, statutImprimante: () => ({ mode: 'telephone' }) });
  return { svc, routeur, sql, sauverMaintenant: async () => { clearTimeout(minuterie); await enCours; await stockage.ecrire(sql.export()); sql.exec('PRAGMA foreign_keys = ON;'); } };
})();

// L'interface appelle cette fonction à la place de fetch('/api/…').
window.bobinierApi = async (methode, url, corps, brut) => {
  const { svc, routeur } = await pret;
  try {
    if (methode === 'POST' && url === '/api/demo') { if (!svc.etat().bobines.length) remplirDemo(svc); return { ok: true }; }
    const ctx = {
      json: async () => corps === undefined ? {} : (brut ? JSON.parse(new TextDecoder().decode(new Uint8Array(corps))) : JSON.parse(JSON.stringify(corps))),
      brut: async () => new Uint8Array(corps)
    };
    const r = await routeur(methode, url, ctx);
    if (!r.trouve) throw new Error('Action inconnue');
    return JSON.parse(JSON.stringify(r.resultat));
  } catch (e) {
    if (e instanceof ErreurMetier) throw new Error(e.message);
    console.error(e); throw new Error(e.message || 'Erreur');
  }
};

// Sauvegarde : fichier JSON partagé via Android (Drive, Gmail, Fichiers…), ou téléchargé dans un navigateur.
window.bobinierExporter = async () => {
  const { svc } = await pret;
  const nom = `bobinier-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
  const json = JSON.stringify(svc.exporter(), null, 1);
  if (natif) {
    const f = await Filesystem.writeFile({ path: nom, directory: Directory.Cache, data: json, encoding: Encoding.UTF8 });
    await Share.share({ title: 'Sauvegarde Bobinier', files: [f.uri], dialogTitle: 'Enregistrer la sauvegarde' });
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = nom; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

// Bouton « retour » d'Android : ferme la fenêtre ouverte au lieu de quitter l'appli.
if (natif) {
  App.addListener('backButton', () => {
    const ov = document.getElementById('ov');
    if (ov && ov.classList.contains('on')) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    else App.exitApp();
  });
  App.addListener('pause', () => pret.then(p => p.sauverMaintenant()).catch(() => {}));
}
window.bobinierPret = pret.then(() => true);
