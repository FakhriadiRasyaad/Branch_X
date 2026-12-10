// Konfigurasi default Peta Prospek 3PI (data awal kosong, diisi manual atau via upload Excel)
const DEFAULT_BRANCHES = [];

const DEFAULT_RINGS = [1000, 2000, 3000];

const SEG = {
  "Payroll": { c: "#E0A100", lbl: "Payroll", pb: "Payroll-First" },
  "Pebisnis": { c: "#2F6FED", lbl: "Pebisnis", pb: "Merchant Aktif" },
  "Prioritas/Individu": { c: "#2E9E5B", lbl: "Perumahan (Prioritas/Individu)", pb: "Prioritas → RM Prioritas · Aktivasi" },
  "Individu": { c: "#0FA3B1", lbl: "Individu (komunitas, kos)", pb: "Aktivasi 7 Hari + MTR" },
  "Bank": { c: "#D64545", lbl: "Kantor bank", pb: "-" }
};

const STATUS = {
  "": "Belum dicek",
  "ada_belum": "Ada · belum nasabah",
  "ada_nasabah": "Ada · sudah nasabah Mandiri",
  "ada_lain": "Ada · pakai bank lain",
  "tidak_ada": "Tidak ada / tutup"
};

const KATS = [
  "Pabrik / gudang",
  "Kantor / perusahaan",
  "RS / klinik",
  "Sekolah / kampus",
  "Hotel / penginapan",
  "Instansi pemerintah",
  "Pasar",
  "Toko besar / grosir",
  "Toko / ritel",
  "F&B (resto/kafe)",
  "Jasa / bengkel / apotek / SPBU",
  "Kawasan niaga / ruko",
  "Perumahan / lingkungan",
  "Apartemen / kos",
  "Rumah ibadah (komunitas)"
];

const KAT2SEG = {
  "Pabrik / gudang": ["Payroll", 3],
  "Kantor / perusahaan": ["Payroll", 2],
  "RS / klinik": ["Payroll", 2],
  "Sekolah / kampus": ["Payroll", 2],
  "Hotel / penginapan": ["Payroll", 2],
  "Instansi pemerintah": ["Payroll", 2],
  "Pasar": ["Pebisnis", 3],
  "Toko besar / grosir": ["Pebisnis", 3],
  "Toko / ritel": ["Pebisnis", 1],
  "F&B (resto/kafe)": ["Pebisnis", 2],
  "Jasa / bengkel / apotek / SPBU": ["Pebisnis", 1],
  "Kawasan niaga / ruko": ["Pebisnis", 2],
  "Perumahan / lingkungan": ["Prioritas/Individu", 2],
  "Apartemen / kos": ["Individu", 2],
  "Rumah ibadah (komunitas)": ["Individu", 1]
};

const PTS = [];
