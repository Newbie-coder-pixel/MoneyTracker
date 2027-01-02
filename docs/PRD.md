# PRD Aplikasi Pencatat Keuangan Harian

Sep 30, 2026 · @Kartika

## 1. Ringkasan produk

Aplikasi ini adalah pencatat keuangan pribadi berbentuk PWA (Progressive Web App) yang dibuka di browser lalu dipasang ke homescreen, tanpa login, dengan semua data tersimpan di perangkat. Target utamanya: mencatat satu transaksi dalam kurang dari 10 detik, lalu melihat ke mana uang pergi per minggu dan per bulan.

**Nama kerja:** Money Tracker.

**Pengguna:** pemakaian pribadi oleh pemilik aplikasi saja; tidak dipublikasikan di rilis 1.0. Karena itu server push dibuat sesederhana mungkin dan tidak membutuhkan kebijakan privasi publik.

**Masalah yang diselesaikan.** Pengeluaran harian kecil (makan, bensin, jajan, top up e-wallet) jarang tercatat karena aplikasi keuangan umumnya ribet, wajib daftar akun, atau penuh iklan. Akibatnya pengguna tidak tahu sisa saldo, kategori paling boros, dan tagihan rutin yang akan jatuh tempo.

**Tujuan produk**

- Mencatat pemasukan dan pengeluaran dengan cepat, termasuk kategori dan metode bayar (Cash, e-wallet, bank).
- Menampilkan saldo per dompet/akun dan total saldo secara real time.
- Menyajikan chart mingguan dan bulanan yang mudah dibaca.
- Mengontrol pengeluaran lewat budget bulanan per kategori beserta peringatannya.
- Mengotomatiskan transaksi rutin (kos, langganan, cicilan) dan mengingatkan pengguna sebelum jatuh tempo.
- Menjaga data aman lewat backup dan export, karena tidak ada akun cloud.

**Prinsip desain**

- **Tanpa login.** Aplikasi langsung bisa dipakai saat pertama dibuka.
- **Offline-first.** Semua fitur berjalan tanpa internet; data di IndexedDB perangkat.
- **Mobile-first.** Dirancang untuk layar HP satu tangan, tombol tambah transaksi selalu terjangkau jempol.
- **Bahasa Indonesia dan Rupiah** sebagai default, format angka `Rp 25.000`.
- **Sedikit ketukan.** Nilai default cerdas: tanggal hari ini, metode bayar terakhir, kategori yang paling sering dipakai, dan saran catatan yang tinggal diketuk.

## 2. Ruang lingkup

Semua fitur yang Anda pilih masuk ke rilis 1.0, tetapi dibangun bertahap agar setiap tahap sudah bisa dipakai. Fitur yang butuh server atau akun sengaja ditunda.

| Fitur | Rilis | Catatan |
| --- | --- | --- |
| Catat pemasukan, pengeluaran, transfer antar dompet | MVP | Inti aplikasi |
| Kategori default + tambah/edit/arsip | MVP | Ikon dan warna per kategori |
| Dompet/metode bayar (Cash, e-wallet, bank) dengan saldo | MVP | Saldo awal bisa diisi; kartu kredit dicatat sebagai utang |
| Beranda: saldo total, ringkasan hari ini & bulan ini | MVP |  |
| Riwayat transaksi + pencarian + filter | MVP |  |
| Chart mingguan & bulanan | MVP | Permintaan utama |
| Install ke homescreen (PWA) + offline | MVP |  |
| Budget bulanan per kategori + peringatan 80% dan 100% | 1.0 |  |
| Utang piutang dengan orang | 1.0 | Setiap orang adalah jenis dompet, lihat bagian 4.11 |
| Transaksi rutin otomatis (harian/mingguan/bulanan/tahunan) | 1.0 | Kos, langganan, cicilan |
| Reminder: catat harian, tagihan jatuh tempo, budget | 1.0 | Notifikasi push ke perangkat, lihat bagian 4.8 |
| Backup/restore JSON, tabel CSV, laporan PDF | 1.0 | Backup wajib karena tanpa akun |
| Kunci aplikasi dengan PIN | 1.0 | Opsional, bukan login |
| Mode gelap | 1.0 | Ikut pengaturan sistem |
| Foto struk pada transaksi | Fase 2 | Butuh kompresi gambar |
| Target tabungan (goals) | Fase 2 |  |
| Sinkronisasi antar perangkat / login cloud | Di luar lingkup | Bertentangan dengan prinsip tanpa login |
| Multi mata uang, scan struk otomatis (OCR), koneksi rekening bank | Di luar lingkup |  |

## 3. Persona dan user stories

Pengguna utama adalah pekerja muda atau fresh graduate di kota besar dengan banyak transaksi kecil setiap hari dan beberapa tagihan tetap tiap bulan.

**Persona: Raka, 23 tahun, karyawan baru di Jakarta.** Gaji masuk tanggal 25, bayar kos tanggal 1, langganan streaming dan cicilan HP bulanan. Sehari bisa 5 sampai 8 transaksi kecil lewat Cash, GoPay, dan debit. Ia ingin tahu sisa uang sampai gajian berikutnya tanpa harus membuka spreadsheet.

| ID | Sebagai pengguna, saya ingin… | Supaya… |
| --- | --- | --- |
| US-01 | mencatat pengeluaran hanya dengan nominal, kategori, dan satu ketukan untuk catatannya | cepat dan tidak malas mencatat, dan transaksi di kategori yang sama tetap bisa dibedakan |
| US-02 | memilih metode bayar (Cash, GoPay, BCA, dst.) | saldo tiap dompet akurat |
| US-03 | mencatat pemasukan seperti gaji dan transfer masuk | saldo total benar |
| US-04 | mencatat transfer, misal top up GoPay dari BCA | saldo pindah tanpa dihitung sebagai pengeluaran |
| US-05 | melihat chart pengeluaran minggu ini dan bulan ini | tahu pola dan kategori paling boros |
| US-06 | membandingkan dengan minggu/bulan sebelumnya | tahu apakah pengeluaran naik atau turun |
| US-07 | memasang budget per kategori per bulan | pengeluaran terkendali |
| US-08 | diberi peringatan saat budget hampir habis | bisa mengerem sebelum terlambat |
| US-09 | mendaftarkan tagihan rutin seperti kos dan langganan | tidak perlu input manual tiap bulan |
| US-10 | diingatkan sebelum tagihan jatuh tempo | tidak telat bayar |
| US-11 | diingatkan setiap malam jika belum mencatat | kebiasaan mencatat terjaga |
| US-12 | membuat, mengubah, dan mengarsipkan kategori sendiri | kategori sesuai gaya hidup saya |
| US-13 | mencari dan memfilter riwayat transaksi | cepat menemukan transaksi lama |
| US-14 | membackup dan memulihkan data ke file | data tidak hilang saat ganti HP atau hapus cache |
| US-15 | menyimpan transaksi sebagai tabel CSV atau laporan PDF | bisa diolah di Excel/Google Sheets, atau dibaca, dicetak, dan dibagikan |
| US-16 | mengunci aplikasi dengan PIN | data keuangan tidak dilihat orang lain |
| US-17 | mencatat uang yang saya pinjamkan, yang saya pinjam, dan yang dibayarkan teman | statistik tetap benar, dan saya tidak lupa siapa yang masih harus membayar |

## 4. Kebutuhan fungsional

Setiap kebutuhan diberi kode (FR) agar mudah dirujuk saat memberi instruksi ke coding agent.

### 4.1 Transaksi

- **FR-1.1** Tiga jenis transaksi: Pengeluaran, Pemasukan, Transfer (antar dompet).
- **FR-1.2** Form tambah transaksi berisi: jenis, nominal (wajib), kategori (wajib kecuali transfer), dompet asal (wajib; untuk pengeluaran boleh juga orang yang membayarkannya, FR-11.4), dompet tujuan (transfer saja), tanggal dan jam (default sekarang), catatan (wajib kecuali transfer, maks. 140 karakter; FR-1.11).
- **FR-1.3** Input nominal memakai keypad angka besar di layar, otomatis diformat `Rp 25.000` saat mengetik, mendukung tombol cepat `000`.
- **FR-1.4** Nilai default: dompet terakhir dipakai (tidak pernah orang, FR-11.4), kategori ditampilkan urut dari yang paling sering dipakai 30 hari terakhir.
- **FR-1.5** Transfer mengurangi saldo dompet asal dan menambah dompet tujuan, tidak dihitung sebagai pengeluaran atau pemasukan di chart. Biaya admin transfer (opsional) dicatat sebagai pengeluaran kategori "Biaya Admin".
- **FR-1.6** Edit dan hapus transaksi. Hapus menampilkan toast "Transaksi dihapus" dengan tombol Urungkan selama 5 detik. Bila akibatnya saldo dompet yang diarsipkan bukan Rp 0, toast itu juga menyebut dompet dan saldonya (FR-3.8).
- **FR-1.7** Tombol Duplikat untuk mengulang transaksi yang sama hari ini, persis seperti yang tersimpan. Bila dompetnya (asal atau tujuan) sudah diarsipkan, duplikat ditolak dengan pesan yang menyebut dompet itu. Bila salinannya membayar lebih dari sisa utang dengan seseorang, ketukan pertama hanya menyebutkannya (FR-11.5), dan baru "Tetap duplikat" yang menyimpannya. Hanya untuk transaksi lama yang belum punya catatan, padahal wajib (FR-1.11), salinannya memakai catatan yang diisi di form; transaksi aslinya tidak berubah.
- **FR-1.8** Validasi: nominal > 0 dan maksimum Rp 999.999.999.999; dompet asal ≠ tujuan pada transfer. Tahun pada tanggal di semua form harus antara 2000 dan 2100, sehingga tahun yang salah ketik (misalnya 0202) ditolak.
  - Kolom nominal menerima angka yang diketik maupun ditempel, dalam kedua bahasa: "25000", "25.000", "25,000", dan "Rp 25.000" semuanya 25.000. Desimal hanya diterima bila semuanya nol, karena bank menulis "Rp 25.000,00".
  - Desimal lain, misalnya "25.000,50" atau "0,500", dan teks yang bukan nominal tetap tampil seperti yang ditulis dan ditolak dengan pesan. Selain berhenti di batas maksimum, nominal tidak pernah dibulatkan atau diubah diam-diam.
  - Tanda minus yang diketik atau ditempel diikuti di saldo awal dompet dan "Sesuaikan saldo". Di utang kartu kredit dan di saldo pada onboarding, minus ditolak dengan pesan. Di kolom lain minusnya dilepas, karena mutasi bank menulis pengeluaran dengan minus.

* **FR-1.9 Refund:** uang kembali (pembatalan pesanan, retur) dicatat sebagai jenis Refund yang wajib memilih kategori pengeluaran asal. Refund mengurangi pengeluaran kategori itu di chart dan budget, bukan menambah pemasukan. Refund menambah saldo dompet tujuannya.
* **FR-1.10 Transaksi terjadwal:** transaksi bertanggal setelah hari ini boleh disimpan dan tampil di daftar dengan label "Terjadwal", tetapi belum dihitung di saldo, pengeluaran, chart, dan budget sampai tanggalnya tiba. Aturan ini ada di fungsi hitung bersama, sehingga angka Beranda, Riwayat, Statistik, dan Budget selalu sama.
* **FR-1.11 Catatan wajib dengan saran:** pengeluaran, pemasukan, dan refund yang ditambah, diedit, atau diduplikat harus punya catatan, supaya transaksi di kategori yang sama bisa dibedakan. Spasi saja tidak dihitung. Transfer tetap opsional. Penyesuaian saldo, biaya admin transfer, dan transaksi dari jadwal mendapat catatannya dari aplikasi; jadwal tanpa catatan memakai namanya.
  - **Saran** untuk kategori yang dipilih tampil tepat di bawah kolomnya, paling banyak 6 dan masing-masing setinggi minimal 44 px. Urutannya: catatan sendiri yang dipakai minimal dua kali dalam 90 hari terakhir (yang paling sering, lalu yang terbaru), saran bawaan, lalu catatan sendiri lainnya dari yang terbaru. Teks yang hanya berbeda huruf besar atau spasi dihitung satu. Catatan yang ditulis aplikasi tidak ikut.
  - **Saran bawaan** ada untuk semua kategori default kecuali "Lainnya", dalam kedua bahasa, misalnya Sarapan, Makan siang, Makan malam, Kopi, dan Camilan untuk Makan & Minum. Kategori buatan sendiri hanya menampilkan catatan sendiri; selama belum ada, tidak ada saran.
  - **Ketukan** mengisi catatan sebagai teks biasa dan tidak membuka keyboard; ketukan lagi pada saran yang sama mengosongkannya. Catatan yang terakhir diketuk, atau yang sudah tersimpan, selalu termasuk yang tampil.
  - **Selama mengetik,** yang tampil adalah saran yang berisi teks itu, dicari di semua catatan kategori tersebut. Setelah ketukan, setelah kolomnya ditinggalkan, dan saat transaksi yang sudah punya catatan dibuka, daftar semula yang tampil. Ketikan boleh menambah baris pada daftarnya, tetapi baris itu baru hilang setelah ada saran yang diketuk, sehingga satu ketukan pada saran atau Simpan selalu cukup. Teks lain selalu boleh diketik.
  - **Tanpa catatan** tombol Simpan tetap bisa diketuk: pesannya muncul di kolom catatan, dan kolom itu digeser ke tempat yang terlihat. Ini diperiksa sebelum kategori baru dari "Lainnya" dibuat, jadi tidak ada kategori kosong yang tertinggal.
  - **Mengganti kategori, jenis, atau pilihan refund** mempertahankan catatan yang diketik atau yang sudah tersimpan, dan mengosongkan yang hanya diketuk dari saran.
  - **Transaksi lama tanpa catatan** tetap tampil, dipulihkan, digabungkan, diekspor, dihapus, dan diurungkan seperti sebelumnya. Catatannya baru diminta saat perubahannya disimpan atau saat diduplikat.
  - **Ukuran:** di layar 390 × 844, Simpan terlihat tanpa menggeser dengan 6 saran dan tanpa peringatan. Saat keyboard terbuka, kolom catatan dan baris saran pertama terlihat.

### 4.2 Kategori

- **FR-2.1** Kategori terpisah untuk pengeluaran dan pemasukan, masing-masing dengan nama, ikon, dan warna.
- **FR-2.2** Kategori default pengeluaran: Makan & Minum, Transportasi, Belanja Harian, Tempat Tinggal (kos/sewa), Tagihan & Utilitas, Pulsa & Internet, Hiburan & Langganan, Kesehatan, Pendidikan, Perawatan Diri & Pakaian, Sosial & Hadiah, Cicilan & Utang, Biaya Admin, Lainnya.
- **FR-2.3** Kategori default pemasukan: Gaji, Bonus, Freelance & Usaha, Hadiah, Lainnya. Uang kembali tidak dicatat sebagai pemasukan, melainkan Refund (FR-1.9).
- **FR-2.4** Pengguna bisa menambah, mengganti nama/ikon/warna, mengurutkan ulang, dan mengarsipkan kategori.
- **FR-2.5** Kategori yang sudah punya transaksi tidak bisa dihapus permanen, hanya diarsipkan (disembunyikan dari form, tetap muncul di riwayat dan chart). Kategori tanpa transaksi boleh dihapus.
- **FR-2.6** Kategori "Lainnya" tidak bisa dihapus atau diarsipkan. Kategori "Biaya Admin" juga tidak bisa dihapus, walau belum punya transaksi, karena biaya transfer selalu dicatat di sana (FR-1.5); mengarsipkannya boleh.

### 4.3 Dompet dan metode bayar

