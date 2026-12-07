import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { ouvrir, remplirDemo } from '../src/node.js';
import { PontBambu, repartir, slotDepuisTray } from '../src/bambu.js';
import { lireSliceInfo, plaqueDepuisGcode } from '../src/threemf.js';
import { demarrerFausseImprimante } from '../tools/fake-printer.js';

const faux3mf = plaques => Buffer.from(zipSync({ 'Metadata/slice_info.config': strToU8(
  `<?xml version="1.0" encoding="UTF-8"?><config><header/>` + plaques.map((fs, i) =>
    `<plate><metadata key="index" value="${i + 1}"/>` + fs.map(f =>
      `<filament id="${f.id}" tray_info_idx="GFA00" type="PLA" color="${f.c}" used_m="${(f.g / 3).toFixed(2)}" used_g="${f.g}" />`).join('') + `</plate>`).join('') + `</config>`) }));

test('lecture du 3MF découpé : grammes par filament et par plaque', () => {
  const info = lireSliceInfo(faux3mf([[{ id: 1, c: '#E4A92A', g: 30.5 }, { id: 2, c: '#F4F3EE', g: 4.2 }], [{ id: 1, c: '#E4A92A', g: 12 }]]));
  assert.equal(info.plaques.length, 2);
  assert.deepEqual(info.plaques[0].filaments.map(f => [f.couleur, f.g]), [['#e4a92a', 30.5], ['#f4f3ee', 4.2]]);
  assert.equal(plaqueDepuisGcode('Metadata/plate_2.gcode'), 2);
  assert.equal(lireSliceInfo(Buffer.from(zipSync({ 'a.txt': strToU8('x') }))), null);   // projet non découpé
});

test('numéros d’emplacement : AMS Lite et bobine externe', () => {
  assert.deepEqual(['0', '3', '254', '255', '7'].map(slotDepuisTray), ['A1', 'A4', 'EXT', null, null]);
});

test('répartition : couleur la plus proche, sinon à confirmer', () => {
  const couleurs = { A1: '#e4a92a', A2: '#f4f3ee', A3: '#1f6b3a' };
  const r = repartir([{ couleur: '#f4f3ee', g: 4 }, { couleur: '#e4a92a', g: 30 }], new Set(['A1', 'A2']), couleurs);
  assert.equal(r.confiance, true);
  assert.deepEqual(r.parSlot.sort((a, b) => a.slot.localeCompare(b.slot)), [{ slot: 'A1', g: 30 }, { slot: 'A2', g: 4 }]);
  assert.equal(repartir([{ couleur: '#0000ff', g: 5 }, { couleur: '#e4a92a', g: 9 }], new Set(['A1', 'A2']), couleurs).confiance, false);
  assert.equal(repartir(null, new Set(['A1']), couleurs).note, 'poids inconnu');
});

test('impression bicolore de bout en bout contre la fausse imprimante', async () => {
  const svc = ouvrir(); remplirDemo(svc);
  const e0 = svc.etat(); const r = id => svc.etat().bobines.find(b => b.id === id).restant;
  const or = e0.slots.A1.s, blanc = e0.slots.A2.s, avOr = r(or), avBlanc = r(blanc);
  const imp = await demarrerFausseImprimante({ port: 18990, delai: 80 });
  const demandes = [];
  const pont = new PontBambu({ url: 'mqtt://127.0.0.1:18990', serie: 'SIMU0001', code: 'x', svc, journaliser: () => {},
    recuperer3mf: async (nom, gcode) => { demandes.push([nom, gcode]); return faux3mf([[{ id: 1, c: '#E4A92A', g: 31.6 }, { id: 2, c: '#F4F3EE', g: 3.9 }]]); } }).demarrer();
  try {
    for (let i = 0; i < 60 && r(or) === avOr; i++) await new Promise(ok => setTimeout(ok, 50));
    assert.deepEqual(demandes, [['Boule de Noel ajouree', 'Metadata/plate_1.gcode']]);
    assert.equal(r(or), Math.round((avOr - 31.6) * 10) / 10);
    assert.equal(r(blanc), Math.round((avBlanc - 3.9) * 10) / 10);
    const ev = svc.etat().journal.find(e => e.type === 'impression' && e.txt.includes('Boule'));
    assert.equal(ev.statut, 'applique');
    // l'imprimante renvoie encore FINISH : pas de double décompte
    await pont.recevoir({ gcode_state: 'FINISH' });
    assert.equal(r(or), Math.round((avOr - 31.6) * 10) / 10);
    assert.equal(pont.statut().etat, 'FINISH');
  } finally { await pont.arreter(); await imp.fermer(); }
});

test('impression interrompue : estimation au prorata, à confirmer', async () => {
  const svc = ouvrir(); remplirDemo(svc);
  const pont = new PontBambu({ svc, journaliser: () => {}, recuperer3mf: async () => faux3mf([[{ id: 1, c: '#E4A92A', g: 50 }]]) });
  await pont.recevoir({ gcode_state: 'IDLE', ams: { tray_now: '255', ams: [{ id: '0', tray: [{ id: '0', tray_type: 'PLA', tray_color: 'E4A92AFF' }] }] } });
  await pont.recevoir({ gcode_state: 'RUNNING', subtask_name: 'Lanterne', gcode_file: 'Metadata/plate_1.gcode', task_id: '7', ams: { tray_now: '0' } });
  await pont.recevoir({ gcode_state: 'FAILED', mc_percent: 40 });
  const ev = svc.etat().journal.find(e => e.txt.includes('Lanterne'));
  assert.equal(ev.statut, 'en_attente');
  assert.equal(ev.parts[0].g, 20);
  assert.match(ev.txt, /40 %/);
});

test('changement vu par l’AMS sur un emplacement verrouillé : signalé, choix conservé', async () => {
  const svc = ouvrir(); remplirDemo(svc);
  const avant = svc.etat().slots.A2.s;
  const pont = new PontBambu({ svc, journaliser: () => {}, recuperer3mf: async () => null });
  await pont.recevoir({ ams: { ams: [{ id: '0', tray: [{ id: '1', tray_type: 'PLA', tray_color: 'F4F3EEFF' }] }] } });
  await pont.recevoir({ ams: { ams: [{ id: '0', tray: [{ id: '1', tray_type: 'PETG', tray_color: 'C8302CFF' }] }] } });
  assert.equal(svc.etat().slots.A2.s, avant);
  assert.match(svc.etat().journal[0].txt, /A2.*verrouillé est conservé/);
});

test('BUG-001 : deux impressions du même fichier à la suite sont décomptées toutes les deux', async () => {
  const svc = ouvrir(); remplirDemo(svc);
  const r = () => svc.etat().bobines.find(b => b.id === svc.etat().slots.A1.s).restant;
  const pont = new PontBambu({ svc, journaliser: () => {}, recuperer3mf: async () => faux3mf([[{ id: 1, c: '#E4A92A', g: 10 }]]) });
  const avant = r();
  await pont.recevoir({ gcode_state: 'IDLE', ams: { tray_now: '255' } });
  for (let i = 0; i < 2; i++) for (const m of [
    { gcode_state: 'PREPARE', subtask_name: 'Cube', gcode_file: 'Metadata/plate_1.gcode', task_id: '0', gcode_start_time: String(1000 + i) },
    { gcode_state: 'RUNNING', ams: { tray_now: '0' } }, { gcode_state: 'FINISH' }]) await pont.recevoir(m);
  assert.equal(avant - r(), 20);
  await pont.recevoir({ gcode_state: 'FINISH' });          // message répété : rien de plus
  assert.equal(avant - r(), 20);
});
