# IKSPI KERASAKTI – Starter Login & Dashboard

Paket ini adalah fondasi aplikasi web responsif: halaman login username/password, dashboard berbasis peran, navigasi sesuai peran, koneksi Supabase, dan skema database dengan Row Level Security (RLS).

## Status
Ini **belum aplikasi online siap pakai**. Anda masih perlu membuat proyek Supabase, menjalankan SQL, mengisi URL dan anon key, membuat akun awal, menguji kebijakan akses, dan memasang hosting. Jangan masukkan data anggota atau transaksi sungguhan sebelum seluruh langkah tersebut selesai dan diuji.

## A. Siapkan database online
1. Buka https://supabase.com lalu buat akun/proyek baru.
2. Di proyek, buka **SQL Editor**.
3. Buka file `supabase/schema.sql` dari paket ini, salin seluruh isinya, lalu jalankan sekali di SQL Editor.
4. Di **Project Settings → API**, salin Project URL dan anon/public key.
5. Buka `src/supabase.js`, lalu ganti `ISI_PROJECT_URL_ANDA` dan `ISI_ANON_PUBLIC_KEY_ANDA`.

## B. Jalankan di komputer
1. Instal Node.js versi LTS dari https://nodejs.org.
2. Ekstrak ZIP ini.
3. Buka terminal di folder hasil ekstrak.
4. Jalankan `npm install` kemudian `npm run dev`.
5. Buka alamat lokal yang ditampilkan Vite.

## C. Buat akun admin pertama
Supabase Auth standar menggunakan email. Starter ini memetakan username menjadi email internal `username@ikspi.local`, sehingga anggota tetap mengetik username.

1. Di Supabase buka **Authentication → Users → Add user**.
2. Buat pengguna dengan email misalnya `adminpusat@ikspi.local` dan password sementara.
3. Salin User UID yang dibuat.
4. Di SQL Editor jalankan (ganti UUID dan nama):

```sql
insert into public.profiles (id, username, full_name, role, is_active)
values ('UUID-DARI-AUTH-USERS', 'adminpusat', 'Admin Pusat', 'admin_pusat', true);
```

Akun pertama ini hanya contoh untuk menyiapkan akses pusat. Akun anggota/ranting berikutnya perlu dibuat melalui proses server/admin yang aman. Jangan pernah menaruh `service_role` key di aplikasi browser.

## Peran
- `ketua_pusat`: akses seluruh lokasi dan pengelolaan pusat.
- `admin_pusat`: administrasi seluruh lokasi.
- `pengurus_lokasi`: pengelolaan lokasi sendiri.
- `pelatih`: anggota, jadwal, dan absensi lokasi sendiri.
- `bendahara`: kas dan pembayaran lokasi sendiri.
- `anggota`: melihat informasi milik sendiri.

## Catatan teknis penting
- Login menggunakan Supabase Auth; username dipetakan ke alamat email internal `@ikspi.local`.
- RLS di database membatasi akses berdasarkan peran dan lokasi. Kebijakan ini adalah fondasi awal dan harus ditinjau serta diuji sebelum produksi.
- Skema menyimpan kas Rp2.000 per pertemuan, tetapi otomatisasi pembuatan tagihan untuk seluruh anggota utama per lokasi, pembayaran cicilan yang memperbarui saldo, dan audit trigger masih menjadi tahap implementasi berikutnya.
- Akun tidak boleh dibuat dari browser memakai `service_role`. Untuk fitur pembuatan akun, diperlukan Edge Function/server dengan pemeriksaan hak akses.
