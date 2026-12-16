/**
 * Hitung Subsidi Ongkir per order:
 * - 'free': Gratis ongkir 100% -> subsidi = nominal ongkir penuh
 * - 'discount_50': Diskon ongkir 50% -> subsidi = nominal diskon 50% tersebut
 * - 'fixed_cut': Potongan nominal -> subsidi = max(0, potongan - 10.000)
 * - 'none': 0
 */
export function calculateSubsidy(discountType, discountAmount) {
  const amount = Math.max(0, Number(discountAmount) || 0);
  if (discountType === 'free') return amount;
  if (discountType === 'discount_50') return amount;
  if (discountType === 'fixed_cut') return Math.max(0, amount - 10000);
  return 0;
}

/**
 * Hitung ringkasan keuangan untuk daftar order pada periode tertentu:
 * - Omzet Bersih Kolam (Tanpa Ongkir & di luar biaya tambahan seperti mur/sok drat)
 * - Pajak 5% dari Omzet Bersih Kolam
 * - Omzet Setelah Dipotong Pajak 5%
 * - Total Subsidi Ongkir
 * - Omzet Setelah Dipotong Pajak 5% dan Subsidi Ongkir
 */
export function calculatePeriodSummary(orders = []) {
  let totalPoolQty = 0;
  let omzetBersihKolam = 0;
  let totalExtraFee = 0;
  let totalOngkir = 0;
  let totalBiaya = 0;
  let totalSubsidiOngkir = 0;

  for (const order of orders) {
    totalPoolQty += Number(order.pool_qty) || 0;
    omzetBersihKolam += Number(order.pool_price) || 0;
    totalExtraFee += Number(order.extra_fee) || 0;
    totalOngkir += Number(order.shipping_paid) || 0;
    totalBiaya += Number(order.total_cost) || 0;
    totalSubsidiOngkir += Number(order.shipping_subsidy) || 0;
  }

  const pajak5Persen = Math.round(omzetBersihKolam * 0.05);
  const omzetSetelahPajak = omzetBersihKolam - pajak5Persen;
  const omzetAkhir = omzetSetelahPajak - totalSubsidiOngkir;

  return {
    orderCount: orders.length,
    totalPoolQty,
    omzetBersihKolam,
    pajak5Persen,
    omzetSetelahPajak,
    totalExtraFee,
    totalOngkir,
    totalBiaya,
    totalSubsidiOngkir,
    omzetAkhir,
  };
}
