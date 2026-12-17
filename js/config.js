export const SUPABASE_URL = 'https://guyvaxnnlvllmftdwbev.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_qtEaaInk9gtWbRqGQGDHCg_Bit9646v';
export const USERNAME_EMAIL_DOMAIN = 'mutiarakolam.local';

export const MONTH_NAMES_ID = [
  'JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI',
  'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER',
];

export function formatRupiah(value) {
  const num = Number(value) || 0;
  return 'Rp' + Math.round(num).toLocaleString('id-ID');
}

const MONTH_LABELS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

/** Format tampilan tanggal: "05 September 2026" (Tanggal - Bulan dalam teks - Tahun). */
export function formatSheetDate(isoDate) {
  if (!isoDate) return '';
  const parts = String(isoDate).slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return isoDate;
  return `${String(day).padStart(2, '0')} ${MONTH_LABELS_ID[month - 1]} ${year}`;
}

export function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
