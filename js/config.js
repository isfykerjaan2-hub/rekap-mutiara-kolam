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

export function formatSheetDate(isoDate) {
  if (!isoDate) return '';
  const parts = String(isoDate).split('-');
  if (parts.length !== 3) return isoDate;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  return `${month}/${day}/${year}`;
}

export function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
