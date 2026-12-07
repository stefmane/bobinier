// Fausse imprimante A1 pour essayer Bobinier sans matériel : un petit serveur MQTT local qui rejoue
// une impression bicolore (A1 puis A2) au format des messages Bambu. Usage :
//   npm run fake-printer            puis, dans un autre terminal :
//   BAMBU_URL=mqtt://127.0.0.1:18883 BAMBU_SERIE=SIMU0001 BAMBU_CODE=x DEMO=1 npm start
import { createServer } from 'node:net';
import Aedes from 'aedes';

export function demarrerFausseImprimante({ port = 18883, serie = 'SIMU0001', delai = 1500 } = {}) {
  const aedes = new Aedes();
  const serveur = createServer(aedes.handle);
  const topic = `device/${serie}/report`;
  const envoyer = print => aedes.publish({ topic, payload: Buffer.from(JSON.stringify({ print })), qos: 0, retain: false }, () => {});
  const complet = {
    gcode_state: 'IDLE', mc_percent: 0, subtask_name: '', gcode_file: '',
    ams: { tray_now: '255', ams: [{ id: '0', tray: [
      { id: '0', tray_type: 'PLA', tray_color: 'E4A92AFF' }, { id: '1', tray_type: 'PLA', tray_color: 'F4F3EEFF' },
      { id: '2', tray_type: 'PLA', tray_color: '1F6B3AFF' }, { id: '3', tray_type: 'PLA', tray_color: 'E94B6AFF' }] }] },
    vt_tray: { tray_type: 'PLA', tray_color: '2A2A2AFF' } };
  const scenario = [
    { gcode_state: 'PREPARE', subtask_name: 'Boule de Noel ajouree', gcode_file: 'Metadata/plate_1.gcode', task_id: '4242', mc_percent: 0 },
    { gcode_state: 'RUNNING', ams: { tray_now: '0' }, mc_percent: 5 },
    { mc_percent: 40 },
    { ams: { tray_now: '1' }, mc_percent: 70 },
    { ams: { tray_now: '0' }, mc_percent: 95 },
    { gcode_state: 'FINISH', mc_percent: 100 }];
  aedes.on('publish', (packet, client) => {
    if (client && packet.topic === `device/${serie}/request` && String(packet.payload).includes('pushall')) {
      envoyer(complet);
      let i = 0;
      const t = setInterval(() => { if (i >= scenario.length) return clearInterval(t); envoyer(scenario[i++]); }, delai);
    }
  });
  return new Promise(r => serveur.listen(port, () => r({ port, fermer: () => new Promise(f => { aedes.close(() => serveur.close(() => f())); }) })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  demarrerFausseImprimante().then(({ port }) => console.log(`Fausse imprimante prête sur mqtt://127.0.0.1:${port} (série SIMU0001)`));
}
