(() => {
  "use strict";

  const HEADER_ALIASES = {
    id: ["id", "id_titik", "point_id", "kode_titik"],
    nama: ["nama", "nama_tempat", "nama_usaha", "nama_prospek", "name", "tempat", "usaha"],
    seg: ["segmen_3pi", "segmen", "seg", "segment"],
    kat: ["kategori", "kat", "category"],
    alamat: ["alamat", "address"],
    lat: ["lat", "latitude", "lintang"],
    lon: ["lon", "lng", "long", "longitude", "bujur"],
    st: [
      "status_mandiri",
      "status",
      "status_lapangan",
      "status_nasabah",
      "sudah_mandiri",
      "mandiri",
      "nasabah_mandiri",
      "keterangan_mandiri"
    ],
    pot: ["skor_potensi", "potensi", "pot"],
    kem: ["skor_kemudahan", "kemudahan", "kem"],
    cat: ["catatan", "note", "notes", "ket", "keterangan"]
  };

  function normalizeHeader(h) {
    const key = String(h || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
    for (const [canon, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(key)) return canon;
    }
    return key;
  }

  function parseCoord(val) {
    if (val === null || val === undefined || val === "") return NaN;
    if (typeof val === "number") return val;
    const cleaned = String(val).trim().replace(",", ".");
    return parseFloat(cleaned);
  }

  function normalizeStatus(val) {
    if (val === null || val === undefined) return { ok: true, code: "" };
    const s = String(val).trim().toLowerCase();
    if (!s || s === "-" || s === "belum dicek" || s === "belum cek" || s === "unchecked" || s === "kosong") {
      return { ok: true, code: "" };
    }

    const closed = ["tidak_ada", "tidak ada / tutup", "tidak ada", "tutup", "closed", "nonaktif", "sudah tutup"];
    if (closed.includes(s)) return { ok: true, code: "tidak_ada" };

    const otherBank = [
      "ada_lain",
      "ada · pakai bank lain",
      "ada - pakai bank lain",
      "pakai bank lain",
      "bank lain",
      "kompetitor",
      "pesaing",
      "sudah bank lain",
      "bca",
      "bri",
      "bni",
      "cimb",
      "danamon",
      "permata",
      "panin",
      "ocbc",
      "bsi",
      "maybank",
      "mega",
      "btn"
    ];
    if (otherBank.includes(s)) return { ok: true, code: "ada_lain" };

    const notMandiri = [
      "ada_belum",
      "ada · belum nasabah",
      "ada - belum nasabah",
      "belum nasabah",
      "belum mandiri",
      "belum pakai mandiri",
      "belum menggunakan mandiri",
      "belum menggunakan",
      "belum pakai",
      "belum",
      "tidak",
      "no",
      "false",
      "0",
      "non mandiri",
      "non-mandiri",
      "prospek"
    ];
    if (notMandiri.includes(s)) return { ok: true, code: "ada_belum" };

    const yesMandiri = [
      "ada_nasabah",
      "ada · sudah nasabah mandiri",
      "ada - sudah nasabah mandiri",
      "sudah nasabah mandiri",
      "sudah nasabah",
      "nasabah mandiri",
      "sudah mandiri",
      "sudah pakai mandiri",
      "sudah menggunakan mandiri",
      "sudah menggunakan",
      "menggunakan mandiri",
      "pakai mandiri",
      "mandiri",
      "sudah",
      "ya",
      "yes",
      "true",
      "1",
      "existing"
    ];
    if (yesMandiri.includes(s)) return { ok: true, code: "ada_nasabah" };

    if (/tutup|tidak\s*ada/.test(s)) return { ok: true, code: "tidak_ada" };
    if (/bank\s*lain|kompetitor|pesaing/.test(s)) return { ok: true, code: "ada_lain" };
    if (/belum/.test(s)) return { ok: true, code: "ada_belum" };
    if (/sudah.*mandiri|nasabah.*mandiri|pakai\s*mandiri|menggunakan\s*mandiri/.test(s)) {
      return { ok: true, code: "ada_nasabah" };
    }

    return { ok: false, raw: String(val).trim() };
  }

  function normalizeCategory(rawKat, rawSeg, KATS, KAT2SEG, SEG) {
    const kText = String(rawKat || "").trim();
    const sText = String(rawSeg || "").trim();
    if (/^bank\s*mandiri/i.test(kText)) {
      return { kat: "Bank Mandiri (sendiri)", seg: "Bank", pot: 0 };
    }
    if (/^bank/i.test(sText) || /^bank\s*lain/i.test(kText)) {
      return { kat: "Bank lain (pesaing)", seg: "Bank", pot: 0 };
    }
    if (kText) {
      const exact = KATS.find((k) => k.toLowerCase() === kText.toLowerCase());
      if (exact) {
        const [seg, pot] = KAT2SEG[exact];
        return { kat: exact, seg, pot };
      }
      const partial = KATS.find((k) => k.toLowerCase().includes(kText.toLowerCase()) || kText.toLowerCase().includes(k.toLowerCase().split("/")[0].trim()));
      if (partial) {
        const [seg, pot] = KAT2SEG[partial];
        return { kat: partial, seg, pot };
      }
    }
    const matchedSeg = Object.keys(SEG).find((s) => s !== "Bank" && s.toLowerCase() === sText.toLowerCase());
    return {
      kat: "Toko / ritel",
      seg: matchedSeg || "Pebisnis",
      pot: 1
    };
  }

  function extractSheetRows(ws) {
    const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
    if (!matrix.length) return { headers: [], rows: [] };

    let headerIdx = 0;
    for (let i = 0; i < Math.min(10, matrix.length); i++) {
      const normCells = matrix[i].map(normalizeHeader);
      if (normCells.includes("id") || normCells.includes("nama")) {
        headerIdx = i;
        break;
      }
    }

    const rawHeaders = matrix[headerIdx];
    const headers = rawHeaders.map(normalizeHeader);
    const rows = [];

    for (let r = headerIdx + 1; r < matrix.length; r++) {
      const arr = matrix[r];
      const hasAny = arr.some((c) => String(c ?? "").trim() !== "");
      if (!hasAny) continue;
      const obj = { __rowNum: r + 1 };
      headers.forEach((h, idx) => {
        if (h) obj[h] = arr[idx];
      });
      rows.push(obj);
    }

    return { headers, rows };
  }

  const TEMPLATE_HEADERS = [
    "id",
    "nama",
    "segmen_3PI",
    "kategori",
    "alamat",
    "lat",
    "lon",
    "status_mandiri",
    "skor_potensi",
    "skor_kemudahan",
    "catatan"
  ];

  function buildTemplateWorkbook(allPtsList, effFn, STATUS, KATS, SEG) {
    const rows = allPtsList
      .filter((p) => p.seg !== "Bank")
      .map((p) => {
        const e = effFn(p);
        return {
          id: p.id,
          nama: p.nama,
          segmen_3PI: p.seg,
          kategori: p.kat,
          alamat: p.alamat || "",
          lat: p.lat,
          lon: p.lon,
          status_mandiri: STATUS[e.st] || "Belum dicek",
          skor_potensi: e.pot,
          skor_kemudahan: e.kem,
          catatan: e.cat || ""
        };
      });

    const wsData = rows.length
      ? XLSX.utils.json_to_sheet(rows, { header: TEMPLATE_HEADERS })
      : XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS]);
    wsData["!cols"] = [
      { wch: 10 }, // id
      { wch: 36 }, // nama
      { wch: 20 }, // segmen_3PI
      { wch: 28 }, // kategori
      { wch: 34 }, // alamat
      { wch: 12 }, // lat
      { wch: 12 }, // lon
      { wch: 28 }, // status_mandiri
      { wch: 13 }, // skor_potensi
      { wch: 15 }, // skor_kemudahan
      { wch: 34 }  // catatan
    ];

    const guideRows = [
      { Kolom: "id", Keterangan: "ID unik titik di peta (JANGAN diubah untuk titik yang sudah ada). Kosongkan jika ingin menambah titik baru.", Contoh_Nilai: "o0" },
      { Kolom: "nama", Keterangan: "Nama usaha / instansi / lokasi prospek (wajib diisi untuk titik baru).", Contoh_Nilai: "RS Sari Asih Karawaci" },
      { Kolom: "segmen_3PI", Keterangan: "Payroll / Pebisnis / Prioritas/Individu / Individu (otomatis terisi jika pakai kategori valid).", Contoh_Nilai: "Payroll" },
      { Kolom: "kategori", Keterangan: "Kategori tempat sesuai daftar di bawah.", Contoh_Nilai: "RS / klinik" },
      { Kolom: "alamat", Keterangan: "Alamat singkat (opsional).", Contoh_Nilai: "Jl. Imam Bonjol No. 38" },
      { Kolom: "lat", Keterangan: "Latitude titik (wajib untuk titik baru).", Contoh_Nilai: -6.179211 },
      { Kolom: "lon", Keterangan: "Longitude titik (wajib untuk titik baru).", Contoh_Nilai: 106.626121 },
      { Kolom: "status_mandiri", Keterangan: "Status penggunaan Mandiri — lihat pilihan valid di bawah.", Contoh_Nilai: "Sudah Mandiri" },
      { Kolom: "skor_potensi", Keterangan: "Angka 1 (kecil), 2 (menengah), atau 3 (besar / ≥50 karyawan).", Contoh_Nilai: 3 },
      { Kolom: "skor_kemudahan", Keterangan: "Angka 1–3. Otomatis jadi 3 jika status = Sudah Mandiri.", Contoh_Nilai: 3 },
      { Kolom: "catatan", Keterangan: "Catatan lapangan (jangan isi nama/kontak nasabah perorangan).", Contoh_Nilai: "Sudah payroll Mandiri" },
      { Kolom: "", Keterangan: "", Contoh_Nilai: "" },
      { Kolom: "PILIHAN STATUS MANDIRI", Keterangan: "Nilai yang langsung terbaca saat upload:", Contoh_Nilai: "" },
      { Kolom: "Sudah pakai Mandiri", Keterangan: "Ada · sudah nasabah Mandiri / Sudah Mandiri / Sudah / Ya / Mandiri", Contoh_Nilai: "Ada · sudah nasabah Mandiri" },
      { Kolom: "Belum pakai Mandiri", Keterangan: "Ada · belum nasabah / Belum Mandiri / Belum / Tidak / Prospek", Contoh_Nilai: "Ada · belum nasabah" },
      { Kolom: "Pakai bank lain", Keterangan: "Ada · pakai bank lain / Bank lain / BCA / BRI / BNI / Kompetitor", Contoh_Nilai: "Ada · pakai bank lain" },
      { Kolom: "Tutup / tidak ada", Keterangan: "Tidak ada / tutup / Tutup / Tidak ada", Contoh_Nilai: "Tidak ada / tutup" },
      { Kolom: "Belum dicek", Keterangan: "Belum dicek / kosongkan / -", Contoh_Nilai: "Belum dicek" },
      { Kolom: "", Keterangan: "", Contoh_Nilai: "" },
      { Kolom: "DAFTAR KATEGORI", Keterangan: KATS.join(" | "), Contoh_Nilai: Object.keys(SEG).filter((s) => s !== "Bank").join(" | ") }
    ];

    const wsGuide = XLSX.utils.json_to_sheet(guideRows);
    wsGuide["!cols"] = [{ wch: 24 }, { wch: 68 }, { wch: 30 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsData, "Data_Prospek");
    XLSX.utils.book_append_sheet(wb, wsGuide, "Panduan_Isi");
    return wb;
  }

  function processExcelWorkbook(wb, allPtsList, stObj, addList, havFn, KATS, KAT2SEG, SEG) {
    const targetSheetName =
      wb.SheetNames.find((n) => /data.?prospek/i.test(n)) ||
      wb.SheetNames.find((n) => !/panduan|guide|info/i.test(n)) ||
      wb.SheetNames[0];

    const ws = wb.Sheets[targetSheetName];
    const { headers, rows } = extractSheetRows(ws);

    const hasIdCol = headers.includes("id");
    const hasNameCol = headers.includes("nama");
    const hasStCol = headers.includes("st");
    const hasPotCol = headers.includes("pot");
    const hasKemCol = headers.includes("kem");
    const hasCatCol = headers.includes("cat");

    if (!hasIdCol && !hasNameCol) {
      throw new Error(`Sheet "${targetSheetName}" tidak memiliki kolom "id" atau "nama". Gunakan template Excel agar semua kolom terbaca.`);
    }

    const prospectPts = allPtsList.filter((p) => p.seg !== "Bank");
    const byId = new Map(allPtsList.map((p) => [String(p.id).trim(), p]));
    const byName = new Map();
    prospectPts.forEach((p) => {
      const k = p.nama.trim().toLowerCase();
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(p);
    });

    const summary = {
      sheetName: targetSheetName,
      totalRows: rows.length,
      updated: 0,
      added: 0,
      skipped: 0,
      byStatus: {
        ada_nasabah: 0,
        ada_belum: 0,
        ada_lain: 0,
        tidak_ada: 0,
        "": 0
      },
      warnings: []
    };

    rows.forEach((row, idx) => {
      const rowNum = row.__rowNum;
      const rawId = hasIdCol ? String(row.id ?? "").trim() : "";
      const rawName = hasNameCol ? String(row.nama ?? "").trim() : "";
      const lat = parseCoord(row.lat);
      const lon = parseCoord(row.lon);
      const hasCoords = isFinite(lat) && isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;

      // Validate status first if column exists
      let parsedSt = null;
      if (hasStCol) {
        parsedSt = normalizeStatus(row.st);
        if (!parsedSt.ok) {
          summary.warnings.push(`Baris ${rowNum} (${rawName || rawId || "tanpa nama"}): status "${parsedSt.raw}" tidak dikenali, dilewati.`);
          summary.skipped++;
          return;
        }
      }

      // Match existing point
      let target = null;
      if (rawId && rawId.toLowerCase() !== "baru" && byId.has(rawId)) {
        target = byId.get(rawId);
      } else if (rawName) {
        const candidates = byName.get(rawName.toLowerCase()) || [];
        if (candidates.length === 1) {
          target = candidates[0];
        } else if (candidates.length > 1) {
          if (hasCoords) {
            let best = null;
            let bestD = Infinity;
            for (const c of candidates) {
              const d = havFn(lat, lon, c.lat, c.lon);
              if (d < bestD) {
                bestD = d;
                best = c;
              }
            }
            if (best && bestD <= 500) target = best;
          }
          if (!target) {
            summary.warnings.push(`Baris ${rowNum} ("${rawName}"): ada ${candidates.length} titik bernama sama dan tidak ada ID/koordinat spesifik.`);
            summary.skipped++;
            return;
          }
        } else if (hasCoords) {
          // Fuzzy nearest match within 30m if name slightly changed without ID
          let nearest = null;
          let minD = Infinity;
          for (const p of prospectPts) {
            const d = havFn(lat, lon, p.lat, p.lon);
            if (d < minD) {
              minD = d;
              nearest = p;
            }
          }
          if (nearest && minD <= 30) target = nearest;
        }
      }

      const potNum = hasPotCol ? parseInt(row.pot, 10) : NaN;
      const kemNum = hasKemCol ? parseInt(row.kem, 10) : NaN;
      const catText = hasCatCol ? String(row.cat ?? "").trim() : null;

      if (!target) {
        if (rawName && hasCoords) {
          const { kat, seg, pot } = normalizeCategory(row.kat, row.seg, KATS, KAT2SEG, SEG);
          const customId = rawId && rawId.toLowerCase() !== "baru" ? rawId : "";
          const newId = customId && !byId.has(customId) ? customId : "t" + Date.now() + "_" + idx;
          const newPt = {
            id: newId,
            nama: rawName,
            seg,
            kat,
            pot: potNum >= 1 && potNum <= 3 ? potNum : pot,
            lat: +lat.toFixed(6),
            lon: +lon.toFixed(6),
            osm: "",
            alamat: String(row.alamat ?? "").trim(),
            dup: false
          };
          addList.push(newPt);
          byId.set(newId, newPt);
          if (!byName.has(rawName.toLowerCase())) byName.set(rawName.toLowerCase(), []);
          byName.get(rawName.toLowerCase()).push(newPt);
          target = newPt;
          summary.added++;
        } else {
          summary.warnings.push(`Baris ${rowNum} (${rawName || rawId || "kosong"}): tidak cocok dengan titik di peta dan koordinat lat/lon tidak lengkap.`);
          summary.skipped++;
          return;
        }
      } else {
        summary.updated++;
      }

      const prev = stObj[target.id] || {};
      const next = { ...prev };

      if (parsedSt) {
        next.st = parsedSt.code;
        summary.byStatus[parsedSt.code] = (summary.byStatus[parsedSt.code] || 0) + 1;
      }

      if (potNum >= 1 && potNum <= 3) {
        next.pot = String(potNum);
      }

      if (kemNum >= 1 && kemNum <= 3) {
        next.kem = String(kemNum);
      }

      if (parsedSt && parsedSt.code === "ada_nasabah" && (!next.kem || next.kem === "1")) {
        next.kem = "3";
      } else if (parsedSt && parsedSt.code !== "ada_nasabah" && prev.st === "ada_nasabah" && !(kemNum >= 1 && kemNum <= 3 && kemNum !== 3)) {
        next.kem = "1";
      }

      if (catText !== null) {
        next.cat = catText;
      }

      // Clean empty entry if completely unchecked and unmodified
      if (!next.st && !next.cat && (!next.pot || Number(next.pot) === target.pot) && (!next.kem || next.kem === "1")) {
        delete stObj[target.id];
      } else {
        stObj[target.id] = next;
      }
    });

    return summary;
  }

  window.ExcelHelper = {
    normalizeHeader,
    normalizeStatus,
    parseCoord,
    buildTemplateWorkbook,
    processExcelWorkbook
  };
})();
