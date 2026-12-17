import { MONTH_NAMES_ID, formatSheetDate } from './config.js';
import { calculatePeriodSummary } from './calculator.js';

const HEADERS = [
  'Tanggal Order',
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
  'Keterangan',
];

const COL_WIDTHS = [20, 22, 16, 16, 18, 42, 18, 13, 15, 13, 15, 18, 38];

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

function populateMonthSheet(worksheet, orders) {
  // Header Baris 1 (A1:M1 persis referensi)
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

  worksheet.autoFilter = 'A1:M1';
  worksheet.views = [{ state: 'frozen', ySplit: 1 }];

  COL_WIDTHS.forEach((w, idx) => {
    worksheet.getColumn(idx + 1).width = w;
  });

  // Baris Data
  const sorted = [...orders].sort((a, b) => String(a.order_date).localeCompare(String(b.order_date)));
  for (const order of sorted) {
    const row = worksheet.addRow([
      formatSheetDate(order.order_date),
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
      order.notes || '',
    ]);

    row.getCell(3).numFmt = '@';
    row.getCell(8).numFmt = '#,##0';
    row.getCell(9).numFmt = '"Rp"#,##0';
    row.getCell(10).numFmt = '"Rp"#,##0';
    row.getCell(11).numFmt = '"Rp"#,##0';
    row.getCell(6).alignment = { wrapText: true, vertical: 'top' };
    row.getCell(13).alignment = { wrapText: true, vertical: 'top' };
  }

  const lastDataRow = sorted.length + 1;
  const sumRowNum = lastDataRow + 1;
  const summary = calculatePeriodSummary(sorted);

  // Baris SUM persis di kolom H:K
  const sumRow = worksheet.getRow(sumRowNum);
  sumRow.getCell(8).value = { formula: `SUM(H2:H${lastDataRow})`, result: summary.totalPoolQty };
  sumRow.getCell(9).value = { formula: `SUM(I2:I${lastDataRow})`, result: summary.omzetBersihKolam };
  sumRow.getCell(10).value = { formula: `SUM(J2:J${lastDataRow})`, result: summary.totalOngkir };
  sumRow.getCell(11).value = { formula: `SUM(K2:K${lastDataRow})`, result: summary.totalBiaya };

  [8, 9, 10, 11].forEach((colIdx) => {
    const c = sumRow.getCell(colIdx);
    c.font = { bold: true, size: 11 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7F4ED' } };
    c.border = {
      top: { style: 'thin', color: { argb: 'FF146C43' } },
      bottom: { style: 'double', color: { argb: 'FF146C43' } },
    };
    c.numFmt = colIdx === 8 ? '#,##0' : '"Rp"#,##0';
  });

  // Blok Ringkasan Penjualan di bawah tabel (sesuai request user)
  const titleRowNum = sumRowNum + 2;
  const titleRow = worksheet.getRow(titleRowNum);
  titleRow.getCell(8).value = 'RINGKASAN PENJUALAN';
  titleRow.getCell(8).font = { bold: true, size: 11, color: { argb: 'FF146C43' } };

  const rowOmzetBersih = titleRowNum + 1;
  const rowPajak = titleRowNum + 2;
  const rowSetelahPajak = titleRowNum + 3;
  const rowSubsidi = titleRowNum + 4;
  const rowOmzetAkhir = titleRowNum + 5;

  const summaryRows = [
    {
      rowNum: rowOmzetBersih,
      label: 'Omzet Bersih Kolam (Tanpa Ongkir)',
      val: { formula: `I${sumRowNum}`, result: summary.omzetBersihKolam },
    },
    {
      rowNum: rowPajak,
      label: 'Potongan Pajak (5%)',
      val: { formula: `ROUND(I${sumRowNum}*0.05,0)`, result: summary.pajak5Persen },
    },
    {
      rowNum: rowSetelahPajak,
      label: 'Omzet Setelah Dipotong Pajak 5%',
      val: { formula: `K${rowOmzetBersih}-K${rowPajak}`, result: summary.omzetSetelahPajak },
    },
    {
      rowNum: rowSubsidi,
      label: 'Subsidi Ongkir (Gratis / Diskon 50% / Potongan > 10rb)',
      val: summary.totalSubsidiOngkir,
    },
    {
      rowNum: rowOmzetAkhir,
      label: 'Omzet Setelah Dipotong Pajak 5% & Subsidi Ongkir',
      val: { formula: `K${rowSetelahPajak}-K${rowSubsidi}`, result: summary.omzetAkhir },
      highlight: true,
    },
  ];

  for (const item of summaryRows) {
    const r = worksheet.getRow(item.rowNum);
    worksheet.mergeCells(`H${item.rowNum}:J${item.rowNum}`);
    const lblCell = r.getCell(8);
    lblCell.value = item.label;
    lblCell.font = { bold: Boolean(item.highlight), size: 10 };
    lblCell.alignment = { horizontal: 'left', vertical: 'middle' };

    const valCell = r.getCell(11);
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

/**
 * Mengelompokkan order berdasarkan Admin + Tahun -> 1 file Excel per kombinasi Admin & Tahun.
 * Di dalam setiap file Excel, setiap Bulan menjadi 1 Sheet terpisah.
 */
export async function exportOrdersToExcelFiles(orders, adminMap) {
  if (!window.ExcelJS) {
    throw new Error('Library ExcelJS belum termuat. Periksa koneksi internet.');
  }
  if (!orders || orders.length === 0) {
    throw new Error('Tidak ada data order untuk diekspor.');
  }

  // Group by `${adminKey}__${year}`
  const filesMap = new Map();

  for (const order of orders) {
    const year = String(order.order_date || '').slice(0, 4) || 'TANPA_TAHUN';
    const adminInfo = order.admins || adminMap.get(order.admin_id) || { code: 'Admin', name: '' };
    const adminLabel = `${adminInfo.code || ''} ${adminInfo.name || ''}`.trim() || 'Admin';
    const fileKey = `${adminLabel}__${year}`;

    if (!filesMap.has(fileKey)) {
      filesMap.set(fileKey, {
        adminLabel,
        year,
        monthsMap: new Map(),
      });
    }

    const fileGroup = filesMap.get(fileKey);
    const monthKey = String(order.order_date || '').slice(0, 7); // YYYY-MM
    if (!fileGroup.monthsMap.has(monthKey)) {
      fileGroup.monthsMap.set(monthKey, []);
    }
    fileGroup.monthsMap.get(monthKey).push(order);
  }

  const exportedFiles = [];

  for (const fileGroup of filesMap.values()) {
    const workbook = new window.ExcelJS.Workbook();
    workbook.creator = 'Mutiara Kolam Rekap App';
    workbook.created = new Date();

    const sortedMonthKeys = [...fileGroup.monthsMap.keys()].sort();
    for (const monthKey of sortedMonthKeys) {
      const monthOrders = fileGroup.monthsMap.get(monthKey);
      const tabName = sanitizeSheetName(getMonthTabName(`${monthKey}-01`));
      const sheet = workbook.addWorksheet(tabName);
      populateMonthSheet(sheet, monthOrders);
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const filename = sanitizeFilename(`REKAP ORDERAN ${fileGroup.adminLabel} - ${fileGroup.year}.xlsx`);
    triggerDownload(buffer, filename);
    exportedFiles.push(filename);

    // Beri jeda singkat antar download bila ada lebih dari 1 file admin/tahun
    if (filesMap.size > 1) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  return exportedFiles;
}
