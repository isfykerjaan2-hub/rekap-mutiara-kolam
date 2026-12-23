import {
  CITY_TO_PROVINCE,
  DEFAULT_POOL_PRICES,
  PROVINCE_ALIASES,
  buildPriceMap,
  normalizePoolCode,
} from './master-data.js';
import { calculateSubsidy } from './calculator.js';

const UPPERCASE_WORDS = new Set([
  'RT', 'RW', 'BNNK', 'TPQ', 'SMK', 'SMA', 'SMP', 'SD', 'MI', 'MTS', 'MA',
  'DKI', 'DI', 'DIY', 'NTB', 'NTT', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII',
]);

export function titleCase(str) {
  if (!str) return '';
  return String(str)
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((token) => {
      // Tangani kata dengan garis miring seperti "haniyah/jihan" atau "Solo/Surakarta"
      return token
        .split('/')
        .map((part) => {
          const cleanAlpha = part.replace(/[^a-zA-Z0-9]/g, '');
          if (!cleanAlpha) return part;
          if (UPPERCASE_WORDS.has(cleanAlpha.toUpperCase())) {
            return part.toUpperCase();
          }
          // Alfanumerik pendek seperti "1a", "A11", "Blok"
          if (/^\d+[a-zA-Z]$/.test(cleanAlpha) || /^[a-zA-Z]\d+$/.test(cleanAlpha)) {
            return part.toUpperCase();
          }
          return part.toLowerCase().replace(/[a-zA-Z]/, (ch) => ch.toUpperCase());
        })
        .join('/');
    })
    .join(' ');
}

export function composeFullAddress({ street, village, district }) {
  const parts = [];
  if (street && street.trim()) parts.push(street.trim());
  if (village && village.trim()) parts.push(`Ds/Kel ${village.trim()}`);
  if (district && district.trim()) parts.push(`Kec. ${district.trim()}`);
  return parts.join(', ');
}

/**
 * Mengubah angka string seperti "280.000", "320RIBU", "481 rb", "180" -> integer Rupiah.
 */
function parseMoneyValue(raw, forceThousandsIfSmall = true) {
  if (!raw) return 0;
  const text = String(raw).trim().toLowerCase();
  const hasThousandUnit = /(rb|ribu|k)\b/.test(text);
  const cleaned = text.replace(/[^\d.,]/g, '');
  if (!cleaned) return 0;

  let val = 0;
  // Format Indonesia: titik pemisah ribuan (5.000, 280.000, atau 2.370.000)
  const hasDotThousands = /^\d{1,3}(\.\d{3})+$/.test(cleaned);
  if (hasDotThousands) {
    val = parseInt(cleaned.replace(/\./g, ''), 10);
  } else if (/^\d+,\d+$/.test(cleaned) && hasThousandUnit) {
    val = Math.round(parseFloat(cleaned.replace(',', '.')) * 1000);
  } else {
    val = parseInt(cleaned.replace(/[.,]/g, ''), 10);
  }

  if (Number.isNaN(val)) return 0;
  if (hasThousandUnit && val < 100000 && !hasDotThousands) {
    val *= 1000;
  } else if (forceThousandsIfSmall && !hasDotThousands && val > 0 && val < 10000) {
    val *= 1000;
  }
  return val;
}

/**
 * Normalisasi nomor HP ke format lokal Indonesia dengan awalan 0 (contoh: +62 857-5562-5026 -> 085755625026).
 */
function normalizePhone(raw) {
  if (!raw) return '';
  let digits = String(raw).replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('62')) {
    digits = '0' + digits.slice(2);
  } else if (digits.startsWith('8')) {
    digits = '0' + digits;
  }
  return digits;
}

const CITY_DISPLAY = { palangkayara: 'Palangka Raya', palangkaraya: 'Palangka Raya', 'palangka raya': 'Palangka Raya' };

function sortedAliases() {
  return Object.entries(PROVINCE_ALIASES).sort((a, b) => b[0].length - a[0].length);
}

function normalizeProvince(raw) {
  if (!raw) return '';
  const cleaned = raw.replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  if (PROVINCE_ALIASES[cleaned]) return PROVINCE_ALIASES[cleaned];
  for (const [alias, official] of sortedAliases()) {
    if (cleaned === alias || cleaned.includes(alias)) return official;
  }
  return titleCase(raw.trim());
}

