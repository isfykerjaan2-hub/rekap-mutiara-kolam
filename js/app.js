import { formatRupiah, formatSheetDate, getTodayIsoDate } from './config.js';
import { DEFAULT_POOL_PRICES, INDONESIA_PROVINCES, SAMPLE_CHATS } from './master-data.js';
import { calculatePeriodSummary, calculateSubsidy } from './calculator.js';
import { composeFullAddress, parseWhatsAppChat } from './wa-parser.js';
import { exportOrdersToExcel } from './excel-export.js';
import { sortOrders } from './table-sort.js';
import { exportReportPdf } from './pdf-export.js';
import { breakdownToText, buildPoolBreakdown } from './pool-detail.js';
import { buildCustomers, searchCustomers } from './customers.js';
import {
  createAdmin,
  deleteOrder,
  fetchAdminOrders,
  fetchAdmins,
  fetchOrders,
  fetchPoolPrices,
  getSession,
  getSupabaseClient,
  insertOrder,
  signIn,
  signOut,
  toggleAdminActive,
  updateAdminToken,
  updateOrder,
  updatePoolPrice,
  verifyAdminToken,
} from './supabase-client.js';

const state = {
  session: null,
  sort: null,
  admins: [],
  allAdmins: [],
  poolPrices: [...DEFAULT_POOL_PRICES],
  orders: [],
  sampleIndex: 0,
  verifiedKey: '',
  verifySeq: 0,
  customers: [],
};

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'default') {
  const container = $('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function setConnectionBadge(connected, label) {
  const badge = $('connection-badge');
  badge.textContent = label;
  badge.className = `badge ${connected ? 'badge-success' : 'badge-warning'}`;
}

function populateProvinceDatalist() {
  const dl = $('province-datalist');
  dl.innerHTML = INDONESIA_PROVINCES.map((p) => `<option value="${escapeHtml(p)}"></option>`).join('');
}

function populateYearFilter() {
  const currentYear = new Date().getFullYear();
  const years = [currentYear - 1, currentYear, currentYear + 1];
  const sel = $('filter-year');
  sel.innerHTML =
    `<option value="all">Semua Tahun</option>` +
    years.map((y) => `<option value="${y}" ${y === currentYear ? 'selected' : ''}>${y}</option>`).join('');
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
}

function populateAdminSelects() {
  const inputSel = $('input-admin');
  const prevInputVal = inputSel.value;
  if (state.admins.length === 0) {
    inputSel.innerHTML = '<option value="">Belum ada admin aktif</option>';
  } else {
    inputSel.innerHTML = state.admins
      .map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.code)} — ${escapeHtml(a.name)}</option>`)
      .join('');
    if (prevInputVal && state.admins.some((a) => a.id === prevInputVal)) {
      inputSel.value = prevInputVal;
    }
  }

  const adminSource = state.allAdmins.length ? state.allAdmins : state.admins;
  const filterSel = $('filter-admin');
  const prevFilter = filterSel.value || 'all';
  filterSel.innerHTML =
    '<option value="all">Semua Admin</option>' +
    adminSource
      .map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.code)} — ${escapeHtml(a.name)}</option>`)
      .join('');
  filterSel.value = prevFilter;

  const editSel = $('ed-admin');
  editSel.innerHTML = adminSource
    .map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.code)} — ${escapeHtml(a.name)}</option>`)
    .join('');
}

/* ===== Token Admin (diverifikasi sekali, tetap berlaku selama admin & token tidak diubah) ===== */
function setInputLocked(locked) {
  ['input-chat', 'btn-parse-chat', 'btn-load-sample', 'btn-save-order'].forEach((id) => {
    $(id).disabled = locked;
  });
}

function setTokenStatus(kind) {
  const badge = $('token-status');
  const map = {
    idle: ['badge badge-warning', 'Belum diverifikasi'],
    checking: ['badge badge-neutral', 'Memeriksa...'],
    ok: ['badge badge-success', 'Terverifikasi'],
    fail: ['badge badge-danger', 'Tidak cocok'],
  };
  badge.className = map[kind][0];
  badge.textContent = map[kind][1];
}

function syncOrdersTabAccess() {
  const verified = Boolean(state.verifiedKey);
  const allowed = Boolean(state.session) || verified;
  $('customers-login-note').classList.toggle('hidden', allowed);
  $('customers-workspace').classList.toggle('hidden', !allowed);

  const scope = $('orders-scope');
  if (state.session) {
    scope.textContent = 'Anda login sebagai pemilik: menampilkan orderan semua admin.';
  } else if (verified) {
    const admin = state.admins.find((a) => a.id === $('input-admin').value);
    scope.textContent = `Menampilkan orderan yang diinput oleh ${admin ? `${admin.code} — ${admin.name}` : 'admin terpilih'}.`;
  }
  if (!allowed) {
    state.customers = [];
    $('customer-results').innerHTML = '';
    $('customer-summary').textContent = '';
  }
}

function resetVerification() {
  state.verifySeq += 1;
  state.verifiedKey = '';
  setInputLocked(true);
  setTokenStatus('idle');
  $('token-alert').classList.add('hidden');
  syncOrdersTabAccess();
}

async function verifyToken() {
  const adminId = $('input-admin').value;
  const token = $('input-token').value.trim();
  if (!adminId || !/^\d{4}$/.test(token)) {
    resetVerification();
    return;
  }
  const key = `${adminId}:${token}`;
  if (state.verifiedKey === key) return;

  const seq = ++state.verifySeq;
  state.verifiedKey = '';
  syncOrdersTabAccess();
  setInputLocked(true);
  setTokenStatus('checking');
  $('token-alert').classList.add('hidden');
  try {
    const ok = await verifyAdminToken(adminId, token);
    if (seq !== state.verifySeq) return; // admin/token sudah diubah saat menunggu
    if (ok) {
      state.verifiedKey = key;
      setInputLocked(false);
      setTokenStatus('ok');
      syncOrdersTabAccess();
    } else {
      state.verifiedKey = '';
      setInputLocked(true);
      setTokenStatus('fail');
      syncOrdersTabAccess();
      $('token-alert').textContent = 'User Admin dan Token tidak cocok.';
      $('token-alert').classList.remove('hidden');
      showToast('User Admin dan Token tidak cocok.', 'error');
    }
  } catch (err) {
    if (seq !== state.verifySeq) return;
    state.verifiedKey = '';
    setInputLocked(true);
    setTokenStatus('idle');
    showToast(`Gagal memverifikasi token: ${err.message}`, 'error');
  }
}

function updateSubsidyPreview() {
  const type = $('pv-discount-type').value;
  const amount = Number($('pv-discount-amount').value) || 0;
  const subsidy = calculateSubsidy(type, amount);
  $('pv-subsidy-preview').textContent = `Subsidi: ${formatRupiah(subsidy)}`;

  const hint = $('pv-discount-hint');
  if (type === 'free') hint.textContent = 'Isi ongkir awal yang digratiskan (subsidi 100%)';
  else if (type === 'discount_50') hint.textContent = 'Isi nominal diskon 50%-nya (misal 25000 dari 50000)';
  else if (type === 'fixed_cut') hint.textContent = 'Isi nominal potongan (subsidi = potongan - 10.000)';
  else hint.textContent = 'Isi 0 jika tidak ada potongan ongkir';
}

function fillPreviewForm(parsed) {
  $('pv-name').value = parsed.customer_name || '';
  $('pv-phone').value = parsed.phone || '';
  $('pv-province').value = parsed.province || '';
  $('pv-city').value = parsed.city || '';
  $('pv-street').value = parsed.street || '';
  $('pv-village').value = parsed.village || '';
  $('pv-district').value = parsed.district || '';
  $('pv-pool-spec').value = parsed.pool_spec || '';
  $('pv-pool-qty').value = parsed.pool_qty || 1;
  $('pv-pool-price').value = parsed.pool_price || 0;
  $('pv-extra-fee').value = parsed.extra_fee || 0;
  $('pv-shipping-paid').value = parsed.shipping_paid || 0;
  $('pv-total-cost').value = parsed.total_cost || 0;
  $('pv-payment').value = parsed.payment_method || 'COD';
  $('pv-discount-type').value = parsed.shipping_discount_type || 'none';
  $('pv-discount-amount').value = parsed.shipping_discount_amount || 0;
  $('pv-notes').value = parsed.notes || '';
  $('pv-poster-price').value = parsed.poster_normal_price || 0;

  updateSubsidyPreview();

  const statusBadge = $('parse-status-badge');
  statusBadge.textContent = 'Terbaca — Siap Cek';
  statusBadge.className = 'badge badge-success';

  const posterAlert = $('poster-alert');
  const alertParts = [];
  if (parsed.pool_discount > 0) {
    alertParts.push(
      `<strong>Deteksi Potongan Harga Kolam:</strong> Harga kolam di chat (<strong>${formatRupiah(parsed.pool_price)}</strong>) ` +
        `lebih rendah <strong>${formatRupiah(parsed.pool_discount)}</strong> dari harga normal poster (<strong>${formatRupiah(parsed.poster_normal_price)}</strong>).`
    );
  } else if (parsed.poster_normal_price > 0) {
    alertParts.push(
      `Harga normal poster (${escapeHtml(parsed.pool_spec)}): <strong>${formatRupiah(parsed.poster_normal_price)}</strong>.`
    );
  }
  if (parsed.shipping_cut_mentioned && parsed.shipping_discount_type === 'none') {
    alertParts.push(
      `Terdeteksi catatan <strong>"ongkir sudah dipotong"</strong> — bila ada diskon 50% atau potongan di atas Rp10.000, silakan pilih jenis potongannya di kotak Subsidi Ongkir.`
    );
  }

  if (alertParts.length > 0) {
    posterAlert.className = parsed.pool_discount > 0 || parsed.shipping_cut_mentioned ? 'alert alert-warning' : 'alert alert-info';
    posterAlert.innerHTML = alertParts.join('<br>');
    posterAlert.classList.remove('hidden');
  } else {
    posterAlert.classList.add('hidden');
  }
}

function resetInputForm(keepAdminAndDate = true) {
  if (!keepAdminAndDate) {
    $('input-date').value = getTodayIsoDate();
  }
  $('input-chat').value = '';
  $('preview-form').reset();
  $('pv-pool-qty').value = 1;
  $('pv-pool-price').value = 0;
  $('pv-extra-fee').value = 0;
  $('pv-shipping-paid').value = 0;
  $('pv-total-cost').value = 0;
  $('pv-discount-type').value = 'none';
  $('pv-discount-amount').value = 0;
  $('pv-poster-price').value = 0;
  $('poster-alert').classList.add('hidden');
  const badge = $('parse-status-badge');
  badge.textContent = 'Belum diproses';
  badge.className = 'badge badge-neutral';
  updateSubsidyPreview();
}

function getFilteredOrders() {
  const paymentFilter = $('filter-payment').value;
  const search = $('filter-search').value.trim().toLowerCase();

  const rows = state.orders.filter((o) => {
    if (paymentFilter !== 'all' && o.payment_method !== paymentFilter) return false;
    if (search) {
      const hay = [
        o.customer_name,
        o.phone,
        o.city,
        o.province,
        o.pool_spec,
        o.notes,
        o.admins?.name,
        o.admins?.code,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
  const sort = $('toggle-sort').checked ? state.sort : null;
  return sort ? sortOrders(rows, sort.key, sort.dir) : rows;
}

function dateRange() {
  if (!$('toggle-date-range').checked) return null;
  let from = $('filter-date-from').value;
  let to = $('filter-date-to').value;
  if (from && to && from > to) [from, to] = [to, from];
  return { from, to };
}

function updateSortHeaders() {
  const on = $('toggle-sort').checked;
  $('rekap-table').classList.toggle('sortable', on);
  $('sort-hint').classList.toggle('hidden', !on);
  document.querySelectorAll('#rekap-table th[data-sort]').forEach((th) => {
    const active = on && state.sort?.key === th.dataset.sort;
    if (active) th.setAttribute('aria-sort', state.sort.dir === 'asc' ? 'ascending' : 'descending');
    else th.removeAttribute('aria-sort');
    if (on) th.tabIndex = 0;
    else th.removeAttribute('tabindex');
  });
}

function cycleSort(th) {
  if (!th || !$('toggle-sort').checked) return;
  const key = th.dataset.sort;
  if (state.sort?.key !== key) state.sort = { key, dir: 'asc' };
  else if (state.sort.dir === 'asc') state.sort = { key, dir: 'desc' };
  else state.sort = null;
  updateSortHeaders();
  renderRekapView();
}

function renderRekapView() {
  const filtered = getFilteredOrders();
  const summary = calculatePeriodSummary(filtered);

  $('order-count-label').textContent = `${summary.orderCount} order`;
  $('kpi-omzet-kolam').textContent = formatRupiah(summary.omzetBersihKolam);
  $('kpi-qty-sub').textContent = `${summary.totalPoolQty} unit kolam`;
  $('kpi-omzet-pajak').textContent = formatRupiah(summary.omzetSetelahPajak);
  $('kpi-pajak-sub').textContent = `Pajak 5%: ${formatRupiah(summary.pajak5Persen)}`;
  $('kpi-subsidi').textContent = formatRupiah(summary.totalSubsidiOngkir);
  $('kpi-ongkir-sub').textContent = `Ongkir pembeli: ${formatRupiah(summary.totalOngkir)}`;
  $('kpi-omzet-akhir').textContent = formatRupiah(summary.omzetAkhir);
  $('kpi-total-tagihan').textContent = `Omzet kotor: ${formatRupiah(summary.totalBiaya)}`;

  const tbody = $('rekap-tbody');
  const tfoot = $('rekap-tfoot');
  const mobileList = $('rekap-mobile-list');

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="16" style="text-align:center;padding:24px;color:var(--text-muted)">Belum ada data order pada filter ini.</td></tr>';
    tfoot.innerHTML = '';
    mobileList.innerHTML = '<div class="card" style="text-align:center;color:var(--text-muted)">Belum ada data order pada filter ini.</div>';
    return;
  }

  tbody.innerHTML = filtered
    .map((o) => {
      const adminLabel = o.admins ? `${o.admins.code} ${o.admins.name}` : '-';
      const subsidy = Number(o.shipping_subsidy) || 0;
      return `
        <tr>
          <td style="white-space:nowrap">${escapeHtml(formatSheetDate(o.order_date))}</td>
          <td style="white-space:nowrap">${escapeHtml(adminLabel)}</td>
          <td><strong>${escapeHtml(o.customer_name)}</strong></td>
          <td>${escapeHtml(o.phone)}</td>
          <td>${escapeHtml(o.province)}</td>
          <td>${escapeHtml(o.city)}</td>
          <td class="cell-address">${escapeHtml(o.address)}</td>
          <td style="white-space:nowrap"><strong>${escapeHtml(o.pool_spec)}</strong></td>
          <td class="num">${Number(o.pool_qty) || 0}</td>
          <td class="num">${formatRupiah(o.pool_price)}</td>
          <td class="num">${formatRupiah(o.shipping_paid)}</td>
          <td class="num"><strong>${formatRupiah(o.total_cost)}</strong></td>
          <td><span class="badge badge-neutral">${escapeHtml(o.payment_method)}</span></td>
          <td class="num">${subsidy > 0 ? `<span class="badge badge-warning">${formatRupiah(subsidy)}</span>` : 'Rp0'}</td>
          <td class="cell-notes">${escapeHtml(o.notes)}</td>
          <td style="white-space:nowrap">
            <button type="button" class="btn btn-xs btn-outline" data-action="edit" data-id="${escapeHtml(o.id)}">Edit</button>
            <button type="button" class="btn btn-xs btn-danger" data-action="delete" data-id="${escapeHtml(o.id)}">Hapus</button>
          </td>
        </tr>
      `;
    })
    .join('');

  tfoot.innerHTML = `
    <tr>
      <td colspan="8">TOTAL (${summary.orderCount} Order)</td>
      <td class="num">${summary.totalPoolQty}</td>
      <td class="num">${formatRupiah(summary.omzetBersihKolam)}</td>
      <td class="num">${formatRupiah(summary.totalOngkir)}</td>
      <td class="num">${formatRupiah(summary.totalBiaya)}</td>
      <td></td>
      <td class="num">${formatRupiah(summary.totalSubsidiOngkir)}</td>
      <td colspan="2"></td>
    </tr>
  `;

  mobileList.innerHTML = filtered
    .map((o) => {
      const adminLabel = o.admins ? `${o.admins.code} ${o.admins.name}` : '-';
      const subsidy = Number(o.shipping_subsidy) || 0;
      return `
        <div class="mobile-order-card">
          <div class="mobile-order-top">
            <div>
              <strong>${escapeHtml(o.customer_name)}</strong>
              <div class="mobile-order-meta">
                ${escapeHtml(formatSheetDate(o.order_date))} • ${escapeHtml(adminLabel)} • ${escapeHtml(o.phone || '-')}
              </div>
            </div>
            <span class="badge badge-neutral">${escapeHtml(o.payment_method)}</span>
          </div>
          <div class="mobile-order-meta">
            <strong>${escapeHtml(o.pool_spec)}</strong> (${Number(o.pool_qty) || 0} pcs) — ${escapeHtml(o.city || '-')}, ${escapeHtml(o.province || '-')}
          </div>
          <div class="mobile-order-money">
            <div><span class="hint">Kolam</span><br><strong>${formatRupiah(o.pool_price)}</strong></div>
            <div><span class="hint">Ongkir</span><br><strong>${formatRupiah(o.shipping_paid)}</strong></div>
            <div><span class="hint">Total</span><br><strong>${formatRupiah(o.total_cost)}</strong></div>
          </div>
          ${subsidy > 0 ? `<div style="margin-bottom:6px"><span class="badge badge-warning">Subsidi Ongkir: ${formatRupiah(subsidy)}</span></div>` : ''}
          ${o.notes ? `<div class="mobile-order-meta">${escapeHtml(o.notes)}</div>` : ''}
          <div class="btn-group">
            <button type="button" class="btn btn-xs btn-outline" data-action="edit" data-id="${escapeHtml(o.id)}">Edit / Chat</button>
            <button type="button" class="btn btn-xs btn-danger" data-action="delete" data-id="${escapeHtml(o.id)}">Hapus</button>
          </div>
        </div>
      `;
    })
    .join('');
}

/* ===== Profil Pembeli ===== */
function waLink(phoneKey) {
  return phoneKey.startsWith('0') ? `https://wa.me/62${phoneKey.slice(1)}` : '';
}

