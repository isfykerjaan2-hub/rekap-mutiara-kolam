# Aplikasi Rekap Penjualan — Mutiara Kolam

Aplikasi web responsif (Desktop & Mobile) dengan sinkronisasi database cloud **Supabase**, smart parser **Chat WhatsApp**, referensi **Master Harga Poster**, kalkulasi **Omzet / Pajak 5% / Subsidi Ongkir**, dan **Export Excel (`.xlsx`)** terpisah per Admin & per Tahun dengan sheet per Bulan.

## Menjalankan di Komputer Lokal
1. Buka terminal/PowerShell di folder ini, lalu jalankan:
   ```powershell
   python -m http.server 8080
   ```
2. Buka browser ke `http://localhost:8080`.

## Cara Online-kan (Akses dari HP & Desktop)
Folder ini adalah aplikasi web statis murni (tanpa proses build / `node_modules`). Anda bisa langsung meng-upload folder `rekap-mutiara-kolam` ke:
- **Cloudflare Pages** (Upload assets / Direct Upload)
- **Netlify Drop** / **Vercel**

Setelah di-upload, Anda langsung mendapat link URL (misal `https://rekap-kolam.pages.dev`) yang bisa dibuka di browser HP maupun Desktop (bisa juga di-*Add to Home Screen* di HP).

## Menambah Username & Password Login (Untuk Tab Rekap Penjualan)
Halaman **Input Order WA** dapat langsung dipakai tanpa login. Untuk membuka tab **Rekap & Export** serta **Pengaturan**:
1. Buka dashboard Supabase proyek `rekap-mutiara-kolam` (`https://supabase.com/dashboard/project/guyvaxnnlvllmftdwbev`).
2. Masuk ke menu **Authentication → Users → Add user → Create new user**.
3. Isi **Email** dengan format:
   - Jika ingin login menggunakan username singkat (misal `sehin`), isi email: `sehin@mutiarakolam.local`
   - Atau gunakan alamat email asli Anda (misal `isfy.kerjaan2@gmail.com`)
4. Isi **Password**, lalu centang **Auto Confirm User** dan klik **Create user**.
5. Di form login aplikasi, Anda cukup mengetik `sehin` (atau email lengkap) + password tersebut.
