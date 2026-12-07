'use strict';
// Decide quem entrou, quem voltou e quem saiu da lista do adb, com tolerância a quedas rápidas.
// `missing` guarda o instante em que cada aparelho sumiu; só vira "removido" depois de graceMs.
function reconcile({ online, missing, now, t, graceMs }) {
  const out = { added: [], removed: [], reconnected: [], newlyMissing: [] };
  for (const s of [...online.keys()]) {
    if (now.has(s)) {
      if (missing.has(s)) { out.reconnected.push({ serial: s, secs: Math.round((t - missing.get(s)) / 1000) }); missing.delete(s); }
    } else if (!missing.has(s)) {
      missing.set(s, t);
      out.newlyMissing.push(s);
    } else if (t - missing.get(s) > graceMs) {
      missing.delete(s);
      out.removed.push(s);
    }
  }
  out.added = [...now.keys()].filter((s) => !online.has(s));
  return out;
}
module.exports = { reconcile };