function inferProvinceFromText(text) {
  const lower = text.toLowerCase();
  // Cek kota/kabupaten lebih dulu (lebih spesifik)
  for (const [cityKey, prov] of Object.entries(CITY_TO_PROVINCE)) {
    const regex = new RegExp(`\\b${cityKey.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (regex.test(lower)) {
      return { city: CITY_DISPLAY[cityKey] || titleCase(cityKey), province: prov, key: cityKey };
    }
  }
  // Cek alias provinsi langsung dalam teks
  for (const [alias, prov] of sortedAliases()) {
    if (alias.length >= 4) {
      const regex = new RegExp(`\\b${alias.replace(/\s+/g, '\\s+')}\\b`, 'i');
      if (regex.test(lower)) {
        return { city: '', province: prov };
      }
    }
  }
  return { city: '', province: '' };
}

function extractAddressParts(lines, fullText, nameLine = '') {
  let province = '';
  let city = '';
  let district = '';
  let village = '';
  const streetLines = [];
  let rtVal = '';
  let rwVal = '';
  let inAddressBlock = false;

  const stopAddressRegex = /^(ukuran|pesanan|d\s*(?:80|60|3|0[,.]8|1|2)|pembayaran|total|catatan|#|\d+\s*(?:kolam|pcs)|ongkir)/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      if (inAddressBlock) inAddressBlock = false;
      continue;
    }

    const provMatch = line.match(/^prov(?:insi)?\s*[:;.]\s*(.*)$/i);
    if (provMatch) {
      inAddressBlock = false;
      province = normalizeProvince(provMatch[1]);
      continue;
    }

    const kabMatch = line.match(/^(?:kab(?:upaten)?\.?|kota)\s*[:;.]\s*(.*)$/i);
    if (kabMatch) {
      inAddressBlock = false;
      city = titleCase(kabMatch[1].replace(/\s*\/\s*/g, '/'));
      continue;
    }

    const kecMatch = line.match(/^kec(?:amatan)?\.?\s*[:;.]\s*(.*)$/i);
    if (kecMatch) {
      inAddressBlock = false;
      if (kecMatch[1].trim()) district = titleCase(kecMatch[1].trim());
      continue;
    }

    const dsMatch = line.match(/^(?:ds\/kel|desa\/kel|kelurahan|kalurahan|desa)\s*[:;.]\s*(.*)$/i);
    if (dsMatch) {
      inAddressBlock = false;
      if (dsMatch[1].trim()) village = titleCase(dsMatch[1].trim());
      continue;
    }

    const rtMatch = line.match(/^rt\.?\s*[:;.]\s*(.*)$/i);
    if (rtMatch) {
      inAddressBlock = false;
      const val = rtMatch[1].trim();
      if (val && val !== '-') rtVal = val;
      continue;
    }

    const rwMatch = line.match(/^rw\.?\s*[:;.]\s*(.*)$/i);
    if (rwMatch) {
      inAddressBlock = false;
      const val = rwMatch[1].trim();
      if (val && val !== '-') rwVal = val;
      continue;
    }

    const addrLabelMatch = line.match(/^(?:alamat\s*(?:lengkap)?|alamatnya|d\/a|dialamatkan)(?:\s*[:;.]\s*|\s+|$)(.*)$/i);
    if (addrLabelMatch) {
      inAddressBlock = true;
      if (addrLabelMatch[1].trim()) {
        streetLines.push(addrLabelMatch[1].trim());
      }
      continue;
    }

    if (inAddressBlock) {
      if (stopAddressRegex.test(line) || /^(?:no(?:mor)?\s*)?(?:hp|telp|tlp|wa|cadangan)\b/i.test(line) || /(?:\+?62|0)[\s-]?8\d[\d\s-]{6,14}/.test(line)) {
        inAddressBlock = false;
      } else {
        streetLines.push(line);
      }
    }
  }

  // Tanpa label "Alamat": ambil baris di luar nama/HP/label/harga sebelum baris kolam
  if (!streetLines.length) {
    const phoneLike = /(?:\+?62|0)[\s-]?8\d[\d\s-]{6,14}/;
    const labelLike = /^(?:an|a\.?\s?n\.?|atas\s+nama|nama|no(?:mor)?\s*(?:hp|telp|tlp|wa)|hp|telp|tlp|cadangan|prov(?:insi)?|kec(?:amatan)?|kab(?:upaten)?|kota|kel(?:urahan)?|ds\/kel|desa|rt|rw)\b\s*[:;]/i;
    for (const raw of lines) {
      const l = raw.trim();
      if (!l) continue;
      if (stopAddressRegex.test(l)) break;
      if (l === nameLine || phoneLike.test(l) || labelLike.test(l)) continue;
      if (/=|\bcod\b|\btf\b|^silahkan|^form|^wajib/i.test(l)) continue;
      streetLines.push(l);
    }
  }

  let workingText = streetLines.join(', ').replace(/\s+/g, ' ').trim();

  // Bersihkan kode pos, negara, dan penyebutan "Desa / Lembang"
  workingText = workingText
    .replace(/kode\s*pos\s*[:.]?\s*\d{5}/gi, ' ')
    .replace(/[,\s]*\b\d{5}\b[\s.,]*$/, '')
    .replace(/[,\s]+(?:id|indonesia)\s*[.,]?\s*$/i, '')
    .replace(/\bdesa\s*\/\s*(?:lembang|nagari)\b/gi, 'Desa')
    .replace(/[\s,.;-]+$/, '')
    .trim();

  // Cek jika ada nama provinsi berdiri sendiri di akhir baris alamat (misal "Jawa Tengah")
  if (!province && workingText) {
    for (const [alias, official] of sortedAliases()) {
      if (alias.length < 3) continue;
      const provTailRegex = new RegExp(`[,\\s-]+${alias.replace(/\s+/g, '\\s+')}\\s*$`, 'i');
      if (provTailRegex.test(workingText)) {
        province = official;
        workingText = workingText.replace(provTailRegex, '').replace(/[\s,.;-]+$/, '').trim();
        break;
      }
    }
  }

  // Ekstrak inline Kabupaten / Kota dari teks alamat jika belum ada
  const inlineCityMatch = workingText.match(/(?:,|\s|^)(?:kab(?:upaten)?(?:\.\s*|\s+)|kota\s+)([a-zA-Z\s/]+?)(?=[,.\n]|$|\s+(?:prov|kec|desa|ds|kel))/i);
  if (inlineCityMatch) {
    if (!city) {
      let rawCity = inlineCityMatch[1].trim();
      if (rawCity.includes('/')) {
        const parts = rawCity.split('/');
        rawCity = parts[parts.length - 1].trim();
      }
      city = titleCase(rawCity);
    }
    workingText = workingText.replace(inlineCityMatch[0], ' ').trim();
  }

  // Ekstrak inline Kecamatan
  const inlineKecMatch = workingText.match(/(?:,|\s|^)(?:kec(?:amatan)?(?:\.\s*|\s+))([a-zA-Z\s'-]+?)(?=[,.\n]|$|\s+(?:kab|kota|prov|desa|ds|kel))/i);
  if (inlineKecMatch) {
    if (!district) {
      district = titleCase(inlineKecMatch[1].trim());
    }
    workingText = workingText.replace(inlineKecMatch[0], ' ').trim();
  }

  // Ekstrak inline Kelurahan / Desa (bisa muncul lebih dari sekali seperti "Desa pepe Rt 05, Kalurahan Trirenggo")
  const inlineVillageRegex = /(?:,|\s|^)(?:ds\/kel\.?|desa\/kel\.?|kelurahan|kalurahan|kel\.?|desa|ds\.?)\s+([a-zA-Z\s'-]+?)(?=[,.\n]|$|\s+(?:kec|kab|kota|prov|rt|rw|kelurahan|kalurahan))/gi;
  const villageMatches = [...workingText.matchAll(inlineVillageRegex)];
  for (const vm of villageMatches) {
    if (!village && vm[1].trim()) {
      village = titleCase(vm[1].trim());
    } else if (vm[1].trim() && /kelurahan|kalurahan/i.test(vm[0])) {
      // Jika sebelumnya tertulis dusun/desa kecil lalu ada Kalurahan resmi, prioritaskan Kalurahan
      village = titleCase(vm[1].trim());
    }
    workingText = workingText.replace(vm[0], ' ').trim();
  }

  // Bersihkan sisa koma/titik & gabungkan RT/RW terpisah ke bagian jalan/dusun
  workingText = workingText.replace(/^[\s,.;-]+|[\s,.;-]+$/g, '').replace(/,\s*,+/g, ', ').replace(/\s+/g, ' ').trim();
  if (rtVal || rwVal) {
    const rtRwPart = [rtVal ? `RT ${rtVal}` : '', rwVal ? `RW ${rwVal}` : ''].filter(Boolean).join(' ');
    workingText = workingText ? `${workingText}, ${rtRwPart}` : rtRwPart;
  }

  const street = titleCase(workingText);
  const inferred = inferProvinceFromText(`${city} ${district} ${village} ${street} ${fullText}`);
  if (!city && inferred.city) {
    city = inferred.city;
    if (district && inferred.key) {
      district = district.replace(new RegExp(`\\s+${inferred.key.replace(/\s+/g, '\\s+')}$`, 'i'), '').trim();
    }
  }
  if (!province && inferred.province) province = inferred.province;

  const address = composeFullAddress({ street, village, district });
  return { street, village, district, city, province, address };
}

/**
 * Ekstrak daftar kolam dan harga normal poster.
 */
function extractPools(lines, fullText, priceMap) {
  const poolTokenRegex = /\bD\s*(?:80|60|3|0[,.]8|1(?:[,.]2|[,.]5)?|2(?:[,.]5)?)\s*T\s*(?:40|50|60|70|80|90|100|120|1[,.]2|1M?)\b/gi;
  const items = [];
  let explicitWholeQty = 0;

  // Abaikan bagian "Ceklist Kelengkapan Paket" (hanya rekap isi paket, bukan pesanan tambahan)
  const checklistIdx = lines.findIndex((l) => /ce[kc]?k?\s*list|kelengkapan\s*paket|isi\s*paket/i.test(l));
  if (checklistIdx >= 0) {
    lines = lines.slice(0, checklistIdx);
    fullText = lines.join('\n');
  }

  // Cek baris seperti "6 kolam" atau "- PESANAN 2 KOLAM"
  const wholeQtyMatch = fullText.match(/(?:^|\n)\s*(?:-\s*)?(?:pesanan\s*)?(\d+)\s*kolam\b/im);
  if (wholeQtyMatch) {
    explicitWholeQty = parseInt(wholeQtyMatch[1], 10);
  }

  // Scan tiap baris untuk mencari ukuran kolam (hindari baris Total: yang mengulang kode kolam di dalam kurung)
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^total\s*:/i.test(line)) continue;

    // Bersihkan prefiks "Ukuran kolam yang diorder:" / "Pesanan :"
    const cleanLine = line.replace(/^(?:ukuran\s+kolam(?:\s+yang\s+diorder)?|pesanan)\s*[:;]\s*/i, '');
    const matches = [...cleanLine.matchAll(poolTokenRegex)];
    if (matches.length === 0) continue;

    // Cek pola multi-kolam dalam 1 baris seperti D1T120+D80T50+ONGKIR=...
    if (matches.length > 1) {
      for (const m of matches) {
        const code = normalizePoolCode(m[0]);
        items.push({ code, qty: 1, unitPosterPrice: priceMap.get(code) || 0 });
      }
    } else {
      const m = matches[0];
      const code = normalizePoolCode(m[0]);
      const afterToken = cleanLine.slice(m.index + m[0].length);
      const qtyMatch = afterToken.match(/^\s*(?:x|\*|\()?\s*(\d+)\s*(?:pcs|bh|buah|unit|kolam)?\s*\)?/i);
      let qty = 1;
      if (qtyMatch && !/ongkir|ribu|rb|cod|tf|\+/i.test(qtyMatch[0])) {
        // Pastikan bukan angka harga setelah '='
        const beforeQty = afterToken.slice(0, qtyMatch.index);
        if (!beforeQty.includes('=')) {
          qty = parseInt(qtyMatch[1], 10) || 1;
        }
      }
      if (qty === 1 && explicitWholeQty > 1) {
        qty = explicitWholeQty;
      }
      items.push({ code, qty, unitPosterPrice: priceMap.get(code) || 0 });
    }
  }

  if (items.length === 0) {
    return {
      pool_spec: '',
      pool_qty: 1,
      poster_normal_price: 0,
      items: [],
    };
  }

  // Format sesuai spreadsheet: "D1T70 + D1T50" atau "D1,5T1 (3)" atau "D1,5T80"
  const pool_spec = items
    .map((it) => (it.qty > 1 ? `${it.code} (${it.qty})` : it.code))
    .join(' + ');
  const pool_qty = items.reduce((acc, it) => acc + it.qty, 0);
  const poster_normal_price = items.reduce((acc, it) => acc + it.unitPosterPrice * it.qty, 0);

  return { pool_spec, pool_qty, poster_normal_price, items };
}

/**
 * Deteksi subsidi ongkir dari teks chat.
 * - 100%: "gratis ongkir", "free ongkir", "bebas ongkir", "ongkir ditanggung/digratiskan"
 * - 50%: "diskon/potongan/subsidi ongkir 50%", "ongkir setengah", "ongkir 1/2"
 * - Potongan nominal: "potongan ongkir 25.000", "ongkir sudah dipotong 25rb"
 *   (subsidi riil = potongan - 10.000, dihitung oleh calculateSubsidy)
 */
export function detectShippingDiscount(text) {
  const s = String(text || '');
  if (/(?:gratis|free|bebas)\s*ongkir|ongkir\s*(?:di\s*)?(?:gratiskan|gratis|free|tanggung|ditanggung)/i.test(s)) {
    return { type: 'free', amount: 0 };
  }
  if (
    /(?:diskon|potongan|subsidi|dipotong|potong)\s*(?:ongkir\s*)?50\s*%/i.test(s) ||
    /ongkir\s*(?:sudah\s*|telah\s*)?(?:di\s*)?(?:diskon|potong|dipotong|subsidi)?\s*50\s*%/i.test(s) ||
    /ongkir\s*(?:setengah|1\s*\/\s*2|½)|(?:setengah|1\s*\/\s*2)\s*ongkir/i.test(s)
  ) {
    return { type: 'discount_50', amount: 0 };
  }
  const cut =
    s.match(/(?:potongan|subsidi)\s*(?:ongkir)?\s*(?:rp\.?\s*)?([\d.,]+(?:\s*(?:rb|ribu|k))?)/i) ||
    s.match(/ongkir\s*(?:\S+\s*){0,3}?(?:di\s*)?dipotong\s*(?:rp\.?\s*)?([\d.,]+(?:\s*(?:rb|ribu|k))?)/i);
  if (cut) {
    const amount = parseMoneyValue(cut[1], true);
    if (amount > 0) return { type: 'fixed_cut', amount };
  }
  return { type: 'none', amount: 0 };
}

/**
 * Parsing komponen harga kolam, biaya tambahan (mur/sok drat), ongkir, dan total biaya.
 */
function extractPricing(lines, fullText, poolInfo) {
  let pool_price = 0;
  let extra_fee = 0;
  let shipping_paid = 0;
  let total_cost = 0;
  let shipping_discount_type = 'none';
  let shipping_discount_amount = 0;
  const pricingNotes = [];

  // 1. Cek gratis ongkir / diskon ongkir / potongan ongkir di teks
  const freeShippingMatch = fullText.match(/ongkir\s*(?:rp\.?\s*)?([\d.,]+(?:\s*(?:rb|ribu))?)\s*(?:di\s*gratiskan|digratiskan|gratis)/i);
  if (freeShippingMatch) {
    shipping_discount_type = 'free';
    shipping_discount_amount = parseMoneyValue(freeShippingMatch[1], true);
    shipping_paid = 0;
    pricingNotes.push(`Gratis ongkir Rp${shipping_discount_amount.toLocaleString('id-ID')}`);
  } else {
    const det = detectShippingDiscount(fullText);
    shipping_discount_type = det.type;
    shipping_discount_amount = det.amount;
    if (det.type === 'free') pricingNotes.push('Gratis ongkir');
  }

  // 2. Cek baris dengan pola harga: "... = ..."
  // Contoh:
  // - Total: 280.000 (D1,5T80) + 5.000 (mur drat) + 25.000 (ongkir) = 310.000
  // - D1,5T1+ONGKIR=320RIBU COD
  // - D1T120+D80T50+ONGKIR=230+130+40= 400RIBU COD
  // - 380+15(sokdrat)=395 ... 395.000x6 =2.370.000
  // - 400x5+100=2.100.000
  // - 300+181=481 rb
  // - 180+180+158(ongkir)=518 ribu
  let unitExtraDetected = 0;
  let unitPoolDetected = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.includes('=')) continue;

    // Ambil bagian setelah "Total:" jika ada
    const exprLine = line.replace(/^total\s*:\s*/i, '');

    // Kasus total perkalian: "395.000x6 =2.370.000"
    const multTotalMatch = exprLine.match(/([\d.,]+)\s*[x*]\s*(\d+)\s*=\s*([\d.,]+(?:\s*(?:rb|ribu))?)/i);
    if (multTotalMatch && !exprLine.includes('+')) {
      const qty = parseInt(multTotalMatch[2], 10) || poolInfo.pool_qty || 1;
      total_cost = parseMoneyValue(multTotalMatch[3], true);
      if (unitPoolDetected > 0) {
        pool_price = unitPoolDetected * qty;
      } else if (poolInfo.poster_normal_price > 0) {
        pool_price = poolInfo.poster_normal_price;
      }
      if (unitExtraDetected > 0) {
        extra_fee = unitExtraDetected * qty;
      }
      continue;
    }

    // Kasus baris breakdown per unit sebelum perkalian: "380+15(sokdrat)=395"
    if (/sok\s*drat|mur\s*drat/i.test(exprLine) && !/ongkir/i.test(exprLine) && poolInfo.pool_qty > 1) {
      const parts = exprLine.split('=');
      const lhsTerms = parts[0].split('+');
      for (const term of lhsTerms) {
        const valMatch = term.match(/([\d.,]+(?:\s*(?:rb|ribu))?)/i);
        if (!valMatch) continue;
        const val = parseMoneyValue(valMatch[1], true);
        if (/sok\s*drat|mur\s*drat|drat/i.test(term)) {
          unitExtraDetected += val;
        } else {
          unitPoolDetected += val;
        }
      }
      continue;
    }

    // Kasus umum dengan tanda '=' (bisa 1 atau 2 kali '=')
    const eqParts = exprLine.split('=');
    const rhsRaw = eqParts[eqParts.length - 1];
    const rhsValMatch = rhsRaw.match(/([\d.,]+(?:\s*(?:rb|ribu))?)/i);
    const parsedTotal = rhsValMatch ? parseMoneyValue(rhsValMatch[1], true) : 0;

    // Cari bagian ekspresi angka penjumlahan (e.g. "230+130+40" atau "400x5+100" atau "280.000 (D1,5T80) + 5.000 (mur drat) + 25.000 (ongkir)")
    let mathSide = '';
    if (eqParts.length >= 3) {
      mathSide = eqParts[eqParts.length - 2];
    } else if (/^\s*[\d.,]+/.test(eqParts[0])) {
      mathSide = eqParts[0];
    }

    if (mathSide && mathSide.includes('+')) {
      const terms = mathSide.split('+');
      let sumPool = 0;
      let sumExtra = 0;
      let sumShip = 0;
      const unlabelled = [];

      for (const term of terms) {
        // Hilangkan teks dalam kurung untuk membaca ekspresi perkalian seperti "190.000 (D1T60 UPGRADE ORCHID) x 2"
        const termMath = term.replace(/\([^)]*\)/g, ' ').trim();
        const multMatch = termMath.match(/([\d.,]+(?:\s*(?:rb|ribu))?)\s*[x*]\s*(\d+)/i);
        let termVal = 0;
        if (multMatch) {
          termVal = parseMoneyValue(multMatch[1], true) * (parseInt(multMatch[2], 10) || 1);
        } else {
          const m = termMath.match(/([\d.,]+(?:\s*(?:rb|ribu))?)/i);
          termVal = m ? parseMoneyValue(m[1], true) : 0;
        }
        if (termVal === 0) continue;

        if (/ongkir/i.test(term)) {
          sumShip += termVal;
          if (/sudah\s+dipotong/i.test(term)) {
            pricingNotes.push('Ongkir sudah dipotong');
          }
        } else if (/mur\s*drat|sok\s*drat|drat|kran|aksesoris/i.test(term)) {
          sumExtra += termVal;
          pricingNotes.push(`Tambahan aksesoris Rp${termVal.toLocaleString('id-ID')}`);
        } else if (/\(\s*D\s*[\d,.]+\s*T\s*\d+/i.test(term) || multMatch) {
          sumPool += termVal;
        } else {
          unlabelled.push(termVal);
        }
      }

      // Alokasikan term yang belum berlabel (seperti 230+130+40 atau 300+181)
      if (unlabelled.length > 0) {
        if (sumPool === 0 && poolInfo.items.length > 0) {
          // Ambil sejumlah item kolam atau cocokkan dengan harga poster
          let remainingTarget = poolInfo.poster_normal_price;
          for (let idx = 0; idx < unlabelled.length; idx++) {
            const val = unlabelled[idx];
            const isLast = idx === unlabelled.length - 1;
            if (isLast && sumShip === 0 && (sumPool > 0 || remainingTarget > 0) && unlabelled.length >= 2) {
              // Suku terakhir jika belum ada ongkir dan pool sudah terisi (atau cocok sisa total)
              if (sumPool === remainingTarget || idx >= poolInfo.items.length) {
                sumShip += val;
              } else {
                sumPool += val;
              }
            } else {
              sumPool += val;
            }
          }
        } else if (sumPool > 0 && sumShip === 0) {
          sumShip += unlabelled.reduce((a, b) => a + b, 0);
        } else {
          sumPool += unlabelled.reduce((a, b) => a + b, 0);
        }
      }

      pool_price = sumPool;
      extra_fee = sumExtra;
      if (shipping_discount_type === 'free' && shipping_discount_amount === 0 && sumShip > 0) shipping_discount_amount = sumShip;
      shipping_paid = shipping_discount_type === 'free' ? 0 : sumShip;
      total_cost = parsedTotal || (pool_price + extra_fee + shipping_paid);
    } else if (/ongkir/i.test(eqParts[0]) && parsedTotal > 0) {
      // Pola singkat: D1,5T1+ONGKIR=320RIBU COD
      total_cost = parsedTotal;
      if (poolInfo.poster_normal_price > 0) {
        pool_price = poolInfo.poster_normal_price;
        shipping_paid = shipping_discount_type === 'free' ? 0 : Math.max(0, total_cost - pool_price - extra_fee);
      }
    } else if (parsedTotal > 0 && total_cost === 0) {
      total_cost = parsedTotal;
    }
  }

  // Fallback untuk kasus seperti "total cod tetap 2.370.000"
  if (total_cost === 0) {
    const fallbackTotalMatch = fullText.match(/total(?:\s*cod)?(?:\s*tetap)?\s*[:=]?\s*(?:rp\.?\s*)?([\d.,]+(?:\s*(?:rb|ribu))?)/i);
    if (fallbackTotalMatch) {
      total_cost = parseMoneyValue(fallbackTotalMatch[1], true);
    }
  }

  if (pool_price === 0 && poolInfo.poster_normal_price > 0 && total_cost > 0) {
    pool_price = Math.min(poolInfo.poster_normal_price, total_cost);
    if (shipping_paid === 0 && shipping_discount_type !== 'free') {
      shipping_paid = Math.max(0, total_cost - pool_price - extra_fee);
    }
  }

  if (unitExtraDetected > 0 && extra_fee === 0) {
    extra_fee = unitExtraDetected * (poolInfo.pool_qty || 1);
  }
  if (extra_fee > 0 && !pricingNotes.some((n) => n.includes('aksesoris'))) {
    pricingNotes.push(`Tambahan aksesoris Rp${extra_fee.toLocaleString('id-ID')}`);
  }

  // Hitung estimasi diskon ongkir 50% jika tertulis "diskon ongkir 50%" dan ongkir sudah diketahui
  if ((shipping_discount_type === 'discount_50' || shipping_discount_type === 'free') && shipping_discount_amount === 0 && shipping_paid > 0) {
    shipping_discount_amount = shipping_paid;
  }

  const pool_discount =
    poolInfo.poster_normal_price > 0 && pool_price > 0 && pool_price < poolInfo.poster_normal_price
      ? poolInfo.poster_normal_price - pool_price
      : 0;

  return {
    pool_price,
    extra_fee,
    shipping_paid,
    total_cost,
    pool_discount,
    shipping_discount_type,
    shipping_discount_amount,
    shipping_subsidy: calculateSubsidy(shipping_discount_type, shipping_discount_amount),
    shipping_cut_mentioned: /ongkir\s+sudah\s+dipotong/i.test(fullText),
    pricingNotes,
  };
}

export function parseWhatsAppChat(rawChat, priceList = DEFAULT_POOL_PRICES) {
  const text = String(rawChat || '').replace(/\r\n/g, '\n').trim();
  const lines = text.split('\n');
  const priceMap = buildPriceMap(priceList);

  let customer_name = '';
  let phone = '';
  let backupPhone = '';
  let nameLine = '';
  let payment_method = 'COD';
  const extraNotes = [];

  // 1. Nama & Nomor HP
  const phoneRegex = /(\+?62|0)[\s-]?8\d[\d\s-]{6,14}/;
  let waitingBackupPhone = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (waitingBackupPhone) {
      waitingBackupPhone = false;
      const m = line.match(phoneRegex);
      if (m) {
        backupPhone = m[0].trim();
        continue;
      }
    }

    const nameMatch =
      line.match(/^(?:nama(?:\s+lengkap)?|a\.?\s?n\.?|atas\s+nama)\s*[:;]\s*(.*)$/i) ||
      line.match(/^nama\s+(\S.*)$/i);
    if (nameMatch && !customer_name) {
      customer_name = nameMatch[1].trim();
      nameLine = line;
      continue;
    }

    const backupMatch = line.match(/^(?:no(?:mor)?\s*(?:hp|telp|tlp)?\s*cadangan)\s*[:;]\s*(.*)$/i);
    if (backupMatch) {
      if (backupMatch[1].trim()) {
        backupPhone = backupMatch[1].trim();
      } else {
        waitingBackupPhone = true;
      }
      continue;
    }

    const phoneLabelMatch = line.match(/^(?:no(?:mor)?\s*(?:hp|telp|tlp|wa)(?:\s*aktif)?)\s*[:;]\s*(.*)$/i);
    if (phoneLabelMatch && !phone) {
      phone = normalizePhone(phoneLabelMatch[1]);
      continue;
    }

    // Fallback tanpa label: baris pertama berisi nomor HP -> baris sebelumnya adalah nama
    if (!phone && phoneRegex.test(line) && !/cadangan/i.test(line)) {
      const m = line.match(phoneRegex);
      if (m) {
        phone = normalizePhone(m[0]);
        if (!customer_name && i > 0) {
          for (let j = i - 1; j >= 0; j--) {
            const candidate = lines[j].trim();
            const addressish = /^(?:d\/a|alamat|jl\.?|jalan|kec|kab|kota|desa|ds|kel|rt|rw|dukuh|dusun|perum|komplek)\b/i.test(candidate) || /\b(?:rt|rw)\s*\.?\s*\d/i.test(candidate);
            if (candidate && !addressish && !/^(wajib|silahkan|form|yang\s+h(?:a)?rus)/i.test(candidate)) {
              customer_name = candidate;
              nameLine = candidate;
              break;
            }
          }
        }
      }
    }
  }

  customer_name = customer_name.replace(/[\s,;]+$/, '');

  if (backupPhone) {
    extraNotes.push(`No cadangan: ${backupPhone}`);
  }

  // 2. Alamat terpisah (Jalan/RT/RW, Kelurahan/Desa, Kecamatan, Kabupaten/Kota, Provinsi)
  const { street, village, district, city, province, address } = extractAddressParts(lines, text, nameLine);

  // 3. Kolam & Harga Poster
  const poolInfo = extractPools(lines, text, priceMap);

  // 4. Harga, Ongkir, Total, Subsidi
  const pricing = extractPricing(lines, text, poolInfo);

  // 5. Metode Pembayaran
  if (/ambil\s*sendiri/i.test(text)) {
    payment_method = 'Ambil Sendiri';
  } else if (/\b(?:TF|TRANSFER|BCA|BRI|MANDIRI|BNI|BSI)\b/i.test(text)) {
    payment_method = 'Transfer';
  } else if (/\bCOD\b/i.test(text)) {
    payment_method = 'COD';
  }
  // DP (uang muka via transfer) + sisa COD
  if (/\bCOD\b/i.test(text) && !/ambil\s*sendiri/i.test(text) && /\bDP\b\s*(?:rp\.?\s*)?\d|\bDP\b\s*(?:TF|transfer)/i.test(text)) {
    payment_method = 'COD + DP';
  }

  // 6. Keterangan tambahan (mur drat, sok drat, warna, nota kosong, hashtag)
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#')) {
      extraNotes.push(line.replace(/^#+\s*/, ''));
      continue;
    }
    if (/^-\s+/.test(line)) {
      const bulletText = line.replace(/^-\s+/, '').trim();
      if (bulletText && !/^pesanan\s+\d+\s+kolam$/i.test(bulletText)) {
        extraNotes.push(bulletText);
      }
      continue;
    }
    if (/^(?:catatan|ket(?:erangan)?)\s*[:;]/i.test(line)) {
      extraNotes.push(line.replace(/^(?:catatan|ket(?:erangan)?)\s*[:;]\s*/i, ''));
      continue;
    }
    if (/^(?:tambah|jangan\s+lupa|pembuangan)/i.test(line) && !/^jangan\s+lupa\s*:?$/i.test(line)) {
      extraNotes.push(line);
      continue;
    }
    // Cek catatan warna di akhir baris kolam/total (contoh: "warna hitam", "merah dan hijau")
    const colorMatch = line.match(/(?:warna\s+[a-zA-Z\s,&]+|(?:\d+\s*)?(?:merah|hijau|hitam|biru)\s+(?:dan\s+)?(?:\d+\s*)?(?:merah|hijau|hitam|biru))/i);
    if (colorMatch && !/catatan/i.test(line)) {
      extraNotes.push(colorMatch[0].trim());
    }
  }

  const combinedNotes = [...new Set([...extraNotes, ...pricing.pricingNotes].filter(Boolean))].join('; ');

  return {
    customer_name: titleCase(customer_name),
    phone,
    street,
    village,
    district,
    province,
    city,
    address,
    pool_spec: poolInfo.pool_spec,
    pool_qty: poolInfo.pool_qty,
    poster_normal_price: poolInfo.poster_normal_price,
    pool_price: pricing.pool_price,
    pool_discount: pricing.pool_discount,
    extra_fee: pricing.extra_fee,
    shipping_paid: pricing.shipping_paid,
    total_cost: pricing.total_cost,
    payment_method,
    shipping_discount_type: pricing.shipping_discount_type,
    shipping_discount_amount: pricing.shipping_discount_amount,
    shipping_subsidy: pricing.shipping_subsidy,
    shipping_cut_mentioned: pricing.shipping_cut_mentioned,
    notes: combinedNotes,
  };
}
