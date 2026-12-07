// Routes de l'API, partagées par le serveur HTTP et par l'appli Android (qui les appelle sans réseau).
import { ErreurMetier, SLOTS } from './service.js';
import { repartir } from './repartition.js';
import { lireSliceInfo } from './threemf.js';

const id = v => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new ErreurMetier('Identifiant invalide'); return n; };
const texte = b => typeof b === 'string' ? b : new TextDecoder().decode(b);

// ctx : { json(): Promise<objet>, brut(max): Promise<Uint8Array> }
export function creerRouteur({ svc, statutImprimante = () => ({ connecte: false, configuree: false }) }) {
  const routes = [
    ['GET', /^\/api\/etat$/, () => ({ ...svc.etat(), imprimante: statutImprimante() })],
    ['POST', /^\/api\/filaments$/, async ctx => ({ id: svc.creerFilament(await ctx.json()) })],
    ['POST', /^\/api\/bobines$/, async ctx => ({ ids: svc.creerBobines(await ctx.json()) })],
    ['PATCH', /^\/api\/bobines\/(\d+)$/, async (ctx, m) => { svc.modifierBobine(id(m[1]), await ctx.json()); return { ok: true }; }],
    ['POST', /^\/api\/bobines\/(\d+)\/longueur$/, async (ctx, m) => svc.ajusterLongueur(id(m[1]), (await ctx.json()).metres)],
    ['PATCH', /^\/api\/filaments\/(\d+)$/, async (ctx, m) => { svc.modifierFilament(id(m[1]), await ctx.json()); return { ok: true }; }],
    ['POST', /^\/api\/fabricants$/, async ctx => ({ id: svc.creerFabricant(await ctx.json()) })],
    ['PATCH', /^\/api\/fabricants\/(\d+)$/, async (ctx, m) => { svc.modifierFabricant(id(m[1]), await ctx.json()); return { ok: true }; }],
    ['POST', /^\/api\/bobines\/(\d+)\/pesee$/, async (ctx, m) => svc.pesee(id(m[1]), await ctx.json())],
    ['POST', /^\/api\/bobines\/(\d+)\/consommer$/, async (ctx, m) => { const b = await ctx.json(); return svc.consommer(id(m[1]), b.g, { cle: b.cle }); }],
    ['POST', /^\/api\/bobines\/(\d+)\/archiver$/, async (ctx, m) => { svc.archiver(id(m[1]), (await ctx.json()).archivee !== false); return { ok: true }; }],
    ['PUT', /^\/api\/ams\/(A[1-4]|EXT)$/, async (ctx, m) => { const b = await ctx.json(); svc.charger(m[1], b.bobine_id ? id(b.bobine_id) : null, b.verrouille !== false); return { ok: true }; }],
    ['POST', /^\/api\/impressions$/, async ctx => { const b = await ctx.json();
      if (!Array.isArray(b.parSlot)) throw new ErreurMetier('Grammes par emplacement manquants');
      return svc.finImpression({ nom: String(b.nom ?? '').slice(0, 120), parSlot: b.parSlot.filter(p => SLOTS.includes(p.slot)), confiance: true }); }],
    ['POST', /^\/api\/evenements\/(\d+)\/annuler$/, (ctx, m) => { svc.annuler(id(m[1])); return { ok: true }; }],
    ['POST', /^\/api\/evenements\/(\d+)\/confirmer$/, async (ctx, m) => ({ parts: svc.confirmer(id(m[1]), (await ctx.json()).parts ?? []) })],
    // Plan B : on dépose le .3mf découpé, le serveur propose les grammes par emplacement chargé
    ['POST', /^\/api\/3mf$/, async ctx => {
      const info = lireSliceInfo(await ctx.brut(60e6));
      if (!info) throw new ErreurMetier("Ce fichier n'est pas découpé : dans Bambu Studio, découpez puis « Exporter le fichier de plaque découpée »");
      const e = svc.etat(), fil = Object.fromEntries(e.filaments.map(f => [f.id, f]));
      const couleurs = {}, charges = new Set();
      for (const s of SLOTS) { const bid = e.slots[s].s; if (!bid) continue; const b = e.bobines.find(x => x.id === bid); couleurs[s] = fil[b.f].c[0]; charges.add(s); }
      return { plaques: info.plaques.map(p => ({ index: p.index, filaments: p.filaments, proposition: repartir(p.filaments, charges, couleurs) })) };
    }],
    ['GET', /^\/api\/export$/, () => svc.exporter()],
    ['POST', /^\/api\/import$/, async ctx => { svc.importer(JSON.parse(texte(await ctx.brut(50e6)))); return { ok: true }; }],
  ];

  return async (methode, chemin, ctx) => {
    for (const [meth, re, fn] of routes) {
      const m = chemin.match(re);
      if (m && methode === meth) return { trouve: true, resultat: await fn(ctx, m) };
    }
    return { trouve: false };
  };
}
