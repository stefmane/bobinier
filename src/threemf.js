// Lit les grammes par filament dans un .3mf découpé par Bambu Studio (Metadata/slice_info.config).
import { unzipSync, strFromU8 } from 'fflate';

const attrs = s => Object.fromEntries([...s.matchAll(/([a-z_]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));

// Renvoie { plaques: [{ index, filaments: [{ id, type, couleur, g, m }] }] } ou null si le fichier n'est pas découpé.
export function lireSliceInfo(buffer) {
  let files;
  try { files = unzipSync(new Uint8Array(buffer), { filter: f => f.name === 'Metadata/slice_info.config' }); }
  catch { throw new Error('Fichier 3MF illisible'); }
  const raw = files['Metadata/slice_info.config'];
  if (!raw) return null;
  const xml = strFromU8(raw);
  const plaques = [...xml.matchAll(/<plate>([\s\S]*?)<\/plate>/g)].map(([, p]) => {
    const index = Number(p.match(/key="index"\s+value="(\d+)"/)?.[1] ?? 1);
    const filaments = [...p.matchAll(/<filament\s([^>]*?)\/?>/g)].map(([, a]) => {
      const x = attrs(a);
      return { id: Number(x.id), type: x.type ?? '', couleur: (x.color ?? '').slice(0, 7).toLowerCase(),
        g: Number(x.used_g ?? 0), m: Number(x.used_m ?? 0) };
    }).filter(f => f.g > 0);
    return { index, filaments };
  });
  return plaques.some(p => p.filaments.length) ? { plaques } : null;
}

// Numéro de plaque d'après le nom du G-code envoyé à l'imprimante (« Metadata/plate_2.gcode »).
export const plaqueDepuisGcode = g => Number(String(g ?? '').match(/plate_(\d+)\.gcode/)?.[1] ?? 1);
