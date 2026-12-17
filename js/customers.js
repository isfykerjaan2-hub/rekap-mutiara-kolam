/**
 * Profil Pembeli: pembeli dianggap SAMA bila Nama dan Nomor HP sama
 * (huruf besar/kecil & spasi berlebih diabaikan; +62 857-xxx == 0857xxx).
 */
export function normalizeName(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function normalizePhoneKey(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('62')) digits = '0' + digits.slice(2);
  else if (digits.startsWith('8')) digits = '0' + digits;
  return digits;
}

function compareOrdersDesc(a, b) {
  const byDate = String(b.order_date || '').localeCompare(String(a.order_date || ''));
  if (byDate !== 0) return byDate;
  return String(b.created_at || '').localeCompare(String(a.created_at || ''));
}

export function buildCustomers(orders = []) {
  const map = new Map();
  for (const o of orders) {
    const key = `${normalizeName(o.customer_name)}|${normalizePhoneKey(o.phone)}`;
    if (!map.has(key)) map.set(key, { key, phoneKey: normalizePhoneKey(o.phone), orders: [] });
    map.get(key).orders.push(o);
  }

  const customers = [];
  for (const c of map.values()) {
    c.orders.sort(compareOrdersDesc); // terbaru di atas
    const pick = (field) => c.orders.find((o) => String(o[field] || '').trim())?.[field] || '';
    c.name = pick('customer_name').replace(/\s+/g, ' ').trim();
    c.phone = pick('phone');
    c.city = pick('city');
    c.province = pick('province');
    c.address = pick('address');
    c.cities = [...new Set(c.orders.map((o) => String(o.city || '').trim()).filter(Boolean))];
    c.totalOrders = c.orders.length;
    c.totalQty = c.orders.reduce((a, o) => a + (Number(o.pool_qty) || 0), 0);
    c.totalSpent = c.orders.reduce((a, o) => a + (Number(o.total_cost) || 0), 0);
    c.lastDate = c.orders[0]?.order_date || '';
    c.firstDate = c.orders[c.orders.length - 1]?.order_date || '';
    customers.push(c);
  }
  customers.sort((a, b) => String(b.lastDate).localeCompare(String(a.lastDate)) || a.name.localeCompare(b.name));
  return customers;
}

/** Cari berdasarkan nama, nomor HP, atau kota/provinsi. Kosong = tampilkan semua pembeli. */
export function searchCustomers(customers, query) {
  const q = String(query || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!q) return customers;
  const qDigits = /^[\d+\s-]+$/.test(q) ? normalizePhoneKey(q) : '';
  return customers.filter((c) => {
    if (qDigits.length >= 4 && c.phoneKey.includes(qDigits)) return true;
    const hay = [c.name, c.province, ...c.cities].join(' ').toLowerCase();
    return hay.includes(q);
  });
}
