// Rincian kolam terjual per diameter dan ukuran (dipakai kartu "Kolam Terjual")
import { normalizePoolCode } from './master-data.js';

const DIAMETER_CM = { '60': 60, '80': 80, '1': 100, '1,2': 120, '1,5': 150, '2': 200, '3': 300 };

function diameterLabel(key) {
  return key === '60' || key === '80' ? `Diameter ${key} cm` : `Diameter ${key} meter`;
}

function heightCm(h) {
  // "1" = 1 meter (100 cm); "120" = 120 cm; "70" = 70 cm
  return h === '1' ? 100 : Number(h) || 0;
}

export function formatPercent(part, total) {
  if (!total) return '0,00%';
  return `${((part / total) * 100).toFixed(2).replace('.', ',')}%`;
}

export function buildPoolBreakdown(orders) {
  const groups = new Map();
  let total = 0;
  for (const o of orders) {
    const qty = Number(o.pool_qty) || 0;
    if (qty <= 0) continue;
    total += qty;
    const code = normalizePoolCode(o.pool_spec);
    const m = code.match(/^D(60|80|1,2|1,5|1|2|3)T(\d+)$/);
    const dKey = m ? m[1] : 'lainnya';
    const spec = m ? code : (code || 'Tanpa ukuran');
    if (!groups.has(dKey)) groups.set(dKey, { key: dKey, qty: 0, specs: new Map() });
    const g = groups.get(dKey);
    g.qty += qty;
    g.specs.set(spec, (g.specs.get(spec) || 0) + qty);
  }
  const list = [...groups.values()].map((g) => ({
    key: g.key,
    label: g.key === 'lainnya' ? 'Ukuran lainnya' : diameterLabel(g.key),
    qty: g.qty,
    percent: formatPercent(g.qty, total),
    specs: [...g.specs.entries()]
      .map(([spec, qty]) => ({ spec, qty }))
      .sort((a, b) => heightCm(a.spec.split('T')[1]) - heightCm(b.spec.split('T')[1]) || a.spec.localeCompare(b.spec)),
  }));
  list.sort((a, b) => (DIAMETER_CM[a.key] ?? 9999) - (DIAMETER_CM[b.key] ?? 9999));
  return { total, groups: list };
}

export function breakdownToText(b) {
  const lines = [`TOTAL PENJUALAN : ${b.total} KOLAM`, 'Detail Sebagai Berikut :', ''];
  for (const g of b.groups) {
    lines.push(`${g.label} — ${g.qty} kolam (${g.percent})`);
    g.specs.forEach((s) => lines.push(`${s.spec} : ${s.qty} kolam`));
    lines.push('');
  }
  lines.push(`${b.groups.map((g) => g.qty).join(' + ')} = ${b.total} kolam ✅`);
  return lines.join('\n');
}