function renderCustomerResults(list) {
  const box = $('customer-results');
  const summary = $('customer-summary');

  if (list.length === 0) {
    summary.textContent = '';
    box.innerHTML =
      '<div class="card" style="text-align:center;color:var(--text-muted)">Tidak ada pembeli yang cocok dengan pencarian ini.</div>';
    return;
  }

  const totalTx = list.reduce((acc, c) => acc + c.totalOrders, 0);
  summary.textContent = `${list.length} pembeli ditemukan • ${totalTx} transaksi`;
  const openDetails = list.length <= 3 ? 'open' : '';

  box.innerHTML = list
    .map((c) => {
      const place = [c.city, c.province].filter(Boolean).join(', ');
      const wa = waLink(c.phoneKey);
      const repeat = c.totalOrders >= 2;
      const rows = c.orders
        .map((o) => {
          const adminLabel = o.admins ? `${o.admins.code} ${o.admins.name}` : '-';
          return `
            <tr>
              <td style="white-space:nowrap">${escapeHtml(formatSheetDate(o.order_date))}</td>
              <td style="white-space:nowrap">${escapeHtml(adminLabel)}</td>
              <td style="white-space:nowrap"><strong>${escapeHtml(o.pool_spec)}</strong></td>
              <td class="num">${Number(o.pool_qty) || 0}</td>
              <td class="num">${formatRupiah(o.pool_price)}</td>
              <td class="num">${formatRupiah(o.shipping_paid)}</td>
              <td class="num"><strong>${formatRupiah(o.total_cost)}</strong></td>
              <td><span class="badge badge-neutral">${escapeHtml(o.payment_method)}</span></td>
              <td class="cell-notes">${escapeHtml(o.notes)}</td>
            </tr>`;
        })
        .join('');

      return `
        <article class="card customer-card">
          <div class="customer-head">
            <div>
              <h3 class="customer-name">${escapeHtml(c.name)}</h3>
              <div class="customer-meta">
                ${escapeHtml(c.phone || 'No. HP belum ada')}${wa ? ` • <a href="${wa}" target="_blank" rel="noopener">Chat WhatsApp</a>` : ''}
                ${place ? ` • ${escapeHtml(place)}` : ''}
              </div>
            </div>
            <span class="badge ${repeat ? 'badge-success' : 'badge-neutral'}">${repeat ? 'Pelanggan Ulang' : 'Pembeli Baru'}</span>
          </div>
          <div class="customer-stats">
            <div><span class="hint">Jumlah Transaksi</span><strong>${c.totalOrders}x</strong></div>
            <div><span class="hint">Total Kolam</span><strong>${c.totalQty} unit</strong></div>
            <div><span class="hint">Total Belanja</span><strong>${formatRupiah(c.totalSpent)}</strong></div>
            <div><span class="hint">Terakhir Beli</span><strong>${escapeHtml(formatSheetDate(c.lastDate))}</strong></div>
          </div>
          <div class="customer-meta"><strong>Alamat terakhir:</strong> ${escapeHtml(c.address || '-')}</div>
          <div class="customer-meta"><strong>Pembeli sejak:</strong> ${escapeHtml(formatSheetDate(c.firstDate))}</div>
          <details ${openDetails}>
            <summary>Riwayat Transaksi (${c.totalOrders})</summary>
            <div class="table-scroll">
              <table class="rekap-table">
                <thead>
                  <tr>
                    <th>Tanggal</th><th>Admin</th><th>Kolam Diorder</th><th class="num">Jumlah</th>
                    <th class="num">Harga Kolam</th><th class="num">Ongkir</th><th class="num">Total Biaya</th>
                    <th>Pembayaran</th><th>Keterangan</th>
                  </tr>
                </thead>
                <tbody>${rows}</tbody>
              </table>
            </div>
          </details>
        </article>`;
    })
    .join('');
}

