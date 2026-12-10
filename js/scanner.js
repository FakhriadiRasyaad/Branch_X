(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ScanHelper = factory();
  }
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const OVERPASS_MIRRORS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter"
  ];

  const CUAN_MAP = {
    "Toko / ritel": "QRIS Livin' Merchant · EDC · Tabungan Bisnis / KUR",
    "F&B (resto/kafe)": "QRIS Livin' Merchant · EDC · Tabungan Bisnis / KUR",
    "Pasar": "Akuisisi Pedagang Massal (QRIS / EDC) · Cash Management · KUR",
    "Toko besar / grosir": "EDC · QRIS · Kopra / Cash Management · Modal Kerja",
    "Kawasan niaga / ruko": "Akuisisi Tenant (QRIS / EDC) · Giro / Tabungan Bisnis",
    "Jasa / bengkel / apotek / SPBU": "QRIS Livin' Merchant · EDC · Kredit Modal Kerja",
    "Pabrik / gudang": "Payroll Karyawan · Kopra / Cash Management · Kredit Korporasi",
    "Kantor / perusahaan": "Payroll Karyawan · Kopra / Giro · KSM & Kartu Kredit",
    "RS / klinik": "Payroll Nakes · EDC Kasir · Kopra / Cash Management",
    "Sekolah / kampus": "Payroll Guru/Dosen · Virtual Account SPP · Livin' Mahasiswa",
    "Hotel / penginapan": "Payroll Staf · EDC Resepsionis · Cash Management",
    "Instansi pemerintah": "Payroll Pegawai · Kartu Kredit Pemerintah · Giro",
    "Perumahan / lingkungan": "Livin' by Mandiri · KPR · Akuisisi Nasabah Prioritas",
    "Apartemen / kos": "Livin' by Mandiri · QRIS Pengelola · Tabungan & KSM",
    "Rumah ibadah (komunitas)": "QRIS Donasi Digital · Tabungan Komunitas",
    "Bank Mandiri (sendiri)": "Jaringan Bank Mandiri (Existing)",
    "Bank lain (pesaing)": "Kompetitor di sekitar radius"
  };

  const SHOP_LABELS = {
    convenience: "Minimarket / Warung",
    supermarket: "Supermarket",
    mall: "Mal / Pusat Belanja",
    department_store: "Department Store",
    bakery: "Toko Roti / Kue",
    clothes: "Toko Pakaian",
    shoes: "Toko Sepatu",
    electronics: "Toko Elektronik",
    mobile_phone: "Konter HP / Aksesoris",
    computer: "Toko Komputer",
    hardware: "Toko Bangunan / Alat",
    furniture: "Toko Furnitur",
    car: "Showroom Mobil",
    motorcycle: "Showroom / Dealer Motor",
    car_repair: "Bengkel Mobil",
    tyres: "Toko Ban / Servis",
    beauty: "Salon / Kecantikan",
    hairdresser: "Barbershop / Salon",
    laundry: "Laundry",
    optician: "Optik",
    chemist: "Toko Obat / Kosmetik",
    stationery: "ATK / Fotokopi",
    books: "Toko Buku",
    jewelry: "Toko Perhiasan / Emas",
    pet: "Pet Shop",
    florist: "Toko Bunga",
    wholesale: "Grosir",
    beverages: "Toko Minuman",
    kiosk: "Kios / Warung"
  };

  const AMENITY_LABELS = {
    restaurant: "Restoran / Rumah Makan",
    cafe: "Kafe / Kedai Kopi",
    fast_food: "Resto Cepat Saji",
    food_court: "Food Court / Pujasera",
    marketplace: "Pasar Rakyat / Tradisional",
    clinic: "Klinik Kesehatan",
    hospital: "Rumah Sakit",
    doctors: "Praktek Dokter",
    dentist: "Klinik Gigi",
    pharmacy: "Apotek",
    school: "Sekolah",
    college: "Akademi / Kampus",
    university: "Universitas",
    kindergarten: "TK / PAUD",
    fuel: "SPBU",
    bank: "Kantor Bank",
    place_of_worship: "Rumah Ibadah",
    coworking_space: "Coworking Space",
    townhall: "Kantor Pemerintahan",
    public_building: "Gedung Publik / Instansi"
  };

  function hav(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const p1 = (lat1 * Math.PI) / 180;
    const p2 = (lat2 * Math.PI) / 180;
    const dp = p2 - p1;
    const dl = ((lon2 - lon1) * Math.PI) / 180;
    const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  function buildOverpassQuery(lat, lon, radiusMeters) {
    const r = Math.max(50, Math.min(10000, Math.round(Number(radiusMeters) || 1000)));
    const la = Number(lat).toFixed(6);
    const lo = Number(lon).toFixed(6);
    return `[out:json][timeout:14];
(
  nw(around:${r},${la},${lo})[shop];
  nw(around:${r},${la},${lo})[amenity~"^(restaurant|cafe|fast_food|food_court|marketplace|clinic|hospital|doctors|dentist|pharmacy|school|college|university|kindergarten|fuel|bank|place_of_worship|coworking_space|townhall|public_building)$"];
  nw(around:${r},${la},${lo})[office];
  nw(around:${r},${la},${lo})[craft];
  nw(around:${r},${la},${lo})[industrial];
  nw(around:${r},${la},${lo})[tourism~"^(hotel|guest_house|hostel|motel|resort)$"];
  nw(around:${r},${la},${lo})[landuse~"^(residential|commercial|industrial|retail)$"][name];
  nw(around:${r},${la},${lo})[building~"^(apartments|industrial|warehouse|commercial)$"][name];
);
out center 250;`;
  }

  function formatAddress(tags) {
    const parts = [
      tags["addr:street"],
      tags["addr:housenumber"] ? "No. " + tags["addr:housenumber"] : "",
      tags["addr:suburb"] || tags["addr:village"],
      tags["addr:city"]
    ].filter(Boolean);
    return parts.join(", ");
  }

  function classifyOsmElement(el, centerLat, centerLon) {
    const tags = el.tags || {};
    const lat = el.lat ?? (el.center && el.center.lat);
    const lon = el.lon ?? (el.center && el.center.lon);
    if (!isFinite(lat) || !isFinite(lon)) return null;

    const shop = tags.shop || "";
    const amenity = tags.amenity || "";
    const office = tags.office || "";
    const craft = tags.craft || "";
    const tourism = tags.tourism || "";
    const industrial = tags.industrial || "";
    const landuse = tags.landuse || "";
    const building = tags.building || "";

    let seg = "Pebisnis";
    let kat = "Toko / ritel";
    let pot = 1;
    let jenis = "";

    if (amenity === "bank") {
      const n = (tags.name || tags.brand || tags.operator || "").toLowerCase();
      seg = "Bank";
      kat = n.includes("mandiri") ? "Bank Mandiri (sendiri)" : "Bank lain (pesaing)";
      pot = 0;
      jenis = "Kantor Bank";
    } else if (amenity === "marketplace") {
      seg = "Pebisnis";
      kat = "Pasar";
      pot = 3;
      jenis = AMENITY_LABELS.marketplace;
    } else if (["hospital", "clinic", "doctors", "dentist"].includes(amenity)) {
      seg = "Payroll";
      kat = "RS / klinik";
      pot = amenity === "hospital" ? 3 : 2;
      jenis = AMENITY_LABELS[amenity] || "RS / Klinik";
    } else if (["school", "college", "university", "kindergarten"].includes(amenity)) {
      seg = "Payroll";
      kat = "Sekolah / kampus";
      pot = amenity === "university" || amenity === "college" ? 3 : 2;
      jenis = AMENITY_LABELS[amenity] || "Sekolah / Kampus";
    } else if (["restaurant", "cafe", "fast_food", "food_court"].includes(amenity)) {
      seg = "Pebisnis";
      kat = "F&B (resto/kafe)";
      pot = 2;
      jenis = AMENITY_LABELS[amenity] || "Kuliner / F&B";
    } else if (["pharmacy", "fuel"].includes(amenity)) {
      seg = "Pebisnis";
      kat = "Jasa / bengkel / apotek / SPBU";
      pot = amenity === "fuel" ? 2 : 1;
      jenis = AMENITY_LABELS[amenity] || "Jasa / Apotek";
    } else if (amenity === "place_of_worship") {
      seg = "Individu";
      kat = "Rumah ibadah (komunitas)";
      pot = 1;
      jenis = AMENITY_LABELS.place_of_worship;
    } else if (["townhall", "public_building"].includes(amenity) || office === "government") {
      seg = "Payroll";
      kat = "Instansi pemerintah";
      pot = 2;
      jenis = "Instansi Pemerintah";
    } else if (office || amenity === "coworking_space") {
      seg = "Payroll";
      kat = "Kantor / perusahaan";
      pot = 2;
      jenis = office === "company" ? "Kantor Perusahaan" : `Kantor (${office || "coworking"})`;
    } else if (industrial || ["industrial", "warehouse"].includes(building) || landuse === "industrial") {
      seg = "Payroll";
      kat = "Pabrik / gudang";
      pot = 3;
      jenis = "Pabrik / Gudang";
    } else if (["hotel", "guest_house", "hostel", "motel", "resort"].includes(tourism)) {
      seg = "Payroll";
      kat = "Hotel / penginapan";
      pot = tourism === "hotel" || tourism === "resort" ? 3 : 2;
      jenis = "Hotel / Penginapan";
    } else if (shop) {
      if (["mall", "department_store", "supermarket", "wholesale", "car", "motorcycle"].includes(shop)) {
        seg = "Pebisnis";
        kat = "Toko besar / grosir";
        pot = 3;
      } else if (["car_repair", "tyres", "chemist", "optician", "beauty", "hairdresser", "laundry"].includes(shop)) {
        seg = "Pebisnis";
        kat = "Jasa / bengkel / apotek / SPBU";
        pot = 1;
      } else if (["bakery", "pastry", "coffee", "tea", "beverages"].includes(shop)) {
        seg = "Pebisnis";
        kat = "F&B (resto/kafe)";
        pot = 2;
      } else {
        seg = "Pebisnis";
        kat = "Toko / ritel";
        pot = 1;
      }
      jenis = SHOP_LABELS[shop] || `Toko (${shop.replace(/_/g, " ")})`;
    } else if (craft) {
      seg = "Pebisnis";
      kat = "Jasa / bengkel / apotek / SPBU";
      pot = 1;
      jenis = `UMKM / Jasa (${craft.replace(/_/g, " ")})`;
    } else if (landuse === "residential") {
      seg = "Prioritas/Individu";
      kat = "Perumahan / lingkungan";
      pot = 2;
      jenis = "Perumahan / Pemukiman";
    } else if (building === "apartments") {
      seg = "Individu";
      kat = "Apartemen / kos";
      pot = 2;
      jenis = "Apartemen / Hunian";
    } else if (["commercial", "retail"].includes(landuse) || ["commercial", "retail"].includes(building)) {
      seg = "Pebisnis";
      kat = "Kawasan niaga / ruko";
      pot = 2;
      jenis = "Kawasan Niaga / Ruko";
    } else {
      return null;
    }

    const nama = (tags.name || tags.brand || tags.operator || jenis || "Lokasi Potensial").trim();
    const dist = Math.round(hav(centerLat, centerLon, lat, lon));

    return {
      osmId: `${el.type}/${el.id}`,
      osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
      nama,
      jenis,
      seg,
      kat,
      pot,
      cuan: CUAN_MAP[kat] || "QRIS Livin' Merchant · Tabungan Bisnis",
      alamat: formatAddress(tags),
      lat: +Number(lat).toFixed(6),
      lon: +Number(lon).toFixed(6),
      dist
    };
  }

  function classifyElements(elements, centerLat, centerLon, maxRadiusMeters) {
    const seen = new Set();
    const items = [];
    const maxR = Math.max(50, Number(maxRadiusMeters) || 1000);

    for (const el of elements || []) {
      const item = classifyOsmElement(el, centerLat, centerLon);
      if (!item) continue;
      if (item.dist > maxR) continue;
      if (seen.has(item.osmId)) continue;
      seen.add(item.osmId);
      items.push(item);
    }

    items.sort((a, b) => a.dist - b.dist || a.nama.localeCompare(b.nama));
    return items;
  }

  async function scanDirectOverpass(lat, lon, radiusMeters) {
    const q = buildOverpassQuery(lat, lon, radiusMeters);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 18000);
    try {
      const result = await Promise.any(
        OVERPASS_MIRRORS.map(async (url) => {
          const r = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: "data=" + encodeURIComponent(q),
            signal: ac.signal
          });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const j = await r.json();
          if (!Array.isArray(j.elements)) throw new Error("Invalid Overpass response");
          return { url, elements: j.elements };
        })
      );
      ac.abort();
      const items = classifyElements(result.elements, lat, lon, radiusMeters);
      return { ok: true, source: result.url, radius: radiusMeters, count: items.length, items };
    } finally {
      clearTimeout(timer);
    }
  }

  async function scanArea(lat, lon, radiusMeters) {
    const r = Math.max(50, Math.min(10000, Math.round(Number(radiusMeters) || 1000)));
    try {
      const resp = await fetch(`/api/scan?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&radius=${r}`);
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.ok) return data;
      }
    } catch {
      // Fallback to direct Overpass if local backend /api/scan is unavailable
    }
    return scanDirectOverpass(lat, lon, r);
  }

  return {
    CUAN_MAP,
    OVERPASS_MIRRORS,
    buildOverpassQuery,
    classifyOsmElement,
    classifyElements,
    scanArea
  };
});