- **FR-3.1** Tipe dompet: Cash, E-wallet (GoPay, OVO, DANA, ShopeePay, dll.), Bank, Kartu kredit (dicatat sebagai utang, lihat FR-3.7). Orang di Utang piutang (bagian 4.11) disimpan sebagai tipe kelima, tetapi tidak tampil di layar Dompet dan bukan uang pengguna.
- **FR-3.2** Setiap dompet punya nama, tipe, warna, saldo awal, dan tanggal saldo awal. Tanggal saldo awal tidak boleh setelah hari ini, karena saldo awalnya langsung dihitung. Dompet yang sudah telanjur punya tanggal seperti itu (misalnya dari backup lama) dibaca apa adanya dan diberi peringatan di daftar dompet, di layarnya, dan di formnya. Aplikasi tidak mengubah tanggalnya sendiri; form dompet itu baru bisa disimpan setelah tanggalnya diperbaiki.
- **FR-3.3** Saldo dompet = saldo awal + pemasukan − pengeluaran + transfer masuk − transfer keluar. Saldo dihitung dari transaksi, tidak disimpan sebagai angka mentah. Yang dihitung hanya transaksi sejak tanggal saldo awal (FR-3.10) sampai hari ini (FR-1.10).
- **FR-3.4** Fitur Sesuaikan Saldo: bila saldo aplikasi berbeda dengan saldo nyata, aplikasi membuat transaksi penyesuaian sebesar selisihnya (tidak masuk chart).
- **FR-3.5** Opsi "Sertakan dalam saldo total" per dompet, misalnya untuk menyembunyikan tabungan.
- **FR-3.6** Dompet default saat pertama buka: Cash. Onboarding menawarkan menambah e-wallet dan bank.

**FR-3.7 Kartu kredit sebagai utang**

- Dompet kartu kredit punya limit, tanggal cetak tagihan (1–28), dan tanggal jatuh tempo (1–28).
- Belanja dengan kartu kredit dicatat sebagai pengeluaran biasa pada tanggal belanja, sehingga masuk chart dan budget. Saldo kartu menjadi negatif; nilai negatif itu adalah utang.
- Membayar tagihan = Transfer dari bank atau e-wallet ke kartu kredit. Pembayaran tidak dihitung sebagai pengeluaran lagi, agar tidak terhitung ganda.
- Layar dompet kartu kredit menampilkan: utang saat ini, sisa limit, persentase pemakaian limit ("<1%" seperti di FR-5.1), tagihan periode terakhir, tanggal jatuh temponya, dan status Lunas / Belum lunas / Lewat jatuh tempo.
- Tagihan periode = utang kartu di akhir tanggal cetak (termasuk utang awal, tagihan lama yang belum dibayar, dan transfer keluar dari kartu) dikurangi transfer masuk, pemasukan, penyesuaian positif, dan sisa refund setelah tanggal cetak sampai hari ini. Paling kecil 0.
- Refund setelah tanggal cetak lebih dulu membatalkan belanja yang juga dibuat setelah tanggal cetak itu, di kartu dan kategori yang sama, pada tanggal refund atau sebelumnya. Hanya sisanya yang mengurangi tagihan. Refund diproses urut tanggal, dan setiap belanja hanya bisa dibatalkan sekali. Bila tidak pasti, misalnya belanja dan refund di hari yang sama, yang tampil adalah tagihan yang lebih tinggi. Contoh: tagihan Rp 1.000.000, lalu belanja Rp 300.000 dan refund Rp 500.000 di kategori yang sama → tagihan menjadi Rp 800.000.
- Pembayaran melunasi utang tertua dulu. Setelah tagihan baru dicetak, bagian tagihan lama yang belum dibayar tampil sebagai "Sisa tagihan lalu" di samping "Tagihan baru"; jumlah keduanya selalu sama dengan tagihan periode, dan tidak ada yang negatif. Untuk "Sisa tagihan lalu", aturan refund di atas dihitung dari tanggal cetak sebelumnya.
- Lewat jatuh tempo = hari ini setelah tanggal jatuh tempo dan tagihannya belum lunas. Tagihan itu tetap tampil di Beranda, layar kartu, dan pusat reminder sampai lunas.
- Kartu yang tanggal saldo awalnya setelah jatuh tempo terakhir baru ditagih mulai cetak berikutnya.
- Reminder H-3 dan hari-H jatuh tempo bila tagihan belum lunas; peringatan saat pemakaian limit ≥ 80%.

**FR-3.8 Arsip dan hapus dompet**

- Dompet tanpa transaksi boleh dihapus permanen. Dompet yang punya transaksi hanya bisa diarsipkan: hilang dari form dan saldo total, tetap muncul di riwayat dan chart.
- Dompet bersaldo ≠ 0 tidak bisa diarsipkan sebelum saldonya dipindahkan (transfer) atau disesuaikan menjadi 0. Kartu kredit yang masih punya utang tidak bisa diarsipkan.
- Dompet juga tidak bisa diarsipkan selama masih dipakai jadwal rutin yang aktif, sebagai dompet asal atau tujuan (pesannya menyebut nama jadwal), atau masih punya transaksi Terjadwal (FR-1.10). Jadwal yang dijeda atau sudah selesai tidak menghalangi.
- Transaksi baru tidak bisa dicatat di dompet yang diarsipkan, termasuk lewat Duplikat (FR-1.7) dan jadwal rutin (FR-7.3). Transaksi lama di dompet itu tetap bisa diperbaiki atau dihapus. Bila perbaikannya membuat saldo dompet itu bukan Rp 0, juga saat transaksinya dipindahkan ke dompet lain, form menampilkan peringatan kuning yang menyebut dompet dan saldonya sebelum menyimpan. Saat dihapus, toast yang menyebutkannya (FR-1.6).
- Minimal satu dompet aktif harus selalu ada. Orang tidak dihitung (FR-11.4).

**FR-3.9 Saldo negatif**

- Transaksi tetap boleh disimpan walau membuat saldo dompet non-kredit menjadi negatif, agar pencatatan tidak terhambat. Untuk orang, di bawah 0 berarti pengguna yang berutang, jadi peringatan ini tidak berlaku (FR-11.4).
- Form menampilkan peringatan kuning "Saldo Cash akan menjadi -Rp 20.000" sebelum menyimpan; dompet bersaldo negatif ditandai di daftar dompet. Peringatan ini tidak muncul bila transaksinya tidak mengubah saldo hari ini (FR-1.10, FR-3.10).
- Saat mengedit, pengaruh transaksi aslinya dibatalkan dulu seluruhnya (jenis, dompet asal dan tujuan, biaya admin), baru versi barunya dihitung. Setiap dompet yang menjadi negatif karena perubahan itu disebut, juga dompet yang hanya kehilangan uang, misalnya saat pemasukan dipindahkan dari Cash ke BCA.

**FR-3.10 Tanggal sebelum saldo awal**

- Transaksi bertanggal sebelum tanggal saldo awal dompetnya tetap masuk riwayat, chart, dan budget, tetapi tidak mengubah saldo, karena saldo awal sudah memperhitungkannya.
- Langkah ringkasan di form menampilkan peringatan kuning yang menyebut dompet dan tanggal saldo awalnya. Pada transfer, kedua dompet diperiksa.

### 4.4 Beranda dan riwayat

- **FR-4.1** Beranda menampilkan: saldo total dengan ikon mata (FR-4.4), utang piutang bila ada (FR-11.4), yang aman dibelanjakan (FR-4.5), pengeluaran dan pemasukan hari ini, sisa budget bulan ini, tagihan 7 hari ke depan (jadwal rutin dan kartu kredit; tagihan kartu yang lewat jatuh tempo tetap tampil sampai lunas), dan 5 transaksi terakhir. Total yang 0 ditulis "Rp 0" tanpa tanda plus atau minus, juga di Riwayat dan Statistik.
- **FR-4.2** Riwayat dikelompokkan per hari dengan subtotal harian, scroll tanpa batas (muat per 50 transaksi). Urutan pasti: tanggal, lalu jam, lalu waktu input (createdAt), terbaru di atas.
- **FR-4.3** Pencarian berdasarkan catatan, nama kategori, dan nama orang (FR-11.7); filter berdasarkan rentang tanggal, jenis, kategori, dompet, dan rentang nominal.
- **FR-4.4 Sembunyikan nominal:** ikon mata di Beranda menyembunyikan semua nominal di semua layar, juga di chart dan tooltip-nya, budget, pengingat, toast, form, dan layar Backup & Ekspor. Pilihannya tersimpan dan juga ada di Pengaturan (FR-10.1).
  - Yang tetap tampil: nominal yang sedang diketik, bentuk chart, persentase, serta nama dan catatan yang ditulis pengguna.
  - Total yang 0 disembunyikan dengan cara yang sama seperti total lain, jadi tidak terlihat bahwa itu 0.
  - Nominal tersimpan di sebuah kolom tampil sebagai titik-titik sampai kolomnya diketuk. Bila tidak diketuk, nilainya tetap. Apakah saldo sebuah dompet di bawah 0, apakah ada utang kartu kredit, atau siapa berutang ke siapa (FR-11.4), juga tidak tampil, selain di peringatan sebelum menyimpan (FR-3.9), yang menyebutnya tanpa angka.
  - Pratinjau restore punya ikon mata sendiri, karena saldo yang tidak terlihat tidak bisa dibandingkan. Ikon itu hanya berlaku di sana. Bila nominal di HP ini sedang disembunyikan, restore tidak menampilkannya lagi, apa pun isi filenya.
  - Isi file (backup, CSV, PDF) tidak berubah, dan layarnya menyebut bahwa file tetap berisi semua nominal.
- **FR-4.5 Aman dibelanjakan:** saldo total terlihat seperti uang yang bebas dipakai, padahal sebagian sudah diperlukan untuk tagihan sebelum gajian. Karena itu kartu di atas "Hari ini / Bulan ini" menyebut berapa yang masih aman dibelanjakan hari ini dan, di bawahnya, berapa yang aman sampai hari terakhir periode ini. Perhitungannya ada di bagian 6.2.
  - Jatah hari ini habis: "Rp 0" dan "Lewat Rp … dari jatah hari ini". Nominal minus tidak pernah tampil sebagai aman.
  - Tidak cukup hanya karena "Sisihkan": "Memakai Rp … dari uang yang disisihkan", bukan "Kurang".
  - Uangnya tidak cukup untuk tagihan, juga dengan yang disisihkan: "Kurang Rp … sampai" hari terakhir itu, yaitu yang benar-benar kurang untuk tagihan. Bila ada yang disisihkan, di bawahnya "Uang yang disisihkan terpakai semua", dan di sheet keduanya menjadi baris sendiri. Bila belum ada pemasukan di periode ini, itu disebut juga.
  - Tanpa jadwal pengeluaran yang aktif ada ajakan untuk menambahkan sewa dan langganan, karena tanpa itu angkanya terlalu tinggi.
  - Dengan ikon mata tertutup, kartu dan sheet-nya tidak menampilkan nominal dan tampak sama persis, cukup atau tidak uangnya.
  - Ketukan pada kartu membuka sheet dengan seluruh hitungannya, baris per baris: saldo dompet, utang kartu, utang ke setiap orang (FR-11.6), setiap tagihan dan rencana dengan nama dan tanggalnya, lalu yang disisihkan. Baris-barisnya berjumlah tepat sama dengan totalnya. Mulai utang, tagihan, atau rencana ke-51, sisanya menjadi satu baris.
  - **Sisihkan**, di sheet yang sama, adalah uang yang tidak ingin dipakai; bawaannya 0. Ikut di file backup, dan backup lama tanpa isian ini tetap bisa dipulihkan (menjadi 0).
  - **Sudah dibayar:** tagihan yang dibayar sebelum tanggalnya akan dikurangkan dua kali, dan jadwalnya akan mencatatnya lagi. Karena itu setiap tagihan dan transfer dari jadwal di sheet punya tombol "Sudah dibayar". Jadwalnya melewati tanggal itu (status `skipped`, FR-7.7) dan berjalan seperti biasa pada tanggal berikutnya; tagihannya hilang dari hitungan, "Tagihan 7 hari ke depan", dan pengingat.
    - Tombol ini tidak mencatat transaksi, dan pesannya menyebut itu: "Jadwal tanggal ini dilewati. Pastikan pembayarannya sudah dicatat.", dengan "Urungkan". Setelah itu bisa dibatalkan di Transaksi Rutin (FR-7.7).
    - Tagihan yang masih menunggu konfirmasi punya "Konfirmasi", yang membuka Transaksi Rutin.
    - Tanggal yang dilewati tetap dihitung satu kali pada jadwal yang berakhir setelah sejumlah kali. Bila hari jadwalnya diubah setelah itu, tagihannya ada lagi pada tanggal yang baru, karena yang ditandai hanya tanggal yang lama.
  - **Gaji yang masuk lebih awal** akan dibagi ke beberapa hari terakhir periode ini saja. Karena itu, bila ada pemasukan dengan kategori bawaan Gaji dalam 7 hari sebelum periode berikutnya, kartunya bertanya "Gaji sudah masuk? Mulai periode baru dari 24 Des". Tombol "Mulai periode baru" menggeser awal periode berikutnya ke tanggal itu, sama seperti "Gaji masuk tanggal lain?" di Riwayat. Pertanyaannya bisa ditutup untuk gaji itu, tidak muncul lagi setelah periodenya digeser, dan tampil juga saat ikon mata tertutup, karena tidak menyebut nominal. Setelah tanggal gajian diganti di Pengaturan, pertanyaannya bisa muncul lagi, karena awal periode yang digeser ikut terhapus.
    - "Urungkan" mengembalikan tanggalnya dan pertanyaannya, dan hanya menghapus salinan budget yang dibuat oleh ketukan itu dan belum diubah. Budget yang sudah ada sebelumnya tetap, dan yang sejak ketukan itu disebut lonceng tentang budget periode itu hilang lagi.
    - Semua transaksi sejak tanggal itu ikut pindah ke periode baru, juga di Riwayat, Statistik, dan budget. Periode itu menjadi sampai 7 hari lebih panjang, misalnya 38 hari, dengan budget yang sama. Budget yang karena itu melewati 80% atau 100% hanya disebut di lonceng.

### 4.5 Chart dan statistik

Chart adalah permintaan utama, jadi dua tampilan berikut wajib ada di MVP. Minggu dimulai hari Senin.

- **FR-5.1 Tampilan mingguan:**
  - Bar chart 7 hari (Sen–Min): pengeluaran per hari, pemasukan sebagai bar kedua yang bisa di-toggle.
  - Donut chart pengeluaran per kategori dengan persentase dan nominal. Bagian di atas 0 yang dibulatkan menjadi 0% ditulis "<1%", juga di tampilan bulanan dan laporan PDF, serta untuk pemakaian budget (FR-6.3) dan limit kartu kredit (FR-3.7).
  - Kartu ringkas: total pengeluaran, rata-rata per hari, hari paling boros, dan perubahan (%) dibanding minggu lalu.
- **FR-5.2 Tampilan bulanan:**
  - Line chart pengeluaran kumulatif harian, dengan garis putus-putus total budget bulan itu dan garis bulan lalu sebagai pembanding.
  - Donut chart per kategori, di bawahnya daftar kategori berurutan dari terbesar dengan progress bar budget.
  - Bar chart tren 6 bulan terakhir: pemasukan vs pengeluaran per bulan, plus selisih (net).
  - Kartu ringkas: total pemasukan, total pengeluaran, selisih, rata-rata harian, dan perubahan dibanding bulan lalu.
