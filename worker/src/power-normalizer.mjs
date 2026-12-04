// Offline normalizer for Mellom public outage-map responses.
// Not imported by production Worker; no network requests.
export function normalizePlannedPower(payload, now = Date.now()) {
  if (!payload || !Array.isArray(payload.outages) || !Array.isArray(payload.plannedOutages)) {
    return { available: false, activeKnown: false, planned: [] };
  }
  const planned = [];
  let rejected = 0;
  for (const item of payload.plannedOutages) {
    if (item?.showOnOutageMap !== true) continue;
    const from = Date.parse(item.from), to = Date.parse(item.to);
    const validPolygon = Array.isArray(item.polygon) && item.polygon.length >= 3 &&
      item.polygon.every(p => Array.isArray(p) && p.length === 2 &&
        p.every(Number.isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || !validPolygon) {
      rejected++; continue;
    }
    if (to <= now) continue;
    planned.push({ from: new Date(from).toISOString(), to: new Date(to).toISOString(),
      status: from <= now ? 'scheduled-window' : 'planned',
      description: typeof item.description === 'string' ? item.description.trim() : '',
      polygon: item.polygon.map(p => [p[0], p[1]]) });
  }
  // Active outage schema is not verified. A nonempty array must not be
  // interpreted as normal operation or mapped until its schema is confirmed.
  return { available: true, activeKnown: payload.outages.length === 0,
    activeCount: payload.outages.length === 0 ? 0 : null,
    partial: rejected > 0 || payload.outages.length > 0, rejected, planned };
}
