import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ouvrir, remplirDemo, ErreurMetier } from '../src/node.js';

const base = () => {
  const s = ouvrir();
  const fil = s.creerFilament({ fabricant: 'Sunlu', tare_fabricant: 160, nom: 'PLA+ Vert', matiere: 'pla', couleurs: ['#1F6B3A'] });
  const [b] = s.creerBobines({ filament_id: fil, poids_initial_g: 1000 });
  return { s, fil, b, bob: () => s.etat().bobines.find(x => x.id === b) };
};

test('une bobine neuve a tout son filament et hérite de la tare du fabricant', () => {
  const { s, b, bob } = base();
  assert.equal(bob().restant, 1000);
  assert.equal(s.tareDe(b), 160);
  assert.equal(s.etat().filaments[0].mat, 'PLA');
  assert.deepEqual(s.etat().filaments[0].c, ['#1f6b3a']);
});

test('décompter retire les grammes, sans jamais passer sous zéro', () => {
  const { s, b, bob } = base();
  s.consommer(b, 300);
  assert.equal(bob().restant, 700);
  s.consommer(b, 5000);
  assert.equal(bob().restant, 0);
});

test('un même message reçu deux fois ne décompte qu’une fois', () => {
  const { s, b, bob } = base();
  s.consommer(b, 40, { cle: 'tache-1' });
  const r = s.consommer(b, 40, { cle: 'tache-1' });
  assert.equal(r.doublon, true);
  assert.equal(bob().restant, 960);
});

test('la pesée recale le restant : poids brut moins tare', () => {
  const { s, b, bob } = base();
  s.consommer(b, 300);
  const r = s.pesee(b, { poids_brut_g: 600 });
  assert.equal(r.restant, 440);
  assert.equal(bob().restant, 440);
  s.pesee(b, { poids_brut_g: 600, tare_g: 200 });   // tare corrigée à la main : retenue pour la bobine
  assert.equal(bob().restant, 400);
  assert.equal(s.tareDe(b), 200);
});

test('annuler rend exactement les grammes, et une seule fois', () => {
  const { s, b, bob } = base();
  const { evenement } = s.consommer(b, 120);
  s.annuler(evenement);
  assert.equal(bob().restant, 1000);
  assert.throws(() => s.annuler(evenement), ErreurMetier);
  assert.equal(bob().restant, 1000);
});

test('annuler une pesée remet le suivi d’avant', () => {
  const { s, b, bob } = base();
  s.consommer(b, 500);
  const { evenement } = s.pesee(b, { poids_brut_g: 860 });  // 700 restants : la pesée rend 200 g
  assert.equal(bob().restant, 700);
  s.annuler(evenement);
  assert.equal(bob().restant, 500);
});

test('fin d’impression : décompte par emplacement selon la bobine chargée', () => {
  const s = ouvrir(); remplirDemo(s);
  const e0 = s.etat(); const a1 = e0.slots.A1.s; const a2 = e0.slots.A2.s;
  const avant = id => s.etat().bobines.find(b => b.id === id).restant;
  const r1 = avant(a1), r2 = avant(a2);
  s.finImpression({ cle: 'job-9', nom: 'Boule', parSlot: [{ slot: 'A1', g: 30 }, { slot: 'A2', g: 4.5 }] });
  assert.equal(avant(a1), r1 - 30);
  assert.equal(avant(a2), r2 - 4.5);
});

test('emplacement sans bobine connue : l’impression attend une confirmation', () => {
  const s = ouvrir(); remplirDemo(s);
  s.charger('A4', null);
  const r = s.finImpression({ cle: 'job-10', nom: 'Test', parSlot: [{ slot: 'A4', g: 12 }] });
  assert.equal(r.attente, true);
  const ev = s.etat().journal.find(e => e.id === r.evenement);
  assert.equal(ev.statut, 'en_attente');
  const b = s.etat().slots.A1.s, avant = s.etat().bobines.find(x => x.id === b).restant;
  s.confirmer(r.evenement, [{ bobine_id: b, g: 12, slot: 'A4' }]);
  assert.equal(s.etat().bobines.find(x => x.id === b).restant, avant - 12);
  assert.throws(() => s.confirmer(r.evenement, []), /Déjà traité/);
});

test('charger une bobine la retire de son ancien emplacement AMS et la range sur l’imprimante', () => {
  const s = ouvrir(); remplirDemo(s);
  const b = s.etat().slots.A1.s;
  s.charger('A4', b, true);
  const e = s.etat();
  assert.equal(e.slots.A1.s, null);
  assert.equal(e.slots.A4.s, b);
  assert.equal(e.bobines.find(x => x.id === b).loc, "Sur l'imprimante");
});

