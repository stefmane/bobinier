// Logique métier : tout ce qui touche aux bobines passe par ici.
// Poids en grammes. Une bobine garde son poids initial et ce qui a été utilisé ; le restant est calculé.
// Ce fichier ne dépend ni de Node ni du navigateur : il tourne sur le serveur (node:sqlite)
// comme dans l'appli Android (SQLite en WebAssembly). Seul l'objet « db » change.
import SCHEMA from './schema.js';
export const SLOTS = ['A1', 'A2', 'A3', 'A4', 'EXT'];
const PRINTER = 1;

export class ErreurMetier extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const num = (v, nom, { min = 0, max = 100000 } = {}) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new ErreurMetier(`${nom} invalide`);
  return n;
};
const txt = (v, nom, { req = false, max = 200 } = {}) => {
  if (v == null || v === '') { if (req) throw new ErreurMetier(`${nom} obligatoire`); return null; }
  const s = String(v).trim();
  if (req && !s) throw new ErreurMetier(`${nom} obligatoire`);
  if (s.length > max) throw new ErreurMetier(`${nom} trop long`);
  return s;
};
const couleur = c => /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : null;
// Grammes par mètre : masse volumique × section du fil (diamètre en mm, densité en g/cm³).
export const gParMetre = (densite = 1.24, diametre = 1.75) => Math.round(densite * Math.PI * (diametre / 20) ** 2 * 100 * 1000) / 1000;
const opt = (v, f) => v === undefined ? undefined : (v === null || v === '' ? null : f(v));

// db : objet compatible avec DatabaseSync de node:sqlite (exec, prepare().get/all/run).
export function initialiser(db) {
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  db.prepare('INSERT OR IGNORE INTO imprimante (id, nom, modele) VALUES (1, ?, ?)').run('Mon imprimante', 'A1');
  for (const nom of ['Étagère', 'Boîte sèche']) db.prepare('INSERT OR IGNORE INTO emplacement (nom) VALUES (?)').run(nom);
  db.prepare('INSERT OR IGNORE INTO emplacement (nom, ordre) VALUES (?, -1)').run("Sur l'imprimante");
  return new Service(db);
}

export class Service {
  constructor(db) { this.db = db; this.ecouteurs = new Set(); }
  surChangement(fn) { this.ecouteurs.add(fn); return () => this.ecouteurs.delete(fn); }
  #changed(type) { for (const fn of this.ecouteurs) { try { fn(type); } catch { /* un écouteur ne casse pas les autres */ } } }
  #tx(fn) {
    this.db.exec('BEGIN');
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  #one(sql, ...a) { return this.db.prepare(sql).get(...a); }
  #all(sql, ...a) { return this.db.prepare(sql).all(...a); }
  #run(sql, ...a) { return this.db.prepare(sql).run(...a); }

