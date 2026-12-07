// Pont vers une imprimante Bambu Lab en réseau local. LECTURE SEULE : on écoute l'état, on n'envoie
// que la demande d'état complet (« pushall »). Aucune commande d'impression, de mouvement ou de chauffe.
//
// Ce que l'imprimante publie (protocole MQTT local, documenté par la communauté) :
//   - print.gcode_state : IDLE, PREPARE, RUNNING, PAUSE, FINISH, FAILED
//   - print.ams.tray_now : emplacement en cours (0–15 = AMS, 254 = bobine externe, 255 = aucun)
//   - print.ams.ams[].tray[] : type et couleur vus dans chaque emplacement
//   - print.subtask_name, print.gcode_file, print.mc_percent, print.task_id / job_id
// Les A1 et P1 n'envoient que ce qui change : on fusionne chaque message dans un état complet.
import mqtt from 'mqtt';
import { Client as FtpClient } from 'basic-ftp';
import { Writable } from 'node:stream';
import { lireSliceInfo, plaqueDepuisGcode } from './threemf.js';
import { repartir, hex } from './repartition.js';
export { repartir };

export const slotDepuisTray = n => {
  const v = Number(n);
  if (v === 254) return 'EXT';
  if (Number.isInteger(v) && v >= 0 && v < 4) return 'A' + (v + 1);    // AMS Lite de l'A1 : un seul module, 4 emplacements
  return null;
};
const fusion = (a, b) => {
  for (const [k, v] of Object.entries(b ?? {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) fusion(a[k], v);
    else a[k] = v;
  }
  return a;
};
// Télécharge le .3mf de l'impression depuis la carte de l'imprimante (FTPS implicite, port 990).
// Non testé sur une vraie imprimante : les chemins varient selon les modèles et les versions.
export async function telecharger3mf({ hote, code, nom }) {
  const client = new FtpClient(15000);
  const morceaux = [];
  try {
    await client.access({ host: hote, port: 990, user: 'bblp', password: code, secure: 'implicit', secureOptions: { rejectUnauthorized: false } });
    for (const chemin of [`/cache/${nom}.3mf`, `/${nom}.3mf`, `/cache/${nom}.gcode.3mf`, `/${nom}.gcode.3mf`, `/model/${nom}.3mf`]) {
      try {
        morceaux.length = 0;
        await client.downloadTo(new Writable({ write(c, _e, cb) { morceaux.push(c); cb(); } }), chemin);
        return Buffer.concat(morceaux);
      } catch { /* chemin suivant */ }
    }
    return null;
  } finally { client.close(); }
}

export class PontBambu {
  // options : { hote, serie, code, url?, svc, recuperer3mf?(nom, gcode) => Buffer|null, journaliser? }
  constructor(o) {
    this.o = o; this.etat = {}; this.connecte = false; this.travail = null; this.couleursVues = {};
    this.log = o.journaliser ?? (m => console.log('[imprimante]', m));
    this.recuperer = o.recuperer3mf ?? ((nom) => telecharger3mf({ hote: o.hote, code: o.code, nom }));
  }
  demarrer() {
    const { hote, serie, code, url } = this.o;
    this.client = mqtt.connect(url ?? `mqtts://${hote}:8883`, {
      username: 'bblp', password: code, rejectUnauthorized: false, reconnectPeriod: 5000, connectTimeout: 10000,
      clientId: 'bobinier-' + Math.random().toString(16).slice(2, 8) });
    this.client.on('connect', () => {
      this.connecte = true; this.log('connectée');
      this.client.subscribe(`device/${serie}/report`);
      this.client.publish(`device/${serie}/request`, JSON.stringify({ pushing: { sequence_id: '0', command: 'pushall' } }));
      this.#notifier();
    });
    this.client.on('close', () => { if (this.connecte) this.log('déconnectée, nouvelle tentative…'); this.connecte = false; this.#notifier(); });
    this.client.on('error', e => this.log('erreur : ' + e.message));
    this.client.on('message', (_t, payload) => {
      let m; try { m = JSON.parse(payload.toString()); } catch { return; }
      if (m.print) this.recevoir(m.print).catch(e => this.log('traitement : ' + e.message));
    });
    return this;
  }
  arreter() { return new Promise(r => this.client ? this.client.end(true, {}, r) : r()); }
  #notifier() { this.o.surStatut?.(this.statut()); }
  statut() {
    const p = this.etat;
    return { connecte: this.connecte, etat: p.gcode_state ?? null, progression: p.mc_percent ?? null,
      impression: p.subtask_name ?? null, slotActif: slotDepuisTray(p.ams?.tray_now) };
  }

  // Traite un message « print » (exposé pour les tests).
  async recevoir(delta) {
    const avant = this.etat.gcode_state;
    fusion(this.etat, delta);
    const p = this.etat;
    this.#suivreAms(delta);
    const etat = p.gcode_state;
    // Nouvelle impression dès qu'on repasse en RUNNING après la fin de la précédente (quel que soit l'état
    // intermédiaire : IDLE, PREPARE…). La clé inclut l'heure de départ : réimprimer le même fichier compte bien deux fois.
    if (etat === 'RUNNING' && (!this.travail || this.travail.termine)) {
      const depart = p.gcode_start_time && p.gcode_start_time !== '0' ? p.gcode_start_time : String(Date.now());
      this.travail = { cle: `${p.task_id || p.job_id || ''}:${depart}:${p.subtask_name || ''}:${p.gcode_file || ''}`,
        nom: p.subtask_name, gcode: p.gcode_file, slots: new Set(), termine: false };
    }
    if (this.travail && !this.travail.termine) {
      const s = slotDepuisTray(p.ams?.tray_now);
      if (s && (etat === 'RUNNING' || etat === 'PAUSE')) this.travail.slots.add(s);
      if ((etat === 'FINISH' || etat === 'FAILED') && avant !== etat) await this.#terminer(etat, p.mc_percent);
    }
    this.#notifier();
  }
  #suivreAms(delta) {
    const modules = delta.ams?.ams;
    if (Array.isArray(modules)) for (const m of modules) {
      if (String(m.id) !== '0' || !Array.isArray(m.tray)) continue;
      for (const t of m.tray) {
        const slot = slotDepuisTray(Number(t.id)); if (!slot) continue;
        this.#comparer(slot, t);
      }
    }
    if (delta.vt_tray) this.#comparer('EXT', delta.vt_tray);
  }
  #comparer(slot, t) {
    const c = hex(t.tray_color), type = t.tray_type || '';
    const prec = this.couleursVues[slot];
    this.couleursVues[slot] = c;
    if (prec === undefined || prec === c) return;           // premier relevé ou rien de changé
    const ch = this.o.svc.bobineEn(slot);
    const desc = c ? `${type || 'filament'} ${c}` : 'vide';
    this.o.svc.signalerSlot(slot, ch?.verrouille && ch?.bobine_id
      ? `L'AMS signale un changement en ${slot} (${desc}) : votre choix verrouillé est conservé`
      : `L'AMS signale un changement en ${slot} (${desc}) : indiquez la bobine chargée`);
  }
  async #terminer(etat, pourcent) {
    const t = this.travail; t.termine = true;
    let filaments = null;
    try {
      const buf = await this.recuperer(t.nom, t.gcode);
      const info = buf ? lireSliceInfo(buf) : null;
      const plaque = info?.plaques.find(x => x.index === plaqueDepuisGcode(t.gcode)) ?? info?.plaques[0];
      filaments = plaque?.filaments ?? null;
    } catch (e) { this.log('lecture du 3MF impossible : ' + e.message); }
    let { parSlot, confiance, note } = repartir(filaments, t.slots, this.couleursVues);
    if (etat === 'FAILED') {
      const k = Math.max(0, Math.min(100, Number(pourcent) || 0)) / 100;
      parSlot = parSlot.map(x => ({ ...x, g: Math.round(x.g * k * 10) / 10 }));
      confiance = false; note = `impression interrompue à ${Math.round(k * 100)} %, estimation`;
    }
    const r = this.o.svc.finImpression({ cle: t.cle, nom: t.nom, parSlot, confiance, note });
    this.log(r.doublon ? 'fin déjà enregistrée' : r.attente ? `fin d'impression « ${t.nom} » à confirmer` : `fin d'impression « ${t.nom} » décomptée`);
    return r;
  }
}
