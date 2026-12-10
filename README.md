# Peta Prospek 3PI · Mapping Cabang & Radius

Peta interaktif titik potensi 3PI (Prioritas, Pebisnis, Payroll, Individu) dengan dukungan **cabang manual** dan **setting titik & zona radius fleksibel**.

## Struktur File
- `index.html` — Struktur halaman utama
- `css/style.css` — Tampilan & layout
- `js/vendor/xlsx.full.min.js` — Library SheetJS untuk baca/tulis Excel
- `js/data.js` — Data publik OpenStreetMap & konfigurasi default
- `js/excel.js` — Pembuatan template Excel & parser upload status Mandiri
- `js/app.js` — Logika peta, cabang manual, radius fleksibel, validasi lapangan, & ekspor CSV

## Cara Menjalankan (tanpa `.html` di URL)
Dari folder root workspace (`Branch-X`):

```bash
npm start
```

Lalu buka di browser:
- `http://localhost:3000/`
- `http://localhost:3000/mapping-3pi`

(Keduanya dapat diakses langsung tanpa ekstensi `.html` di URL.)

## Fitur Utama
1. **Cabang Manual**: Tambah, edit, hapus, atau geser pin cabang manual di peta maupun lewat input koordinat (`lat, lon`).
2. **Titik & Ukuran Radius Fleksibel**:
   - Pilih pusat radius dari cabang bawaan, cabang manual, semua cabang (jarak terdekat), atau **titik radius bebas** langsung di peta.
   - Atur filter radius bebas (km/m atau tanpa batas `Semua`) dan ubah zona ring sesuka hati (termasuk fitur bagi 3 otomatis `÷3` dan `Zoom ke radius`).
3. **Update Status Mandiri via Excel**:
   - Download template Excel (`.xlsx`) berisi seluruh titik prospek dan panduan pengisian.
   - Upload Excel kembali untuk memperbarui status sudah/belum nasabah Mandiri, bank lain, tutup, skor, catatan, maupun menambah titik baru secara massal.

Sumber titik: OpenStreetMap (data publik). Jangan menulis nama/kontak nasabah perorangan di catatan peta.