- **FR-5.3** Navigasi periode dengan tombol ‹ › dan swipe kiri/kanan; tombol "Minggu ini" / "Bulan ini" untuk kembali.
- **FR-5.4** Filter chart per dompet (semua dompet sebagai default).
- **FR-5.5** Ketuk segmen donut atau bar → rinciannya tampil, dan baris "Lihat transaksi" di bawah chart membuka riwayat yang sudah terfilter sesuai kategori/tanggal itu. Daftar kategori di bawah donut langsung membukanya.
  - Nama, persentase, dan nominal segmen donut tampil di tengah donut; nominalnya mengikuti ikon mata (FR-4.4). Nama yang terlalu panjang dipotong dan tidak pernah keluar dari lingkarannya. Ketukan kedua pada segmen yang sama, atau ketukan di luar donut, mengembalikan totalnya.
  - Segmen "Kategori lain" membuka riwayat dengan semua kategori yang ada di dalamnya. Bila riwayat tidak bisa menampilkan isinya dengan tepat (pengeluaran tanpa kategori dari data lama), baris itu tidak ada.
  - Pembaca layar mendapat semua segmen sekaligus, dengan nama, persentase, dan nominalnya.
- **FR-5.6** Pengaturan "Tanggal mulai bulan" (1–28), misalnya 25 untuk mengikuti tanggal gajian. Berlaku untuk chart bulanan dan budget.

### 4.6 Budget

- **FR-6.1** Budget ditetapkan per kategori pengeluaran per bulan, plus budget total bulanan opsional.
- **FR-6.2** Opsi "Salin budget bulan lalu" dan "Ulangi otomatis tiap bulan" (default aktif).
- **FR-6.3** Progress bar dengan tiga warna: aman (< 80%), hampir habis (80–99%), terlampaui (≥ 100%). Pemakaian di bawah 1% ditulis "<1%", juga di Beranda; 0% berarti belum ada yang terpakai.
- **FR-6.4** Peringatan muncul saat menyimpan transaksi yang membuat budget melewati 80% atau 100%: banner di aplikasi dan, bila diizinkan, notifikasi.
- **FR-6.5** Tampilkan "Sisa budget per hari" = sisa budget ÷ sisa hari dalam periode. Namanya menyebut budget, supaya tidak tertukar dengan yang aman dibelanjakan hari ini (FR-4.5), yang dihitung dari uang yang benar-benar ada.
- **FR-6.6** Setiap ambang (80%, 100%) hanya memicu satu peringatan per kategori per periode. Bila pemakaian turun lagi di bawah ambang karena transaksi dihapus atau diedit, penanda ambang itu di-reset sehingga peringatan bisa muncul lagi.
  - **FR-6.7** Setiap tambah, edit, atau hapus transaksi menghitung ulang budget untuk periode tanggal lama dan tanggal baru transaksi tersebut, bukan hanya periode berjalan. Budget juga dicek ulang saat aplikasi dibuka dan saat hari berganti, karena transaksi Terjadwal (FR-1.10) mulai dihitung pada tanggalnya.

### 4.7 Transaksi rutin

- **FR-7.1** Transaksi rutin menyimpan templat transaksi (jenis, nominal, kategori, dompet, catatan) plus jadwal.
- **FR-7.2** Frekuensi: harian, mingguan (pilih hari), bulanan (pilih tanggal 1–31; tanggal 29–31 jatuh ke hari terakhir bulan bila bulannya lebih pendek), tahunan. Jarak pengulangannya ("Setiap … bulan") bilangan bulat dari 1 sampai 99. Ada tanggal mulai, dan bila perlu tanggal selesai atau jumlah pengulangan (bilangan bulat dari 1 sampai 999). Isian yang bukan bilangan bulat, misalnya 1,5, tetap tampil seperti yang diketik dan ditolak dengan pesan saat disimpan; isian tidak pernah dibulatkan atau diubah diam-diam. "Pada tanggal" tanpa tanggal selesai, dan tanggal selesai sebelum tanggal mulai, juga ditolak.
- **FR-7.3** Mode pencatatan: **Otomatis** (langsung dicatat saat jatuh tempo) atau **Minta konfirmasi** (muncul di daftar "Perlu dikonfirmasi" dengan tombol Catat / Ubah nominal / Lewati). Default: Minta konfirmasi. Bila dompet jadwal (asal atau tujuan) sudah diarsipkan, kejadiannya tidak dicatat, juga dalam mode Otomatis: ia menunggu di "Perlu dikonfirmasi" sampai pengguna memilih dompet pengganti, dan jadwalnya memakai dompet itu seterusnya. Ini berlaku juga untuk kejadian yang sudah menunggu saat dompetnya diarsipkan. Transfer dengan orang yang lebih besar dari sisa utangnya juga menunggu di sana (FR-11.5).
- **FR-7.4** Karena web tidak bisa berjalan di latar belakang dengan andal, pembuatan transaksi rutin dilakukan **saat aplikasi dibuka**, dan saat hari berganti ketika aplikasi masih terbuka (bagian 5.3): aplikasi memeriksa semua jadwal sejak pemeriksaan terakhir dan membuat transaksi yang terlewat (catch-up), tanpa duplikat.
  - Yang terlewat dicatat bertahap, 500 tanggal sekali jalan. Layar menunggu paling lama 2 detik; sisanya dicatat sementara aplikasi sudah bisa dipakai. Bila aplikasi ditutup di tengah jalan, pencatatan dilanjutkan saat dibuka lagi.
  - **Batas 20.000 tanggal** untuk semua jadwal bersama-sama. Sepuluh jadwal harian di aplikasi yang tidak dibuka selama lima tahun masih di bawahnya, jadi yang lebih dari itu adalah tanggal yang salah, di jadwalnya atau di HP. Di atas batas ini tidak ada yang dicatat dan tidak ada yang dibuang: Beranda, Transaksi Rutin, dan pratinjau restore menyebut jumlahnya dan jadwalnya, sampai tanggalnya dibetulkan atau jadwalnya dijeda.
  - Beranda menampilkan paling banyak 50 tagihan dan "Perlu dikonfirmasi" paling banyak 50 kejadian sekaligus, dengan jumlah sisanya.
- **FR-7.5** Transaksi yang dibuat dari jadwal diberi penanda ikon ulang dan tautan ke jadwalnya.
- **FR-7.6** Jeda (pause) dan lanjutkan jadwal tanpa menghapusnya.
  - Bila tanggal HP pernah jauh di depan, jadwal tercatat sudah diperiksa sampai tanggal itu dan tidak mencatat apa pun sebelumnya. Jadwal aktif yang menunggu seperti itu diberi catatan "Menunggu sampai …" di Transaksi Rutin, dengan tombol "Lanjutkan dari hari ini" yang hasilnya sama dengan jeda lalu lanjutkan. Tanggal yang sudah punya kejadian (FR-7.7), juga yang dilewati, tidak dicatat lagi.
  - Selisih satu hari tidak diberi catatan, karena itu terjadi saat bepergian ke zona waktu lain. Aplikasi tidak pernah memperbaikinya sendiri.

* **FR-7.7 Status setiap kejadian jadwal** disimpan di tabel `recurringOccurrences` dengan status `pending` (menunggu konfirmasi atau dompet pengganti), `done` (sudah jadi transaksi), atau `skipped` (dilewati). Daftar "Perlu dikonfirmasi" = semua occurrence berstatus pending.
  * Tanggal yang akan datang, dan hari ini bila belum tercatat, bisa dilewati lebih dulu dengan "Sudah dibayar" (FR-4.5). Transaksi Rutin menampilkan tanggal berikutnya yang belum dilewati, dan di bawahnya, sampai tanggal itu lewat, "1 Feb sudah dibayar" dengan tombol "Batalkan". Tombol itu menghapus occurrence-nya, sehingga tagihannya kembali ke hitungan, "Tagihan 7 hari ke depan", dan pengingat, dan jadwalnya mencatatnya pada tanggalnya, atau langsung bila tanggal itu hari ini.
* **FR-7.8** Menghapus transaksi hasil jadwal tidak menghapus occurrence-nya, sehingga catch-up tidak membuatnya ulang. Mengubah templat jadwal hanya berlaku untuk kejadian berikutnya; transaksi yang sudah tercatat tidak ikut berubah.

### 4.8 Reminder

Reminder mencatat harian wajib muncul sebagai notifikasi di perangkat meskipun aplikasi tertutup. Web tidak bisa menjadwalkan notifikasi sendiri, jadi rilis 1.0 memakai **Web Push dengan server kecil** yang tidak menyimpan data keuangan dan tidak butuh login.

- **FR-8.1** Jenis reminder: (a) catat harian pada jam pilihan, default 21.00, dikirim hanya jika hari itu belum ada transaksi yang diinput manual (dihitung dari waktu input, bukan tanggal transaksi; transaksi bertanggal mundur tetap dihitung; transaksi yang dibuat otomatis oleh jadwal rutin tidak dihitung, begitu juga perubahan pada transaksi lama); (b) tagihan rutin H-1 dan hari-H; (c) jatuh tempo kartu kredit H-3 dan hari-H, lalu tetap ada di pusat reminder selama lewat jatuh tempo dan belum lunas (bila ditutup, muncul lagi keesokan harinya); (d) budget 80% dan 100%.
- **FR-8.2 Alur aktivasi:** pengguna mengaktifkan reminder → aplikasi meminta izin notifikasi → `PushManager.subscribe()` dengan kunci publik VAPID → kirim subscription, jam reminder, dan zona waktu (misal `Asia/Jakarta`) ke server → server memberi `pushClientId` acak yang disimpan di settings. Izin hanya diminta setelah pengguna menekan tombol, tidak saat pertama buka.
- **FR-8.3 Menandai sudah mencatat:** setelah transaksi diinput manual, aplikasi mengirim `POST /api/push/logged` berisi pushClientId dan tanggal hari ini saja (tanpa nominal atau kategori). Bila belum diterima server, karena offline, server bermasalah, atau terlalu banyak permintaan, kabar itu menunggu di HP dan dikirim lagi. Mengubah transaksi lama tidak dikabarkan, juga bila itu transfer dengan biaya admin.
- **FR-8.4 Server:** `POST /api/push/subscribe`, `update` (jam, zona waktu, bahasa, daftar jadwal), `logged`, `unsubscribe`, dan `test`; `GET /api/push/key` dan `status`; dan `GET /api/cron/reminders`, yang dipanggil tiap 15 menit oleh cron-job.org (utama) dan GitHub Actions (cadangan).
  - **Kapan dikirim:** setiap panggilan mengirim semua reminder hari itu (menurut zona waktu HP) yang jamnya sudah lewat dan belum dikirim. Panggilan yang terlambat mengirim terlambat, bukan tidak sama sekali. Reminder harian tidak dikirim bila hari itu sudah mencatat; tagihan dan kartu kredit dikirim mulai jam 08.00.
  - **Ditandai terkirim** baru setelah layanan push menerimanya, masing-masing sendiri. Yang gagal dicoba lagi pada panggilan berikutnya di hari yang sama. Subscription yang dibalas 404/410 oleh layanan push dihapus.
  - **Dua panggilan pada saat yang sama** tidak mengirim reminder yang sama dua kali. Panggilan yang terputus menahan reminder yang sedang dikirimnya paling lama 1 menit.
  - **Batas waktu:** satu pendaftaran yang rusak atau layanan push yang lambat tidak menahan yang lain. Setiap pengiriman mendapat 8 detik, dan satu panggilan selesai sebelum 25 detik, karena cron-job.org berhenti menunggu setelah 30 detik. Pengiriman yang tidak dijawab dalam 8 detik dianggap gagal, jadi sesekali sebuah reminder bisa datang dua kali.
  - **Jawaban untuk penjadwal** berstatus error bila panggilan itu tidak sempat selesai, atau bila ada yang harus dikirim dan semuanya gagal, supaya penjadwal bisa memberi tahu. Satu pendaftaran yang rusak saja bukan error. Karena cron-job.org mematikan job setelah lebih dari 25 kegagalan berturut-turut, pengiriman yang gagal dilaporkan sebagai error paling lama 3 jam berturut-turut; mencobanya jalan terus.
- **FR-8.5 Tagihan dan kartu kredit:** aplikasi mengirim daftar tanggal jatuh tempo ke server dengan judul generik ("Tagihan rutin", "Kartu kredit"), tanpa nominal, sehingga reminder H-1/H-3 tetap muncul walau aplikasi tidak dibuka. Nominal, dan tagihan yang sudah lewat jatuh tempo, hanya tampil di dalam aplikasi.
- **FR-8.6 Budget:** peringatan budget dipicu saat transaksi disimpan, jadi cukup notifikasi lokal lewat `registration.showNotification()` tanpa server.
- **FR-8.7 Isi dan aksi notifikasi:** judul "Money Tracker", isi "Sudah catat pengeluaran hari ini?", tombol aksi "Catat sekarang". Mengetuk notifikasi membuka aplikasi langsung ke sheet tambah transaksi (`/?add=expense`).
- **FR-8.8 Syarat perangkat:** Android (Chrome) mendukung push di browser maupun PWA terpasang. iPhone hanya mendukung push untuk PWA yang sudah ditambahkan ke Layar Utama pada iOS 16.4 ke atas, jadi onboarding di iPhone wajib memandu pemasangan sebelum reminder bisa diaktifkan.
- **FR-8.9 Status dan uji:** Pengaturan menampilkan status notifikasi (Aktif / Diblokir / Tidak didukung) dan tombol "Kirim notifikasi uji". Jika izin diblokir, tampilkan cara membukanya di pengaturan browser.
- **FR-8.10 Cadangan:** pusat reminder di dalam aplikasi (ikon lonceng dengan badge) selalu aktif. Jika push ditolak atau tidak didukung, tawarkan export `.ics` berisi alarm harian dan jadwal tagihan untuk diimpor ke Google Calendar atau Kalender iPhone.

* **FR-8.11 Daftar ulang otomatis:** setelah restore backup, hapus semua data, atau saat subscription di browser berubah atau hilang, aplikasi otomatis mendaftar ulang ke server. Setiap aplikasi dibuka, aplikasi mencocokkan subscription di browser dengan yang terdaftar di server.
  - Pendaftaran baru disimpan dulu, baru yang lama dan yang lain dari HP yang sama dihapus. Bila gagal, yang lama tetap berlaku. Penggantian juga bisa saat daftar server penuh (50 HP).
  - Reminder yang sudah dikirim dan kabar sudah mencatat hari itu ikut ke pendaftaran baru, jadi tidak ada reminder yang datang lagi.
* **FR-8.12 Penjadwal terakhir jalan:** selama notifikasi di perangkat aktif, layar Pengingat menampilkan "Penjadwal terakhir jalan: 5 mnt lalu", menurut jam server. Setelah 2 jam ada peringatan kuning bahwa pengingat bisa terlambat atau tidak terkirim. Waktu itu hanya berubah setelah panggilan yang selesai (FR-8.4). Saat offline, atau bila server tidak bisa menjawab, layar menyebut itu saja, tanpa peringatan.
* **FR-8.13 Pendaftaran yang tidak dipakai lagi** dihapus 90 hari setelah aplikasi terakhir menghubungi server. Pengiriman reminder tidak memperpanjangnya. Saat aplikasi dibuka lagi, HP itu mendaftar lagi dengan sendirinya.

### 4.9 Backup, restore, dan export

Layar Backup & Ekspor punya kartu "Simpan data" dan kartu "Pulihkan". "Simpan data" menawarkan tiga jenis file, dan setiap pilihan menyebut apakah file itu bisa dipulihkan:

| Pilihan | Untuk | Bisa dipulihkan |
| --- | --- | --- |
| Backup lengkap (JSON), pilihan bawaan (FR-9.1) | Memulihkan aplikasi; selalu semua data | Ya, satu-satunya |
| Tabel (CSV) (FR-9.3) | Transaksi untuk Excel atau Google Sheets | Tidak |
| Laporan (PDF) (FR-9.8) | Dibaca, dicetak, atau dibagikan | Tidak |

