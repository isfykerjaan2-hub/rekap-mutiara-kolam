import { MONTH_NAMES_ID, formatSheetDate } from './config.js';
import { calculatePeriodSummary } from './calculator.js';

const HEADERS = [
  'Tanggal Order',
  'Admin',
  'Nama',
  'Nomor HP',
  'Provinsi',
  'Kota/Kabupaten',
  'Alamat',
  'Kolam Diorder',
  'Jumlah Kolam',
  'Harga Kolam',
  'Ongkir',
  'Total Biaya',
  'Metode Pembayaran',
  'Subsidi',
  'Keterangan',
];

const COL_WIDTHS = [20, 18, 22, 16, 16, 18, 42, 18, 13, 15, 13, 15, 18, 13, 38];

function triggerDownload(buffer, filename) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function getMonthTabName(isoDate) {
  const [year, month] = String(isoDate).split('-');
  const monthIdx = Math.max(0, Math.min(11, Number(month) - 1));
  return `${MONTH_NAMES_ID[monthIdx]} ${year}`;
}

function sanitizeSheetName(name) {
  return name.replace(/[\\/*?:[\]]/g, '').slice(0, 31);
}

function sanitizeFilename(name) {
  return name.replace(/[\\/:*?"<>|]/g, '-').trim();
}

function populateMonthSheet(worksheet, orders, { adminMap, keepOrder }) {
  // Header Baris 1
  const headerRow = worksheet.addRow(HEADERS);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF146C43' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFB7C9BE' } },
      bottom: { style: 'thin', color: { argb: 'FFB7C9BE' } },
      left: { style: 'thin', color: { argb: 'FFB7C9BE' } },
      right: { style: 'thin', color: { argb: 'FFB7C9BE' } },
    };
  });

  worksheet.autoFilter = 'A1:O1';
  worksheet.views = [{ state: 'frozen', ySplit: 1 }];

  COL_WIDTHS.forEach((w, idx) => {
    worksheet.getColumn(idx + 1).width = w;
  });

  // Baris Data
  const sorted = keepOrder ? orders : [...orders].sort((a, b) => String(a.order_date).localeCompare(String(b.order_date)));
  for (const order of sorted) {
    const row = worksheet.addRow([
      formatSheetDate(order.order_date),
      adminName(order, adminMap),
      order.customer_name || '',
      String(order.phone || ''),
      order.province || '',
      order.city || '',
      order.address || '',
      order.pool_spec || '',
      Number(order.pool_qty) || 0,
      Number(order.pool_price) || 0,
      Number(order.shipping_paid) || 0,
      Number(order.total_cost) || 0,
      order.payment_method || '',
      Number(order.shipping_subsidy) || 0,
      order.notes || '',
    ]);

    row.getCell(4).numFmt = '@';
    row.getCell(9).numFmt = '#,##0';
    [10, 11, 12, 14].forEach((c) => { row.getCell(c).numFmt = '"Rp"#,##0'; });
    row.getCell(7).alignment = { wrapText: true, vertical: 'top' };
    row.getCell(15).alignment = { wrapText: true, vertical: 'top' };
  }

  const lastDataRow = sorted.length + 1;
  const sumRowNum = lastDataRow + 1;
  const summary = calculatePeriodSummary(sorted);

  // Baris SUM di kolom I, J, K, L, N
  const sumRow = worksheet.getRow(sumRowNum);
  const sums = [
    [9, 'I', summary.totalPoolQty],
    [10, 'J', summary.omzetBersihKolam],
    [11, 'K', summary.totalOngkir],
    [12, 'L', summary.totalBiaya],
    [14, 'N', summary.totalSubsidiOngkir],
  ];
  for (const [colIdx, col, result] of sums) {
    const c = sumRow.getCell(colIdx);
    c.value = { formula: `SUM(${col}2:${col}${lastDataRow})`, result };
    c.font = { bold: true, size: 11 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7F4ED' } };
    c.border = {
      top: { style: 'thin', color: { argb: 'FF146C43' } },
      bottom: { style: 'double', color: { argb: 'FF146C43' } },
    };
    c.numFmt = colIdx === 9 ? '#,##0' : '"Rp"#,##0';
  }

  // Blok Ringkasan Penjualan di bawah tabel (sesuai request user)
  const titleRowNum = sumRowNum + 2;
  const titleRow = worksheet.getRow(titleRowNum);
  titleRow.getCell(9).value = 'RINGKASAN PENJUALAN';
  titleRow.getCell(9).font = { bold: true, size: 11, color: { argb: 'FF146C43' } };

  const rowOmzetBersih = titleRowNum + 1;
  const rowPajak = titleRowNum + 2;
  const rowSetelahPajak = titleRowNum + 3;
  const rowSubsidi = titleRowNum + 4;
  const rowOmzetAkhir = titleRowNum + 5;

  const summaryRows = [
    {
      rowNum: rowOmzetBersih,
      label: 'Omzet Bersih Kolam (Tanpa Ongkir)',
      val: { formula: `J${sumRowNum}`, result: summary.omzetBersihKolam },
    },
    {
      rowNum: rowPajak,
      label: 'Potongan Pajak (5%)',
      val: { formula: `ROUND(J${sumRowNum}*0.05,0)`, result: summary.pajak5Persen },
    },
    {
      rowNum: rowSetelahPajak,
      label: 'Omzet Setelah Dipotong Pajak 5%',
      val: { formula: `L${rowOmzetBersih}-L${rowPajak}`, result: summary.omzetSetelahPajak },
    },
    {
      rowNum: rowSubsidi,
      label: 'Subsidi Ongkir (Gratis / Diskon 50% / Potongan > 10rb)',
      val: { formula: `N${sumRowNum}`, result: summary.totalSubsidiOngkir },
    },
    {
      rowNum: rowOmzetAkhir,
      label: 'Omzet Setelah Dipotong Pajak 5% & Subsidi Ongkir',
      val: { formula: `L${rowSetelahPajak}-L${rowSubsidi}`, result: summary.omzetAkhir },
      highlight: true,
    },
  ];

  for (const item of summaryRows) {
    const r = worksheet.getRow(item.rowNum);
    worksheet.mergeCells(`I${item.rowNum}:K${item.rowNum}`);
    const lblCell = r.getCell(9);
    lblCell.value = item.label;
    lblCell.font = { bold: Boolean(item.highlight), size: 10 };
    lblCell.alignment = { horizontal: 'left', vertical: 'middle' };

    const valCell = r.getCell(12);
    valCell.value = item.val;
    valCell.numFmt = '"Rp"#,##0';
    valCell.font = { bold: true, size: 10 };

    if (item.highlight) {
      lblCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF146C43' } };
      lblCell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF146C43' } };
      valCell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    }
  }
}

function adminName(order, adminMap) {
  const a = order.admins || adminMap.get(order.admin_id);
  return a ? `${a.code || ''} ${a.name || ''}`.trim() : 'Admin';
}

export function buildExcelFilename({ year, month, adminLabel, range }) {
  const who = adminLabel ? adminLabel.replace(/\s*[—–]\s*/g, ' ') : 'Semua Admin';
  const day = (d) => formatSheetDate(d);
  const monthName = (m, y) => day(`${y}-${m}-01`).slice(3);
  let scope = 'Sepanjang Waktu';
  if (range) {
    if (range.from && range.to) scope = `Periode ${day(range.from)} - ${day(range.to)}`;
    else if (range.from) scope = `Sejak ${day(range.from)}`;
    else if (range.to) scope = `Sampai ${day(range.to)}`;
  } else if (year !== 'all' && month !== 'all') scope = monthName(month, year);
  else if (year !== 'all') scope = `Tahun ${year}`;
  else if (month !== 'all') scope = `${monthName(month, 2000).replace(' 2000', '')} (Semua Tahun)`;
  return sanitizeFilename(`Rekap Orderan ${who} ${scope}.xlsx`);
}

/**
 * Selalu menghasilkan 1 file. Sheet dibagi per Admin lalu per Bulan.
 */
export async function exportOrdersToExcel(orders, adminMap, options = {}) {
  if (!window.ExcelJS) {
    throw new Error('Library ExcelJS belum termuat. Periksa koneksi internet.');
  }
  if (!orders || orders.length === 0) {
    throw new Error('Tidak ada data order untuk diekspor.');
  }

  const groups = new Map();
  for (const order of orders) {
    const admin = adminName(order, adminMap);
    const monthKey = String(order.order_date || '').slice(0, 7); // YYYY-MM
    const key = `${admin}__${monthKey}`;
    if (!groups.has(key)) groups.set(key, { admin, monthKey, orders: [] });
    groups.get(key).orders.push(order);
  }
  const list = [...groups.values()].sort(
    (a, b) => a.admin.localeCompare(b.admin, 'id', { numeric: true }) || a.monthKey.localeCompare(b.monthKey)
  );
  const severalAdmins = new Set(list.map((g) => g.admin)).size > 1;

  const workbook = new window.ExcelJS.Workbook();
  workbook.creator = 'Mutiara Kolam Rekap App';
  workbook.created = new Date();

  const used = new Set();
  for (const group of list) {
    const month = getMonthTabName(`${group.monthKey}-01`);
    // Nama sheet Excel maksimal 31 karakter dan harus unik
    const base = sanitizeSheetName(severalAdmins ? `${group.admin.slice(0, 30 - month.length)} ${month}` : month);
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 27)} ${n}`;
    used.add(name.toLowerCase());
    populateMonthSheet(workbook.addWorksheet(name), group.orders, { adminMap, keepOrder: options.keepOrder });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const filename = buildExcelFilename(options);
  triggerDownload(buffer, filename);
  return filename;
}
