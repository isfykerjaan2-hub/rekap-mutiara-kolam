import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, USERNAME_EMAIL_DOMAIN } from './config.js';

let client = null;

export function getSupabaseClient() {
  if (client) return client;
  if (!window.supabase || !window.supabase.createClient) {
    throw new Error('Library Supabase JS gagal dimuat. Periksa koneksi internet.');
  }
  client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
    },
  });
  return client;
}

export function resolveLoginEmail(usernameOrEmail) {
  const raw = String(usernameOrEmail || '').trim();
  if (!raw) return '';
  if (raw.includes('@')) return raw;
  const slug = raw.toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return `${slug}@${USERNAME_EMAIL_DOMAIN}`;
}

export async function signIn(usernameOrEmail, password) {
  const sb = getSupabaseClient();
  const email = resolveLoginEmail(usernameOrEmail);
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const sb = getSupabaseClient();
  const { error } = await sb.auth.signOut();
  if (error) throw error;
}

export async function getSession() {
  const sb = getSupabaseClient();
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function fetchAdmins(includeInactive = false) {
  const sb = getSupabaseClient();
  // Kolom token hanya boleh dibaca user yang sudah login (anon tidak punya izin SELECT atas kolom token).
  const columns = includeInactive ? 'id, code, name, is_active, token' : 'id, code, name, is_active';
  let query = sb.from('admins').select(columns).order('code', { ascending: true });
  if (!includeInactive) {
    query = query.eq('is_active', true);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function createAdmin({ code, name, token }) {
  const sb = getSupabaseClient();
  const { data, error } = await sb
    .from('admins')
    .insert([{ code: code.trim(), name: name.trim(), token: String(token || '').trim(), is_active: true }])
    .select('id, code, name, is_active, token')
    .single();
  if (error) throw error;
  return data;
}

export async function toggleAdminActive(id, isActive) {
  const sb = getSupabaseClient();
  const { error } = await sb.from('admins').update({ is_active: isActive }).eq('id', id);
  if (error) throw error;
}

/** Order milik 1 admin (tanpa login), diverifikasi token di server. Mengembalikan null bila tidak cocok / terkunci. */
export async function fetchAdminOrders(adminId, token) {
  const sb = getSupabaseClient();
  const { data, error } = await sb.rpc('get_admin_orders', { p_admin_id: adminId, p_token: token });
  if (error) throw error;
  return data;
}

export async function updateAdminToken(id, token) {
  const sb = getSupabaseClient();
  const { error } = await sb.from('admins').update({ token: String(token).trim() }).eq('id', id);
  if (error) throw error;
}

/** Cek token di sisi server (fungsi RPC), token asli tidak pernah dikirim ke browser. */
export async function verifyAdminToken(adminId, token) {
  const sb = getSupabaseClient();
  const { data, error } = await sb.rpc('verify_admin_token', { p_admin_id: adminId, p_token: token });
  if (error) throw error;
  return data === true;
}

export async function fetchPoolPrices() {
  const sb = getSupabaseClient();
  const { data, error } = await sb
    .from('pool_prices')
    .select('id, code, diameter_label, height_label, price, sort_order')
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function updatePoolPrice(id, price) {
  const sb = getSupabaseClient();
  const { error } = await sb.from('pool_prices').update({ price: Number(price) || 0 }).eq('id', id);
  if (error) throw error;
}

/**
 * Penting: untuk input tanpa login (role anon), jangan panggil .select() setelah insert()
 * karena anon tidak punya izin SELECT pada tabel orders.
 */
export async function insertOrder(payload) {
  const sb = getSupabaseClient();
  const { error } = await sb.from('orders').insert([payload]);
  if (error) throw error;
}

export async function fetchOrders({ year, month, adminId, range } = {}) {
  // Supabase membatasi 1000 baris per request, jadi ambil per halaman sampai habis.
  const PAGE = 1000;
  const all = [];
  for (let from = 0; ; from += PAGE) {
    const rows = await fetchOrdersPage({ year, month, adminId, range }, from, from + PAGE - 1);
    all.push(...rows);
    if (rows.length < PAGE) break;
  }
  return all;
}

async function fetchOrdersPage({ year, month, adminId, range }, from, to) {
  const sb = getSupabaseClient();
  let query = sb
    .from('orders')
    .select(`
      id, admin_id, order_date, customer_name, phone, province, city, address,
      pool_spec, pool_qty, pool_price, poster_normal_price, pool_discount,
      extra_fee, shipping_paid, total_cost, payment_method,
      shipping_discount_type, shipping_discount_amount, shipping_subsidy,
      notes, raw_chat, created_at,
      admins ( id, code, name )
    `)
    .order('order_date', { ascending: true })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to);

  if (range) {
    // Rentang custom menggantikan filter Tahun/Bulan
    if (range.from) query = query.gte('order_date', range.from);
    if (range.to) query = query.lte('order_date', range.to);
  } else if (year && year !== 'all') {
    const startMonth = month && month !== 'all' ? month : '01';
    const endMonth = month && month !== 'all' ? month : '12';
    const lastDay = new Date(Number(year), Number(endMonth), 0).getDate();
    query = query
      .gte('order_date', `${year}-${startMonth}-01`)
      .lte('order_date', `${year}-${endMonth}-${String(lastDay).padStart(2, '0')}`);
  }

  if (adminId && adminId !== 'all') {
    query = query.eq('admin_id', adminId);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function updateOrder(id, payload) {
  const sb = getSupabaseClient();
  const { error } = await sb.from('orders').update(payload).eq('id', id);
  if (error) throw error;
}

export async function deleteOrder(id) {
  const sb = getSupabaseClient();
  const { error } = await sb.from('orders').delete().eq('id', id);
  if (error) throw error;
}