- **FR-9.1** Backup penuh ke file JSON (semua tabel + versi skema + tanggal backup), nama file `money-tracker-backup-YYYY-MM-DD HHmm.json`, misalnya `money-tracker-backup-2026-12-30 2150.json`. Tanggal dan jamnya adalah saat data dibaca, supaya dua file dari hari yang sama bisa dibedakan. Bila file lain dari menit yang sama sudah dibagikan atau diunduh, detiknya ikut ditulis. Namanya tidak memakai tanda yang ditolak aplikasi File di iPhone, seperti titik dua. PIN dan pengaturan lain yang khusus HP ini tidak ikut. Sebelum file dibuat, datanya melewati pemeriksaan yang sama dengan restore, supaya aplikasi selalu bisa memulihkan backup buatannya sendiri. Bila ada data yang rusak, file tidak dibuat; aplikasi menampilkan data yang mana, apa masalahnya, dan cara membetulkannya. "Simpan apa adanya" tetap bisa mengunduh salinan darurat, tanpa password, dengan nama file yang menyebut bahwa salinan itu mungkin tidak bisa dipulihkan. Langkahnya: periksa data → buat file, dengan password atau tanpa (FR-9.7) → bagikan.
  - Filenya disiapkan dulu, baru tombol "Bagikan" muncul, karena browser hanya membuka menu berbagi tepat setelah ketukan, sedangkan membuat file berpassword butuh waktu.
  - Bila menu berbagi ditutup, tidak ada yang diunduh dan tidak ada pesan error; file yang sama bisa dibagikan lagi. Bila browser tidak bisa atau menolak membagikan file `.json`, filenya diunduh. Selain itu tidak ada tombol "Unduh", karena menu berbagi di iPhone sudah bisa menyimpan ke aplikasi File.
  - Bila data berubah setelah file disiapkan, layar menyebut bahwa isi file lebih lama dari data sekarang dan menawarkan membuat file baru.
  - Layar masalah (bagian 5.3) juga bisa membuat backup, tanpa password, dan menyebutkannya. Bila di sana ada data yang rusak, file tetap dibuat sebagai salinan darurat.
- **FR-9.2** Restore dari file JSON dengan dua mode: Ganti semua data, atau Gabungkan. File diperiksa dulu, lalu hasilnya ditampilkan sebelum konfirmasi (rinciannya di bawah). Bila yang dipilih tabel CSV atau laporan PDF, aplikasi menjelaskan kenapa file itu tidak bisa dipulihkan.
- **FR-9.3 Tabel (CSV):** kolomnya tanggal, jam, jenis, kategori, dompet, dompet tujuan, nominal, catatan. Pemisah titik koma agar rapi di Excel berbahasa Indonesia. File diawali BOM UTF-8 agar emoji dan karakter khusus terbaca benar. Nominal ditulis sebagai angka polos positif (25000, bukan Rp 25.000); arah uang dibaca dari kolom jenis. Teks yang diawali tanda rumus (misalnya "=") ditandai supaya tidak dijalankan sebagai rumus. Aturan berikut sama untuk CSV dan PDF (FR-9.8):
  - **Periode:** periode gajian ini, periode sebelumnya, semua waktu, atau tanggal pilihan.
  - **Dompet:** semua, atau satu dompet. Dompet yang diarsipkan ada di daftar dengan tanda "arsip", karena punya transaksi lama. Dengan satu dompet, transfer dari dan ke dompet itu ikut, juga biaya admin yang dibayar dari sana.
  - Jumlah transaksinya tampil sebelum file dibuat, dengan jumlah yang "Terjadwal"; bila 0, tombolnya tidak aktif.
  - Tombol di Riwayat dan Statistik membuka layar ini dengan tanggal dan dompet yang sedang dilihat. Bila di Riwayat ada pencarian atau filter jenis, kategori, atau nominal, layar menyebut bahwa filter itu tidak dipakai di file.
  - File disiapkan dulu, lalu dibagikan seperti backup (FR-9.1), dan diunduh bila browser menolak. Nama filenya memuat tanggal dan jam pembuatannya, misalnya `money-tracker-transaksi-2026-12-31 0815.csv` dan `money-tracker-laporan-2026-12-31 0815.pdf`.
  - Kedua file tidak dilindungi password, dan layarnya menyebut bahwa siapa pun yang memegangnya bisa membacanya.
  - Bila file gagal dibuat, ada pesan dan semua pilihan tetap.
- **FR-9.4** Pengingat backup: jika backup terakhir > 7 hari, tampilkan banner di beranda. Backup baru dihitung setelah filenya berhasil dibagikan, atau setelah diunduh dan pengguna mengetuk "Sudah tersimpan"; waktunya adalah waktu file itu dibuat. Berbagi yang dibatalkan atau gagal, unduhan yang belum dikonfirmasi, salinan darurat, versi sebelumnya (FR-9.6), serta tabel CSV dan laporan PDF tidak dihitung. Unduhan yang belum dikonfirmasi tetap bisa dikonfirmasi di layar Backup, juga setelah aplikasi terkunci PIN atau dibuka ulang. Waktu backup yang belum tiba, misalnya karena tanggal HP pernah salah, tidak menunda pengingat ini.
- **FR-9.5** Minta `navigator.storage.persist()` agar browser tidak menghapus data saat penyimpanan penuh.
- **FR-9.6 Versi sebelumnya:** sebelum restore, kembali ke versi lain, atau hapus semua data (kecuali versi sebelumnya ikut dihapus, FR-10.3), seluruh isi HP ini (tanpa PIN) disimpan dulu di database IndexedDB terpisah. Bila gagal disimpan, proses berhenti dan tidak ada yang diubah. Yang disimpan paling banyak 3 versi terakhir; percobaan yang gagal tidak menggeser versi yang masih berguna. "Pulihkan versi sebelumnya" menampilkan tanggal, jumlah transaksi, dan saldo totalnya, dan mengembalikan data persis seperti waktu itu, juga bila ada data yang tidak lolos pemeriksaan. Layarnya menyebut bahwa versi ini ikut hilang bila data situs dihapus, jadi bukan pengganti file backup.
- **FR-9.7 Password file backup (opsional):** dibuatkan aplikasi untuk setiap file, atau diketik sendiri (minimal 8 karakter); "Tanpa password" selalu tersedia, dan setelah itu aplikasi menyebut sekali bahwa siapa pun yang memegang filenya bisa membaca semua transaksi.
  - Enkripsi memakai Web Crypto: kunci dari PBKDF2 SHA-256 dengan 600.000 iterasi dan salt acak, lalu AES-256-GCM dengan IV baru untuk setiap file. Di luar enkripsi hanya ada yang perlu untuk membukanya (penanda aplikasi, versi format, jumlah iterasi, salt, IV) dan catatan di bawah ini; tanggal backup pun ada di dalam.
  - **Catatan di awal file,** dalam bahasa Indonesia dan Inggris: backup ini terkunci, buka di Money Tracker di bagian Pulihkan. Tanpa itu, file yang dibuka di WhatsApp atau editor teks tampak seperti tidak berpassword. Layar sebelum "Bagikan" menyebut hal yang sama. File lama tanpa catatan ini tetap bisa dibuka.
  - **Teks password baru tidak pernah disembunyikan, karena iOS mengambil alih kolomnya.** Di setiap kolom input untuk password baru, juga kolom teks biasa yang disembunyikan dengan CSS, iPhone menawarkan password buatannya sendiri. Setelah diisi, isinya tetap berupa titik-titik walaupun tombol mata ditekan, sehingga pemiliknya tidak pernah melihat password file itu. Karena itu form password baru tidak punya kolom input selain centang "Password sudah saya simpan", dan tidak punya tombol mata atau kolom untuk mengulang password.
  - **Password dari aplikasi** langsung tampil penuh setelah "Backup sekarang", dengan tombol "Salin" dan "Buat lagi". Isinya acak, minimal 100 bit, dalam kelompok huruf tanpa huruf yang mirip satu sama lain.
  - **"Ketik password sendiri"** adalah tautan kecil yang membuka satu kolom teks sebaris (textarea) yang isinya selalu terbaca. "Buat password kuat" di sana kembali ke password dari aplikasi yang tadi. Yang diketik harus sama dengan yang nanti diketik di kolom password saat memulihkan:
    - Enter tidak menambah baris, dan penggantian teks otomatis di iPhone (misalnya "omw") ditolak.
    - Tanda baca pintar di iPhone langsung dikembalikan ke karakter biasa: ‘ dan ’ menjadi ', “ dan ” menjadi ", – dan — menjadi --.
    - Teks yang ditempel (atau kembali dengan urungkan) hanya kehilangan baris barunya. Selain itu tidak diubah, karena password itu tersimpan persis begitu di tempat lain.
    - Spasi di awal atau akhir ditolak dengan pesan, karena tidak terlihat.
    - Semua ini hanya untuk file baru. Saat membuka file tidak ada yang diubah, supaya file lama tetap terbuka.
  - **Hanya di memori:** selama filenya belum dibagikan atau diunduh, password yang sama tampil lagi, baik yang dibuatkan maupun yang diketik, juga setelah formnya ditutup, karena menyimpannya berarti pindah ke aplikasi lain dulu. Kunci PIN tidak menutup form itu (FR-10.2). Password itu dilupakan setelah filenya dibagikan atau diunduh, setelah "Hapus semua data", dan saat aplikasi ditutup.
  - **"Password sudah saya simpan"** harus dicentang sebelum file bisa dibuat, untuk password yang diketik maupun yang dibuatkan. Centangnya hilang lagi setiap kali password berubah, dan setelah form ditutup. Setelah kunci PIN centangnya tetap ada.
  - **"Coba buka file ini"** ada di layar setelah file berpassword jadi: password diisi lagi di kolom yang sama seperti di Pulihkan, dan aplikasi menyebut apakah filenya terbuka. Tidak ada data yang berubah.
  - Password tidak pernah disimpan atau dicatat aplikasi, dan layarnya memperingatkan bahwa password yang lupa tidak bisa dipulihkan.
  - Di Pulihkan dan "Coba buka file ini", kolomnya kolom password sungguhan dengan tombol mata, sehingga pengelola password di HP bisa mengisinya. Tombol mata juga menampilkan password yang diisikan iPhone. Nama yang dicari di sana adalah tanggal dan jam di nama filenya, misalnya "Backup 2026-12-30 2150", sama seperti yang disimpan aplikasi versi sebelumnya.
  - Saat file dikunci dan dibuka, password disamakan ke bentuk Unicode NFC, supaya huruf beraksen dari keyboard lain tetap cocok. Selain itu tidak ada yang diubah, juga spasi di akhir pada file lama.
  - Sebelum bisa dibagikan, file dibuka lagi dengan password yang sama dan melewati pemeriksaan FR-9.1.
- **FR-9.8 Laporan (PDF):** A4 tegak dalam bahasa aplikasi, dengan pilihan periode dan dompet dari FR-9.3. Urutannya: judul, periode, dompet, dan waktu dibuat; ringkasan; pengeluaran per kategori dengan persennya; saldo setiap dompet hari ini; lalu tabel transaksi. Judul kolom tabel berulang di setiap halaman, dan setiap halaman bernomor.
  - **Angkanya sama dengan aplikasi,** karena dihitung dengan fungsi yang sama: ringkasan seperti kartu di Riwayat, kategori seperti Statistik, saldo seperti Beranda.
  - **Ringkasan** berjalan dari saldo awal ke saldo akhir dan selalu pas. Di antaranya: Pemasukan, Pengeluaran, "Utang piutang" (FR-11.7), "Transfer masuk" dan "Transfer keluar" (hanya dengan satu dompet), "Saldo awal dompet" (bila tanggal saldo awal sebuah dompet ada di periode ini), dan "Penyesuaian saldo" (hanya bila bukan 0). Sebab lain yang jarang terjadi, misalnya dompet di luar saldo total, punya baris sendiri dengan penjelasannya.
  - **Semua waktu** dimulai dari Rp 0, dan saldo awal semua dompet ada di baris "Saldo awal dompet".
  - Dompet yang diarsipkan dengan saldo Rp 0 tidak tampil di daftar saldo.
  - Transaksi setelah hari ini ada di tabel dengan label "Terjadwal" dan belum dihitung (FR-1.10).
  - Font standar PDF tidak punya emoji. Emoji dan karakter lain yang tidak bisa ditulis dihilangkan di PDF saja; data yang tersimpan tidak berubah. Catatan panjang berlanjut di baris berikutnya, dan nominal tidak pernah terpotong.
  - PDF dibuat di HP, juga tanpa internet. Pembuat PDF baru dimuat saat laporan pertama dibuat.
  - PDF tidak diberi password: enkripsi yang tersedia untuk itu (RC4 40 bit) mudah dibobol, jadi hanya memberi rasa aman yang keliru.

**Rincian restore (FR-9.2)**

- **Password:** file berpassword (FR-9.7) menampilkan nama filenya dan menanyakan password dulu, lalu melewati pemeriksaan dan pratinjau yang sama. Password salah dan file rusak tidak bisa dibedakan, jadi pesannya sama, dan tidak ada data yang berubah. File yang meminta lebih dari 5.000.000 iterasi ditolak sebelum dihitung, supaya file yang rusak tidak membuat aplikasi macet. Backup lama tanpa password tetap bisa dipulihkan.
- **Pemeriksaan:** versi skema, jenis setiap isian, tanggal yang benar-benar ada, pilihan yang dikenal, nilai pengaturan, ID yang tidak ganda, serta dompet dan kategori yang dirujuk. Isian dan pengaturan yang tidak dikenal dibuang, dan isian opsional yang tidak ada dilengkapi. Nama yang lebih dari 200 karakter atau catatan yang lebih dari 2.000 karakter ditolak: form tidak pernah menerima sepanjang itu, dan menampilkannya bisa membuat HP macet. Bila sudah ada di HP, hanya bagian awalnya yang dibaca. Dengan begitu file yang sengaja dibuat untuk merusak tidak bisa mengunci HP tanpa PIN atau membuat Beranda gagal dibuka. Yang tetap diterima: transaksi dari jadwal yang sudah dihapus, tanggal saldo awal di masa depan (FR-3.2), dan jadwal di dompet yang diarsipkan (FR-7.3).
- **Pratinjau:** jumlah dan saldo total sekarang tampil di samping hasilnya, lalu saldo setiap dompet. Jadwal yang terlewat sejak backup dibuat (FR-7.4) sudah dihitung di sini dan ikut dicatat, sekali per tanggal. Angka di pratinjau sama persis dengan hasilnya. Orang dari Utang piutang punya daftar sendiri, dengan kata-kata (FR-11.7). Bila data atau tanggal berubah sebelum dijalankan, angkanya dihitung ulang dan pengguna harus memeriksanya lagi.
- **Ganti semua data:** bila HP ini sudah punya transaksi, pengguna harus mengetik "GANTI". Setelah itu waktu backup terakhir (FR-9.4) adalah waktu file itu dibuat.
- **Gabungkan:** data di HP ini tetap, dan hanya yang belum ada yang ditambahkan. Menggabungkan file yang sama dua kali tidak mengubah apa pun pada kali kedua.
  - Dompet yang sama dengan saldo awal atau tanggal saldo awal berbeda: keduanya ditampilkan dan pengguna memilih per dompet, tanpa pilihan bawaan.
  - Transaksi rutin yang tanggalnya sudah tercatat atau dilewati di HP ini (recurringId dan occurrenceDate sama) tidak ditambahkan. Yang sudah dicatat lalu dihapus di HP ini boleh kembali dari backup.
  - Tagihan rutin yang masih menunggu di HP ini, tetapi sudah dicatat atau dilewati di backup, mengikuti backup supaya tidak tercatat dua kali.
  - Biaya admin selalu mengikuti transfernya: keduanya ditambahkan atau keduanya dilewati.
  - Tanggal mulai periode yang pernah digeser hanya ikut bila tanggal gajian di HP ini sama dengan di backup. Jawaban atas "Gaji sudah masuk?" (FR-4.5) tidak pernah ikut.