test('archiver vide l’emplacement AMS', () => {
  const s = ouvrir(); remplirDemo(s);
  const b = s.etat().slots.A3.s;
  s.archiver(b);
  assert.equal(s.etat().slots.A3.s, null);
  assert.equal(s.etat().bobines.find(x => x.id === b).arch, true);
});

test('export puis import redonne le même inventaire', () => {
  const s = ouvrir(); remplirDemo(s);
  const data = JSON.parse(JSON.stringify(s.exporter()));
  const t = ouvrir(); t.importer(data);
  const a = s.etat(), c = t.etat();
  assert.deepEqual(c.bobines.map(b => [b.id, b.restant]), a.bobines.map(b => [b.id, b.restant]));
  assert.deepEqual(c.slots, a.slots);
  assert.throws(() => t.importer({ format: 'autre' }), /non reconnu/);
});

test('les saisies invalides sont refusées proprement', () => {
  const { s, fil, b } = base();
  assert.throws(() => s.creerBobines({ filament_id: fil, poids_initial_g: -5 }), /Poids initial invalide/);
  assert.throws(() => s.pesee(b, { poids_brut_g: 'abc' }), /Poids brut invalide/);
  assert.throws(() => s.charger('B9', b), /Emplacement inconnu/);
  assert.throws(() => s.creerFilament({ nom: 'X', matiere: 'PLA', couleurs: ['rouge'] }), /Couleur invalide/);
});

test('grammes par mètre : PLA 1,75 mm ≈ 2,98 g/m', async () => {
  const { gParMetre } = await import('../src/service.js');
  assert.equal(gParMetre(1.24, 1.75), 2.983);
});

test('recaler par la longueur restante', () => {
  const { s, b, bob } = base();
  s.consommer(b, 100);
  s.ajusterLongueur(b, 100);                       // 100 m de PLA 1,75 ≈ 298,3 g
  assert.equal(bob().restant, 298.3);
  assert.equal(bob().metres, 100);
});

test('fiche bobine modifiable : lot, prix, commentaire, rangement, poids initial', () => {
  const { s, b, bob } = base();
  s.consommer(b, 200);
  s.modifierBobine(b, { lot: '24E1707', prix_centimes: 1999, commentaire: 'Ouverte le 1er', rangement: 'Boîte sèche', poids_initial_g: 1100 });
  const x = bob();
  assert.deepEqual([x.lot, x.prix_centimes, x.commentaire, x.loc, x.restant], ['24E1707', 1999, 'Ouverte le 1er', 'Boîte sèche', 900]);
  s.modifierBobine(b, { lot: '' });                // vider un champ
  assert.equal(bob().lot, null);
  assert.throws(() => s.modifierBobine(b, { poids_initial_g: 150 }), /inférieur au filament déjà utilisé/);
});

test('fiche filament complète et couleurs multiples', () => {
  const { s, fil } = base();
  s.modifierFilament(fil, { couleurs: ['#E94B6A', '#f2c14e', '#3AA7D9'], sens_couleurs: 'longitudinal', temp_buse: 215, temp_plateau: 55, densite: 1.27, diametre_mm: 1.75, prix_centimes: 2290 });
  const f = s.etat().filaments[0];
  assert.deepEqual(f.c, ['#e94b6a', '#f2c14e', '#3aa7d9']);
  assert.deepEqual([f.sens, f.temp_buse, f.temp_plateau, f.densite, f.prix_centimes], ['longitudinal', 215, 55, 1.27, 2290]);
  assert.throws(() => s.modifierFilament(fil, { temp_buse: 900 }), /Température buse invalide/);
  assert.throws(() => s.modifierFilament(fil, { nom: '' }), /obligatoires/);
});

test('fabricant : renommer, tare par défaut héritée par ses bobines', () => {
  const { s, b } = base();
  const fab = s.etat().fabricants[0];
  assert.equal(fab.nb_filaments, 1);
  s.modifierFabricant(fab.id, { nom: 'Sunlu Officiel', tare_defaut_g: 175 });
  assert.equal(s.tareDe(b), 175);
  assert.equal(s.etat().filaments[0].fab, 'Sunlu Officiel');
  s.creerFabricant({ nom: 'Autre' });
  assert.throws(() => s.modifierFabricant(fab.id, { nom: 'Autre' }), /existe déjà/);
});
