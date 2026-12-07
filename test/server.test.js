import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ouvrir, remplirDemo } from '../src/node.js';
import { creerApp } from '../src/server.js';

const demarrer = async () => {
  const svc = ouvrir(); remplirDemo(svc);
  const app = creerApp({ svc });
  await new Promise(ok => app.serveur.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.serveur.address().port}`;
  return { svc, base, fermer: () => new Promise(ok => { for (const c of app.clients) c.end(); app.serveur.close(ok); }) };
};

test('BUG-002 : une requête « simple » envoyée par un autre site est refusée', async () => {
  const { svc, base, fermer } = await demarrer();
  try {
    const avant = svc.etat().bobines[0].restant;
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
      const r = await fetch(base + '/api/bobines/1/consommer', { method: 'POST', headers: { 'content-type': type }, body: '{"g":500}' });
      assert.equal(r.status, 415, type);
    }
    const r2 = await fetch(base + '/api/bobines/1/consommer', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://site-malveillant.example' }, body: '{"g":500}' });
    assert.equal(r2.status, 403);
    assert.equal(svc.etat().bobines[0].restant, avant);
  } finally { await fermer(); }
});

test('les requêtes de l’interface elle-même passent', async () => {
  const { svc, base, fermer } = await demarrer();
  try {
    const avant = svc.etat().bobines[0].restant;
    const r = await fetch(base + '/api/bobines/1/consommer', { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: '{"g":5}' });
    assert.equal(r.status, 200);
    assert.equal(svc.etat().bobines[0].restant, avant - 5);
    assert.equal((await fetch(base + '/api/etat')).status, 200);
  } finally { await fermer(); }
});