- **Semua atau tidak sama sekali:** bila satu langkah gagal, data lama tetap persis seperti semula.
- **PIN:** PIN di backup lama diabaikan. HP ini tetap memakai PIN-nya sendiri, atau tetap tanpa PIN. Setelah file seperti itu dipulihkan, kartu di Beranda menyarankan membuat backup baru dan menghapus file lama itu; kartunya tampil sampai ditutup, sekali saja.

### 4.10 Pengaturan dan keamanan

- **FR-10.1** Pengaturan: tanggal mulai bulan, tema (terang/gelap/ikuti sistem), sembunyikan nominal (FR-4.4), jam reminder harian, kelola kategori, kelola dompet.
- **FR-10.2** Kunci PIN 4–6 digit (opsional), dengan kunci otomatis setelah 1 menit di latar belakang. PIN hanya mengunci layar dan tidak mengenkripsi data; Pengaturan menyebutkannya. PIN tidak pernah ikut di file backup atau versi sebelumnya (FR-9.6).
  - **Hash:** PBKDF2 SHA-256 dengan 600.000 iterasi dan salt acak. Hash SHA-256 dari versi lama diperbarui setelah PIN yang benar diketik; Face ID tidak tahu PIN-nya, jadi tidak bisa memperbaruinya. Bila pembaruannya gagal, PIN lama tetap berlaku. Setelah diperbarui, aplikasi versi lama tidak mengenali PIN itu lagi.
  - **PIN salah:** setelah 5 kali salah berturut-turut, PIN baru bisa dicoba lagi setelah 30 detik, lalu 1 menit, 5 menit, dan seterusnya 15 menit. Ini berlaku di layar kunci, di Pengaturan, dan di layar masalah (bagian 5.3).
    - Setiap percobaan disimpan sebagai salah sebelum jawabannya diketahui, jadi menutup aplikasi tidak melewatinya. Jedanya berlanjut setelah aplikasi dimuat ulang.
    - Mengubah jam HP tidak mengakhiri jeda selama aplikasi tetap terbuka, dan tidak pernah membuatnya lebih dari 15 menit.
    - Selama HP tidur dengan aplikasi terbuka, jedanya bisa berhenti berjalan. Setelah aplikasi ditutup dan dibuka lagi, waktu itu ikut dihitung.
    - Data tidak pernah dihapus. Face ID tetap bisa dipakai selama jeda. PIN yang benar atau Face ID mengembalikan hitungannya ke 0; file backup tidak bisa mengubahnya.
  - **Layar kunci ada di atas aplikasi yang tetap terbuka,** jadi yang sedang diketik dan file yang sudah dibuat masih ada sesudahnya. Selama terkunci, isi di bawahnya tidak bisa dilihat, diketuk, difokuskan, atau dibaca pembaca layar, juga sheet dan daftar pilihan yang sedang terbuka. Saat aplikasi baru dibuka, tidak ada isi yang ditampilkan sebelum kuncinya terbuka.
  - **Penutup di pemilih aplikasi:** bila ada PIN, isi layar langsung tertutup logo saat aplikasi ditinggalkan. Penutupnya hilang saat pengguna kembali, juga dari menu berbagi, pemilih file, galeri, dan Face ID, tanpa ada yang hilang. Bila iPhone tidak memberi tahu bahwa pengguna sudah kembali, satu ketukan menghilangkannya.
- **FR-10.3** Hapus semua data dengan konfirmasi dua langkah (ketik "HAPUS"). PIN ikut terhapus. Pengguna juga harus menjawab, tanpa pilihan bawaan, apakah versi sebelumnya (FR-9.6) ikut dihapus. Bila ya, versi sebelumnya dan salinan sebelum migrasi (FR-10.6) dihapus lebih dulu, lalu datanya, tanpa salinan baru; layarnya menyebut bahwa file backup yang sudah diunduh tetap ada di HP. Bila tidak, data sekarang disimpan dulu sebagai versi sebelumnya, dan aplikasi memperingatkan bahwa siapa pun yang membuka aplikasi bisa memulihkannya tanpa PIN, jadi sebaiknya ikut dihapus bila HP dijual atau dipinjamkan.
- **FR-10.4** Onboarding 3 layar untuk pengguna baru: sambutan → atur dompet dan saldo awal → aktifkan reminder (bisa dilewati). Layar sambutan punya tautan "Pulihkan data" untuk restore backup, dan menjelaskan bahwa data di tiap perangkat tidak tersinkron.

* **FR-10.5 Onboarding khusus iPhone:** di iOS, penyimpanan Safari dan aplikasi yang dipasang di Layar Utama terpisah. Bila aplikasi dibuka di Safari (bukan mode standalone), onboarding dimulai dengan panduan "Tambahkan ke Layar Utama" dan belum menyimpan data apa pun. Ada tombol "Lanjut di Safari" dengan peringatan bahwa data tidak akan ikut ke aplikasi yang dipasang nanti.
* **FR-10.6 Pembaruan aplikasi:** saat versi baru ter-deploy, service worker baru menunggu, lalu aplikasi menampilkan banner "Versi baru tersedia" dengan tombol "Muat ulang". Migrasi skema Dexie berjalan saat aplikasi dimuat ulang. Sebelum migrasi yang mengubah struktur data, aplikasi membuat backup otomatis ke IndexedDB terpisah.

### 4.11 Utang piutang

Uang yang dipinjamkan, atau yang dibayarkan teman, dulu dicatat sebagai pengeluaran atau tidak dicatat sama sekali. Statistiknya jadi salah, dan siapa yang masih harus membayar terlupa. Karena itu setiap orang punya saldo sendiri, dan aturan transfer dan saldo yang biasa mengerjakan sisanya.

- **FR-11.1 Orang adalah jenis dompet** (`person`). Saldo di atas 0 berarti orang itu berutang ke pengguna, di bawah 0 berarti pengguna berutang ke dia. Saldonya dihitung dari transaksi, seperti dompet lain (FR-3.3).
- **FR-11.2 Layar "Utang piutang"** di Lainnya menampilkan total piutang, total utang ke orang, dan setiap orang dengan kalimat, misalnya "Riski berutang ke kamu Rp 300.000". Urutannya: yang berutang ke pengguna, yang diutangi pengguna, lalu yang sudah lunas; masing-masing menurut nama.
  - **Menambah orang** cukup dengan namanya. Bila sudah ada utang sebelumnya, pengguna memilih siapa yang berutang, lalu mengisi berapa dan sejak tanggal berapa.
  - **Tanggal:** orang tanpa utang sebelumnya tidak punya tanggal mulai, jadi transaksi lama yang diubah menjadi transfer dengan dia ikut dihitung. Dengan utang sebelumnya berlaku aturan tanggal saldo awal (FR-3.10), dengan peringatan yang sama: transaksi sebelum tanggal itu tidak mengubah utangnya. Tanggalnya tidak boleh setelah hari ini.
  - **Nama yang sama** dengan orang lain, juga yang diarsipkan, hanya diberi peringatan.
  - Orang bisa diganti namanya, dihapus selama belum punya transaksi atau jadwal, dan diarsipkan hanya saat lunas, dengan aturan yang sama seperti dompet (FR-3.8). Utang sebelumnya tetap bisa diperbaiki setelah itu; bila dia jadi belum lunas, form menyebutkannya sebelum menyimpan.
- **FR-11.3 Halaman setiap orang** menampilkan utangnya, yang bisa dilakukan, dan riwayatnya.
  - **a. "Pinjamkan", "Terima pembayaran", "Pinjam", dan "Bayar utang"** masing-masing membuka form transfer antara dompet dan orang itu. Tidak satu pun dihitung sebagai pemasukan, pengeluaran, atau budget. Yang sesuai dengan saldonya ada di depan.
  - **b. "Ikhlaskan"** membuat yang masih terutang, atau sebagian, menjadi pengeluaran dengan kategori dan catatan, tanpa uang yang keluar dari dompet. Bila orang itu yang mengikhlaskan utang pengguna ("Diikhlaskan"), hasilnya pemasukan. Nominalnya sudah terisi dengan sisa utangnya dan bisa diturunkan, tetapi tidak bisa lebih. Setelah tersimpan ia diubah seperti transaksi lain, dengan peringatan FR-11.5.
- **FR-11.4 Orang bukan uang pengguna.** Mereka tidak pernah dihitung di saldo total, di jumlah dompet aktif, sebagai dompet terakhir dipakai, atau di peringatan saldo negatif (FR-3.9), dan tidak tampil di layar Dompet.
  - **Di form pengeluaran** orang bisa dipilih sebagai dompet, artinya dia yang membayarkannya. Itu pengeluaran pengguna hari ini, dan utangnya ke orang itu bertambah. Di form transfer orang bisa ada di kedua sisi, juga dua orang sekaligus, misalnya saat Riski membayar Dina untuk pengguna.
  - Di form pemasukan orang tidak ditawarkan; yang itu lewat "Diikhlaskan". Transfer dari orang yang diubah menjadi pemasukan memakai dompet pengguna di sisi lainnya.
  - Di setiap daftar dompet orang ada di bagian akhir, di bawah judulnya sendiri, dan tidak pernah menjadi pilihan bawaan.
  - **Beranda** menampilkan satu baris dengan piutang dan utang ke orang, masing-masing hanya bila ada, yang membuka layar Utang piutang.
  - **Dengan ikon mata tertutup** siapa berutang ke siapa termasuk nominal (FR-4.4). Kalimat, warna, serta urutan daftar dan tombol tampak sama, siapa pun yang berutang, dan "Bayar nanti" tidak ditampilkan. Baris di Beranda hanya menyebut "Utang piutang".
- **FR-11.5 Membayar lebih dari yang terutang** boleh, tetapi form menyebutkannya sebelum menyimpan: "Lebih Rp 50.000. Setelah ini Riski berutang ke kamu Rp 50.000." Ini dihitung dengan biaya admin dan dengan transaksi Terjadwal yang tanggalnya lebih awal. Transaksi Terjadwal sesudahnya disebut juga: "Bersama transaksi terjadwal, lebih …".
  - Pinjaman baru saat tidak ada utang, atau yang menambah utang yang sama, bukan pembayaran dan tidak diberi peringatan. Pengeluaran baru yang dibayarkan orang juga tidak.
  - **Transaksi yang sudah tersimpan,** juga "Ikhlaskan", diberi peringatan hanya bila perubahannya yang membuat pembayaran lebih dari utangnya: pembayarannya naik, atau pinjamannya turun di bawah yang sudah dibayar kembali. Membukanya saja tidak memunculkan apa pun.
  - **Salinan dari Duplikat** (FR-1.7) dinilai seperti transaksi baru. Bila sudah lunas, yang menentukan adalah siapa yang berutang saat aslinya dicatat: pembayaran yang diulang disebut, pinjaman yang diulang tidak.
  - **Jadwal tidak pernah melewati sisa utang diam-diam.** Transfer dengan orang yang akan membalik siapa berutang ke siapa, atau membuat utang yang belum ada, tidak dicatat sendiri, juga dalam mode Otomatis. Ia menunggu di "Perlu dikonfirmasi" dengan pesan yang sama, dan pengguna memilih Catat, Ubah nominal, atau Lewati (FR-7.3). Yang menambah utang dicatat lebih dulu, supaya tidak ada yang menunggu hanya karena urutan jadwalnya: pengeluaran yang dibayarkan orang, lalu pinjaman, lalu orang yang membayar orang lain untuk pengguna, lalu pembayaran.
- **FR-11.6 Aman dibelanjakan** (FR-4.5, perhitungannya di bagian 6.2):
  - Piutang tidak pernah diandalkan.
  - Utang ke orang dikurangkan satu kali, dengan baris sendiri per orang di sheet. Pembayaran yang direncanakan hanya dikurangkan untuk bagian yang lebih dari utang itu, dan barisnya menyebut sisanya sudah terhitung.
  - **"Bayar nanti"** per orang, untuk pinjaman jangka panjang: utangnya tidak dikurangkan, hanya pembayaran yang sudah direncanakan atau dijadwalkan.
  - Pengeluaran lewat orang dihitung sebagai "dibelanjakan hari ini" hanya sebesar yang mengurangi uang yang aman.
  - Dengan ikon mata tertutup, semua orang menjadi satu baris "Utang piutang" di sheet, yang selalu ada selama ada orang, dan rencana dengan orang tidak disebut.
- **FR-11.7 Di layar lain dan di file:**
  - **Riwayat, "Transaksi terakhir", dan halaman orang** menulis transfer tanpa catatan sebagai "Uang ke Riski", "Uang dari Riski", atau "Uang dari Riski ke Dina", bukan "Transfer".
  - **Kartu di Riwayat dan ringkasan PDF** punya baris "Utang piutang" di antara saldo awal dan saldo akhir: yang dipinjamkan, dibayar kembali, atau dibayarkan orang lain. Dengan begitu jumlahnya tetap pas, dan pinjaman tidak tampak sebagai "Penyesuaian & lainnya".
  - **Filter per orang:** Riwayat tidak menampilkan saldo, karena itu bukan uang pengguna. Statistik Bulanan menulis "Piutang" atau "Utang ke orang" sebagai ganti "Sisa saldo".
  - **CSV dan PDF:** nama orang ada di kolom dompet. PDF punya daftar "Utang piutang hari ini", dan laporan untuk satu orang.
  - **Backup, restore, dan gabungkan** menyertakan orang seperti dompet lain. Backup lama tetap bisa dipulihkan. Aplikasi versi sebelum fitur ini menolak backup yang berisi orang, dengan pesan, dan tidak mengubah apa pun.

## 5. Layar, navigasi, dan alur

Navigasi memakai bottom bar lima slot dengan tombol tambah (+) besar di tengah, sehingga mencatat transaksi selalu satu ketukan dari layar mana pun.

| Slot bottom bar | Layar | Isi utama |
| --- | --- | --- |
| 1 | Beranda | Saldo total, aman dibelanjakan, hari ini, sisa budget, tagihan mendatang, transaksi terakhir, lonceng reminder |
| 2 | Riwayat | Daftar per hari, pencarian, filter |
| 3 (tengah) | Tambah transaksi | Bottom sheet: tab Pengeluaran / Pemasukan / Transfer |
| 4 | Statistik | Segmen Mingguan / Bulanan, chart, ringkasan |
| 5 | Lainnya | Budget, Transaksi Rutin, Dompet, Utang piutang, Kategori, Backup & Export, Pengaturan |

**Kembali.** Setelah menyimpan atau menghapus jadwal, dompet, atau orang, aplikasi mundur ke layar asalnya; layar dompet atau orang yang baru menggantikan formnya. Dengan begitu setiap layar cukup ditutup dengan satu kali "Kembali". Bila form dibuka langsung (tautan, tab baru) dan tidak ada layar asal di bawahnya, layar asal itu menggantikan form. "Kembali" tidak pernah keluar dari aplikasi: tanpa layar sebelumnya, tujuannya Lainnya.

