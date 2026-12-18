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

export function buildReportTitle({ year, month, adminLabel }) {
  const who = adminLabel ? adminLabel.replace(/\s*[—–]\s*/g, ' - ').toUpperCase() : 'SEMUA ADMIN';
  let scope = 'SEPANJANG WAKTU';
  if (year !== 'all' && month !== 'all') scope = `BULAN ${MONTHS[Number(month) - 1]} ${year}`;
  else if (year !== 'all') scope = `TAHUN ${year}`;
  else if (month !== 'all') scope = `BULAN ${MONTHS[Number(month) - 1]} (SEMUA TAHUN)`;
  return `LAPORAN PENJUALAN ${who} ${scope}`;
}

export async function exportReportPdf(orders, { year, month, adminLabel, paymentLabel, search, adminMap }) {
  await ensureLibs();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const title = buildReportTitle({ year, month, adminLabel });
  const sum = calculatePeriodSummary(orders);
  const breakdown = buildPoolBreakdown(orders);
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 12;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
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
      [`${sum.totalPoolQty} unit kolam`, `Pajak 5%: ${formatRupiah(sum.pajak5Persen)}`, `Ongkir pembeli: ${formatRupiah(sum.totalOngkir)}`, `Total tagihan: ${formatRupiah(sum.totalBiaya)}`],
    ],
    theme: 'grid',
    styles: { fontSize: 9, halign: 'center' },
    headStyles: { fillColor: [20, 108, 67] },
    bodyStyles: { textColor: 30 },
    didParseCell: (d) => { if (d.section === 'body' && d.row.index === 0) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fontSize = 12; } },
  });

  // Rincian kolam terjual
  let y = doc.lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`RINCIAN KOLAM TERJUAL - TOTAL ${breakdown.total} KOLAM`, margin, y);
  const rows = [];
  for (const g of breakdown.groups) {
    rows.push([{ content: `${g.label} - ${g.qty} kolam (${g.percent})`, colSpan: 2, styles: { fontStyle: 'bold', fillColor: [232, 245, 238] } }]);
    g.specs.forEach((s) => rows.push([s.spec, `${s.qty} kolam`]));
  }
  rows.push([{ content: `${breakdown.groups.map((g) => g.qty).join(' + ')} = ${breakdown.total} kolam`, colSpan: 2, styles: { fontStyle: 'bold' } }]);
  doc.autoTable({
    startY: y + 2,
    margin: { left: margin, right: pageW / 2 },
    body: rows,
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 1.2 },
    columnStyles: { 1: { halign: 'right', cellWidth: 30 } },
  });

  // Daftar order
  doc.addPage();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('DAFTAR ORDER', margin, 14);
  const showAdmin = !adminLabel;
  const sorted = [...orders].sort((a, b) => String(a.order_date).localeCompare(String(b.order_date)));
  const head = ['Tanggal', ...(showAdmin ? ['Admin'] : []), 'Nama', 'Kota', 'Kolam', 'Jml', 'Harga Kolam', 'Ongkir', 'Subsidi', 'Total', 'Bayar'];
  const body = sorted.map((o) => {
    const a = o.admins || adminMap.get(o.admin_id);
    return [
      formatSheetDate(o.order_date),
      ...(showAdmin ? [a ? (a.name || a.code) : ''] : []),
      o.customer_name || '', o.city || '', o.pool_spec || '', o.pool_qty || 0,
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
