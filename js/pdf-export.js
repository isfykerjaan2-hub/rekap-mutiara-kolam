// Export laporan penjualan ke PDF (jsPDF + autotable dimuat saat dibutuhkan)
import { formatRupiah, formatSheetDate } from './config.js';
import { calculatePeriodSummary } from './calculator.js';
import { buildPoolBreakdown } from './pool-detail.js';

const MONTHS = ['JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI', 'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER'];
const LIBS = [
  ['jspdf', 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js', () => window.jspdf?.jsPDF],
  ['autotable', 'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js', () => window.jspdf?.jsPDF?.API?.autoTable],
];

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Pustaka PDF gagal dimuat. Periksa koneksi internet.'));
    document.head.appendChild(s);
  });
}

async function ensureLibs() {
  for (const [, src, ready] of LIBS) {
    if (!ready()) await loadScript(src);
  }
}

// Desa/Kelurahan/Jalan, Kecamatan, Kota/Kabupaten, Provinsi
export function fullAddress(o) {
  const parts = [];
  for (const raw of [o.address, o.city, o.province]) {
    const v = String(raw || '').trim().replace(/[\s,]+$/, '');
    if (v && !parts.join(', ').toLowerCase().endsWith(v.toLowerCase())) parts.push(v);
  }
  return parts.join(', ');
}

export function buildReportTitle({ year, month, adminLabel, range }) {
  const who = adminLabel ? adminLabel.replace(/\s*[—–]\s*/g, ' - ').toUpperCase() : 'SEMUA ADMIN';
  let scope = 'SEPANJANG WAKTU';
  const day = (d) => formatSheetDate(d).toUpperCase();
  if (range) {
    if (range.from && range.to) scope = `PERIODE ${day(range.from)} - ${day(range.to)}`;
    else if (range.from) scope = `SEJAK ${day(range.from)}`;
    else if (range.to) scope = `SAMPAI ${day(range.to)}`;
  } else if (year !== 'all' && month !== 'all') scope = `BULAN ${MONTHS[Number(month) - 1]} ${year}`;
  else if (year !== 'all') scope = `TAHUN ${year}`;
  else if (month !== 'all') scope = `BULAN ${MONTHS[Number(month) - 1]} (SEMUA TAHUN)`;
  return `LAPORAN PENJUALAN ${who} ${scope}`;
}