**Posisi layar.** "Kembali", juga dengan tombol atau usapan dari HP, menampilkan layar sebelumnya di posisi saat ditinggalkan, juga bila isinya baru muncul sesaat kemudian. Pertanyaan tentang perubahan yang belum disimpan tidak menggeser apa pun, baik pengguna tetap di layar itu maupun keluar. Layar yang dibuka dari bottom bar atau tautan mulai dari atas, dan mengetuk tab dari layar yang sedang terbuka membawanya ke atas. Filter, sheet, daftar pilihan, dan mengganti bahasa tidak memindahkan layarnya, dan layar yang sudah digeser sendiri oleh pengguna tidak ditarik kembali.

### 5.1 Wireframe teks: Beranda

```
┌─────────────────────────────┐
│ Money Tracker         🔔(2) │
│ Saldo total        👁        │
│ Rp 4.250.000                │
│ [Cash 350rb][GoPay 120rb]…  │  ← chip dompet, geser samping
├─────────────────────────────┤
│ Aman dibelanjakan hari ini  │
│ Rp 108.500                › │  ← buka hitungannya (FR-4.5)
│ 1.400.000 aman s.d. 11 Jan  │
├─────────────────────────────┤
│ Hari ini   − Rp 87.000      │
│ Bulan ini  − Rp 2.140.000   │
│ Budget ███████░░ 72%        │
│ Sisa budget per hari 95.000 │
├─────────────────────────────┤
│ Tagihan 7 hari ke depan     │
│ Kos · 1 Okt · Rp 1.500.000  │
├─────────────────────────────┤
│ Transaksi terakhir     Semua│
│ 🍜 Makan siang   − 25.000   │
│ 🛵 Ojol          − 18.000   │
├─────────────────────────────┤
│ Beranda Riwayat (+) Stat ⋯  │
└─────────────────────────────┘
```

### 5.2 Wireframe teks: Tambah transaksi

```
┌─────────────────────────────┐
│ [Pengeluaran|Pemasukan|Trf] │
│        Rp 25.000            │
│ Kategori: 🍜🛵🛒🏠📱 …        │  ← urut paling sering dipakai
│ Dompet: [Cash ▾]  Hari ini ▾│
│ Catatan: Wajib diisi        │
│ [Sarapan] [Makan siang] …   │  ← saran untuk kategori itu (FR-1.11)
│ ┌───┬───┬───┐               │
│ │ 1 │ 2 │ 3 │               │
│ │ 4 │ 5 │ 6 │               │
│ │ 7 │ 8 │ 9 │               │
│ │000│ 0 │ ⌫ │               │
│ └───┴───┴───┘               │
│ [        Simpan         ]   │
└─────────────────────────────┘
```

### 5.3 Alur utama

**Mencatat pengeluaran (target < 10 detik, 5 ketukan + angka):**

1. Ketuk (+).
2. Ketuk ikon kategori.
3. Ketik nominal di keypad, lalu ketuk Lanjut.
4. Ketuk satu saran catatan, atau ketik sendiri (FR-1.11).
5. Ketuk Simpan → toast "Tersimpan", sheet tertutup, beranda ter-update, cek budget berjalan.

**Pertama kali membuka aplikasi:**

1. Layar sambutan dan penjelasan singkat bahwa data hanya tersimpan di HP ini.
2. Isi saldo awal Cash, tambah e-wallet/bank (bisa dilewati).
3. Tawaran aktifkan reminder harian.
4. Banner "Pasang ke layar utama" (Android: prompt install; iPhone: petunjuk Bagikan → Tambahkan ke Layar Utama).

Di iPhone yang membuka aplikasi lewat Safari, langkah 4 dipindah ke paling depan (FR-10.5), karena data yang diisi di Safari tidak ikut ke aplikasi yang dipasang.

**Setiap kali aplikasi dibuka:**

1. Buka kunci PIN bila aktif.
2. Jalankan pemrosesan transaksi rutin yang jatuh tempo (FR-7.4).
3. Perbarui daftar reminder dan badge lonceng. Langkah 2 dan 3 menahan layar paling lama 2 detik.
4. Tampilkan banner backup bila perlu (FR-9.4).

**Saat hari berganti dan aplikasi masih terbuka:** aplikasi memeriksa tanggal lokal setiap menit dan setiap kali kembali ke layar. Bila tanggalnya berubah, transaksi rutin diproses, budget dicek ulang, reminder diperbarui, langganan push dicocokkan (tidak pernah dua kali bersamaan), dan semua layar yang memakai "hari ini" ikut berubah tanpa dimuat ulang. Form yang sedang diisi tetap memakai tanggal dan periodenya.

**Sheet selalu terbuka dari atas,** dengan judulnya terlihat penuh, juga bila sebelumnya ditutup saat sudah digeser. Begitu juga setiap langkah tambah transaksi, dan daftar pilihan; daftar itu hanya langsung bergeser bila pilihan yang sekarang tidak terlihat dari atas.

**Saat sheet, daftar pilihan, atau layar PIN terbuka:** layar di belakangnya tidak ikut bergeser, dan sheet yang lebih tinggi dari layar bisa digeser sampai habis. Setelah ditutup, layar di belakangnya ada di tempat semula, juga bila keyboard menggesernya. Baris yang bisa digeser ke samping, pemilih tanggal bawaan HP, memilih teks, dan geser ke pemilih aplikasi tetap jalan.

**Bila ada yang gagal:**

- Bila satu layar gagal dibuka, hanya isi layar itu yang diganti dengan pesan; bar bawah atau tombol kembalinya tetap ada. Bila aplikasinya yang gagal, atau belum siap setelah 15 detik, pesannya menggantikan seluruh layar.
- Pesannya menyebut bahwa data tidak dihapus, dan menawarkan "Muat ulang" dan "Simpan backup" (FR-9.1). Bila aplikasinya gagal dimulai, ada juga "Buka aplikasi".
- "Simpan backup" dan "Buka aplikasi" selalu menanyakan PIN dulu bila ada, dengan jeda yang sama (FR-10.2). Bila data tidak bisa dibaca, sehingga tidak diketahui apakah ada PIN, hanya "Muat ulang" yang ditawarkan.

**Status kosong:** Riwayat kosong menampilkan "Belum ada transaksi. Ketuk + untuk mencatat yang pertama." Statistik kosong menampilkan chart abu-abu dengan ajakan yang sama.

## 6. Model data dan aturan bisnis

Semua data disimpan di IndexedDB (lewat Dexie.js) dalam tujuh tabel. Nominal disimpan sebagai **bilangan bulat Rupiah** (tanpa desimal) untuk menghindari galat pembulatan; ID memakai `crypto.randomUUID()`.

### 6.1 Skema tabel

| Tabel | Field | Index |
| --- | --- | --- |
| `wallets` | id, name, type (`cash`/`ewallet`/`bank`/`credit`/`person`), color, icon, initialBalance, initialDate, includeInTotal, creditLimit, statementDay, dueDay, payLater (hanya orang, FR-11.6), archived, order, createdAt | id, archived |
| `categories` | id, name, kind (`expense`/`income`), icon, color, isDefault, archived, order, createdAt | id, kind, archived |
| `transactions` | id, type (`expense`/`income`/`transfer`/`adjustment`), amount, categoryId, walletId, toWalletId, date (`YYYY-MM-DD`), time (`HH:mm`), note, recurringId, occurrenceDate, createdAt, updatedAt | id, date, \[type+date\], categoryId, walletId, recurringId, \[recurringId+occurrenceDate\] |
| `budgets` | id, categoryId (null = total), period (`YYYY-MM` sesuai tanggal mulai bulan), amount, autoRepeat, alerted80, alerted100 | id, period, \[period+categoryId\] |
| `recurring` | id, template {type, amount, categoryId, walletId, toWalletId, note}, frequency (`daily`/`weekly`/`monthly`/`yearly`), interval, dayOfWeek, dayOfMonth, startDate, endDate, maxCount, mode (`auto`/`confirm`), paused, lastProcessedDate, createdAt | id, paused |
| `reminders` | id, kind (`daily`/`bill`/`budget`/`backup`), refId, title, body, dueAt, status (`active`/`done`/`dismissed`), createdAt | id, status, dueAt |
| `settings` | key, value (pasangan kunci-nilai: monthStartDay, theme, hideBalance, dailyReminderTime, pinHash, pinSalt, pinTries, lastBackupAt, schemaVersion, onboarded, pushEnabled, pushClientId, lastSnapshotId, unconfirmedBackup, pinInOldBackup, amountToKeep, answeredSalaries) | key |
| recurringOccurrences | id, recurringId, date (YYYY-MM-DD), status (pending/done/skipped), transactionId, amountOverride, createdAt, updatedAt | id, status, \[recurringId+date\] unik |

### 6.2 Aturan bisnis

- **Saldo dompet** = initialBalance + Σ income + Σ transfer masuk + Σ adjustment − Σ expense − Σ transfer keluar, untuk transaksi dengan initialDate ≤ date ≤ hari ini.
- **Saldo total** = jumlah saldo dompet dengan includeInTotal = true dan archived = false, tanpa orang (FR-11.4), apa pun isi includeInTotal-nya. Saldo kartu kredit yang negatif ikut mengurangi saldo total; beranda juga menampilkan total utang kartu kredit secara terpisah.
- **Chart dan budget** hanya menghitung type `expense` dan `income`; `transfer` dan `adjustment` tidak dihitung. Transaksi dengan date setelah hari ini (Terjadwal, FR-1.10) belum dihitung.
- **Periode bulan** dengan tanggal mulai N: periode "Oktober" = N Oktober sampai (N−1) November. Default N = 1. Periode dinamai menurut bulan tanggal mulainya: dengan N = 25, periode "September 2026" = 25 September s.d. 24 Oktober 2026, jadi gaji yang masuk 25 September termasuk periode September. Chart dan budget selalu menampilkan rentangnya, misalnya "September 2026 (25 Sep – 24 Okt)".
- **Periode minggu** = Senin 00.00 sampai Minggu 23.59 waktu lokal perangkat.
- **Persentase perubahan** = (periode ini − periode lalu) ÷ periode lalu × 100%; bila periode lalu 0, tampilkan "Baru" alih-alih persen.
- **Sisa budget per hari** = max(0, budget − terpakai) ÷ jumlah hari tersisa termasuk hari ini.
- **Aman dibelanjakan** (FR-4.5) = saldo dompet yang ikut saldo total, tanpa kartu kredit − utang semua kartu aktif − utang ke orang, kecuali yang "Bayar nanti" (FR-11.6) − yang masih diperlukan sampai hari terakhir periode ini − yang disisihkan. Periodenya mengikuti tanggal gajian, aturan akhir pekan, dan gajian yang digeser.
  - **Yang masih diperlukan:** pengeluaran dari jadwal mulai hari ini yang belum dicatat atau dilewati, juga yang lebih lama dan masih menunggu konfirmasi; pengeluaran Terjadwal (FR-1.10); serta transfer dari jadwal atau Terjadwal ke dompet yang tidak ikut saldo total atau ke orang, dengan biaya adminnya.
  - Tagihan kartu kredit tidak dikurangkan lagi, karena utangnya sudah. Karena itu transfer ke kartu kredit juga tidak.
  - Yang dibayar dari dompet di luar saldo total tidak dihitung, kecuali dengan kartu kredit. Jadwal yang dompetnya diarsipkan dihitung, karena pada tanggalnya dompet lain yang harus membayar (FR-7.3).
  - **Rencana dengan orang** dihitung urut tanggal, mulai dari saldo orang itu hari ini, dan hanya sebesar yang menambah utang atau yang melebihinya. Dengan utang Rp 400.000 dan dua pembayaran Rp 300.000 yang direncanakan, hanya Rp 200.000 yang masih diperlukan, yaitu dari pembayaran kedua. Pengeluaran yang akan dibayarkan orang itu menambah utangnya, jadi diperlukan; pembayaran sesudahnya sebesar itu tidak lagi.
  - Pemasukan yang belum masuk tidak pernah diandalkan, juga piutang dan pembayaran dari orang.
- **Jatah hari ini** = (aman dibelanjakan + dibelanjakan hari ini) ÷ jumlah hari tersisa termasuk hari ini, dibulatkan ke bawah dan tidak di bawah 0. **Sisa hari ini** = jatah hari ini − dibelanjakan hari ini. Dengan begitu belanja hari ini langsung mengurangi sisanya, dan jatahnya baru berubah besok.
  - **Dibelanjakan hari ini** dihitung seperti pengeluaran di chart, jadi refund mengurangi kategorinya dan hasilnya tidak pernah di bawah 0, tetapi hanya dari dompet yang ikut saldo total dan kartu kredit. Yang dicatat oleh jadwal, dan yang tanggalnya setelah hari pencatatannya, tidak ikut: uangnya sudah disiapkan sebelumnya.
  - Hal yang sama berlaku untuk tagihan yang dibayar hari ini dan hari ini juga ditandai "Sudah dibayar": untuk setiap tagihan, satu pengeluaran di kategorinya tidak ikut, yaitu yang nominalnya paling dekat, dan paling banyak sebesar tagihannya. Pengeluaran 7 hari sebelumnya dan dari dompet lain juga dibandingkan. Jadi sewa yang dibayar kemarin dan ditandai hari ini tidak menyembunyikan belanja hari ini.
  - **Pengeluaran lewat orang** (FR-11.6) dihitung hanya sebesar utang yang bertambah karenanya. "Ikhlaskan" Rp 200.000 tidak mengurangi uang yang aman, jadi dihitung Rp 0. Riski yang berutang Rp 30.000 dan membayarkan makan siang Rp 50.000: dihitung Rp 20.000. Lewat orang dengan "Bayar nanti": Rp 0. Bila ada pengeluaran seperti ini hari ini, sheet menyebutkannya.
- **Kurang** = yang kurang dari aman dibelanjakan di bawah 0, dikurangi yang disisihkan. Yang disisihkan terpakai lebih dulu, jadi dengan saldo Rp 3.000.000, tagihan Rp 3.000.001, dan Rp 200.000 disisihkan, yang kurang adalah Rp 1.
- **Anti-duplikat transaksi rutin:** sebelum membuat transaksi dari jadwal, cek tabel recurringOccurrences pada \[recurringId+date\]; bila sudah ada dengan status apa pun (pending, done, skipped), lewati. Mode Otomatis membuat occurrence berstatus done beserta transaksinya; mode Konfirmasi, jadwal yang dompetnya diarsipkan (FR-7.3), atau transfer yang melewati sisa utang dengan orang (FR-11.5), membuat occurrence berstatus pending tanpa transaksi. Setelah selesai, perbarui lastProcessedDate.
- **Budget otomatis:** saat periode baru dimulai dan belum ada budget, salin dari periode sebelumnya untuk budget dengan autoRepeat = true, reset alerted80/alerted100.
- **Migrasi skema:** setiap perubahan tabel menaikkan versi Dexie dengan fungsi upgrade; file backup dan versi sebelumnya (FR-9.6) menyimpan schemaVersion untuk restore.

* **Refund** (type `refund`, lihat FR-1.9) mengurangi pengeluaran kategori asalnya di chart dan budget pada tanggal refund, dan menambah saldo dompet. Total pengeluaran kategori pada suatu periode tidak ditampilkan di bawah 0. Pengaruhnya pada tagihan kartu kredit diatur di FR-3.7.

## 7. Kebutuhan non-fungsional dan tech stack

Stack yang direkomendasikan adalah React + TypeScript di atas Vite, dengan Dexie untuk database lokal dan vite-plugin-pwa untuk mode offline; semuanya gratis dan bisa di-deploy ke Vercel.

### 7.1 Kebutuhan non-fungsional

