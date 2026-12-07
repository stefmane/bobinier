// Associe les filaments d'un fichier découpé aux emplacements AMS (sans dépendance réseau).
export const hex = c => { const m = String(c ?? '').match(/^#?([0-9a-fA-F]{6})/); return m ? '#' + m[1].toLowerCase() : null; };
const ecart = (a, b) => {
  const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  if (!a || !b) return Infinity;
  const [x, y] = [p(a), p(b)]; return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

// Associe les filaments du fichier découpé aux emplacements réellement utilisés.
// Renvoie { parSlot, confiance, note }.
export function repartir(filaments, slotsUtilises, couleursSlots) {
  const slots = [...slotsUtilises];
  if (!filaments?.length) return { parSlot: slots.map(slot => ({ slot, g: 0 })), confiance: false, note: 'poids inconnu' };
  if (filaments.length === 1 && slots.length === 1) return { parSlot: [{ slot: slots[0], g: filaments[0].g }], confiance: true };
  if (!slots.length) return { parSlot: [], confiance: false, note: 'emplacement inconnu' };
  // plusieurs filaments : on associe par couleur la plus proche, sans réutiliser un emplacement
  const libres = new Set(slots), parSlot = []; let sur = filaments.length === slots.length;
  for (const f of [...filaments].sort((a, b) => b.g - a.g)) {
    let best = null, d = Infinity;
    for (const s of libres) { const e = ecart(f.couleur, couleursSlots[s]); if (e < d) { d = e; best = s; } }
    if (!best) { sur = false; continue; }
    if (d > 60) sur = false;
    libres.delete(best); parSlot.push({ slot: best, g: f.g });
  }
  return { parSlot, confiance: sur, note: sur ? undefined : 'association des couleurs à vérifier' };
}

