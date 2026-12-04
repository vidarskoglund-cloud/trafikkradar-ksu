import { normalizePlannedPower } from './power-normalizer.mjs';

// Offline-only route preparation. No upstream URL or production registration.
// A future authorized adapter can inject a fetch implementation.
export function createPowerPilot({ load, clock = Date.now } = {}) {
  let cached = null, expires = 0, pending = null;
  return async function read() {
    const now = clock();
    if (typeof load !== 'function') return { available:false, activeKnown:false, planned:[], state:'disabled' };
    if (cached && now < expires) return normalizePlannedPower(cached, now);
    if (!pending) pending = (async () => {
      try {
        const data = await load();
        const result = normalizePlannedPower(data, clock());
        if (!result.available) throw new Error('invalid feed');
        cached = data; expires = clock() + 300000;
        return result;
      } catch {
        cached = null; expires = 0;
        return { available:false, activeKnown:false, planned:[], state:'unavailable' };
      }
    })();
    try { return await pending; } finally { pending = null; }
  };
}