| Aspek | Target |
| --- | --- |
| Kecepatan | Buka pertama < 2 detik di 4G; buka berikutnya < 1 detik dari cache |
| Skala data | Tetap lancar dengan 10.000 transaksi (± 5 tahun pemakaian) |
| Offline | Semua fitur jalan tanpa internet setelah kunjungan pertama |
| Ukuran bundle | < 300 KB gzip untuk JS awal; chart dan pembuat PDF dimuat lazy |
| Kompatibilitas | Chrome Android 100+, Safari iOS 16.4+, Chrome/Edge desktop |
| Lebar layar | HP dengan lebar 360 px ke atas: ikon tombol tidak menyusut dan labelnya tetap satu baris |
| Kolom isian | Teksnya minimal 16 px, karena iPhone memperbesar halaman saat kolom dengan teks lebih kecil diketuk. Kolom yang sedang diisi punya satu garis tepi tebal di sekeliling seluruh kolomnya, termasuk "Rp" |
| Aksesibilitas | Target sentuh ≥ 44 px, kontras WCAG AA, label untuk pembaca layar, hormati reduced motion |
| Privasi | Tidak ada data keuangan yang dikirim ke server; tanpa analytics pihak ketiga. Server push hanya menyimpan: subscription anonim, jam reminder, zona waktu, bahasa, dan tanggal jatuh tempo (sampai 90 hari setelah aplikasi terakhir menghubungi server); per hari apakah sudah mencatat dan reminder mana yang sudah dikirim (3 hari); kode dari alamat IP pemanggil, yang tidak bisa dibaca balik menjadi alamatnya (10 menit); dan kapan penjadwal terakhir selesai |
| Kebijakan keamanan | Halaman hanya menjalankan dan memuat berkas dari aplikasi ini, dan hanya terhubung ke servernya sendiri (Content Security Policy di `vercel.json`, seketat yang bisa). Build berhenti bila hash skrip di `index.html` tidak cocok. Rilis yang hanya mengubah kebijakan ini pun berlaku di HP setelah "Muat ulang" |
| Lighthouse | Skor Performance, Accessibility, Best Practices ≥ 90; lolos kriteria installable |

### 7.2 Tech stack

| Lapisan | Pilihan | Alasan |
| --- | --- | --- |
| Framework | React + TypeScript + Vite | Ekosistem besar, cepat, mudah dipandu coding agent |
| Styling | Tailwind CSS | Cepat membuat UI mobile-first dan mode gelap |
| Database lokal | Dexie.js (IndexedDB) + `dexie-react-hooks` | Query berindex, reaktif lewat `useLiveQuery`, mendukung migrasi |
| PWA | `vite-plugin-pwa` (Workbox) | Manifest, service worker, dan cache otomatis |
| Chart | Recharts | Bar, line, donut, responsif, berbasis React |
| Laporan PDF | jsPDF + AutoTable | Dibuat di HP, tanpa server dan tanpa internet |
| Tanggal | date-fns + locale `id` | Ringan, mendukung minggu mulai Senin |
| State UI | Zustand (opsional) | Untuk state kecil seperti filter dan sheet |
| Routing | React Router | Navigasi antar tab |
| Ikon | Lucide | Ikon kategori dan navigasi |
| Pengujian | Vitest untuk logika perhitungan; Playwright opsional untuk alur utama | Rumus saldo, periode, dan rutin harus teruji |
| Deploy | Vercel | Gratis, HTTPS otomatis (wajib untuk PWA) |

Tambahan sisi server untuk reminder (satu repo dengan frontend):

| Lapisan | Pilihan | Alasan |
| --- | --- | --- |
| API | Vercel Serverless Functions di folder `api/` | Deploy bersama frontend |
| Penyimpanan | Upstash Redis atau Neon Postgres (paket gratis) | Hanya data reminder, tanpa data keuangan |
| Pengirim push | Library `web-push` + pasangan kunci VAPID | Standar Web Push untuk Android dan iPhone |
| Penjadwal | cron-job.org tiap 15 menit, dengan GitHub Actions sebagai cadangan; keduanya memanggil `/api/cron/reminders` (langkahnya di `README.md`) | Paket gratis Vercel hanya mengizinkan cron harian, dan GitHub dalam praktiknya hanya jalan sekitar 3 kali sehari |
| Keamanan | Endpoint cron dilindungi header rahasia (`CRON_SECRET`). Setiap alamat IP boleh mengirim 60 permintaan per 10 menit ke `/api/push`, dan dihitung terpisah 10 kali mendaftar. Notifikasi hanya bisa dikirim ke server layanan push resmi (Google, Apple, Mozilla, Microsoft). Pesan error ke HP tidak berisi rincian teknis, selain nama pengaturan yang kosong; cukup untuk pemakaian pribadi | Mencegah penyalahgunaan |

### 7.3 Struktur folder yang disarankan

```
src/
  db/          schema.ts, seed.ts (kategori default), migrations
  lib/         money.ts (format Rp), period.ts, balance.ts,
               recurring.ts, budget.ts, backup.ts, ics.ts
  features/    home/, transactions/, stats/, budgets/,
               recurring/, wallets/, people/, categories/, settings/
  components/  BottomNav, AmountKeypad, CategoryGrid, Sheet, Toast
  pwa/         notifications.ts, install-prompt.ts
```

Semua logika perhitungan ditempatkan di `src/lib` sebagai fungsi murni agar mudah diuji dengan Vitest, terpisah dari komponen UI.

## 8. Penerimaan, roadmap, dan risiko

Pengerjaan dibagi menjadi 10 tahap kecil; setiap tahap diakhiri aplikasi yang bisa dijalankan dan diuji, sehingga cocok dikerjakan satu per satu dengan coding agent.

### 8.1 Kriteria penerimaan utama

- [ ] Pengeluaran bisa dicatat dalam ≤ 5 ketukan plus angka, termasuk catatannya, dan langsung mengubah saldo, beranda, dan chart.
- [ ] Transfer GoPay ← BCA Rp 100.000 mengurangi BCA, menambah GoPay, dan tidak muncul di chart pengeluaran.
- [ ] Chart mingguan menampilkan Senin–Minggu dengan total yang sama dengan jumlah riwayat minggu itu.
- [ ] Chart bulanan mengikuti tanggal mulai bulan di pengaturan (uji dengan N = 25).
- [ ] Budget Rp 1.000.000 memicu peringatan tepat sekali di Rp 800.000 dan sekali di Rp 1.000.000.
- [ ] Jadwal kos bulanan tanggal 31 tercatat di tanggal 30 September dan 28/29 Februari.
- [ ] Aplikasi tidak dibuka 3 bulan → saat dibuka, 3 transaksi kos terbuat tanpa duplikat.
- [ ] Backup → hapus semua data → restore menghasilkan data identik (dompet, saldo, transaksi, budget, dan jadwal sama).
- [ ] CSV terbuka rapi di Excel dan Google Sheets.
- [ ] Aplikasi bisa dipasang ke homescreen Android dan iPhone serta berjalan dalam mode pesawat.

* [ ] Aplikasi ditutup penuh, belum ada transaksi hari itu → notifikasi "Sudah catat pengeluaran hari ini?" muncul di HP Android dan iPhone (PWA terpasang) dalam 15 menit dari jam yang dipilih.
* [ ] Sudah ada transaksi hari itu → notifikasi harian tidak dikirim.
* [ ] Belanja Rp 500.000 dengan kartu kredit masuk chart pengeluaran; pembayaran tagihan Rp 500.000 dari BCA tidak masuk chart dan membuat utang kartu menjadi 0.
* [ ] Tagihan kartu Rp 1.000.000 yang tidak dibayar tetap Rp 1.000.000 setelah jatuh tempo dan setelah cetak berikutnya, dan tetap tampil di Beranda sampai lunas.
* [ ] Aplikasi dibiarkan terbuka melewati tengah malam → tanggal, saldo, dan transaksi rutin hari baru muncul tanpa memuat ulang.
* [ ] Transaksi bertanggal besok tampil sebagai "Terjadwal", dan baru besok mengubah angka di Beranda, Riwayat, Statistik, dan Budget.
* [ ] Dompet yang dipakai jadwal aktif tidak bisa diarsipkan, dan pesannya menyebut nama jadwal itu.
* [ ] Tagihan kartu Rp 1.000.000, lalu belanja dan refund Rp 300.000 di kategori yang sama setelah tanggal cetak → tagihannya tetap Rp 1.000.000.
* [ ] Dompet dengan tanggal saldo awal besok tidak bisa disimpan; dompet seperti itu dari backup lama tetap pulih dan diberi peringatan.
* [ ] Setelah menyimpan jadwal baru, satu kali "Kembali" membuka Lainnya.
* [ ] Jadwal "Setiap 1,5 bulan" dan jadwal yang berakhir "Pada tanggal" tanpa tanggal ditolak dengan pesan, di browser dan bahasa mana pun.
* [ ] Backup dari versi aplikasi yang lebih lama, termasuk yang berisi PIN, tetap bisa dipulihkan, dan PIN HP ini tidak berubah.
* [ ] Saldo setiap dompet di pratinjau restore sama persis dengan saldo setelahnya, juga bila ada jadwal yang terlewat berbulan-bulan.
* [ ] Restore yang gagal di tengah jalan tidak mengubah apa pun.
* [ ] Menggabungkan file backup yang sama dua kali tidak mengubah apa pun pada kali kedua.
* [ ] Setelah restore atau hapus semua data, "Pulihkan versi sebelumnya" mengembalikan data yang lama.
* [ ] File backup berpassword yang dibagikan dari iPhone bisa dipulihkan lagi, dan hasilnya identik.
* [ ] Dua file backup dari hari yang sama punya nama yang berbeda.
* [ ] Saat membuat backup berpassword di iPhone, password dari aplikasi langsung terbaca penuh, dan HP tidak menawarkan password buatannya sendiri, juga tidak di "Ketik password sendiri".
* [ ] "it's--ok" yang diketik di iPhone tetap terbaca it's--ok, dan filenya terbuka dengan it's--ok di Pulihkan.
* [ ] Tombol mata menampilkan password yang diisikan iPhone, di "Coba buka file ini" dan di Pulihkan.
* [ ] Password yang dibuatkan maupun yang diketik masih sama setelah kunci PIN, dengan centang yang tetap ada, dan dilupakan setelah filenya dibagikan atau diunduh.
* [ ] Password dari aplikasi membuka filenya, dan "Password sudah saya simpan" harus dicentang lagi setelah password berubah.
* [ ] Password salah atau file yang isinya diubah menampilkan pesan yang jelas dan tidak mengubah apa pun.
* [ ] Menutup menu berbagi tidak mengunduh apa pun, dan file yang sama bisa dibagikan lagi.
* [ ] Pengingat backup tetap tampil setelah unduhan yang belum dikonfirmasi dengan "Sudah tersimpan", dan setelah tabel CSV atau laporan PDF dibagikan.
* [ ] Angka di laporan PDF sama dengan Beranda, Riwayat, dan Statistik, untuk semua dompet maupun satu dompet, dan saldo awal ditambah semua barisnya sama dengan saldo akhir.
* [ ] Laporan PDF bisa dibuat dalam mode pesawat, juga dengan 1.000 transaksi dan catatan berisi emoji.
* [ ] Memilih file CSV atau PDF di Pulihkan menampilkan penjelasan dan tidak mengubah apa pun.
* [ ] Nominal "Rp 25.000,00" yang ditempel menjadi 25.000, sedangkan "25.000,50" ditolak dengan pesan, dalam kedua bahasa.
* [ ] Setelah 5 PIN salah ada jeda 30 detik, yang berlanjut setelah aplikasi dimuat ulang dan tidak berakhir dengan mengubah jam HP selama aplikasi terbuka.
* [ ] PIN dari versi aplikasi yang lama tetap membuka aplikasi.
* [ ] Aplikasi terkunci saat sheet transaksi atau daftar pilihan terbuka → tidak ada isinya yang terlihat atau bisa diketuk, dan setelah PIN yang benar semua yang sudah diisi masih ada.
* [ ] Dengan PIN aktif, pemilih aplikasi di iPhone tidak menampilkan isi layar.
* [ ] File backup yang sengaja dirusak ditolak dengan pesan, atau dipulihkan tanpa mengunci HP dan tanpa membuat layar gagal dibuka.
* [ ] Dengan ikon mata tertutup tidak ada layar yang menampilkan nominal, sedangkan isi file CSV dan PDF tetap sama.
* [ ] Bila Beranda tidak bisa dibuka, backup tetap bisa disimpan, setelah PIN bila ada.
* [ ] Browser memblokir skrip, gambar, dan permintaan ke alamat lain, sedangkan chart, PDF, backup, menu berbagi, notifikasi, Face ID, dan mode pesawat tetap jalan.
* [ ] Rilis yang hanya mengubah kebijakan keamanan berlaku di HP setelah "Muat ulang", juga dalam mode pesawat.
* [ ] Total yang 0 di Beranda, Riwayat, dan Statistik tampil sebagai "Rp 0", tanpa tanda.
* [ ] Di iPhone, layar di belakang sheet, daftar pilihan, dan layar PIN tidak ikut bergeser; sheet yang panjang bisa digeser sampai habis, juga saat keyboard terbuka; setelah ditutup, layarnya ada di tempat semula.
* [ ] Reminder datang sekali saja, juga bila dua penjadwal memanggil bersamaan. Yang gagal dikirim datang pada panggilan berikutnya di hari yang sama.
* [ ] Mendaftar ulang pada hari yang sama tidak mendatangkan reminder yang sudah diterima, juga tidak reminder harian bila hari itu sudah mencatat.
* [ ] HP yang aplikasinya tidak dibuka selama 90 hari dihapus dari server, dan mendaftar lagi dengan sendirinya saat aplikasinya dibuka.
* [ ] Terlalu banyak permintaan dari satu alamat IP ditolak untuk sementara, tanpa mengganggu penjadwal, dan kabar "sudah mencatat" yang ditolak tetap sampai sesudahnya.
* [ ] Pengingat menyebut kapan penjadwal terakhir jalan, dengan peringatan setelah 2 jam, dan tanpa peringatan saat offline.
* [ ] Ketuk segmen donut → nama, persentase, dan nominalnya tampil di tengah, dan "Lihat transaksi" membuka transaksi dengan jumlah yang sama. Ketuk lagi, atau di luar donut → totalnya kembali.
* [ ] Setelah "Kembali", dan setelah pertanyaan tentang perubahan yang belum disimpan, layar ada di posisi semula; layar yang dibuka dari bottom bar atau tautan mulai dari atas.
* [ ] Jadwal yang menunggu karena tanggal HP pernah di depan menyebutkannya, dan setelah satu ketukan mencatat lagi mulai hari ini tanpa duplikat.
* [ ] Budget dan limit kartu yang terpakai kurang dari 1% tampil sebagai "<1%", bukan "0%".
* [ ] Pengeluaran, pemasukan, dan refund tanpa catatan, atau hanya dengan spasi, tidak tersimpan. Pesannya ada di kolom catatan, dan "Lainnya" tidak meninggalkan kategori kosong.
* [ ] Transaksi tanpa catatan dari backup lama pulih, dihapus, dan diurungkan tanpa perubahan, dan baru meminta catatan saat diedit atau diduplikat.
* [ ] Di iPhone, dengan keyboard terbuka, kolom catatan dan baris saran pertama terlihat. Satu ketukan pada saran mengisinya dan menutup keyboard, dan satu ketukan pada Simpan menyimpan.
* [ ] Saran catatan tetap lancar dengan 15.000 transaksi.
* [ ] Dompet Rp 3.000.000, tabungan di luar saldo total Rp 5.000.000, utang kartu Rp 400.000, sewa Rp 900.000 sebelum gajian, pengeluaran Terjadwal Rp 100.000, disisihkan Rp 200.000, hari ini sudah belanja Rp 35.000, sisa 10 hari → aman Rp 1.400.000, jatah hari ini Rp 143.500, sisa hari ini Rp 108.500, dan baris-baris di sheet-nya berjumlah Rp 1.400.000.
* [ ] Belanja hari ini mengurangi sisa hari ini sebesar itu, dan jatahnya baru berubah besok. Sewa yang hari ini dicatat oleh jadwalnya tidak mengubah keduanya.
* [ ] Dengan ikon mata tertutup, kartu "Aman dibelanjakan" dan sheet-nya sama persis saat uangnya cukup maupun kurang.
* [ ] Saldo Rp 3.000.000, tagihan Rp 3.000.001, disisihkan Rp 200.000 → "Kurang Rp 1" dan "Uang yang disisihkan terpakai semua", dan di sheet baris Rp 200.000 dan Rp 1.
* [ ] Tagihan yang ditandai "Sudah dibayar" hilang dari hitungan, "Tagihan 7 hari ke depan", dan pengingat. Jadwalnya tidak mencatat apa pun pada tanggal itu, dan mencatat seperti biasa pada tanggal berikutnya. "Urungkan" dan "Batalkan" mengembalikan semuanya.
* [ ] Sewa yang hari ini dicatat sendiri dan ditandai "Sudah dibayar" tidak mengubah sisa hari ini. Sewa yang dibayar kemarin dan ditandai hari ini tidak menyembunyikan belanja hari ini.
* [ ] Gajian tanggal 31, gaji Desember masuk tanggal 24 → kartu bertanya "Gaji sudah masuk? Mulai periode baru dari 24 Des". Setelah tombolnya diketuk, yang aman dibagi sampai 30 Januari. "Urungkan" mengembalikan semuanya, dan budget yang sudah ada atau sudah diubah tetap.
* [ ] "Aman dibelanjakan" tetap lancar dengan 15.000 transaksi dan 500 jadwal.
* [ ] "Simpan & keluar" menyimpan dan keluar, juga setelah bahasa diganti di Pengaturan.
* [ ] Setelah bahasa diganti dengan "Simpan perubahan", Pengaturan tetap di posisi semula.
* [ ] Di iPhone, sheet yang ditutup saat sudah digeser terbuka lagi dari atas, dengan judulnya terlihat penuh.
* [ ] Kolom nominal yang sedang diisi punya satu garis tepi, bukan dua.
* [ ] Mengubah transfer lama yang punya biaya admin tidak menghentikan reminder harian hari ini.
* [ ] BCA Rp 1.000.000. Pinjamkan Rp 300.000 ke Riski, dia membayar kembali Rp 100.000, Dina membayarkan makan siang Rp 50.000, dan sisa utang Riski Rp 200.000 diikhlaskan → BCA dan saldo total Rp 800.000, Riski Rp 0, utang ke Dina Rp 50.000, pengeluaran Rp 250.000, pemasukan Rp 0.
* [ ] Dengan Rp 1.400.000 aman dan sisa 10 hari, mengikhlaskan Rp 200.000 tidak mengubah yang aman hari ini: tetap Rp 140.000.
* [ ] Utang Rp 400.000 dengan dua pembayaran Rp 300.000 yang direncanakan mengurangi yang aman sebesar Rp 600.000, dalam urutan mana pun.
* [ ] Pengeluaran lama "Bayar kos dulu ke Riski" bisa diubah menjadi transfer ke Riski yang baru ditambahkan sesudahnya, dan saldonya ikut berubah. Bila Riski ditambahkan dengan utang sebelumnya sejak tanggal yang lebih baru, form memperingatkan bahwa utangnya tidak berubah.
* [ ] Membayar Rp 150.000 untuk utang Rp 100.000 menampilkan "Lebih Rp 50.000. Setelah ini Riski berutang ke kamu Rp 50.000." sebelum disimpan. Jadwal Otomatis yang akan melakukan hal yang sama menunggu di "Perlu dikonfirmasi".
* [ ] Dengan ikon mata tertutup tidak ada layar yang menyebut siapa berutang ke siapa, dan layarnya sama persis siapa pun yang berutang.
* [ ] Orang tidak pernah menjadi dompet bawaan, tidak dihitung sebagai dompet aktif, dan tidak memunculkan peringatan saldo negatif. Form pemasukan tidak menawarkannya.
* [ ] Kartu di Riwayat dan ringkasan PDF tetap pas dari saldo awal ke saldo akhir, dengan utang piutang di barisnya sendiri.
* [ ] Membuka transaksi lama dengan orang tidak memunculkan peringatan selama tidak diubah. Duplikat dari pembayaran terakhir bertanya dulu, karena utangnya sudah lunas.
* [ ] Orang, utangnya, dan "Bayar nanti" kembali setelah backup dan restore. Backup lama tanpa orang tetap bisa dipulihkan.