export async function exportReportPdf(orders, { year, month, adminLabel, paymentLabel, search, adminMap, range, keepOrder }) {
  await ensureLibs();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const title = buildReportTitle({ year, month, adminLabel, range });
  const sum = calculatePeriodSummary(orders);
  const breakdown = buildPoolBreakdown(orders);
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 12;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  if (doc.getTextWidth(title) > pageW - margin * 2) doc.setFontSize(12);
  doc.text(title, margin, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const notes = [`Dicetak: ${formatSheetDate(new Date().toISOString().slice(0, 10))}`, `${sum.orderCount} order`];
  if (paymentLabel) notes.push(`Pembayaran: ${paymentLabel}`);
  if (search) notes.push(`Kata kunci: "${search}"`);
  doc.text(notes.join('  |  '), margin, 22);

  // Ringkasan omzet
  doc.autoTable({
    startY: 27,
    margin: { left: margin, right: margin },
    head: [['Omzet Bersih Kolam (Tanpa Ongkir)', 'Omzet Setelah Pajak 5%', 'Total Subsidi Ongkir', 'Omzet Setelah Pajak 5% & Subsidi Ongkir']],
    body: [
      [formatRupiah(sum.omzetBersihKolam), formatRupiah(sum.omzetSetelahPajak), formatRupiah(sum.totalSubsidiOngkir), formatRupiah(sum.omzetAkhir)],
      [`${sum.totalPoolQty} unit kolam`, `Pajak 5%: ${formatRupiah(sum.pajak5Persen)}`, `Ongkir pembeli: ${formatRupiah(sum.totalOngkir)}`, `Omzet kotor: ${formatRupiah(sum.totalBiaya)}`],
    ],
    theme: 'grid',
    styles: { fontSize: 9, halign: 'center' },
    headStyles: { fillColor: [20, 108, 67] },
    bodyStyles: { textColor: 30 },
    didParseCell: (d) => { if (d.section === 'body' && d.row.index === 0) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fontSize = 12; } },
  });

  // Keterangan omzet kotor
  let y = doc.lastAutoTable.finalY + 4;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.text('Omzet kotor = Total tagihan = harga jual kolam + aksesoris + ongkir yang dibayar konsumen.', margin, y);

  // Rincian kolam terjual: satu halaman, lanjut ke kolom kanan jika panjang
  y += 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`RINCIAN KOLAM TERJUAL - TOTAL ${breakdown.total} KOLAM`, margin, y);
  y += 3;
  // Digambar manual agar tinggi baris pasti dan tidak pernah pindah halaman
  const rowH = 4.4;
  const pageH = doc.internal.pageSize.getHeight();
  const maxRows = Math.max(8, Math.floor((pageH - y - 22) / rowH));
  const cols = [[]];
  let used = 0;
  for (const g of breakdown.groups) {
    const n = g.specs.length + 1;
    if (used + n > maxRows && used > 0) { cols.push([]); used = 0; }
    cols[cols.length - 1].push(g);
    used += n;
  }
  const gap = 8;
  const colW = Math.min(70, (pageW - margin * 2 - gap * (cols.length - 1)) / cols.length);
  let lastBottom = y;
  cols.forEach((groups, i) => {
    const x = margin + i * (colW + gap);
    let cy = y;
    doc.setFontSize(8.5);
    for (const g of groups) {
      doc.setFillColor(232, 245, 238);
      doc.rect(x, cy, colW, rowH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.text(`${g.label} - ${g.qty} kolam (${g.percent})`, x + 1.5, cy + 3.1);
      cy += rowH;
      doc.setFont('helvetica', 'normal');
      for (const s of g.specs) {
        doc.text(s.spec, x + 1.5, cy + 3.1);
        doc.text(`${s.qty} kolam`, x + colW - 1.5, cy + 3.1, { align: 'right' });
        cy += rowH;
      }
    }
    lastBottom = cy;
  });
  // Penjumlahan ditaruh di ruang kosong di bawah kolom terakhir
  const lastX = margin + (cols.length - 1) * (colW + gap);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  const sumLines = doc.splitTextToSize(`${breakdown.groups.map((g) => g.qty).join(' + ')} = ${breakdown.total} kolam`, colW);
  doc.text(sumLines, lastX + 1.5, lastBottom + 5);

  // Daftar order
  doc.addPage();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('DAFTAR ORDER', margin, 14);
  const showAdmin = !adminLabel;
  const sorted = keepOrder ? orders : [...orders].sort((a, b) => String(a.order_date).localeCompare(String(b.order_date)));
  const head = ['Tanggal', ...(showAdmin ? ['Admin'] : []), 'Nama', 'No. HP', 'Alamat', 'Kolam', 'Jml', 'Harga Kolam', 'Ongkir', 'Subsidi', 'Total', 'Bayar'];
  const body = sorted.map((o) => {
    const a = o.admins || adminMap.get(o.admin_id);
    return [
      formatSheetDate(o.order_date),
      ...(showAdmin ? [a ? (a.name || a.code) : ''] : []),
      o.customer_name || '', o.phone || '', fullAddress(o), o.pool_spec || '', o.pool_qty || 0,
      formatRupiah(o.pool_price), formatRupiah(o.shipping_paid), formatRupiah(o.shipping_subsidy), formatRupiah(o.total_cost),
      o.payment_method || '',
    ];
  });
  doc.autoTable({
    startY: 17,
    margin: { left: margin, right: margin },
    head: [head],
    body,
    theme: 'striped',
    styles: { fontSize: 7.5, cellPadding: 1.4 },
    headStyles: { fillColor: [20, 108, 67] },
    columnStyles: { [head.indexOf('Alamat')]: { cellWidth: 62 } },
  });

  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`Halaman ${i} / ${total}`, pageW - margin, doc.internal.pageSize.getHeight() - 6, { align: 'right' });
  }
  const fname = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') + '.pdf';
  doc.save(fname);
  return fname;
}