  // ---------- lecture ----------
  #bobineBrute(id) {
    const b = this.#one('SELECT * FROM bobine WHERE id = ?', id);
    if (!b) throw new ErreurMetier('Bobine introuvable', 404);
    return b;
  }
  tareDe(id) {
    const r = this.#one(`SELECT b.tare_g bt, f.tare_g ft, fa.tare_defaut_g fat FROM bobine b
      JOIN filament f ON f.id = b.filament_id LEFT JOIN fabricant fa ON fa.id = f.fabricant_id WHERE b.id = ?`, id);
    if (!r) throw new ErreurMetier('Bobine introuvable', 404);
    return r.bt ?? r.ft ?? r.fat ?? 0;
  }
  etat() {
    const filaments = this.#all(`SELECT f.*, fa.nom fabricant, fa.tare_defaut_g tare_fab FROM filament f
      LEFT JOIN fabricant fa ON fa.id = f.fabricant_id ORDER BY fa.nom, f.nom`).map(f => ({
      id: f.id, fab: f.fabricant ?? '', nom: f.nom, mat: f.matiere, c: JSON.parse(f.couleurs),
      net: f.poids_net_g, tare: f.tare_g ?? f.tare_fab ?? 0, tare_propre: f.tare_g, fabricant_id: f.fabricant_id,
      temp_buse: f.temp_buse, temp_plateau: f.temp_plateau, densite: f.densite, diametre: f.diametre_mm,
      sens: f.sens_couleurs, prix_centimes: f.prix_centimes, commentaire: f.commentaire,
      g_par_m: gParMetre(f.densite, f.diametre_mm) }));
    const parId = Object.fromEntries(filaments.map(f => [f.id, f]));
    const bobines = this.#all(`SELECT b.*, e.nom emplacement FROM bobine b LEFT JOIN emplacement e ON e.id = b.emplacement_id ORDER BY b.id`)
      .map(b => ({ id: b.id, f: b.filament_id, init: b.poids_initial_g, used: b.poids_utilise_g,
        restant: Math.round(Math.max(0, b.poids_initial_g - b.poids_utilise_g) * 10) / 10, tare: this.tareDe(b.id), tare_propre: b.tare_g,
        metres: Math.round(Math.max(0, b.poids_initial_g - b.poids_utilise_g) / (parId[b.filament_id]?.g_par_m || 2.98) * 10) / 10,
        loc: b.emplacement ?? 'Sans rangement', arch: !!b.archivee, lot: b.lot, commentaire: b.commentaire, prix_centimes: b.prix_centimes,
        cree_le: b.cree_le, premiere_utilisation: b.premiere_utilisation,
        derniere_utilisation: b.derniere_utilisation, derniere_pesee: b.derniere_pesee }));
    const fabricants = this.#all(`SELECT fa.*, (SELECT COUNT(*) FROM filament f WHERE f.fabricant_id = fa.id) nb FROM fabricant fa ORDER BY fa.nom`)
      .map(x => ({ id: x.id, nom: x.nom, tare: x.tare_defaut_g, nb_filaments: x.nb, commentaire: x.commentaire }));
    const ch = Object.fromEntries(this.#all('SELECT * FROM chargement WHERE imprimante_id = ?', PRINTER).map(c => [c.slot, c]));
    const slots = Object.fromEntries(SLOTS.map(k => [k, { s: ch[k]?.bobine_id ?? null, lock: ch[k] ? !!ch[k].verrouille : true }]));
    const journal = this.#all('SELECT * FROM evenement ORDER BY id DESC LIMIT 100').map(e => this.#evenementPublic(e));
    const emplacements = this.#all('SELECT nom FROM emplacement ORDER BY ordre, nom').map(e => e.nom);
    return { filaments, bobines, fabricants, slots, journal, emplacements };
  }
  #evenementPublic(e) {
    const d = e.detail ? JSON.parse(e.detail) : {};
    return { id: e.id, type: e.type, statut: e.statut, t: e.cree_le, txt: d.texte ?? e.type, parts: d.parts ?? [],
      annulable: e.statut === 'applique' && (d.parts ?? []).some(p => p.g), slot: e.slot };
  }

  // ---------- catalogue ----------
  creerFabricant({ nom, tare_defaut_g }) {
    const n = txt(nom, 'Nom du fabricant', { req: true });
    const t = tare_defaut_g == null || tare_defaut_g === '' ? null : num(tare_defaut_g, 'Tare', { max: 2000 });
    const ex = this.#one('SELECT id FROM fabricant WHERE nom = ?', n);
    if (ex) return ex.id;
    const id = Number(this.#run('INSERT INTO fabricant (nom, tare_defaut_g) VALUES (?, ?)', n, t).lastInsertRowid);
    this.#changed('catalogue'); return id;
  }
  creerFilament(f) {
    const fab = f.fabricant ? this.creerFabricant({ nom: f.fabricant, tare_defaut_g: f.tare_fabricant }) : null;
    const couleurs = (Array.isArray(f.couleurs) ? f.couleurs : [f.couleurs ?? '#888888']).map(couleur).filter(Boolean);
    if (!couleurs.length) throw new ErreurMetier('Couleur invalide (format #rrggbb)');
    const id = Number(this.#run(`INSERT INTO filament (fabricant_id, nom, matiere, couleurs, sens_couleurs, diametre_mm, densite,
      poids_net_g, tare_g, temp_buse, temp_plateau) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      fab, txt(f.nom, 'Nom du filament', { req: true }), txt(f.matiere, 'Matière', { req: true, max: 30 }).toUpperCase(),
      JSON.stringify(couleurs), couleurs.length > 1 ? (f.sens_couleurs === 'longitudinal' ? 'longitudinal' : 'coaxial') : null,
      f.diametre_mm ? num(f.diametre_mm, 'Diamètre', { min: 1, max: 3 }) : 1.75,
      f.densite ? num(f.densite, 'Densité', { min: 0.5, max: 3 }) : 1.24,
      f.poids_net_g ? num(f.poids_net_g, 'Poids net', { min: 1 }) : null,
      f.tare_g == null || f.tare_g === '' ? null : num(f.tare_g, 'Tare', { max: 2000 }),
      opt(f.temp_buse, v => num(v, 'Température buse', { min: 150, max: 350 })) ?? null,
      opt(f.temp_plateau, v => num(v, 'Température plateau', { max: 130 })) ?? null).lastInsertRowid);
    if (f.prix_centimes != null || f.commentaire) this.#maj('filament', id, {
      prix_centimes: opt(f.prix_centimes, v => Math.round(num(v, 'Prix', { max: 1e7 }))), commentaire: opt(f.commentaire, v => txt(v, 'Commentaire', { max: 2000 })) });
    this.#changed('catalogue'); return id;
  }
  modifierFabricant(id, { nom, tare_defaut_g, commentaire }) {
    if (!this.#one('SELECT id FROM fabricant WHERE id = ?', id)) throw new ErreurMetier('Fabricant introuvable', 404);
    const champs = {
      nom: opt(nom, v => txt(v, 'Nom du fabricant', { req: true })),
      tare_defaut_g: opt(tare_defaut_g, v => num(v, 'Tare', { max: 2000 })),
      commentaire: opt(commentaire, v => txt(v, 'Commentaire', { max: 2000 })) };
    if (champs.nom === null) throw new ErreurMetier('Nom du fabricant obligatoire');
    if (champs.nom && this.#one('SELECT id FROM fabricant WHERE nom = ? AND id <> ?', champs.nom, id)) throw new ErreurMetier('Ce fabricant existe déjà');
    this.#maj('fabricant', id, champs); this.#changed('catalogue');
  }
  modifierFilament(id, f) {
    if (!this.#one('SELECT id FROM filament WHERE id = ?', id)) throw new ErreurMetier('Filament introuvable', 404);
    const champs = {
      nom: opt(f.nom, v => txt(v, 'Nom du filament', { req: true })),
      matiere: opt(f.matiere, v => txt(v, 'Matière', { req: true, max: 30 }).toUpperCase()),
      diametre_mm: opt(f.diametre_mm, v => num(v, 'Diamètre', { min: 1, max: 3 })),
      densite: opt(f.densite, v => num(v, 'Densité', { min: 0.5, max: 3 })),
      poids_net_g: opt(f.poids_net_g, v => num(v, 'Poids net', { min: 1, max: 20000 })),
      tare_g: opt(f.tare_g, v => num(v, 'Tare', { max: 2000 })),
      temp_buse: opt(f.temp_buse, v => num(v, 'Température buse', { min: 150, max: 350 })),
      temp_plateau: opt(f.temp_plateau, v => num(v, 'Température plateau', { max: 130 })),
      prix_centimes: opt(f.prix_centimes, v => Math.round(num(v, 'Prix', { max: 1e7 }))),
      commentaire: opt(f.commentaire, v => txt(v, 'Commentaire', { max: 2000 })) };
    if (f.couleurs !== undefined) {
      const c = (Array.isArray(f.couleurs) ? f.couleurs : [f.couleurs]).map(couleur).filter(Boolean);
      if (!c.length || c.length > 6) throw new ErreurMetier('Couleur invalide (format #rrggbb, 6 au plus)');
      champs.couleurs = JSON.stringify(c);
      champs.sens_couleurs = c.length > 1 ? (f.sens_couleurs === 'longitudinal' ? 'longitudinal' : 'coaxial') : null;
    }
    if (f.fabricant !== undefined) champs.fabricant_id = f.fabricant ? this.creerFabricant({ nom: f.fabricant }) : null;
    if (champs.nom === null || champs.matiere === null) throw new ErreurMetier('Nom et matière obligatoires');
    this.#maj('filament', id, champs); this.#changed('catalogue');
  }
  modifierBobine(id, b) {
    const avant = this.#bobineBrute(id);
    const champs = {
      poids_initial_g: opt(b.poids_initial_g, v => num(v, 'Poids initial', { min: 1, max: 20000 })),
      tare_g: opt(b.tare_g, v => num(v, 'Tare', { max: 2000 })),
      lot: opt(b.lot, v => txt(v, 'Lot', { max: 60 })),
      prix_centimes: opt(b.prix_centimes, v => Math.round(num(v, 'Prix', { max: 1e7 }))),
      commentaire: opt(b.commentaire, v => txt(v, 'Commentaire', { max: 2000 })) };
    if (b.filament_id !== undefined) {
      if (!this.#one('SELECT id FROM filament WHERE id = ?', b.filament_id)) throw new ErreurMetier('Filament introuvable', 404);
      champs.filament_id = Number(b.filament_id);
    }
    if (b.rangement !== undefined) champs.emplacement_id = this.#emplacementId(b.rangement);
    if (champs.poids_initial_g === null) throw new ErreurMetier('Poids initial obligatoire');
    if (champs.poids_initial_g != null && champs.poids_initial_g < avant.poids_utilise_g)
      throw new ErreurMetier(`Le poids initial ne peut pas être inférieur au filament déjà utilisé (${Math.round(avant.poids_utilise_g)} g)`);
    this.#maj('bobine', id, champs); this.#changed('bobines');
  }
  // Recaler d'après la longueur restante (compteur de l'AMS, mètres notés sur la bobine…)
  ajusterLongueur(id, metres) {
    const b = this.#bobineBrute(id);
    const f = this.#one('SELECT densite, diametre_mm FROM filament WHERE id = ?', b.filament_id);
    const m = num(metres, 'Longueur', { max: 10000 });
    const restant = Math.min(b.poids_initial_g, Math.round(m * gParMetre(f.densite, f.diametre_mm) * 10) / 10);
    const delta = (b.poids_initial_g - restant) - b.poids_utilise_g;
    return this.#tx(() => {
      this.#run('UPDATE bobine SET poids_utilise_g = ? WHERE id = ?', b.poids_initial_g - restant, id);
      const ev = this.#journal({ type: 'ajustement', texte: `Longueur ${this.#nomBobine(id)} : ${m} m → ${Math.round(restant)} g restants`,
        parts: [{ bobine_id: id, g: Math.round(delta * 10) / 10 }] });
      this.#changed('bobines'); return { restant, evenement: ev };
    });
  }
  #maj(table, id, champs) {
    const cols = Object.entries(champs).filter(([, v]) => v !== undefined);
    if (!cols.length) return;
    this.#run(`UPDATE ${table} SET ${cols.map(([c]) => c + ' = ?').join(', ')} WHERE id = ?`, ...cols.map(([, v]) => v), id);
  }
  #emplacementId(nom) {
    const n = txt(nom, 'Rangement') ?? 'Étagère';
    this.#run('INSERT OR IGNORE INTO emplacement (nom) VALUES (?)', n);
    return this.#one('SELECT id FROM emplacement WHERE nom = ?', n).id;
  }

  // ---------- bobines ----------
  creerBobines({ filament_id, poids_initial_g, nombre = 1, rangement, tare_g, lot, prix_centimes, commentaire }) {
    if (!this.#one('SELECT id FROM filament WHERE id = ?', filament_id)) throw new ErreurMetier('Filament introuvable', 404);
    const n = num(nombre, 'Nombre', { min: 1, max: 50 });
    const poids = num(poids_initial_g, 'Poids initial', { min: 1, max: 20000 });
    const emp = this.#emplacementId(rangement);
    const ids = this.#tx(() => Array.from({ length: Math.floor(n) }, () => Number(this.#run(
      `INSERT INTO bobine (filament_id, emplacement_id, poids_initial_g, tare_g, lot, prix_centimes, commentaire) VALUES (?,?,?,?,?,?,?)`,
      filament_id, emp, poids, tare_g == null || tare_g === '' ? null : num(tare_g, 'Tare', { max: 2000 }),
      txt(lot, 'Lot'), prix_centimes ?? null, txt(commentaire, 'Commentaire', { max: 2000 })).lastInsertRowid)));
    this.#journal({ type: 'ajustement', texte: `${ids.length} bobine${ids.length > 1 ? 's' : ''} ajoutée${ids.length > 1 ? 's' : ''} (${this.#nomFilament(filament_id)})`, parts: [] });
    this.#changed('bobines'); return ids;
  }
  #nomFilament(fid) {
    const f = this.#one('SELECT f.nom, fa.nom fab FROM filament f LEFT JOIN fabricant fa ON fa.id = f.fabricant_id WHERE f.id = ?', fid);
    return f ? [f.fab, f.nom].filter(Boolean).join(' ') : `filament ${fid}`;
  }
  #nomBobine(id) { const b = this.#bobineBrute(id); return `${this.#nomFilament(b.filament_id)} #${id}`; }
  #journal({ type, texte, parts, slot = null, cle = null, statut = 'applique', extra = {} }) {
    const total = parts.reduce((s, p) => s + (p.g || 0), 0);
    return Number(this.#run(`INSERT INTO evenement (type, bobine_id, imprimante_id, slot, delta_g, statut, cle_unique, detail) VALUES (?,?,?,?,?,?,?,?)`,
      type, parts.length === 1 ? parts[0].bobine_id : null, PRINTER, slot, total, statut, cle,
      JSON.stringify({ texte, parts, ...extra })).lastInsertRowid);
  }
  #appliquer(parts) {
    const quand = nowIso();
    const appliques = [];
    for (const p of parts) {
      const b = this.#bobineBrute(p.bobine_id);
      const reel = Math.min(Math.max(0, p.g), b.poids_initial_g - b.poids_utilise_g);   // jamais sous zéro
      this.#run(`UPDATE bobine SET poids_utilise_g = poids_utilise_g + ?, derniere_utilisation = ?,
        premiere_utilisation = COALESCE(premiere_utilisation, ?) WHERE id = ?`, reel, quand, quand, p.bobine_id);
      appliques.push({ ...p, g: Math.round(reel * 10) / 10 });
    }
    return appliques;
  }
  consommer(id, g, { cle = null, texte } = {}) {
    const grammes = num(g, 'Grammes', { min: 0, max: 20000 });
    return this.#tx(() => {
      if (cle && this.#one('SELECT id FROM evenement WHERE cle_unique = ?', cle)) return { doublon: true };
      const parts = this.#appliquer([{ bobine_id: id, g: grammes }]);
      const ev = this.#journal({ type: 'impression', texte: texte ?? `${this.#nomBobine(id)} −${parts[0].g} g`, parts, cle });
      this.#changed('bobines'); return { evenement: ev, parts };
    });
  }
  pesee(id, { poids_brut_g, tare_g }) {
    const b = this.#bobineBrute(id);
    const brut = num(poids_brut_g, 'Poids brut', { max: 20000 });
    const tare = tare_g == null || tare_g === '' ? this.tareDe(id) : num(tare_g, 'Tare', { max: 2000 });
    const restant = Math.min(b.poids_initial_g, Math.max(0, brut - tare));
    const nouveauUtilise = b.poids_initial_g - restant;
    const delta = nouveauUtilise - b.poids_utilise_g;
    return this.#tx(() => {
      this.#run('UPDATE bobine SET poids_utilise_g = ?, derniere_pesee = ? WHERE id = ?', nouveauUtilise, nowIso(), id);
      if (tare_g != null && tare_g !== '' && tare !== this.tareDe(id)) this.#run('UPDATE bobine SET tare_g = ? WHERE id = ?', tare, id);
      const ev = this.#journal({ type: 'pesee', texte: `Pesée ${this.#nomBobine(id)} : ${Math.round(brut)} g brut → ${Math.round(restant)} g restants`,
        parts: [{ bobine_id: id, g: Math.round(delta * 10) / 10 }] });
      this.#changed('bobines'); return { restant, evenement: ev };
    });
  }
  archiver(id, archivee = true) {
    this.#bobineBrute(id);
    this.#tx(() => {
      this.#run('UPDATE bobine SET archivee = ? WHERE id = ?', archivee ? 1 : 0, id);
      if (archivee) {
        this.#run('UPDATE chargement SET bobine_id = NULL WHERE bobine_id = ?', id);
        this.#run('UPDATE bobine SET emplacement_id = ? WHERE id = ?', this.#emplacementId('Étagère'), id);
      }
      this.#journal({ type: 'archivage', texte: `${archivee ? 'Archivée' : 'Désarchivée'} : ${this.#nomBobine(id)}`, parts: [] });
    });
    this.#changed('bobines');
  }

  // ---------- AMS ----------
  charger(slot, bobineId, verrouille = true, { source = 'manuel' } = {}) {
    if (!SLOTS.includes(slot)) throw new ErreurMetier('Emplacement inconnu');
    this.#tx(() => {
      const avant = this.#one('SELECT bobine_id FROM chargement WHERE imprimante_id = ? AND slot = ?', PRINTER, slot)?.bobine_id ?? null;
      if (bobineId != null) {
        const b = this.#bobineBrute(bobineId);
        if (b.archivee) throw new ErreurMetier('Bobine archivée');
        this.#run('UPDATE chargement SET bobine_id = NULL WHERE imprimante_id = ? AND bobine_id = ? AND slot <> ?', PRINTER, bobineId, slot);
        this.#run('UPDATE bobine SET emplacement_id = ? WHERE id = ?', this.#emplacementId("Sur l'imprimante"), bobineId);
      }
      if (avant && avant !== bobineId) this.#run('UPDATE bobine SET emplacement_id = ? WHERE id = ?', this.#emplacementId('Étagère'), avant);
      this.#run(`INSERT INTO chargement (imprimante_id, slot, bobine_id, source, verrouille, mis_a_jour) VALUES (?,?,?,?,?,?)
        ON CONFLICT(imprimante_id, slot) DO UPDATE SET bobine_id = excluded.bobine_id, source = excluded.source,
        verrouille = excluded.verrouille, mis_a_jour = excluded.mis_a_jour`, PRINTER, slot, bobineId, source, verrouille ? 1 : 0, nowIso());
      this.#journal({ type: 'changement_slot', slot, parts: [],
        texte: bobineId ? `${this.#nomBobine(bobineId)} chargée en ${slot}${verrouille ? ' (verrouillé)' : ''}` : `Emplacement ${slot} vidé` });
    });
    this.#changed('ams');
  }
  bobineEn(slot) { return this.#one('SELECT bobine_id, verrouille FROM chargement WHERE imprimante_id = ? AND slot = ?', PRINTER, slot) ?? null; }
  signalerSlot(slot, texte) {   // l'AMS a vu un changement : on le note, on ne remplace rien
    this.#journal({ type: 'changement_slot', slot, texte, parts: [] }); this.#changed('journal');
  }

  // ---------- impressions ----------
  // parSlot : [{ slot, g }]. Si une bobine manque ou si confiance=false, l'impression attend une confirmation.
  finImpression({ cle, nom, parSlot, confiance = true, note }) {
    return this.#tx(() => {
      if (cle && this.#one('SELECT id FROM evenement WHERE cle_unique = ?', cle)) return { doublon: true };
      const toutes = parSlot.map(p => ({ slot: p.slot, g: Math.round((Number(p.g) || 0) * 10) / 10, bobine_id: this.bobineEn(p.slot)?.bobine_id ?? null }));
      const lignes = toutes.filter(p => p.g > 0);
      const complet = lignes.length > 0 && lignes.every(l => l.bobine_id);
      const titre = `Impression « ${nom || 'sans nom'} »`;
      if (!complet || !confiance) {
        const ev = this.#journal({ type: 'impression', statut: 'en_attente', cle, parts: toutes,
          texte: `${titre} : à confirmer${note ? ' (' + note + ')' : ''}`, extra: { nom } });
        this.#changed('journal'); return { evenement: ev, attente: true };
      }
      const parts = this.#appliquer(lignes);
      const ev = this.#journal({ type: 'impression', cle, parts, extra: { nom },
        texte: `${titre} : ` + parts.map(p => `${this.#nomFilament(this.#bobineBrute(p.bobine_id).filament_id)} −${p.g} g (${p.slot})`).join(', ') });
      this.#changed('bobines'); return { evenement: ev, parts };
    });
  }
  confirmer(evId, parts) {   // parts : [{ bobine_id, g, slot? }]
    return this.#tx(() => {
      const e = this.#one('SELECT * FROM evenement WHERE id = ?', evId);
      if (!e) throw new ErreurMetier('Événement introuvable', 404);
      if (e.statut !== 'en_attente') throw new ErreurMetier('Déjà traité');
      const lignes = parts.filter(p => p.bobine_id && Number(p.g) > 0).map(p => ({ bobine_id: Number(p.bobine_id), g: num(p.g, 'Grammes', { max: 20000 }), slot: p.slot ?? null }));
      const d = JSON.parse(e.detail);
      const appliques = this.#appliquer(lignes);
      const texte = `Impression « ${d.nom || 'sans nom'} » : ` + (appliques.length
        ? appliques.map(p => `${this.#nomFilament(this.#bobineBrute(p.bobine_id).filament_id)} −${p.g} g${p.slot ? ' (' + p.slot + ')' : ''}`).join(', ') : 'rien décompté');
      this.#run(`UPDATE evenement SET statut = 'applique', delta_g = ?, detail = ? WHERE id = ?`,
        appliques.reduce((s, p) => s + p.g, 0), JSON.stringify({ ...d, texte, parts: appliques }), evId);
      this.#changed('bobines'); return appliques;
    });
  }
  annuler(evId) {
    return this.#tx(() => {
      const e = this.#one('SELECT * FROM evenement WHERE id = ?', evId);
      if (!e) throw new ErreurMetier('Événement introuvable', 404);
      if (e.statut === 'annule') throw new ErreurMetier('Déjà annulé');
      const d = JSON.parse(e.detail);
      if (e.statut === 'applique') for (const p of d.parts ?? []) {
        if (!p.g) continue;
        this.#run('UPDATE bobine SET poids_utilise_g = MIN(poids_initial_g, MAX(0, poids_utilise_g - ?)) WHERE id = ?', p.g, p.bobine_id);
      }
      this.#run(`UPDATE evenement SET statut = 'annule' WHERE id = ?`, evId);
      this.#journal({ type: 'ajustement', texte: `Annulé : ${d.texte}`, parts: [] });
      this.#changed('bobines');
    });
  }

  // ---------- sauvegarde ----------
  exporter() {
    const t = n => this.#all(`SELECT * FROM ${n}`);
    return { format: 'bobinier', version: 1, exporte_le: nowIso(),
      fabricant: t('fabricant'), filament: t('filament'), emplacement: t('emplacement'), bobine: t('bobine'),
      chargement: t('chargement'), evenement: t('evenement'), definition_champ: t('definition_champ'), reglage: t('reglage') };
  }
  importer(data) {
    if (data?.format !== 'bobinier') throw new ErreurMetier('Fichier de sauvegarde non reconnu');
    const ordre = ['fabricant', 'filament', 'emplacement', 'bobine', 'chargement', 'evenement', 'definition_champ', 'reglage'];
    this.#tx(() => {
      for (const n of [...ordre].reverse()) this.#run(`DELETE FROM ${n}`);
      for (const n of ordre) for (const row of data[n] ?? []) {
        const cols = Object.keys(row).filter(c => /^[a-z_]+$/.test(c));
        this.#run(`INSERT INTO ${n} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...cols.map(c => row[c]));
      }
    });
    this.#changed('tout');
  }
}