### 8.2 Metrik sukses (pemakaian pribadi)

- Mencatat transaksi minimal 25 dari 30 hari dalam bulan pertama.
- Selisih saldo aplikasi vs saldo nyata < 2% di akhir bulan.
- Rata-rata waktu mencatat satu transaksi < 10 detik.

### 8.3 Roadmap pengerjaan dengan coding agent

1. **Setup proyek:** Vite + React + TS + Tailwind + ESLint, bottom nav, routing, tema terang/gelap.
2. **Database:** skema Dexie (bagian 6.1), seed kategori default dan dompet Cash, fungsi `src/lib` beserta unit test.
3. **Transaksi:** sheet tambah/edit, keypad nominal, pilih kategori & dompet, transfer, hapus dengan Urungkan (FR-1).
4. **Beranda & riwayat:** saldo, ringkasan, daftar per hari, pencarian, filter (FR-4).
5. **Statistik:** tampilan mingguan dan bulanan, navigasi periode, drill-down ke riwayat (FR-5).
6. **PWA:** manifest, ikon, service worker, prompt install, `storage.persist()`. Deploy perdana ke Vercel dan mulai dipakai harian.
7. **Kategori & dompet:** kelola, arsip, sesuaikan saldo (FR-2, FR-3).
8. **Budget:** pengaturan, progress, peringatan, salin otomatis (FR-6).
9. **Transaksi rutin & reminder:** jadwal, catch-up, konfirmasi, pusat reminder, server Web Push (Vercel + web-push + cron), notifikasi uji, export `.ics` (FR-7, FR-8).
10. **Backup, PIN, dan poles:** backup/restore, CSV, PDF, kunci PIN, onboarding, status kosong, uji Lighthouse (FR-9, FR-10).

Tips: simpan PRD ini di repo sebagai `docs/PRD.md`, rangkum aturan penting di file instruksi coding agent, lalu beri instruksi per tahap dengan merujuk kode FR, misalnya "Kerjakan tahap 3 sesuai FR-1.1 sampai FR-1.8, tulis unit test untuk balance.ts".

### 8.4 Risiko dan mitigasi

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| Browser menghapus data (clear cache, Safari menghapus data situs yang tidak dibuka lama) | Semua catatan hilang | `storage.persist()`, pengingat backup 7 hari, PWA terpasang di homescreen |
| Notifikasi tidak muncul saat aplikasi tertutup | Reminder terlewat | Pusat reminder di aplikasi, export `.ics` ke kalender, server Web Push sejak rilis 1.0, cadangan alarm kalender harian, dua penjadwal dan percobaan ulang (FR-8.4), serta "Penjadwal terakhir jalan" (FR-8.12) |
| Ganti HP | Data tidak ikut pindah | Backup JSON lalu restore di HP baru |
| File backup dibuka orang lain | Semua transaksi terbaca | Password file backup (FR-9.7) |
| HP yang tidak terkunci dipegang orang lain | Isi aplikasi terlihat, atau PIN dicoba-coba | Kunci PIN dengan jeda setelah 5 kali salah, penutup di pemilih aplikasi (FR-10.2), ikon mata (FR-4.4) |
| Aplikasi atau Beranda gagal dibuka | Data ada, tetapi tidak bisa dijangkau | Layar masalah dengan "Muat ulang" dan "Simpan backup" (bagian 5.3) |
| Kode asing masuk ke halaman, misalnya lewat paket pihak ketiga | Data keuangan terkirim ke orang lain | Halaman hanya bisa terhubung ke servernya sendiri, dan skrip yang bukan bagian dari aplikasi tidak dijalankan (bagian 7.1) |
| Tabel CSV atau laporan PDF dibuka orang lain | Transaksi di file itu terbaca | Layar menyebut bahwa file ini tidak dilindungi password (FR-9.3) |
| Password file backup lupa, atau tidak pernah terlihat | File itu tidak bisa dibuka lagi | Peringatan, password baru yang tidak pernah disembunyikan, "Password sudah saya simpan", dan "Coba buka file ini" (FR-9.7) |
| Perhitungan tanggal dan zona waktu keliru | Chart dan saldo salah | Simpan tanggal lokal `YYYY-MM-DD`, uji unit untuk period.ts dan recurring.ts |
| Transaksi rutin dobel | Saldo salah | Index unik \[recurringId+occurrenceDate\] |

### 8.5 Keputusan

- **Nama aplikasi:** Money Tracker.
- **Kartu kredit:** diperlakukan sebagai utang sejak rilis 1.0 (FR-3.7).
- **Reminder:** notifikasi di perangkat wajib, sehingga server Web Push masuk rilis 1.0 (bagian 4.8); `.ics` hanya cadangan.
- **Identitas visual:** sudah dibuat di Google Stitch; screenshot hasilnya diberikan langsung ke coding agent sebagai acuan UI.

* **Pengguna:** pemakaian pribadi, tidak dipublikasikan di rilis 1.0.
* **Definisi sudah mencatat:** ada transaksi yang diinput manual hari itu, apa pun tanggal transaksinya. Mengubah transaksi lama tidak dihitung (FR-8.1).
* **Penamaan periode:** menurut bulan tanggal mulainya; dengan tanggal mulai 25, periode 25 Sep – 24 Okt disebut September (bagian 6.2).
* **Hari mulai minggu:** selalu Senin, tidak bisa diubah.
* **Saldo negatif:** diizinkan dengan peringatan (FR-3.9).
* **Utang piutang:** orang adalah jenis dompet tanpa tabel sendiri, jadi meminjamkan dan membayar kembali adalah transfer, bukan pengeluaran atau pemasukan (FR-11.1).
* **Refund:** jenis transaksi tersendiri yang mengurangi pengeluaran, bukan pemasukan (FR-1.9).

## 9. Aturan jika mockup berbeda dengan PRD

PRD ini adalah sumber kebenaran: bila mockup Google Stitch berbeda dengan PRD, yang dibangun adalah versi PRD. Mockup hanya acuan gaya visual dan tata letak; penyempurnaan UI dilakukan belakangan.

**Aturan umum untuk coding agent**

- Ambil dari mockup: palet warna, tipografi, jarak, bentuk kartu dan tombol, ikon, serta susunan elemen di tiap layar.
- Jangan membangun fitur, tombol, atau integrasi yang terlihat di mockup tetapi tidak ada di PRD. Hilangkan elemennya, jangan dibuat tombol mati.
- Semua angka, nama, tanggal, dan transaksi di mockup adalah data contoh. Jangan di-hardcode; semua tampilan diisi dari database lokal, dan layar kosong memakai status kosong (bagian 5.3).
- Tahun di mockup tercampur (2024, 2025, 2026); abaikan dan pakai tanggal perangkat.
- Bila ragu, ikuti kode FR di bagian 4.

**Perbedaan yang sudah diputuskan**

| Elemen di mockup | Layar | Yang dibangun sesuai PRD |
| --- | --- | --- |
| Tombol "Hubungkan Kalender" ke Google Calendar | Transaksi Rutin | Tombol "Tambahkan ke Kalender" yang mengunduh file `.ics` (FR-8.10), tanpa login Google |
| Backup ke Google Drive, "sinkron cloud", "Backup Data Cloud" | Lainnya, Pengaturan | Backup file JSON, tabel CSV, dan laporan PDF ke perangkat (FR-9); ganti semua teks "cloud" |
| "Terakhir sinkron", nomor rekening/telepon, label Payroll/Premier/Terverifikasi | Dompet | Hanya nama, tipe, warna, dan saldo hasil hitungan (FR-3); tidak ada koneksi bank atau e-wallet |
| Kartu visual bergaya kartu fisik (nomor, pemilik, EXP, logo Visa) | Detail kartu kredit | Kartu ringkas berisi nama dan warna dompet saja; aplikasi tidak menyimpan data kartu |
| Tombol "Blokir Sementara" | Detail kartu kredit | Dihapus; aplikasi tidak terhubung ke bank |
| Tombol "Ubah Limit" | Detail kartu kredit | Membuka form edit dompet untuk mengubah angka limit di aplikasi |
| Status "Pending" / "Tercatat" per transaksi, "Pembayaran Minimum", "Autodebet Status" | Detail kartu kredit | Dihapus; satu-satunya label transaksi adalah "Terjadwal" selama tanggalnya belum tiba (FR-1.10). Status tagihan hanya Lunas / Belum lunas / Lewat jatuh tempo (FR-3.7) |
| Label "Auto Debit BCA" / "Auto-debit GoPay" | Beranda, Transaksi Rutin | Diganti mode jadwal "Otomatis" atau "Konfirmasi" (FR-7.3) |
| "Kunci PIN & Biometrik", PIN 6 digit + fingerprint | Pengaturan | Kunci PIN 4–6 digit saja (FR-10.2) |
| Sapaan bernama ("Halo, Dimas", "Halo, Fajar") dan ikon profil di header | Beranda, Lainnya, semua header | Sapaan tanpa nama ("Halo 👋") dan ikon profil dihapus, karena aplikasi tanpa akun |
| Label paket "Gratis", nomor versi "v2.4.0 (Build 384)" | Lainnya, Pengaturan | Label paket dihapus; versi diambil dari `package.json` |
| Tab "Dompet" menggantikan "Statistik" di bottom nav | Dompet | Bottom nav selalu sama: Beranda, Riwayat, +, Statistik, Lainnya. Dompet dibuka dari Lainnya |
| Header "Beranda" di layar Statistik, Transaksi Rutin, dan Dompet | Beberapa layar | Judul header mengikuti nama layar yang sedang dibuka |
| Header "Tambah Transaksi" di layar Pengingat | Pusat Reminder | Judul "Pengingat" |
| Kartu "Wawasan Finansial", "Kondisi Finansial Prima/Sehat", badge "Sehat Finansial", "Surplus Sehat" | Beranda, Statistik, Dompet | Dihapus dari rilis 1.0 (tidak ada di PRD) |
| Tombol mikrofon di pencarian | Riwayat | Dihapus; pencarian teks saja (FR-4.3) |
| Toggle "Laporan Mingguan & Bulanan" | Pengaturan notifikasi | Dihapus dari rilis 1.0 |
| "Pusat Bantuan & FAQ" | Lainnya | Dihapus dari rilis 1.0 |
| Tombol "Mode Offline Siap", "Instan • 0 dtk", "Biaya Admin Rp 0 (Bebas Biaya)" | Tambah Transaksi (transfer) | Hanya kolom opsional biaya admin (FR-1.5); label status lainnya dihapus |
| Tombol cepat +10rb/+50rb/+100rb dan +100rb s.d. +1jt | Tambah Transaksi | Boleh dipakai: menambah nominal, sejalan dengan FR-1.3 |
| Target harian "≤ 100rb" di chart mingguan | Statistik mingguan | Ditampilkan hanya jika ada budget total; nilainya = budget total ÷ jumlah hari periode |
| Tombol share/export di Statistik dan Riwayat | Statistik, Riwayat | Membuka "Simpan data" untuk tanggal dan dompet yang sedang dilihat, sebagai CSV atau PDF (FR-9.3, FR-9.8) |