async function showCustomers() {
  const btn = $('btn-customer-search');
  btn.disabled = true;
  btn.textContent = 'Memuat...';
  try {
    // Ambil seluruh order (semua tahun) agar riwayat pembeli lengkap.
    let orders;
    if (state.session) {
      orders = await fetchOrders({ year: 'all', month: 'all', adminId: 'all' });
    } else {
      const adminId = $('input-admin').value;
      const token = $('input-token').value.trim();
      if (state.verifiedKey !== `${adminId}:${token}`) {
        showToast('Verifikasi User Admin dan Token terlebih dahulu.', 'error');
        syncOrdersTabAccess();
        return;
      }
      orders = await fetchAdminOrders(adminId, token);
      if (orders === null) {
        resetVerification();
        showToast('User Admin dan Token tidak cocok, atau terlalu banyak percobaan. Coba lagi beberapa menit.', 'error');
        return;
      }
      const owner = state.admins.find((a) => a.id === adminId);
      orders.forEach((o) => {
        o.admins = owner ? { id: owner.id, code: owner.code, name: owner.name } : null;
      });
    }
    state.customers = buildCustomers(orders);
    renderCustomerResults(searchCustomers(state.customers, $('customer-query').value));
  } catch (err) {
    showToast(`Gagal memuat data pembeli: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Tampilkan Data';
  }
}

function renderAdminManagement() {
  const container = $('admin-list');
  if (state.allAdmins.length === 0) {
    container.innerHTML = '<p class="card-desc">Belum ada admin.</p>';
    return;
  }
  container.innerHTML = state.allAdmins
    .map(
      (a) => `
      <div class="admin-item">
        <div>
          <strong>${escapeHtml(a.code)} — ${escapeHtml(a.name)}</strong>
          <span class="badge ${a.is_active ? 'badge-success' : 'badge-neutral'}">${a.is_active ? 'Aktif' : 'Nonaktif'}</span>
          <span class="badge ${a.token ? 'badge-success' : 'badge-warning'}">${a.token ? 'Token terisi' : 'Token belum diatur'}</span>
        </div>
        <div class="btn-group">
        <button type="button" class="btn btn-xs btn-outline" data-edit-token="${escapeHtml(a.id)}">Ubah Token</button>
        <button
          type="button"
          class="btn btn-xs ${a.is_active ? 'btn-ghost' : 'btn-primary'}"
          data-toggle-admin="${escapeHtml(a.id)}"
          data-next-active="${!a.is_active}"
        >
          ${a.is_active ? 'Nonaktifkan' : 'Aktifkan'}
        </button>
        </div>
      </div>
    `
    )
    .join('');
}

function renderPriceTable() {
  const tbody = $('price-tbody');
  tbody.innerHTML = state.poolPrices
    .map(
      (p) => `
      <tr>
        <td><strong>${escapeHtml(p.code)}</strong></td>
        <td>${escapeHtml(p.diameter_label)}</td>
        <td>${escapeHtml(p.height_label)}</td>
        <td class="num">
          <input
            type="number"
            min="0"
            step="1000"
            value="${Number(p.price) || 0}"
            data-price-input="${escapeHtml(p.id)}"
            style="width:120px;text-align:right;padding:5px 8px"
          />
        </td>
        <td>
          <button type="button" class="btn btn-xs btn-outline" data-save-price="${escapeHtml(p.id)}">Simpan</button>
        </td>
      </tr>
    `
    )
    .join('');
}

async function loadOrdersFromCloud() {
  if (!state.session) return;
  try {
    const year = $('filter-year').value;
    const month = $('filter-month').value;
    const adminId = $('filter-admin').value;
    state.orders = await fetchOrders({ year, month, adminId, range: dateRange() });
    renderRekapView();
  } catch (err) {
    showToast(`Gagal memuat order: ${err.message}`, 'error');
  }
}

async function syncAuthUI(session) {
  state.session = session;
  const loggedIn = Boolean(session);

  $('lock-indicator').classList.toggle('hidden', loggedIn);
  $('btn-auth-status').classList.toggle('hidden', !loggedIn);
  $('rekap-login-gate').classList.toggle('hidden', loggedIn);
  $('rekap-workspace').classList.toggle('hidden', !loggedIn);
  $('settings-login-note').classList.toggle('hidden', loggedIn);
  $('settings-workspace').classList.toggle('hidden', !loggedIn);
  syncOrdersTabAccess();

  if (loggedIn) {
    const email = session.user?.email || 'Admin';
    $('auth-user-label').textContent = email.replace(/@mutiarakolam\.local$/, '');
    try {
      state.allAdmins = await fetchAdmins(true);
      populateAdminSelects();
      renderAdminManagement();
      renderPriceTable();
      await loadOrdersFromCloud();
    } catch (err) {
      showToast(`Gagal memuat data admin: ${err.message}`, 'error');
    }
  }
}

function openEditModal(orderId) {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return;

  $('ed-id').value = order.id;
  $('ed-admin').value = order.admin_id;
  $('ed-date').value = order.order_date;
  $('ed-name').value = order.customer_name || '';
  $('ed-phone').value = order.phone || '';
  $('ed-province').value = order.province || '';
  $('ed-city').value = order.city || '';
  $('ed-address').value = order.address || '';
  $('ed-pool-spec').value = order.pool_spec || '';
  $('ed-pool-qty').value = order.pool_qty || 1;
  $('ed-pool-price').value = order.pool_price || 0;
  $('ed-extra-fee').value = order.extra_fee || 0;
  $('ed-shipping-paid').value = order.shipping_paid || 0;
  $('ed-total-cost').value = order.total_cost || 0;
  $('ed-payment').value = order.payment_method || 'COD';
  $('ed-discount-type').value = order.shipping_discount_type || 'none';
  $('ed-discount-amount').value = order.shipping_discount_amount || 0;
  $('ed-notes').value = order.notes || '';
  $('ed-raw-chat').textContent = order.raw_chat || '(Tidak ada salinan chat)';

  $('edit-modal').classList.remove('hidden');
}

function openPoolModal() {
  const b = buildPoolBreakdown(getFilteredOrders());
  state.poolBreakdown = b;
  const body = $('pool-detail-body');
  if (!b.total) {
    body.textContent = 'Belum ada kolam terjual pada filter ini.';
  } else {
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    body.innerHTML =
      `<div class="pool-total">TOTAL PENJUALAN : ${b.total} KOLAM</div>` +
      b.groups.map((g) => `<div class="pool-group"><div class="pool-group-title">${esc(g.label)} — ${g.qty} kolam (${g.percent})</div>` +
        g.specs.map((s) => `<div class="pool-row"><span>${esc(s.spec)}</span><span>${s.qty} kolam</span></div>`).join('') + '</div>').join('') +
      `<div class="pool-check">${b.groups.map((g) => g.qty).join(' + ')} = ${b.total} kolam ✅</div>`;
  }
  $('pool-modal').classList.remove('hidden');
}

function closePoolModal() {
  $('pool-modal').classList.add('hidden');
}

function closeEditModal() {
  $('edit-modal').classList.add('hidden');
}

function bindEvents() {
  // Tabs
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('btn-goto-login').addEventListener('click', () => switchTab('rekap'));
  $('btn-goto-login-customers').addEventListener('click', () => switchTab('input'));

  // Profil Pembeli
  $('customer-search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    showCustomers();
  });
  $('btn-customer-reset').addEventListener('click', () => {
    $('customer-query').value = '';
    $('customer-results').innerHTML = '';
    $('customer-summary').textContent = '';
  });

  // Sample & Reset
  $('btn-load-sample').addEventListener('click', () => {
    $('input-chat').value = SAMPLE_CHATS[state.sampleIndex % SAMPLE_CHATS.length];
    state.sampleIndex += 1;
    const parsed = parseWhatsAppChat($('input-chat').value, state.poolPrices);
    fillPreviewForm(parsed);
  });

  $('btn-clear-chat').addEventListener('click', () => resetInputForm(true));

  // Parse Chat
  $('btn-parse-chat').addEventListener('click', () => {
    const rawChat = $('input-chat').value.trim();
    if (!rawChat) {
      showToast('Tempel dulu Chat WhatsApp sebelum diproses.', 'error');
      return;
    }
    const parsed = parseWhatsAppChat(rawChat, state.poolPrices);
    fillPreviewForm(parsed);
    showToast('Chat berhasil dibaca ke Preview Form.', 'success');
  });

  // Token Admin: hanya angka, verifikasi otomatis saat 4 digit terisi
  $('input-token').addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4);
    verifyToken();
  });
  $('input-admin').addEventListener('change', verifyToken);

  $('pv-discount-type').addEventListener('change', updateSubsidyPreview);
  $('pv-discount-amount').addEventListener('input', updateSubsidyPreview);

  // Simpan Order (Tanpa Login)
  $('preview-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const adminId = $('input-admin').value;
    const orderDate = $('input-date').value;
    const customerName = $('pv-name').value.trim();
    const poolSpec = $('pv-pool-spec').value.trim();

    if (!adminId) {
      showToast('Pilih User Admin terlebih dahulu.', 'error');
      return;
    }
    if (state.verifiedKey !== `${adminId}:${$('input-token').value.trim()}`) {
      showToast('Verifikasi Token Admin terlebih dahulu.', 'error');
      return;
    }
    if (!customerName || !poolSpec) {
      showToast('Nama pemesan dan Kolam Diorder wajib diisi.', 'error');
      return;
    }

    const poolPrice = Math.max(0, Number($('pv-pool-price').value) || 0);
    const posterPrice = Math.max(0, Number($('pv-poster-price').value) || 0);
    const discountType = $('pv-discount-type').value;
    const discountAmount = Math.max(0, Number($('pv-discount-amount').value) || 0);

    const payload = {
      admin_id: adminId,
      order_date: orderDate,
      customer_name: customerName,
      phone: $('pv-phone').value.trim(),
      province: $('pv-province').value.trim(),
      city: $('pv-city').value.trim(),
      address: composeFullAddress({
        street: $('pv-street').value,
        village: $('pv-village').value,
        district: $('pv-district').value,
      }),
      pool_spec: poolSpec,
      pool_qty: Math.max(1, Number($('pv-pool-qty').value) || 1),
      pool_price: poolPrice,
      poster_normal_price: posterPrice,
      pool_discount: posterPrice > poolPrice && poolPrice > 0 ? posterPrice - poolPrice : 0,
      extra_fee: Math.max(0, Number($('pv-extra-fee').value) || 0),
      shipping_paid: Math.max(0, Number($('pv-shipping-paid').value) || 0),
      total_cost: Math.max(0, Number($('pv-total-cost').value) || 0),
      payment_method: $('pv-payment').value,
      shipping_discount_type: discountType,
      shipping_discount_amount: discountAmount,
      shipping_subsidy: calculateSubsidy(discountType, discountAmount),
      notes: $('pv-notes').value.trim(),
      raw_chat: $('input-chat').value.trim(),
    };

    const btn = $('btn-save-order');
    btn.disabled = true;
    btn.textContent = 'Menyimpan...';
    try {
      await insertOrder(payload);
      showToast('Order berhasil disimpan ke database cloud!', 'success');
      resetInputForm(true);
      if (state.session) {
        await loadOrdersFromCloud();
      }
    } catch (err) {
      showToast(`Gagal menyimpan: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Simpan Order ke Cloud';
    }
  });

  // Login Form
  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = $('login-error');
    errBox.classList.add('hidden');

    const btn = $('btn-login');
    btn.disabled = true;
    btn.textContent = 'Memverifikasi...';
    try {
      const data = await signIn($('login-username').value, $('login-password').value);
      await syncAuthUI(data.session);
      showToast('Login berhasil!', 'success');
    } catch (err) {
      errBox.textContent = `Login gagal: ${err.message}`;
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Masuk ke Rekap Penjualan';
    }
  });

  // Logout
  $('btn-auth-status').addEventListener('click', async () => {
    await signOut();
    await syncAuthUI(null);
    showToast('Anda telah keluar.');
  });

  // Rekap Filters
  ['filter-year', 'filter-month', 'filter-admin'].forEach((id) => {
    $(id).addEventListener('change', loadOrdersFromCloud);
  });
  $('filter-payment').addEventListener('change', renderRekapView);

  // Mode rentang tanggal custom (default mati: pakai Tahun/Bulan)
  $('toggle-date-range').addEventListener('change', (e) => {
    const on = e.target.checked;
    $('date-range-fields').classList.toggle('hidden', !on);
    $('filter-year').disabled = on;
    $('filter-month').disabled = on;
    loadOrdersFromCloud();
  });
  ['filter-date-from', 'filter-date-to'].forEach((id) => $(id).addEventListener('change', loadOrdersFromCloud));

  // Mode sortir kolom
  $('toggle-sort').addEventListener('change', () => {
    state.sort = null;
    updateSortHeaders();
    renderRekapView();
  });
  const thead = document.querySelector('#rekap-table thead');
  thead.addEventListener('click', (e) => cycleSort(e.target.closest('th[data-sort]')));
  thead.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    cycleSort(e.target.closest('th[data-sort]'));
  });
  $('filter-search').addEventListener('input', renderRekapView);
  $('btn-refresh-orders').addEventListener('click', loadOrdersFromCloud);

  // Export Excel
  $('btn-export-excel').addEventListener('click', async () => {
    const filtered = getFilteredOrders();
    if (filtered.length === 0) {
      showToast('Tidak ada data untuk diunduh.', 'error');
      return;
    }
    const adminMap = new Map((state.allAdmins.length ? state.allAdmins : state.admins).map((a) => [a.id, a]));
    const btn = $('btn-export-excel');
    btn.disabled = true;
    btn.textContent = 'Menyiapkan Excel...';
    try {
      const adminSel = $('filter-admin');
      const name = await exportOrdersToExcel(filtered, adminMap, {
        year: $('filter-year').value,
        month: $('filter-month').value,
        adminLabel: adminSel.value === 'all' ? '' : adminSel.options[adminSel.selectedIndex].textContent.trim(),
        range: dateRange(),
        keepOrder: Boolean($('toggle-sort').checked && state.sort),
      });
      showToast(`Berhasil mengunduh ${name}`, 'success');
    } catch (err) {
      showToast(`Gagal export Excel: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Download Excel (.xlsx)';
    }
  });

  // Export PDF
  $('btn-export-pdf').addEventListener('click', async () => {
    const filtered = getFilteredOrders();
    if (filtered.length === 0) {
      showToast('Tidak ada data untuk diunduh.', 'error');
      return;
    }
    const adminId = $('filter-admin').value;
    const adminSel = $('filter-admin');
    const payment = $('filter-payment').value;
    const btn = $('btn-export-pdf');
    btn.disabled = true;
    btn.textContent = 'Menyiapkan PDF...';
    try {
      const name = await exportReportPdf(filtered, {
        year: $('filter-year').value,
        month: $('filter-month').value,
        adminLabel: adminId === 'all' ? '' : adminSel.options[adminSel.selectedIndex].textContent.trim(),
        paymentLabel: payment === 'all' ? '' : payment,
        search: $('filter-search').value.trim(),
        range: dateRange(),
        keepOrder: Boolean($('toggle-sort').checked && state.sort),
        adminMap: new Map((state.allAdmins.length ? state.allAdmins : state.admins).map((a) => [a.id, a])),
      });
      showToast(`PDF diunduh: ${name}`, 'success');
    } catch (err) {
      showToast(`Gagal export PDF: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Download PDF';
    }
  });

  // Table & Mobile Card Actions (Edit / Delete)
  const handleOrderAction = async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    const action = btn.dataset.action;
    if (action === 'edit') {
      openEditModal(id);
    } else if (action === 'delete') {
      const target = state.orders.find((o) => o.id === id);
      if (confirm(`Hapus order atas nama "${target?.customer_name || ''}"?`)) {
        try {
          await deleteOrder(id);
          showToast('Order dihapus.', 'success');
          await loadOrdersFromCloud();
        } catch (err) {
          showToast(`Gagal menghapus: ${err.message}`, 'error');
        }
      }
    }
  };
  $('rekap-tbody').addEventListener('click', handleOrderAction);
  $('rekap-mobile-list').addEventListener('click', handleOrderAction);

  $('kpi-card-kolam').addEventListener('click', openPoolModal);
  $('kpi-card-kolam').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPoolModal(); }
  });
  $('pool-modal').addEventListener('click', (e) => {
    if (e.target.dataset.closePool === 'true') closePoolModal();
  });
  $('btn-copy-pool').addEventListener('click', async () => {
    if (!state.poolBreakdown?.total) return;
    try {
      await navigator.clipboard.writeText(breakdownToText(state.poolBreakdown));
      showToast('Rincian kolam disalin.', 'success');
    } catch {
      showToast('Gagal menyalin. Salin manual dari layar.', 'error');
    }
  });

  // Edit Modal Close & Submit
  $('edit-modal').addEventListener('click', (e) => {
    if (e.target.dataset.closeModal === 'true') closeEditModal();
  });

  $('edit-order-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('ed-id').value;
    const discType = $('ed-discount-type').value;
    const discAmount = Math.max(0, Number($('ed-discount-amount').value) || 0);

    const payload = {
      admin_id: $('ed-admin').value,
      order_date: $('ed-date').value,
      customer_name: $('ed-name').value.trim(),
      phone: $('ed-phone').value.trim(),
      province: $('ed-province').value.trim(),
      city: $('ed-city').value.trim(),
      address: $('ed-address').value.trim(),
      pool_spec: $('ed-pool-spec').value.trim(),
      pool_qty: Math.max(1, Number($('ed-pool-qty').value) || 1),
      pool_price: Math.max(0, Number($('ed-pool-price').value) || 0),
      extra_fee: Math.max(0, Number($('ed-extra-fee').value) || 0),
      shipping_paid: Math.max(0, Number($('ed-shipping-paid').value) || 0),
      total_cost: Math.max(0, Number($('ed-total-cost').value) || 0),
      payment_method: $('ed-payment').value,
      shipping_discount_type: discType,
      shipping_discount_amount: discAmount,
      shipping_subsidy: calculateSubsidy(discType, discAmount),
      notes: $('ed-notes').value.trim(),
    };

    try {
      await updateOrder(id, payload);
      closeEditModal();
      showToast('Perubahan order disimpan.', 'success');
      await loadOrdersFromCloud();
    } catch (err) {
      showToast(`Gagal memperbarui: ${err.message}`, 'error');
    }
  });

  // Admin Management
  $('add-admin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await createAdmin({
        code: $('new-admin-code').value,
        name: $('new-admin-name').value,
        token: $('new-admin-token').value,
      });
      $('add-admin-form').reset();
      state.admins = await fetchAdmins(false);
      state.allAdmins = await fetchAdmins(true);
      populateAdminSelects();
      renderAdminManagement();
      showToast('User Admin baru ditambahkan.', 'success');
    } catch (err) {
      showToast(`Gagal menambah admin: ${err.message}`, 'error');
    }
  });

  $('admin-list').addEventListener('click', async (e) => {
    const tokenBtn = e.target.closest('[data-edit-token]');
    if (tokenBtn) {
      const admin = state.allAdmins.find((a) => a.id === tokenBtn.dataset.editToken);
      const input = prompt(`Token baru untuk ${admin ? admin.code + ' - ' + admin.name : 'admin'}\n(4 angka terakhir No. HP admin):`);
      if (input === null) return;
      const token = input.trim();
      if (!/^\d{4}$/.test(token)) {
        showToast('Token harus tepat 4 angka.', 'error');
        return;
      }
      try {
        await updateAdminToken(tokenBtn.dataset.editToken, token);
        state.allAdmins = await fetchAdmins(true);
        renderAdminManagement();
        showToast('Token admin diperbarui.', 'success');
      } catch (err) {
        showToast(`Gagal mengubah token: ${err.message}`, 'error');
      }
      return;
    }
    const btn = e.target.closest('[data-toggle-admin]');
    if (!btn) return;
    const id = btn.dataset.toggleAdmin;
    const nextActive = btn.dataset.nextActive === 'true';
    try {
      await toggleAdminActive(id, nextActive);
      state.admins = await fetchAdmins(false);
      state.allAdmins = await fetchAdmins(true);
      populateAdminSelects();
      renderAdminManagement();
      showToast('Status admin diperbarui.', 'success');
    } catch (err) {
      showToast(`Gagal mengubah status admin: ${err.message}`, 'error');
    }
  });

  // Master Price Save
  $('price-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-save-price]');
    if (!btn) return;
    const id = btn.dataset.savePrice;
    const input = document.querySelector(`[data-price-input="${id}"]`);
    if (!input) return;
    try {
      await updatePoolPrice(id, Number(input.value) || 0);
      state.poolPrices = await fetchPoolPrices();
      showToast('Harga master diperbarui.', 'success');
    } catch (err) {
      showToast(`Gagal memperbarui harga: ${err.message}`, 'error');
    }
  });
}

async function init() {
  $('input-date').value = getTodayIsoDate();
  populateProvinceDatalist();
  populateYearFilter();
  updateSubsidyPreview();
  bindEvents();
  resetVerification();

  try {
    const sb = getSupabaseClient();
    const [admins, prices, session] = await Promise.all([
      fetchAdmins(false),
      fetchPoolPrices(),
      getSession(),
    ]);

    state.admins = admins;
    if (prices.length > 0) {
      state.poolPrices = prices;
    }
    populateAdminSelects();
    setConnectionBadge(true, 'Cloud Terhubung');
    await syncAuthUI(session);

    sb.auth.onAuthStateChange((_event, nextSession) => {
      syncAuthUI(nextSession);
    });
  } catch (err) {
    setConnectionBadge(false, 'Offline / Gagal Konek');
    showToast(`Koneksi Supabase bermasalah: ${err.message}`, 'error');
  }
}

init();
