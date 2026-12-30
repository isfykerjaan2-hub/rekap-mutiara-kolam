// Pengurutan tabel rekap (aktif hanya jika mode sortir dinyalakan)
const collator = new Intl.Collator('id', { numeric: true, sensitivity: 'base' });
const NUMERIC = new Set(['pool_qty', 'pool_price', 'shipping_paid', 'total_cost', 'shipping_subsidy']);

// "D1,5T80" -> 150080, "D2T1" -> 200100, supaya urut diameter lalu tinggi
function poolKey(spec) {
  const m = String(spec || '').match(/D\s*([\d,]+)\s*T\s*([\d,]+)/i);
  if (!m) return Number.MAX_SAFE_INTEGER;
  const d = Number(m[1].replace(',', '.'));
  const h = Number(m[2].replace(',', '.'));
  return (d < 10 ? d * 100 : d) * 1000 + (h < 10 ? h * 100 : h);
}

function textValue(o, key) {
  if (key === 'admin') return o.admins ? `${o.admins.code} ${o.admins.name}` : '';
  return String(o[key] ?? '').trim();
}

export function sortOrders(orders, key, dir = 'asc') {
  if (!key) return orders;
  const sign = dir === 'desc' ? -1 : 1;
  return [...orders].sort((a, b) => {
    if (NUMERIC.has(key)) return sign * ((Number(a[key]) || 0) - (Number(b[key]) || 0));
    if (key === 'pool_spec') return sign * (poolKey(a[key]) - poolKey(b[key]));
    const x = textValue(a, key);
    const y = textValue(b, key);
    // nilai kosong selalu di bawah
    if (!x || !y) return x ? -1 : y ? 1 : 0;
    return sign * collator.compare(x, y);
  });
}
