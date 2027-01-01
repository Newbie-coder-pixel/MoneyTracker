# Money Tracker

Aplikasi pencatat keuangan harian berbentuk PWA: tanpa login, offline, semua data tersimpan di perangkat (IndexedDB). Spesifikasi lengkap ada di [docs/PRD.md](docs/PRD.md), mockup di [docs/mockups/](docs/mockups/).

## Menjalankan di komputer

```bash
npm install
npm run dev          # buka http://localhost:5173
```

Perintah lain: `npm test` (unit test), `npm run lint`, `npm run typecheck`, `npm run build`, `npm run preview`.

Catatan: fitur notifikasi push butuh server (`api/`) sehingga hanya berjalan setelah deploy ke Vercel. Semua fitur lain berjalan penuh di `npm run dev`.

## Deploy ke Vercel

1. Di [vercel.com/new](https://vercel.com/new), impor repo GitHub ini. Framework terdeteksi otomatis sebagai Vite; tidak perlu mengubah pengaturan build.
2. Setiap `git push` ke `main` akan otomatis ter-deploy.

Setelah langkah ini aplikasi sudah bisa dipakai dan dipasang ke layar utama. Pengingat lewat ikon lonceng dan ekspor kalender (.ics) juga sudah jalan. Langkah berikut hanya untuk **notifikasi push** saat aplikasi tertutup.

## Mengaktifkan notifikasi push (opsional tapi disarankan)

Server push hanya menyimpan: subscription anonim, jam pengingat, zona waktu, bahasa, tanggal jatuh tempo (tanpa nominal), dan per hari apakah sudah mencatat dan pengingat mana yang sudah dikirim. Selain itu hanya kapan penjadwal terakhir selesai, dan selama 10 menit sebuah kode dari alamat IP pemanggil, yang tidak bisa dibaca balik menjadi alamatnya, untuk membatasi jumlah permintaan. Tidak ada data keuangan.

Pendaftaran notifikasi sebuah HP dihapus 90 hari setelah aplikasinya terakhir dibuka. Begitu aplikasi dibuka lagi, HP itu mendaftar lagi dengan sendirinya.

1. **Kunci VAPID.** Jalankan di terminal, lalu simpan kedua kunci:
   ```bash
   npx web-push generate-vapid-keys
   ```
2. **Database Redis gratis.** Di Vercel → project → **Storage** → **Create** → pilih **Upstash (Redis)** → hubungkan ke project. Variabel URL/token akan terisi otomatis.
3. **CRON_SECRET.** Buat string acak:
   ```bash
   openssl rand -hex 32
   ```
4. **Environment variables** di Vercel → Settings → Environment Variables (lihat [.env.example](.env.example)):
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (misal `mailto:emailanda@gmail.com`), `CRON_SECRET`. Lalu **Redeploy**.
5. **Penjadwal tiap 15 menit.** Paket gratis Vercel hanya mengizinkan cron harian, jadi server dipanggil dari luar: oleh cron-job.org (utama) dan GitHub Actions (cadangan). Langkahnya ada di [Penjadwal](#penjadwal) di bawah.
6. Di aplikasi: **Lainnya → Pengingat** → nyalakan **Notifikasi di perangkat** → **Kirim notifikasi uji**.

**iPhone:** notifikasi hanya jalan dari aplikasi yang sudah dipasang (Safari → Bagikan → Tambahkan ke Layar Utama) di iOS 16.4 ke atas.

### Penjadwal

Pengingat hanya dikirim saat ada yang memanggil server. Pasang dua penjadwal: kalau keduanya memanggil pada saat yang sama, pengingat tetap dikirim sekali saja.

**Utama: cron-job.org (gratis)**

1. Buat akun di [cron-job.org](https://cron-job.org), lalu klik **Buat cronjob** (*Create cronjob*). Bahasa situsnya bisa dipilih di menu **Bahasa**; nama Inggrisnya ditulis miring di sini.
2. Di tab pertama (*Common*):
   - **Judul** (*Title*): `Money Tracker`
   - **URL**: `https://<alamat-aplikasi>/api/cron/reminders`, misal `https://money-tracker-xxx.vercel.app/api/cron/reminders`
   - **Aktifkan job** (*Enable job*): nyala
   - **Simpan respons dalam riwayat job** (*Save responses in job history*): nyala. Jawaban server hanya berisi angka dan nama pengaturan, tanpa data pribadi.
   - **Jadwal eksekusi** (*Execution schedule*): **Setiap 15 menit** (*Every 15 minutes*)
3. Di tab **Lanjutan** (*Advanced*), tab terakhir:
   - Di bagian **Headers**, klik **Tambah** (*Add*), lalu isi:
     - Key: `Authorization`
     - Value: `Bearer <CRON_SECRET>`, yaitu kata `Bearer`, satu spasi, lalu nilai yang sama dengan di Vercel
   - **Metode permintaan** (*Request method*): `GET`
   - **Timeout**: biarkan 30 detik. Satu panggilan berhenti sendiri sebelum 25 detik.
4. Di tab *Notifications*, nyalakan tiga pilihan ini di bawah **Beri tahu saya ketika...** (*Notify me when...*):
   - **eksekusi cronjob gagal** (*execution of the cronjob fails*)
   - **eksekusi cronjob berhasil setelah sebelumnya gagal** (*execution of the cronjob succeeds after it failed before*)
   - **cronjob akan dinonaktifkan karena terlalu banyak kegagalan** (*the cronjob will be disabled because of too many failures*)
5. Klik **Uji coba** (*Test run*) → **Mulai uji coba** (*Start test run*). Hasilnya harus `200`. Lalu klik **Buat** (*Create*).

Setelah lebih dari 25 kegagalan berturut-turut (sekitar 6,5 jam), misalnya karena database tidak bisa dihubungi, cron-job.org mematikan job itu dan tidak menyalakannya lagi sendiri. Kalau pemberitahuan itu datang: perbaiki dulu penyebabnya, lalu nyalakan lagi **Aktifkan job** dengan tangan.

| Jawaban | Artinya | Yang perlu dilakukan |
|---|---|---|
| `200` | Selesai. `sent` = terkirim; `failed` = gagal, dicoba lagi pada panggilan berikutnya di hari yang sama; `removed` = pendaftaran yang dihapus karena layanan push tidak mengenalnya lagi; `broken` = pendaftaran yang rusak dan dilewati | Tidak ada |
| `401` | Header tidak cocok | Samakan `CRON_SECRET` di cron-job.org, GitHub, dan Vercel; periksa kata `Bearer` dan spasinya |
| `503` | Ada pengaturan yang kosong di Vercel; namanya ada di `missing` | Isi variabel itu, lalu **Redeploy** |
| `500` | Server tidak sempat selesai, biasanya karena database Redis lambat atau tidak bisa dihubungi | Tunggu panggilan berikutnya. Kalau berulang, lihat Vercel → **Storage** dan **Logs** |
| `502` | Ada pengingat yang harus dikirim dan semuanya gagal. Setelah 3 jam berturut-turut jawabannya kembali `200` walaupun `failed` masih ada, supaya job ini tidak dimatikan; pengirimannya tetap dicoba | Tunggu panggilan berikutnya. Kalau berulang, matikan lalu nyalakan lagi **Notifikasi di perangkat** di HP itu, dan lihat Vercel → **Logs** |

**Cadangan: GitHub Actions**

Repo ini juga memanggil server dari [.github/workflows/reminders.yml](.github/workflows/reminders.yml), pada menit 7, 22, 37, dan 52. Di GitHub → repo → Settings → Secrets and variables → Actions → **New repository secret**, tambahkan:

- `APP_URL`: alamat aplikasi, misal `https://money-tracker-xxx.vercel.app` (tanpa `/` di akhir)
- `CRON_SECRET`: nilai yang sama dengan di Vercel

Uji dari tab **Actions** → *Reminder cron* → **Run workflow**. GitHub sering terlambat dan melewatkan banyak jadwal (pernah hanya sekitar 3 kali sehari), dan di repo publik ia mematikan jadwal setelah 60 hari tanpa aktivitas di repo. Karena itu GitHub hanya cadangan.

**Memeriksa dari HP:** **Lainnya → Pengingat** menampilkan "Penjadwal terakhir jalan: …", dengan peringatan bila sudah 2 jam atau lebih.

## Data & backup

Tidak ada akun atau cloud. Gunakan **Lainnya → Backup & Ekspor** untuk membagikan atau mengunduh file backup `.json` secara rutin (aplikasi mengingatkan setelah 7 hari) dan untuk memindahkan data ke HP baru. File itu bisa diberi password; aplikasi tidak menyimpannya, jadi file yang password-nya lupa tidak bisa dibuka lagi. PIN tidak ikut di file backup. Di layar yang sama transaksi bisa disimpan sebagai tabel CSV atau laporan PDF, tetapi kedua file itu tanpa password dan tidak bisa dipulihkan. Sebelum restore atau hapus semua data, aplikasi menyimpan versi sebelumnya di HP (paling banyak 3), tetapi versi itu ikut hilang bila data situs dihapus, jadi bukan pengganti file backup.