export function remplirDemo(svc) {
  const f = [
    svc.creerFilament({ fabricant: 'Bambu Lab', tare_fabricant: 250, nom: 'PLA Basic Or', matiere: 'PLA', couleurs: ['#e4a92a'], poids_net_g: 1000 }),
    svc.creerFilament({ fabricant: 'Bambu Lab', nom: 'PLA Basic Blanc', matiere: 'PLA', couleurs: ['#f4f3ee'], poids_net_g: 1000 }),
    svc.creerFilament({ fabricant: 'Sunlu', tare_fabricant: 160, nom: 'PLA+ Vert sapin', matiere: 'PLA', couleurs: ['#1f6b3a'], poids_net_g: 1000 }),
    svc.creerFilament({ fabricant: 'Sunlu', nom: 'PETG Rouge', matiere: 'PETG', couleurs: ['#c8302c'], poids_net_g: 1000 }),
    svc.creerFilament({ fabricant: 'eSun', tare_fabricant: 224, nom: 'PLA Silk Arc-en-ciel', matiere: 'PLA', couleurs: ['#e94b6a', '#f2c14e', '#3aa7d9'], poids_net_g: 1000 }),
    svc.creerFilament({ fabricant: 'Polymaker', tare_fabricant: 140, nom: 'PolyTerra Noir', matiere: 'PLA', couleurs: ['#2a2a2a'], poids_net_g: 1000 })];
  const [b1] = svc.creerBobines({ filament_id: f[0], poids_initial_g: 1000 });
  const [b2] = svc.creerBobines({ filament_id: f[1], poids_initial_g: 1000 });
  const [b3] = svc.creerBobines({ filament_id: f[2], poids_initial_g: 1000 });
  const [b4] = svc.creerBobines({ filament_id: f[4], poids_initial_g: 1000 });
  svc.creerBobines({ filament_id: f[3], poids_initial_g: 1000, rangement: 'Boîte sèche' });
  const [b6] = svc.creerBobines({ filament_id: f[5], poids_initial_g: 1000 });
  svc.creerBobines({ filament_id: f[2], poids_initial_g: 1000 });
  [['A1', b1], ['A2', b2], ['A3', b3], ['A4', b4, false], ['EXT', b6]].forEach(([s, b, l = true]) => svc.charger(s, b, l));
  svc.consommer(b1, 612); svc.consommer(b2, 140); svc.consommer(b3, 905); svc.consommer(b4, 330); svc.consommer(b6, 455);
}
