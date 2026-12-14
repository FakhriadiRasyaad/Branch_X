(() => {
  "use strict";

  const LS_S = "mapan-peta-status-v1";
  const LS_A = "mapan-peta-tambah-v1";
  const LS_B = "mapan-peta-cabang-v1";
  const LS_CFG = "mapan-peta-config-v1";
  const LS_ONBOARD = "mapan-peta-onboarding-hide-v1";
  const DEFAULT_VIEW = [-6.1805453, 106.6226371];

  let ST = loadJson(LS_S, {});
  let ADD = loadJson(LS_A, []);
  let MANUAL_BRANCHES = loadJson(LS_B, []);
  let CFG = loadConfig();

  const F = {
    seg: Object.fromEntries(Object.keys(SEG).map((s) => [s, true]))
  };

  let mapMode = null; // null | "add-point" | "pick-branch" | "pick-radius"
  let editingBranchId = null;
  let customRadOpen = ![1000, 2000, 3000].includes(CFG.rad);
  let obStep = 0;
  let toastTimer = null;

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function loadConfig() {
    const saved = loadJson(LS_CFG, null);
    const firstBranch = DEFAULT_BRANCHES[0] || MANUAL_BRANCHES[0] || null;
    const defLat = firstBranch ? firstBranch.lat : DEFAULT_VIEW[0];
    const defLon = firstBranch ? firstBranch.lon : DEFAULT_VIEW[1];
    const base = {
      centerId: firstBranch ? firstBranch.id : "_none",
      customCenter: { nama: "Titik Radius Custom", lat: defLat, lon: defLon },
      rings: [...DEFAULT_RINGS],
      rad: 3000,
      radUnit: "km",
      showRings: true,
      ringUnit: "km"
    };
    if (!saved || typeof saved !== "object") return base;
    return {
      centerId: saved.centerId || base.centerId,
      customCenter: saved.customCenter && isFinite(saved.customCenter.lat) && isFinite(saved.customCenter.lon)
        ? saved.customCenter
        : base.customCenter,
      rings: Array.isArray(saved.rings) ? sanitizeRings(saved.rings, true) : base.rings,
      rad: saved.rad === null || saved.rad === Infinity ? Infinity : (Number(saved.rad) > 0 ? Number(saved.rad) : base.rad),
      radUnit: saved.radUnit === "m" ? "m" : "km",
      showRings: saved.showRings !== false,
      ringUnit: saved.ringUnit === "m" ? "m" : "km"
    };
  }

  function saveAll() {
    // Simpan setiap bagian secara aman. Jika storage penuh/diblokir,
    // proses render tetap boleh berjalan dan pengguna mendapat peringatan.
    try {
      localStorage.setItem(LS_S, JSON.stringify(ST));
      localStorage.setItem(LS_A, JSON.stringify(ADD));
      localStorage.setItem(LS_B, JSON.stringify(MANUAL_BRANCHES));
      localStorage.setItem(LS_CFG, JSON.stringify({
        ...CFG,
        rad: CFG.rad === Infinity ? null : CFG.rad
      }));
      return true;
    } catch (err) {
      console.error('[Peta Prospek] Gagal menyimpan ke localStorage:', err);
      showToast('Titik tampil, tetapi gagal disimpan permanen di browser. Periksa penyimpanan browser.', 'warn');
      return false;
    }
  }

  function sanitizeRings(arr, allowEmpty = false) {
    const clean = [...new Set(
      arr.map((n) => Math.round(Number(n))).filter((n) => isFinite(n) && n >= 25 && n <= 200000)
    )].sort((a, b) => a - b);
    if (clean.length) return clean.slice(0, 6);
    return allowEmpty ? [] : [...DEFAULT_RINGS];
  }

  function hav(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const p1 = (lat1 * Math.PI) / 180;
    const p2 = (lat2 * Math.PI) / 180;
    const dp = p2 - p1;
    const dl = ((lon2 - lon1) * Math.PI) / 180;
    const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  function fmtDist(m) {
    if (m < 1000) return `${Math.round(m)} m`;
    const km = +(m / 1000).toFixed(2);
    return `${km} km`;
  }

  function esc(t) {
    return String(t ?? "").replace(/[&<>"]/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;"
    }[c]));
  }

  function allBranches() {
    return DEFAULT_BRANCHES.concat(MANUAL_BRANCHES);
  }

  function branchCentersOnly() {
    return allBranches().filter((b) => b.tipe === "cabang");
  }

  function activeCenters() {
    if (CFG.centerId === "_none") {
      return [];
    }
    if (CFG.centerId === "_all_branches") {
      return branchCentersOnly();
    }
    if (CFG.centerId === "_custom") {
      return [{
        id: "_custom",
        nama: CFG.customCenter.nama || "Titik Radius Custom",
        lat: CFG.customCenter.lat,
        lon: CFG.customCenter.lon,
        tipe: "custom"
      }];
    }
    const found = allBranches().find((b) => b.id === CFG.centerId);
    if (found) return [found];
    const fallback = allBranches()[0];
    if (fallback) {
      CFG.centerId = fallback.id;
      return [fallback];
    }
    CFG.centerId = "_none";
    return [];
  }

  function calcDist(p) {
    const centers = activeCenters();
    if (!centers.length) {
      return { dist: null, centerName: "-" };
    }
    let best = Infinity;
    let bestName = centers[0].nama;
    for (const c of centers) {
      const d = hav(c.lat, c.lon, p.lat, p.lon);
      if (d < best) {
        best = d;
        bestName = c.nama;
      }
    }
    return { dist: Math.round(best), centerName: bestName };
  }

  function sortedRings() {
    const custom = sanitizeRings(CFG.rings, true);
    if (custom.length) return custom;
    if (isFinite(CFG.rad)) return [Math.round(CFG.rad)];
    return [...DEFAULT_RINGS];
  }

  function ringLabels() {
    const rs = sortedRings();
    return rs.map((r, i) => (i === 0 ? `≤${fmtDist(r)}` : `${fmtDist(rs[i - 1])}–${fmtDist(r)}`));
  }

  function ring(d) {
    if (d === null || !isFinite(d)) return "-";
    const rs = sortedRings();
    for (let i = 0; i < rs.length; i++) {
      if (d <= rs[i]) {
        return i === 0 ? `≤${fmtDist(rs[i])}` : `${fmtDist(rs[i - 1])}–${fmtDist(rs[i])}`;
      }
    }
    return `>${fmtDist(rs[rs.length - 1])}`;
  }

  function sj(d) {
    if (d === null || !isFinite(d)) return 0;
    const rs = sortedRings();
    const idx = rs.findIndex((r) => d <= r);
    if (idx === -1) return 0;
    if (rs.length === 1) return 3;
    if (rs.length === 2) return idx === 0 ? 3 : 2;
    if (rs.length === 3) return 3 - idx;
    return Math.max(1, Math.round(3 - (idx / (rs.length - 1)) * 2));
  }

  function allPts() {
    return PTS.concat(ADD.map((a) => Object.assign({ tambahan: true }, a)));
  }

  function eff(p) {
    const s = ST[p.id] || {};
    const { dist, centerName } = calcDist(p);
    const pot = +(s.pot || p.pot);
    const kem = +(s.kem || 1);
    const jr = sj(dist);
    return {
      pot,
      kem,
      jr,
      dist,
      centerName,
      tot: p.seg === "Bank" ? 0 : pot + kem + jr,
      st: s.st || "",
      cat: s.cat || ""
    };
  }

  // --- Map Initialization ---
  const initCenter = activeCenters()[0];
  const map = L.map("map", { zoomControl: true }).setView(
    initCenter ? [initCenter.lat, initCenter.lon] : DEFAULT_VIEW,
    14
  );
  const TILE = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  const ATT = "&copy; OpenStreetMap contributors";
  const light = L.tileLayer(TILE, { maxZoom: 19, attribution: ATT, className: "tl-muted" }).addTo(map);
  const osm = L.tileLayer(TILE, { maxZoom: 19, attribution: ATT });
  L.control.layers({ "Peta pudar (titik lebih jelas)": light, "Peta warna asli": osm }, null, { position: "topright" }).addTo(map);
  L.control.scale({ imperial: false }).addTo(map);

  const legend = L.control({ position: "bottomright" });
  legend.onAdd = () => {
    const d = L.DomUtil.create("div", "legend");
    d.innerHTML =
      `<div class="legend-head">
        <span>Legenda Peta</span>
        <button type="button" class="legend-toggle" title="Minimize / Maximize legenda">−</button>
      </div>
      <div class="legend-body">` +
      Object.keys(SEG)
        .filter((s) => s !== "Bank")
        .map((s) => `<span class="dot" style="background:${SEG[s].c}"></span> ${SEG[s].lbl}`)
        .join("<br>") +
      `<br><span class="sq" style="background:#D64545"></span> Bank lain &nbsp;<span class="sq" style="background:#0B2F5B"></span> Mandiri<br>` +
      `<span class="dot" style="background:#F2B705;border:2px solid #0B2F5B"></span> Cabang / pusat aktif<br>` +
      `<span class="dot" style="background:#fff;border:2px dashed #6D28D9"></span> Hasil scan baru<br>` +
      `<span style="font-size:10.5px;color:#64748B">Ukuran = skor · garis tebal = sudah dicek</span></div>`;

    if (L.DomEvent) {
      L.DomEvent.disableClickPropagation(d);
      L.DomEvent.disableScrollPropagation(d);
    }
    const toggleBtn = d.querySelector(".legend-toggle");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        const collapsed = d.classList.toggle("collapsed");
        toggleBtn.textContent = collapsed ? "+" : "−";
      });
    }
    return d;
  };
  legend.addTo(map);

  const ringsLayer = L.layerGroup().addTo(map);
  const centerLayer = L.layerGroup().addTo(map);
  const scanLayer = L.layerGroup().addTo(map);
  const layer = L.layerGroup().addTo(map);
  const markers = {};
  const scanMarkers = {};
  let scanResults = [];

  function starIcon(color, size, ringColor = "#0B2F5B") {
    return L.divIcon({
      className: "",
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      html: `<div style="width:${size}px;height:${size}px;background:${color};border:3px solid #fff;border-radius:50%;box-shadow:0 0 0 2px ${ringColor},0 2px 6px rgba(0,0,0,.4)"></div>`
    });
  }

  function renderCentersAndRings() {
    ringsLayer.clearLayers();
    centerLayer.clearLayers();

    const actives = activeCenters();
    const activeIds = new Set(actives.map((c) => c.id));
    const rs = sortedRings();

    // Render all branches as markers
    allBranches().forEach((b) => {
      const isAct = activeIds.has(b.id);
      const isBranch = b.tipe === "cabang";
      const color = isBranch ? (isAct ? "#F2B705" : "#F8D35C") : (isAct ? "#0FA3B1" : "#9AA6B8");
      const size = isAct ? 22 : (isBranch ? 16 : 14);
      const marker = L.marker([b.lat, b.lon], {
        icon: starIcon(color, size, isAct ? "#0B2F5B" : "#5A6170"),
        zIndexOffset: isAct ? 1000 : 700,
        draggable: !b.bawaan
      }).addTo(centerLayer);

      marker.bindTooltip(
        `${b.nama}${b.bawaan ? "" : " (manual)"}${isAct ? " ★" : ""}`,
        { direction: "top", offset: [0, -10] }
      );

      marker.bindPopup(() => {
        const ptsCount = allPts().filter((p) => p.seg !== "Bank" && hav(b.lat, b.lon, p.lat, p.lon) <= (CFG.rad === Infinity ? 1e9 : CFG.rad)).length;
        return `<div class="pop">
          <b class="t">${esc(b.nama)}</b>
          <div class="meta">${isBranch ? "Cabang" : "Titik alternatif"}${b.kode ? " · Kode " + esc(b.kode) : ""}${b.bawaan ? "" : " · Manual"}<br>
          ${b.lat.toFixed(6)}, ${b.lon.toFixed(6)}<br>
          ${ptsCount} titik prospek dalam radius filter${b.catatan ? "<br>" + esc(b.catatan) : ""}</div>
          <div class="btns">
            <button class="btn sm" data-set-center="${esc(b.id)}">Jadikan pusat radius</button>
            ${!b.bawaan ? `<button class="btn o sm" data-edit-branch="${esc(b.id)}">Edit</button><button class="btn danger sm" data-del-branch="${esc(b.id)}">Hapus</button>` : ""}
          </div>
          ${!b.bawaan ? `<div class="note" style="margin-top:4px">Tip: pin cabang manual bisa digeser langsung di peta.</div>` : ""}
        </div>`;
      }, { minWidth: 230 });

      if (!b.bawaan) {
        marker.on("dragend", (ev) => {
          const ll = ev.target.getLatLng();
          b.lat = +ll.lat.toFixed(6);
          b.lon = +ll.lng.toFixed(6);
          saveAll();
          refreshAll();
        });
      }
    });

    // Render draggable custom radius center pin when active
    if (CFG.centerId === "_custom") {
      const c = CFG.customCenter;
      const cm = L.marker([c.lat, c.lon], {
        icon: starIcon("#0FA3B1", 22, "#0B2F5B"),
        zIndexOffset: 1100,
        draggable: true
      }).addTo(centerLayer);

      cm.bindTooltip("Titik Radius Custom (geser untuk memindahkan)", { direction: "top", offset: [0, -12] });
      cm.bindPopup(() => `<div class="pop">
        <b class="t">${esc(c.nama || "Titik Radius Custom")}</b>
        <div class="meta">${c.lat.toFixed(6)}, ${c.lon.toFixed(6)}</div>
        <div class="btns">
          <button class="btn sm" id="pop-save-as-branch">Jadikan Cabang Manual</button>
        </div>
      </div>`);

      cm.on("dragend", (ev) => {
        const ll = ev.target.getLatLng();
        CFG.customCenter.lat = +ll.lat.toFixed(6);
        CFG.customCenter.lon = +ll.lng.toFixed(6);
        saveAll();
        refreshAll();
      });
    }

    // Draw radius rings
    if (CFG.showRings) {
      actives.forEach((c) => {
        const strokeColor = c.id === "_custom" ? "#0FA3B1" : (c.tipe === "alternatif" ? "#7D8798" : "#0B2F5B");
        rs.forEach((r) => {
          L.circle([c.lat, c.lon], {
            radius: r,
            color: strokeColor,
            weight: 1.5,
            fill: false,
            dashArray: "6 5",
            interactive: false
          }).addTo(ringsLayer);
          const lat = c.lat + r / 111320;
          L.tooltip({ permanent: true, direction: "center", className: "ringlbl" })
            .setLatLng([lat, c.lon])
            .setContent(fmtDist(r))
            .addTo(ringsLayer);
        });

        // Highlight exact filter radius if custom (not matching any ring)
        if (isFinite(CFG.rad) && !rs.includes(CFG.rad)) {
          L.circle([c.lat, c.lon], {
            radius: CFG.rad,
            color: "#F2B705",
            weight: 2,
            fill: true,
            fillColor: "#F2B705",
            fillOpacity: 0.04,
            dashArray: "3 4",
            interactive: false
          }).addTo(ringsLayer);
          const lat = c.lat + CFG.rad / 111320;
          L.tooltip({ permanent: true, direction: "center", className: "ringlbl" })
            .setLatLng([lat, c.lon])
            .setContent(`Filter ${fmtDist(CFG.rad)}`)
            .addTo(ringsLayer);
        }
      });
    }
  }

  // --- UI Builders ---
  function renderHeader() {
    const titleEl = document.getElementById("app-title");
    const actives = activeCenters();
    if (!actives.length) {
      titleEl.textContent = "Peta Prospek 3PI · Mode Kosong / Bebas";
    } else if (CFG.centerId === "_all_branches") {
      titleEl.textContent = `Peta Prospek 3PI · Semua Cabang (${branchCentersOnly().length})`;
    } else if (CFG.centerId === "_custom") {
      titleEl.textContent = `Peta Prospek 3PI · ${CFG.customCenter.nama || "Titik Radius Custom"}`;
    } else {
      titleEl.textContent = `Peta Prospek 3PI · ${actives[0].nama}`;
    }
  }

  function renderBranchControls() {
    const sel = document.getElementById("center");
    const branches = allBranches();
    const opts = [
      ...branches.map((b) => ({
        v: b.id,
        t: `${b.nama}${b.bawaan ? "" : " (Manual)"}`
      })),
      ...(branchCentersOnly().length
        ? [{ v: "_all_branches", t: `Semua cabang (${branchCentersOnly().length} titik · jarak terdekat)` }]
        : []),
      { v: "_custom", t: "Titik radius bebas (custom di peta)" },
      ...(!branches.length ? [{ v: "_none", t: "(Belum ada cabang — tambah manual)" }] : [])
    ];
    sel.innerHTML = opts.map((o) => `<option value="${esc(o.v)}">${esc(o.t)}</option>`).join("");
    sel.value = opts.some((o) => o.v === CFG.centerId) ? CFG.centerId : opts[0].v;

    const customInfo = document.getElementById("custom-radius-info");
    if (CFG.centerId === "_custom") {
      customInfo.classList.remove("hidden");
      customInfo.innerHTML = `
        <div><b>Titik Radius Custom:</b> ${CFG.customCenter.lat.toFixed(6)}, ${CFG.customCenter.lon.toFixed(6)}</div>
        <div class="note" style="margin:3px 0 5px">Geser pin biru-tosca di peta atau klik "Set titik radius di peta" untuk pindah lokasi.</div>
        <button class="btn sm" id="promote-custom-btn">+ Simpan jadi Cabang Manual</button>
      `;
      document.getElementById("promote-custom-btn").onclick = () => openBranchModal(null, CFG.customCenter.lat, CFG.customCenter.lon);
    } else {
      customInfo.classList.add("hidden");
    }

    const listEl = document.getElementById("branch-list");
    listEl.innerHTML = branches.length
      ? branches.map((b) => {
        const isAct = CFG.centerId === b.id || (CFG.centerId === "_all_branches" && b.tipe === "cabang");
        return `<div class="br-item ${isAct ? "active" : ""}">
            <div class="br-main" data-focus-branch="${esc(b.id)}">
              <div class="br-name">${esc(b.nama)}${b.bawaan ? "" : '<span class="br-tag">Manual</span>'}</div>
              <div class="br-meta">${b.tipe === "cabang" ? "Cabang" : "Alternatif"} · ${b.lat.toFixed(5)}, ${b.lon.toFixed(5)}</div>
            </div>
            <div class="br-actions">
              ${!b.bawaan ? `<button class="btn o sm" data-edit-branch="${esc(b.id)}" title="Edit cabang">✎</button>` : ""}
              ${!b.bawaan ? `<button class="btn danger sm" data-del-branch="${esc(b.id)}" title="Hapus cabang">×</button>` : ""}
            </div>
          </div>`;
      }).join("")
      : '<div class="note" style="padding:7px">Belum ada cabang. Klik <b>+ Tambah cabang manual</b> atau <b>Set titik radius di peta</b>.</div>';
  }

  function renderRadiusControls() {
    const rawRings = sanitizeRings(CFG.rings, true);
    const rs = sortedRings();
    const isPreset = !customRadOpen && [1000, 2000, 3000].includes(CFG.rad);

    document.querySelectorAll("#rad-seg .seg-btn").forEach((btn) => {
      const r = btn.dataset.r;
      const active = r === "custom" ? !isPreset : (isPreset && Number(r) === CFG.rad);
      btn.classList.toggle("active", active);
    });

    document.getElementById("rad-custom-panel").classList.toggle("hidden", isPreset);
    const allBtn = document.getElementById("rad-all-btn");
    if (allBtn) allBtn.classList.toggle("on", CFG.rad === Infinity);

    const maxSlider = Math.max(25000, rs[rs.length - 1] * 2, isFinite(CFG.rad) ? CFG.rad : 0);
    const slider = document.getElementById("radslider");
    const input = document.getElementById("radinput");
    const radUnitSel = document.getElementById("rad-unit");
    slider.max = String(maxSlider);
    radUnitSel.value = CFG.radUnit;

    if (CFG.rad === Infinity) {
      slider.value = String(maxSlider);
      input.value = "";
      input.placeholder = "Semua";
    } else {
      slider.value = String(CFG.rad);
      input.value = CFG.radUnit === "km" ? String(+(CFG.rad / 1000).toFixed(3)) : String(CFG.rad);
      input.placeholder = CFG.radUnit === "km" ? "km" : "m";
    }

    const unitSel = document.getElementById("ring-unit");
    unitSel.value = CFG.ringUnit;
    document.getElementById("rings-input").value = rawRings
      .map((r) => (CFG.ringUnit === "km" ? +(r / 1000).toFixed(3) : r))
      .join(", ");
    document.getElementById("show-rings").checked = CFG.showRings;
  }

  // --- Tabs, Toast & Onboarding ---
  function switchTab(tabName) {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const active = b.dataset.tab === tabName;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === "tab-" + tabName);
    });
  }

  function showToast(message, type = "ok") {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = message;
    el.className = `toast ${type}`;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add("hidden");
    }, 3400);
  }

  function renderOnboardingStep(step) {
    obStep = Math.max(0, Math.min(2, step));
    document.querySelectorAll("[data-ob-step]").forEach((el) => {
      el.classList.toggle("hidden", Number(el.dataset.obStep) !== obStep);
    });
    document.querySelectorAll("#ob-dots .ob-dot").forEach((dot) => {
      const s = Number(dot.dataset.step);
      dot.classList.toggle("active", s === obStep);
      dot.classList.toggle("done", s < obStep);
    });
    document.getElementById("ob-prev").classList.toggle("hidden", obStep === 0);
    document.getElementById("ob-next").classList.toggle("hidden", obStep === 2);
    document.getElementById("ob-start").classList.toggle("hidden", obStep !== 2);
  }

  function openOnboarding(step = 0) {
    document.getElementById("ob-dont-show").checked = localStorage.getItem(LS_ONBOARD) === "1";
    renderOnboardingStep(step);
    document.getElementById("onboarding-modal").classList.remove("hidden");
  }

  function closeOnboarding() {
    const hide = document.getElementById("ob-dont-show").checked;
    if (hide) {
      localStorage.setItem(LS_ONBOARD, "1");
    } else {
      localStorage.removeItem(LS_ONBOARD);
    }
    document.getElementById("onboarding-modal").classList.add("hidden");
  }

  function fitMapToRadius() {
    const centers = activeCenters();
    const radM = isFinite(CFG.rad) ? CFG.rad : sortedRings()[sortedRings().length - 1];
    if (centers.length === 1) {
      map.fitBounds(L.latLng(centers[0].lat, centers[0].lon).toBounds(Math.max(400, radM * 2.2)), { padding: [16, 16] });
    } else if (centers.length > 1) {
      const bounds = L.latLngBounds(centers.map((c) => [c.lat, c.lon]));
      map.fitBounds(bounds.pad(0.3));
    } else {
      const pts = allPts();
      if (pts.length) {
        const bounds = L.latLngBounds(pts.map((p) => [p.lat, p.lon]));
        map.fitBounds(bounds.pad(0.2), { maxZoom: 16 });
      } else {
        map.setView(DEFAULT_VIEW, 14);
      }
    }
  }

  function initStaticFilters() {
    document.getElementById("segchips").innerHTML = Object.keys(SEG)
      .map((s) => `<span class="chip" data-s="${s}">${s === "Bank"
        ? `<span class="sq" style="background:${SEG[s].c}"></span>`
        : `<span class="dot" style="background:${SEG[s].c}"></span>`
        }${s === "Prioritas/Individu" ? "Perumahan" : s}</span>`)
      .join("");

    document.getElementById("kat").innerHTML =
      '<option value="">Semua kategori</option>' +
      KATS.concat(["Bank lain (pesaing)", "Bank Mandiri (sendiri)"])
        .map((k) => `<option>${esc(k)}</option>`)
        .join("");

    document.getElementById("pm-kat").innerHTML = KATS.map((k) => `<option>${esc(k)}</option>`).join("");
    document.getElementById("pm-st").innerHTML = Object.entries(STATUS)
      .map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`)
      .join("");
  }

  // --- Filtering & Rendering Points ---
  function pass(p, e) {
    // Titik tambahan manual selalu diprioritaskan agar langsung terlihat.
    // Filter lain tetap berlaku untuk titik bawaan/hasil impor.
    if (p.tambahan) return true;
    if (e.dist !== null && isFinite(CFG.rad) && e.dist > CFG.rad) return false;
    if (F.seg[p.seg] === false) return false;
    const ms = +document.getElementById("minskor").value;
    if (p.seg !== "Bank" && (e.dist !== null || ms > 3) && e.tot < ms) return false;
    const k = document.getElementById("kat").value;
    if (k && p.kat !== k) return false;
    const sf = document.getElementById("stf").value;
    if (sf === "_none" && e.st) return false;
    if (sf && sf !== "_none" && e.st !== sf) return false;
    const q = document.getElementById("q").value.trim().toLowerCase();
    if (q && !p.nama.toLowerCase().includes(q)) return false;
    return true;
  }

  function popupHtml(p) {
    const e = eff(p);
    const sel = (id, opts, val) =>
      `<select data-f="${id}" data-id="${p.id}">` +
      opts.map(([v, t]) => `<option value="${v}" ${String(v) === String(val) ? "selected" : ""}>${t}</option>`).join("") +
      `</select>`;

    const distText = e.dist === null ? "Belum ada pusat radius" : `${e.dist} m dari ${esc(e.centerName)} (${ring(e.dist)})`;

    if (p.seg === "Bank") {
      return `<div class="pop">
        <b class="t">${esc(p.nama)}</b>
        <div class="meta">${esc(p.kat)} · ${distText}</div>
        <a href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}" target="_blank">Google Maps</a>
      </div>`;
    }

    return `<div class="pop">
      <b class="t">${esc(p.nama)}</b>${p.dup ? ' <span title="kemungkinan ganda">⚠</span>' : ""}${p.tambahan ? ' <span class="pb">tambahan lapangan</span>' : ""}
      <div class="meta">${SEG[p.seg].lbl} · ${esc(p.kat)}<br>${distText}${p.alamat ? "<br>" + esc(p.alamat) : ""}</div>
      <div class="pb">Playbook: ${SEG[p.seg].pb}</div>
      <table>
        <tr><td>Potensi</td><td>${sel("pot", [[1, "1 · kecil"], [2, "2 · menengah / 10–49 karyawan"], [3, "3 · ≥50 karyawan / besar"]], e.pot)}</td></tr>
        <tr><td>Kemudahan</td><td>${sel("kem", [[1, "1 · belum kenal Mandiri"], [2, "2 · ada relasi"], [3, "3 · sudah nasabah"]], e.kem)}</td></tr>
        <tr><td>Jarak</td><td>${e.jr}</td></tr>
        <tr><td><b>Skor</b></td><td><b>${e.tot}</b> · ${e.tot >= 7 ? "kunjungi minggu ini" : e.tot >= 5 ? "hubungi dulu" : "simpan"}</td></tr>
        <tr><td>Status</td><td>${sel("st", Object.entries(STATUS), e.st)}</td></tr>
        <tr><td>Catatan</td><td><input type="text" data-f="cat" data-id="${p.id}" value="${esc(e.cat)}" placeholder="mis. ±40 karyawan, payroll BCA"></td></tr>
      </table>
      <div class="warn">Jangan tulis nama/kontak nasabah perorangan.</div>
      <a href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}" target="_blank">Google Maps</a>${p.osm ? ` · <a href="${p.osm}" target="_blank">OSM</a>` : ""}${p.tambahan ? ` · <a href="#" data-del="${p.id}">hapus titik</a>` : ""}
    </div>`;
  }

  function renderPoints() {
    layer.clearLayers();
    // Hapus referensi marker lama agar klik dari daftar tidak mengarah ke layer usang.
    Object.keys(markers).forEach((id) => delete markers[id]);
    const pts = allPts();
    const shown = [];

    pts.forEach((p) => {
      const e = eff(p);
      if (!pass(p, e)) return;
      shown.push([p, e]);

      let m;
      if (p.seg === "Bank") {
        const own = p.kat.includes("Mandiri");
        m = L.marker([p.lat, p.lon], {
          icon: L.divIcon({
            className: "",
            iconSize: [12, 12],
            html: `<div style="width:12px;height:12px;background:${own ? "#0B2F5B" : "#D64545"};border:1.5px solid #fff;box-shadow:0 0 0 1px #555"></div>`
          })
        });
      } else {
        const chk = !!e.st;
        const gone = e.st === "tidak_ada";
        m = L.circleMarker([p.lat, p.lon], {
          radius: p.tambahan ? 10 : 3 + e.tot * 0.9,
          color: p.tambahan ? "#111827" : (chk ? "#111" : "#ffffff"),
          weight: p.tambahan ? 3 : (chk ? 2.6 : 1.2),
          fillColor: (SEG[p.seg] || SEG.Pebisnis).c,
          fillOpacity: gone && !p.tambahan ? 0.2 : 0.98,
          opacity: 1,
          dashArray: p.tambahan ? null : undefined
        });
      }
      m.bindPopup(() => popupHtml(p), { minWidth: 270 });
      markers[p.id] = m;
      m.addTo(layer);
    });

    // KPIs
    const rs = sortedRings();
    const innerRing = rs[0];
    const outerRing = rs[rs.length - 1];
    const nb = shown.filter(([p]) => p.seg !== "Bank");
    document.getElementById("k-tot").textContent = nb.length;
    document.getElementById("k-top").textContent = nb.filter(([, e]) => e.tot >= 7).length;
    document.getElementById("k-bank").textContent = pts.filter((p) => {
      if (p.seg !== "Bank" || p.kat.includes("Mandiri")) return false;
      const d = calcDist(p).dist;
      return d !== null && d <= innerRing;
    }).length;
    document.getElementById("k-bank-lbl").textContent = `kantor bank lain ≤${fmtDist(innerRing)}`;
    const cek = pts.filter((p) => p.seg !== "Bank" && (ST[p.id] || {}).st);
    document.getElementById("k-cek").textContent = cek.length;

    // Segment & Radius table
    const cols = ringLabels();
    const hasBeyond = shown.some(([, e]) => e.dist !== null && e.dist > outerRing);
    if (hasBeyond) cols.push(`>${fmtDist(outerRing)}`);
    const hasNoCenter = shown.some(([, e]) => e.dist === null);
    if (hasNoCenter) cols.push("-");

    const segs = Object.keys(SEG);
    let h = "<tr><th>Segmen</th>" + cols.map((r) => `<th>${r}</th>`).join("") + "<th>Total</th></tr>";
    const colTot = new Array(cols.length).fill(0);

    segs.forEach((s) => {
      const counts = cols.map((r) => shown.filter(([p, e]) => p.seg === s && ring(e.dist) === r).length);
      if (s !== "Bank") counts.forEach((v, i) => (colTot[i] += v));
      h +=
        `<tr><td>${s === "Bank"
          ? `<span class="sq" style="background:${SEG[s].c}"></span>`
          : `<span class="dot" style="background:${SEG[s].c}"></span>`
        } ${s === "Prioritas/Individu" ? "Perumahan" : s}</td>` +
        counts.map((v) => `<td>${v}</td>`).join("") +
        `<td><b>${counts.reduce((a, b) => a + b, 0)}</b></td></tr>`;
    });
    h += `<tr class="tot"><td>Potensi (non-bank)</td>` + colTot.map((v) => `<td>${v}</td>`).join("") + `<td>${colTot.reduce((a, b) => a + b, 0)}</td></tr>`;
    document.getElementById("tbl").innerHTML = h;

    // Priority list
    const top = nb
      .slice()
      .sort((a, b) => b[1].tot - a[1].tot || (a[1].dist ?? 1e9) - (b[1].dist ?? 1e9))
      .slice(0, 50);

    document.getElementById("list").innerHTML =
      top
        .map(
          ([p, e]) =>
            `<div class="it" data-id="${p.id}">
              <span class="dot" style="background:${SEG[p.seg].c}"></span>
              <span class="s">${e.tot}</span>
              <span class="n">${esc(p.nama)}${p.dup ? " ⚠" : ""}${e.st ? " ✔" : ""}</span>
              <span class="d">${e.dist === null ? "-" : fmtDist(e.dist)}</span>
            </div>`
        )
        .join("") || '<div class="note" style="padding:6px">Belum ada titik atau tidak ada titik sesuai filter.</div>';

    // Validation table
    const vc = {};
    cek.forEach((p) => {
      const s = ST[p.id].st;
      vc[s] = (vc[s] || 0) + 1;
    });
    const ada = cek.length - (vc.tidak_ada || 0);
    document.getElementById("vtbl").innerHTML =
      Object.entries(STATUS)
        .filter(([k]) => k)
        .map(([k, t]) => `<tr><td>${t}</td><td>${vc[k] || 0}</td></tr>`)
        .join("") +
      `<tr><td>Titik tambahan (tidak ada di OSM)</td><td>${ADD.length}</td></tr>` +
      `<tr class="tot"><td>Akurasi OSM (titik dicek yang benar ada)</td><td>${cek.length ? Math.round((ada / cek.length) * 100) + "%" : "–"}</td></tr>`;
  }

  function refreshAll() {
    renderHeader();
    renderBranchControls();
    renderRadiusControls();
    renderCentersAndRings();
    renderPoints();
    updateScanTargetInfo();
    if (scanResults.length) renderScanResults();
  }

  // --- Scanning Potensi Mandiri Cuan ---
  function getScanTargets() {
    const actives = activeCenters();
    let centers = actives;
    let isFallback = false;
    if (!centers.length) {
      const c = map.getCenter();
      centers = [{ id: "_map", nama: "Tengah peta saat ini", lat: +c.lat.toFixed(6), lon: +c.lng.toFixed(6) }];
      isFallback = true;
    }
    const rawRad = isFinite(CFG.rad) ? CFG.rad : sortedRings()[sortedRings().length - 1];
    const radiusMeters = Math.max(50, Math.min(10000, Math.round(rawRad)));
    return {
      centers,
      radiusMeters,
      isFallback,
      capped: rawRad > 10000
    };
  }

  function updateScanTargetInfo() {
    const el = document.getElementById("scan-target-info");
    if (!el) return;
    const { centers, radiusMeters, isFallback, capped } = getScanTargets();
    const centerLabel = centers.length > 1
      ? `${centers.length} cabang aktif`
      : centers[0].nama;
    el.textContent = `Pusat: ${centerLabel} · Radius: ${fmtDist(radiusMeters)}${capped ? " (maks 10 km per scan)" : ""}${isFallback ? " · tip: tambah cabang atau geser peta" : ""}`;
  }

  function isScanItemSaved(item) {
    const pts = allPts();
    const lowerName = item.nama.toLowerCase();
    return pts.some((p) => {
      if (p.osm && item.osmUrl && p.osm === item.osmUrl) return true;
      return p.nama.toLowerCase() === lowerName && hav(p.lat, p.lon, item.lat, item.lon) <= 40;
    });
  }

  function matchesScanFocus(item, focus) {
    if (focus === "pebisnis") return item.seg === "Pebisnis";
    if (focus === "payroll") return item.seg === "Payroll";
    if (focus === "individu") return item.seg === "Prioritas/Individu" || item.seg === "Individu";
    if (focus === "bank") return item.seg === "Bank";
    return true;
  }

  function filteredScanItems() {
    const focus = document.getElementById("scan-focus").value;
    const q = document.getElementById("scan-q").value.trim().toLowerCase();
    return scanResults.filter((item) => {
      if (!matchesScanFocus(item, focus)) return false;
      if (q) {
        const hay = `${item.nama} ${item.jenis} ${item.kat} ${item.cuan} ${item.alamat}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function saveScanItemToProspects(osmId) {
    const item = scanResults.find((x) => x.osmId === osmId);
    if (!item || isScanItemSaved(item)) return false;
    const newId = "s_" + item.osmId.replace("/", "_");
    ADD.push({
      id: newId,
      nama: item.nama,
      seg: item.seg,
      kat: item.kat,
      pot: item.pot,
      lat: item.lat,
      lon: item.lon,
      osm: item.osmUrl,
      alamat: item.alamat || "",
      dup: false
    });
    if (item.seg !== "Bank") {
      ST[newId] = { st: "ada_belum", cat: `Scan OSM (${item.jenis}) · ${item.cuan}` };
    }
    return true;
  }

  function renderScanResults() {
    const wrap = document.getElementById("scan-results");
    const shortcut = document.getElementById("scan-shortcut");
    if (!scanResults.length) {
      wrap.classList.add("hidden");
      if (shortcut) shortcut.classList.add("hidden");
      scanLayer.clearLayers();
      return;
    }
    wrap.classList.remove("hidden");
    if (shortcut) shortcut.classList.remove("hidden");

    const focus = document.getElementById("scan-focus").value;
    const counts = {
      all: scanResults.length,
      pebisnis: scanResults.filter((x) => x.seg === "Pebisnis").length,
      payroll: scanResults.filter((x) => x.seg === "Payroll").length,
      individu: scanResults.filter((x) => x.seg === "Prioritas/Individu" || x.seg === "Individu").length,
      bank: scanResults.filter((x) => x.seg === "Bank").length
    };

    const chipDefs = [
      ["all", `Semua (${counts.all})`],
      ["pebisnis", `Toko & UMKM (${counts.pebisnis})`],
      ["payroll", `Payroll (${counts.payroll})`],
      ["individu", `Hunian/Komunitas (${counts.individu})`],
      ["bank", `Bank (${counts.bank})`]
    ];
    document.getElementById("scan-summary-chips").innerHTML = chipDefs
      .map(([k, lbl]) => `<span class="chip ${focus === k ? "sel" : ""}" data-scan-f="${k}">${lbl}</span>`)
      .join("");

    const items = filteredScanItems();
    const listEl = document.getElementById("scan-list");
    listEl.innerHTML = items.length
      ? items.map((item) => {
        const saved = isScanItemSaved(item);
        const color = (SEG[item.seg] && SEG[item.seg].c) || "#2F6FED";
        return `<div class="scan-item">
            <span class="dot" style="background:${color};margin-top:4px"></span>
            <div class="scan-main" data-scan-pan="${esc(item.osmId)}">
              <div class="scan-title">${esc(item.nama)}</div>
              <div class="scan-sub">${esc(item.jenis)} · ${fmtDist(item.dist)}</div>
              <div class="scan-cuan">${esc(item.cuan)}</div>
            </div>
            ${saved
            ? '<span class="scan-saved">✔ Tersimpan</span>'
            : `<button class="btn o sm" data-save-scan="${esc(item.osmId)}">+ Simpan</button>`
          }
          </div>`;
      }).join("")
      : '<div class="note" style="padding:8px">Tidak ada hasil scan yang sesuai filter.</div>';

    // Render unsaved scan markers on map
    scanLayer.clearLayers();
    Object.keys(scanMarkers).forEach((k) => delete scanMarkers[k]);

    items.forEach((item) => {
      const saved = isScanItemSaved(item);
      if (saved) return;
      const color = (SEG[item.seg] && SEG[item.seg].c) || "#2F6FED";
      const m = L.circleMarker([item.lat, item.lon], {
        radius: 6 + item.pot,
        color: "#6D28D9",
        weight: 2,
        dashArray: "3 2",
        fillColor: color,
        fillOpacity: 0.72
      });
      m.bindPopup(() => {
        const already = isScanItemSaved(item);
        return `<div class="pop">
          <b class="t">${esc(item.nama)}</b> <span class="pb">Hasil Scan</span>
          <div class="meta">${esc(item.jenis)} · ${esc(item.kat)}<br>${fmtDist(item.dist)} dari pusat scan${item.alamat ? "<br>" + esc(item.alamat) : ""}</div>
          <div class="pb">Cuan Mandiri: ${esc(item.cuan)}</div>
          <div class="btns" style="margin:6px 0">
            ${already
            ? '<span class="scan-saved">✔ Sudah tersimpan di Prospek</span>'
            : `<button class="btn sm" data-save-scan="${esc(item.osmId)}">+ Simpan ke Peta Prospek</button>`
          }
          </div>
          <a href="https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lon}" target="_blank">Google Maps</a> · <a href="${item.osmUrl}" target="_blank">OSM</a>
        </div>`;
      }, { minWidth: 250 });
      scanMarkers[item.osmId] = m;
      m.addTo(scanLayer);
    });
  }

  // --- Map Modes ---
  function setMapMode(mode) {
    mapMode = mode;
    document.body.classList.toggle("adding", mode === "add-point");
    document.body.classList.toggle("picking-branch", mode === "pick-branch");
    document.body.classList.toggle("picking-radius", mode === "pick-radius");

    const ab = document.getElementById("addbtn");
    ab.classList.toggle("on", mode === "add-point");
    ab.textContent = mode === "add-point" ? "Klik lokasi di peta…" : "+ Tambah titik";

    const pb = document.getElementById("pick-radius-btn");
    pb.classList.toggle("on", mode === "pick-radius");
    pb.textContent = mode === "pick-radius" ? "Klik titik pusat di peta…" : "📍 Set titik radius di peta";

    const banner = document.getElementById("map-banner");
    const bannerTxt = document.getElementById("map-banner-text");
    if (mode) {
      banner.classList.remove("hidden");
      bannerTxt.textContent =
        mode === "add-point"
          ? "Klik lokasi titik prospek di peta…"
          : mode === "pick-branch"
            ? "Klik lokasi cabang baru di peta…"
            : "Klik lokasi titik pusat radius di peta…";
    } else {
      banner.classList.add("hidden");
    }
  }

  // --- Branch Modal ---
  function openBranchModal(branchId = null, preLat = null, preLon = null, keepDraft = false) {
    editingBranchId = branchId;
    const modal = document.getElementById("branch-modal");
    const b = branchId ? MANUAL_BRANCHES.find((x) => x.id === branchId) : null;

    document.getElementById("bm-title").textContent = b ? "Edit Cabang Manual" : "Tambah Cabang Manual";

    if (!keepDraft) {
      const center = map.getCenter();
      const lat = b ? b.lat : (preLat ?? +center.lat.toFixed(6));
      const lon = b ? b.lon : (preLon ?? +center.lng.toFixed(6));
      document.getElementById("bm-nama").value = b ? b.nama : "";
      document.getElementById("bm-kode").value = b ? (b.kode || "") : "";
      document.getElementById("bm-tipe").value = b ? b.tipe : "cabang";
      document.getElementById("bm-catatan").value = b ? (b.catatan || "") : "";
      document.getElementById("bm-lat").value = lat;
      document.getElementById("bm-lon").value = lon;
      document.getElementById("bm-coords").value = `${lat}, ${lon}`;
    } else if (preLat !== null && preLon !== null) {
      document.getElementById("bm-lat").value = preLat;
      document.getElementById("bm-lon").value = preLon;
      document.getElementById("bm-coords").value = `${preLat}, ${preLon}`;
    }

    modal.classList.remove("hidden");
    document.getElementById("bm-nama").focus();
  }

  function closeBranchModal() {
    document.getElementById("branch-modal").classList.add("hidden");
  }

  // --- Point Modal ---
  function openPointModal(lat = null, lon = null, keepDraft = false) {
    if (!keepDraft) {
      const center = map.getCenter();
      const useLat = lat ?? +center.lat.toFixed(6);
      const useLon = lon ?? +center.lng.toFixed(6);
      document.getElementById("pm-nama").value = "";
      document.getElementById("pm-kat").value = "Toko / ritel";
      document.getElementById("pm-st").value = "ada_belum";
      document.getElementById("pm-cat").value = "";
      document.getElementById("pm-lat").value = +Number(useLat).toFixed(6);
      document.getElementById("pm-lon").value = +Number(useLon).toFixed(6);
      document.getElementById("pm-coords").value = `${+Number(useLat).toFixed(6)}, ${+Number(useLon).toFixed(6)}`;
    } else if (lat !== null && lon !== null) {
      document.getElementById("pm-lat").value = +Number(lat).toFixed(6);
      document.getElementById("pm-lon").value = +Number(lon).toFixed(6);
      document.getElementById("pm-coords").value = `${+Number(lat).toFixed(6)}, ${+Number(lon).toFixed(6)}`;
    }
    document.getElementById("point-modal").classList.remove("hidden");
    document.getElementById("pm-nama").focus();
  }

  function closePointModal() {
    document.getElementById("point-modal").classList.add("hidden");
  }

  // --- Actions ---
  function selectCenter(id, panTo = true) {
    CFG.centerId = id;
    saveAll();
    refreshAll();
    if (panTo) {
      const centers = activeCenters();
      if (centers.length === 1) {
        map.panTo([centers[0].lat, centers[0].lon]);
      } else if (centers.length > 1) {
        const bounds = L.latLngBounds(centers.map((c) => [c.lat, c.lon]));
        map.fitBounds(bounds.pad(0.25), { maxZoom: 15 });
      }
    }
  }

  function deleteManualBranch(id) {
    const b = MANUAL_BRANCHES.find((x) => x.id === id);
    if (!b || !confirm(`Hapus cabang "${b.nama}"?`)) return;
    MANUAL_BRANCHES = MANUAL_BRANCHES.filter((x) => x.id !== id);
    if (CFG.centerId === id) {
      const next = allBranches()[0];
      CFG.centerId = next ? next.id : "_none";
    }
    saveAll();
    refreshAll();
  }

  // --- Event Bindings ---
  map.on("popupopen", (ev) => {
    const el = ev.popup.getElement();
    if (!el) return;

    el.querySelectorAll("[data-f]").forEach((inp) =>
      inp.addEventListener("change", () => {
        const id = inp.dataset.id;
        ST[id] = ST[id] || {};
        ST[id][inp.dataset.f] = inp.value;
        if (inp.dataset.f === "st" && inp.value === "ada_nasabah" && !ST[id].kem) {
          ST[id].kem = "3";
        }
        saveAll();
        renderPoints();
        if (markers[id]) markers[id].openPopup();
      })
    );

    el.querySelectorAll("[data-del]").forEach((a) =>
      a.addEventListener("click", (e) => {
        e.preventDefault();
        if (!confirm("Hapus titik tambahan ini?")) return;
        ADD = ADD.filter((x) => x.id !== a.dataset.del);
        delete ST[a.dataset.del];
        saveAll();
        map.closePopup();
        renderPoints();
      })
    );

    el.querySelectorAll("[data-set-center]").forEach((btn) =>
      btn.addEventListener("click", () => {
        map.closePopup();
        selectCenter(btn.dataset.setCenter, false);
      })
    );

    el.querySelectorAll("[data-edit-branch]").forEach((btn) =>
      btn.addEventListener("click", () => {
        map.closePopup();
        openBranchModal(btn.dataset.editBranch);
      })
    );

    el.querySelectorAll("[data-del-branch]").forEach((btn) =>
      btn.addEventListener("click", () => {
        map.closePopup();
        deleteManualBranch(btn.dataset.delBranch);
      })
    );

    const saveAsBranchBtn = el.querySelector("#pop-save-as-branch");
    if (saveAsBranchBtn) {
      saveAsBranchBtn.addEventListener("click", () => {
        map.closePopup();
        openBranchModal(null, CFG.customCenter.lat, CFG.customCenter.lon);
      });
    }

    el.querySelectorAll("[data-save-scan]").forEach((btn) =>
      btn.addEventListener("click", () => {
        if (saveScanItemToProspects(btn.dataset.saveScan)) {
          saveAll();
          map.closePopup();
          renderPoints();
          renderScanResults();
        }
      })
    );
  });

  map.on("click", (ev) => {
    if (!mapMode) return;
    const lat = +ev.latlng.lat.toFixed(6);
    const lon = +ev.latlng.lng.toFixed(6);
    const current = mapMode;
    setMapMode(null);

    if (current === "add-point") {
      openPointModal(lat, lon, true);
    } else if (current === "pick-branch") {
      openBranchModal(editingBranchId, lat, lon, true);
    } else if (current === "pick-radius") {
      CFG.customCenter = { nama: "Titik Radius Custom", lat, lon };
      CFG.centerId = "_custom";
      saveAll();
      refreshAll();
    }
  });

  document.getElementById("map-banner-cancel").onclick = () => {
    const prev = mapMode;
    setMapMode(null);
    if (prev === "pick-branch") {
      openBranchModal(editingBranchId, null, null, true);
    } else if (prev === "add-point") {
      openPointModal(null, null, true);
    }
  };

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (mapMode) document.getElementById("map-banner-cancel").click();
      closeBranchModal();
      closePointModal();
      document.getElementById("upload-modal").classList.add("hidden");
      if (!document.getElementById("onboarding-modal").classList.contains("hidden")) {
        closeOnboarding();
      }
      const infoWrap = document.querySelector(".info-wrap");
      if (infoWrap) infoWrap.classList.remove("open");
    }
  });

  // Tabs, Onboarding & Score Popover
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.getElementById("go-prospek-btn").onclick = () => switchTab("prospek");
  document.getElementById("help-btn").onclick = () => openOnboarding(0);
  document.getElementById("ob-close-x").onclick = closeOnboarding;
  document.getElementById("ob-start").onclick = closeOnboarding;
  document.getElementById("ob-prev").onclick = () => renderOnboardingStep(obStep - 1);
  document.getElementById("ob-next").onclick = () => renderOnboardingStep(obStep + 1);
  document.querySelectorAll("#ob-dots .ob-dot").forEach((dot) => {
    dot.addEventListener("click", () => renderOnboardingStep(Number(dot.dataset.step)));
  });

  const scoreInfoBtn = document.getElementById("score-info-btn");
  if (scoreInfoBtn) {
    scoreInfoBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      scoreInfoBtn.closest(".info-wrap").classList.toggle("open");
    });
    document.addEventListener("click", (e) => {
      const wrap = scoreInfoBtn.closest(".info-wrap");
      if (wrap && !wrap.contains(e.target)) wrap.classList.remove("open");
    });
  }

  // Branch controls
  document.getElementById("center").onchange = (e) => {
    selectCenter(e.target.value, true);
  };

  document.getElementById("add-branch-btn").onclick = () => openBranchModal(null);
  document.getElementById("pick-radius-btn").onclick = () => {
    setMapMode(mapMode === "pick-radius" ? null : "pick-radius");
  };

  document.getElementById("branch-list").addEventListener("click", (e) => {
    const delBtn = e.target.closest("[data-del-branch]");
    if (delBtn) return deleteManualBranch(delBtn.dataset.delBranch);
    const editBtn = e.target.closest("[data-edit-branch]");
    if (editBtn) return openBranchModal(editBtn.dataset.editBranch);
    const focusEl = e.target.closest("[data-focus-branch]");
    if (focusEl) selectCenter(focusEl.dataset.focusBranch, true);
  });

  // Branch modal events
  document.getElementById("bm-coords").addEventListener("input", (e) => {
    const parts = e.target.value.trim().split(/[\s,;]+/).map(Number);
    if (parts.length >= 2 && isFinite(parts[0]) && isFinite(parts[1])) {
      document.getElementById("bm-lat").value = parts[0];
      document.getElementById("bm-lon").value = parts[1];
    }
  });

  document.getElementById("bm-pick-map").onclick = () => {
    closeBranchModal();
    setMapMode("pick-branch");
  };

  document.getElementById("bm-use-center").onclick = () => {
    const c = map.getCenter();
    const lat = +c.lat.toFixed(6);
    const lon = +c.lng.toFixed(6);
    document.getElementById("bm-lat").value = lat;
    document.getElementById("bm-lon").value = lon;
    document.getElementById("bm-coords").value = `${lat}, ${lon}`;
  };

  document.getElementById("bm-cancel").onclick = closeBranchModal;

  document.getElementById("bm-save").onclick = () => {
    const nama = document.getElementById("bm-nama").value.trim();
    const kode = document.getElementById("bm-kode").value.trim();
    const tipe = document.getElementById("bm-tipe").value;
    const catatan = document.getElementById("bm-catatan").value.trim();
    const lat = parseFloat(document.getElementById("bm-lat").value);
    const lon = parseFloat(document.getElementById("bm-lon").value);

    if (!nama) {
      alert("Nama cabang / titik pusat wajib diisi.");
      return;
    }
    if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      alert("Koordinat latitude/longitude tidak valid.");
      return;
    }

    if (editingBranchId) {
      const idx = MANUAL_BRANCHES.findIndex((b) => b.id === editingBranchId);
      if (idx !== -1) {
        MANUAL_BRANCHES[idx] = { ...MANUAL_BRANCHES[idx], nama, kode, tipe, catatan, lat: +lat.toFixed(6), lon: +lon.toFixed(6) };
        CFG.centerId = editingBranchId;
      }
    } else {
      const id = "cab-" + Date.now();
      MANUAL_BRANCHES.push({
        id,
        nama,
        kode,
        tipe,
        catatan,
        lat: +lat.toFixed(6),
        lon: +lon.toFixed(6),
        bawaan: false
      });
      CFG.centerId = id;
    }

    closeBranchModal();
    saveAll();
    refreshAll();
    map.panTo([lat, lon]);
  };

  // Point modal events
  document.getElementById("pm-coords").addEventListener("input", (e) => {
    const parts = e.target.value.trim().split(/[\s,;]+/).map(Number);
    if (parts.length >= 2 && isFinite(parts[0]) && isFinite(parts[1])) {
      document.getElementById("pm-lat").value = parts[0];
      document.getElementById("pm-lon").value = parts[1];
    }
  });

  document.getElementById("pm-pick-map").onclick = () => {
    closePointModal();
    setMapMode("add-point");
  };

  document.getElementById("pm-use-center").onclick = () => {
    const c = map.getCenter();
    const lat = +c.lat.toFixed(6);
    const lon = +c.lng.toFixed(6);
    document.getElementById("pm-lat").value = lat;
    document.getElementById("pm-lon").value = lon;
    document.getElementById("pm-coords").value = `${lat}, ${lon}`;
  };

  document.getElementById("pm-cancel").onclick = closePointModal;
  document.getElementById("pm-save").onclick = () => {
    const nama = document.getElementById("pm-nama").value.trim();
    const k = document.getElementById("pm-kat").value;
    const stVal = document.getElementById("pm-st").value;
    const catVal = document.getElementById("pm-cat").value.trim();
    const lat = parseFloat(document.getElementById("pm-lat").value);
    const lon = parseFloat(document.getElementById("pm-lon").value);

    if (!nama) {
      alert("Nama tempat wajib diisi.");
      return;
    }
    if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      alert("Koordinat latitude/longitude tidak valid.");
      return;
    }

    const [seg, pot] = KAT2SEG[k] || ["Pebisnis", 1];
    const p = {
      id: "t" + Date.now(),
      nama,
      seg,
      kat: k,
      pot,
      lat: +lat.toFixed(6),
      lon: +lon.toFixed(6),
      osm: "",
      alamat: "",
      dup: false
    };
    ADD.push(p);
    ST[p.id] = {
      st: stVal,
      ...(stVal === "ada_nasabah" ? { kem: "3" } : {}),
      ...(catVal ? { cat: catVal } : {})
    };

    // Ensure the newly added point is never hidden by active filters
    if (!F.seg[p.seg]) {
      F.seg[p.seg] = true;
      const chip = document.querySelector(`#segchips .chip[data-s="${p.seg}"]`);
      if (chip) chip.classList.remove("off");
    }
    const katEl = document.getElementById("kat");
    if (katEl.value && katEl.value !== p.kat) katEl.value = "";
    const stfEl = document.getElementById("stf");
    if (stfEl.value && ((stfEl.value === "_none" && stVal) || (stfEl.value !== "_none" && stfEl.value !== stVal))) {
      stfEl.value = "";
    }
    const qEl = document.getElementById("q");
    if (qEl.value.trim() && !p.nama.toLowerCase().includes(qEl.value.trim().toLowerCase())) {
      qEl.value = "";
    }
    const msEl = document.getElementById("minskor");
    if (+msEl.value > 3) {
      msEl.value = "3";
      document.getElementById("ms").textContent = "3";
    }
    const d = calcDist(p).dist;
    if (d !== null && isFinite(CFG.rad) && d > CFG.rad) {
      CFG.rad = d;
    }

    closePointModal();
    // Render dahulu supaya titik langsung muncul walaupun localStorage bermasalah.
    refreshAll();
    map.setView([p.lat, p.lon], Math.max(map.getZoom(), 16), { animate: true });
    const saved = saveAll();
    const marker = markers[p.id];
    if (marker) {
      marker.openPopup();
      if (typeof marker.bringToFront === "function") marker.bringToFront();
    } else {
      console.error('[Peta Prospek] Titik tersimpan di ADD tetapi marker tidak terbentuk:', p, { SEG, F });
      showToast('Data masuk, tetapi marker gagal digambar. Buka Console untuk detail.', 'warn');
    }
    if (saved) showToast('Titik prospek berhasil ditambahkan ke peta.', 'ok');
  };

  // Radius controls (Segmented Control + Custom Panel)
  document.getElementById("rad-seg").addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn) return;
    const raw = btn.dataset.r;
    if (raw === "custom") {
      customRadOpen = true;
      if (CFG.rad === Infinity) CFG.rad = 3000;
      renderRadiusControls();
      return;
    }
    customRadOpen = false;
    CFG.rad = Number(raw);
    saveAll();
    renderRadiusControls();
    renderCentersAndRings();
    renderPoints();
    updateScanTargetInfo();
  });

  document.getElementById("rad-all-btn").onclick = () => {
    customRadOpen = true;
    CFG.rad = Infinity;
    saveAll();
    renderRadiusControls();
    renderCentersAndRings();
    renderPoints();
    updateScanTargetInfo();
  };

  document.getElementById("radslider").addEventListener("input", (e) => {
    customRadOpen = true;
    CFG.rad = Number(e.target.value);
    saveAll();
    renderRadiusControls();
    renderCentersAndRings();
    renderPoints();
    updateScanTargetInfo();
  });

  document.getElementById("radinput").addEventListener("change", (e) => {
    customRadOpen = true;
    const raw = e.target.value.trim().replace(",", ".");
    if (!raw) {
      CFG.rad = Infinity;
    } else {
      const num = parseFloat(raw);
      const mult = CFG.radUnit === "km" ? 1000 : 1;
      const meters = Math.round(num * mult);
      if (isFinite(meters) && meters >= 25) {
        CFG.rad = Math.min(200000, meters);
      }
    }
    saveAll();
    renderRadiusControls();
    renderCentersAndRings();
    renderPoints();
    updateScanTargetInfo();
  });

  document.getElementById("rad-unit").addEventListener("change", (e) => {
    CFG.radUnit = e.target.value;
    saveAll();
    renderRadiusControls();
  });

  document.getElementById("ring-unit").addEventListener("change", (e) => {
    CFG.ringUnit = e.target.value;
    saveAll();
    renderRadiusControls();
  });

  document.getElementById("apply-rings-btn").onclick = () => {
    const raw = document.getElementById("rings-input").value.trim();
    if (!raw) {
      CFG.rings = [];
      saveAll();
      refreshAll();
      return;
    }
    const mult = CFG.ringUnit === "km" ? 1000 : 1;
    const vals = raw
      .split(/[\s,;]+/)
      .map((x) => parseFloat(x))
      .filter((n) => isFinite(n) && n > 0)
      .map((n) => Math.round(n * mult));

    const clean = sanitizeRings(vals, true);
    if (!clean.length) {
      alert("Masukkan angka zona radius yang valid, misal: 0.5, 2, 5 (km) atau 500, 2000, 5000 (m), atau kosongkan.");
      return;
    }
    CFG.rings = clean;
    saveAll();
    refreshAll();
  };

  document.getElementById("auto-rings-btn").onclick = () => {
    const base = isFinite(CFG.rad) ? CFG.rad : sortedRings()[sortedRings().length - 1];
    const r1 = Math.max(50, Math.round(base / 3));
    const r2 = Math.max(100, Math.round((base * 2) / 3));
    const r3 = Math.max(150, Math.round(base));
    CFG.rings = sanitizeRings([r1, r2, r3]);
    saveAll();
    refreshAll();
  };

  document.getElementById("fit-radius-btn").onclick = fitMapToRadius;

  document.getElementById("show-rings").onchange = (e) => {
    CFG.showRings = e.target.checked;
    saveAll();
    renderCentersAndRings();
  };

  // Prospect filters & list
  document.getElementById("list").addEventListener("click", (e) => {
    const it = e.target.closest(".it");
    if (!it) return;
    const m = markers[it.dataset.id];
    if (m) {
      map.setView(m.getLatLng(), 17);
      m.openPopup();
    }
  });

  document.getElementById("segchips").addEventListener("click", (e) => {
    const c = e.target.closest(".chip");
    if (!c) return;
    F.seg[c.dataset.s] = !F.seg[c.dataset.s];
    c.classList.toggle("off", !F.seg[c.dataset.s]);
    renderPoints();
  });

  ["minskor", "q"].forEach((id) =>
    document.getElementById(id).addEventListener("input", () => {
      document.getElementById("ms").textContent = document.getElementById("minskor").value;
      renderPoints();
    })
  );

  ["kat", "stf"].forEach((id) =>
    document.getElementById(id).addEventListener("change", renderPoints)
  );

  // Field validation buttons
  document.getElementById("addbtn").onclick = () => {
    if (mapMode === "add-point") {
      setMapMode(null);
      return;
    }
    openPointModal();
  };

  document.getElementById("csvbtn").onclick = () => {
    const head = [
      "nama",
      "segmen_3PI",
      "playbook",
      "kategori",
      "pusat_radius",
      "jarak_pusat_m",
      "radius",
      "skor_potensi",
      "skor_kemudahan",
      "skor_jarak",
      "skor_total",
      "prioritas",
      "status_lapangan",
      "catatan",
      "sumber",
      "kemungkinan_ganda",
      "lat",
      "lon"
    ];
    const rows = allPts()
      .filter((p) => p.seg !== "Bank")
      .map((p) => {
        const e = eff(p);
        return [
          p.nama,
          p.seg,
          SEG[p.seg].pb,
          p.kat,
          e.centerName,
          e.dist,
          ring(e.dist),
          e.pot,
          e.kem,
          e.jr,
          e.tot,
          e.tot >= 7 ? "Kunjungi minggu ini" : e.tot >= 5 ? "Hubungi dulu" : "Simpan",
          STATUS[e.st],
          e.cat,
          p.tambahan ? "Tambahan lapangan" : "OpenStreetMap",
          p.dup ? "ya" : "",
          p.lat,
          p.lon
        ];
      })
      .sort((a, b) => b[10] - a[10] || a[5] - b[5]);

    const csv =
      "\uFEFF" +
      [head]
        .concat(rows)
        .map((r) =>
          r
            .map((v) => {
              const s = String(v ?? "");
              return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
            })
            .join(",")
        )
        .join("\n");

    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = "peta_prospek_lapangan.csv";
    a.click();
  };

  document.getElementById("resetbtn").onclick = () => {
    if (!confirm("Hapus semua status, catatan, dan titik tambahan di browser ini?")) return;
    ST = {};
    ADD = [];
    saveAll();
    renderPoints();
  };

  // Excel Template & Upload
  document.getElementById("xls-tpl-btn").onclick = () => {
    if (typeof XLSX === "undefined" || !window.ExcelHelper) {
      alert("Library Excel belum termuat. Silakan refresh halaman.");
      return;
    }
    const wb = window.ExcelHelper.buildTemplateWorkbook(allPts(), eff, STATUS, KATS, SEG);
    XLSX.writeFile(wb, "template_status_mandiri_3PI.xlsx");
  };

  document.getElementById("xls-up-btn").onclick = () => {
    document.getElementById("xls-file").value = "";
    document.getElementById("xls-file").click();
  };

  document.getElementById("um-close").onclick = () => {
    document.getElementById("upload-modal").classList.add("hidden");
  };

  document.getElementById("xls-file").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (typeof XLSX === "undefined" || !window.ExcelHelper) {
      alert("Library Excel belum termuat.");
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const summary = window.ExcelHelper.processExcelWorkbook(
        wb,
        allPts(),
        ST,
        ADD,
        hav,
        KATS,
        KAT2SEG,
        SEG
      );
      saveAll();
      renderPoints();
      if ((summary.added > 0 || summary.updated > 0) && allPts().length) {
        const bounds = L.latLngBounds(allPts().map((p) => [p.lat, p.lon]));
        map.fitBounds(bounds.pad(0.2), { maxZoom: 16 });
      }

      const sumEl = document.getElementById("upload-summary");
      sumEl.innerHTML = `
        <div class="note">File: <b>${esc(file.name)}</b> (Sheet: <b>${esc(summary.sheetName)}</b>)</div>
        <div class="up-stats">
          <div class="up-stat"><b>${summary.totalRows}</b>Total baris dibaca</div>
          <div class="up-stat"><b>${summary.updated}</b>Titik terupdate</div>
          <div class="up-stat"><b>${summary.added}</b>Titik baru ditambahkan</div>
          <div class="up-stat"><b>${summary.skipped}</b>Baris dilewati</div>
        </div>
        <table>
          <tr><th>Status Mandiri</th><th>Jumlah</th></tr>
          <tr><td>Ada · sudah nasabah Mandiri</td><td>${summary.byStatus.ada_nasabah || 0}</td></tr>
          <tr><td>Ada · belum nasabah</td><td>${summary.byStatus.ada_belum || 0}</td></tr>
          <tr><td>Ada · pakai bank lain</td><td>${summary.byStatus.ada_lain || 0}</td></tr>
          <tr><td>Tidak ada / tutup</td><td>${summary.byStatus.tidak_ada || 0}</td></tr>
          <tr><td>Belum dicek</td><td>${summary.byStatus[""] || 0}</td></tr>
        </table>
        ${summary.warnings.length
          ? `<div class="up-warn-list"><b>Catatan / baris perlu perhatian (${summary.warnings.length}):</b><br>${summary.warnings.map(esc).join("<br>")}</div>`
          : `<div class="note" style="margin-top:8px;color:#2E9E5B"><b>Semua baris terbaca sempurna tanpa ada yang terlewat.</b></div>`
        }
      `;
      document.getElementById("upload-modal").classList.remove("hidden");
    } catch (err) {
      alert("Gagal membaca file Excel: " + (err && err.message ? err.message : err));
    }
  });

  // Scanning Potensi Mandiri Cuan events
  map.on("moveend", () => {
    if (!activeCenters().length) updateScanTargetInfo();
  });

  document.getElementById("scan-btn").onclick = async () => {
    if (!window.ScanHelper) {
      alert("Modul scanner belum termuat.");
      return;
    }
    const btn = document.getElementById("scan-btn");
    const statusEl = document.getElementById("scan-status");
    const { centers, radiusMeters } = getScanTargets();
    const targetCenters = centers.slice(0, 3);

    btn.disabled = true;
    btn.textContent = "⏳ Memindai area…";
    statusEl.textContent = `Mengambil data toko/UMKM/potensi dalam radius ${fmtDist(radiusMeters)}…`;

    try {
      const merged = new Map();
      for (const c of targetCenters) {
        const res = await window.ScanHelper.scanArea(c.lat, c.lon, radiusMeters);
        for (const item of res.items || []) {
          const prev = merged.get(item.osmId);
          if (!prev || item.dist < prev.dist) {
            merged.set(item.osmId, item);
          }
        }
      }
      scanResults = [...merged.values()].sort((a, b) => a.dist - b.dist || a.nama.localeCompare(b.nama));
      renderScanResults();
      statusEl.textContent = scanResults.length
        ? `Ditemukan ${scanResults.length} potensi cuan.`
        : "Tidak ditemukan lokasi terdata di radius ini.";
      if (scanResults.length) {
        const bounds = L.latLngBounds(scanResults.slice(0, 100).map((x) => [x.lat, x.lon]));
        map.fitBounds(bounds.pad(0.15), { maxZoom: 16 });
        switchTab("prospek");
        showToast(`Berhasil menemukan ${scanResults.length} titik potensi!`, "ok");
      } else {
        showToast("Tidak ditemukan titik potensi di radius ini.", "warn");
      }
    } catch (err) {
      statusEl.textContent = "Scan gagal: " + (err && err.message ? err.message : "server peta sibuk, coba lagi.");
      showToast("Scan gagal, silakan coba beberapa saat lagi.", "warn");
    } finally {
      btn.disabled = false;
      btn.textContent = "🔍 Scan Potensi Cuan";
    }
  };

  document.getElementById("scan-focus").addEventListener("change", renderScanResults);
  document.getElementById("scan-q").addEventListener("input", renderScanResults);

  document.getElementById("scan-summary-chips").addEventListener("click", (e) => {
    const c = e.target.closest("[data-scan-f]");
    if (!c) return;
    document.getElementById("scan-focus").value = c.dataset.scanF;
    renderScanResults();
  });

  document.getElementById("scan-list").addEventListener("click", (e) => {
    const saveBtn = e.target.closest("[data-save-scan]");
    if (saveBtn) {
      if (saveScanItemToProspects(saveBtn.dataset.saveScan)) {
        saveAll();
        renderPoints();
        renderScanResults();
      }
      return;
    }
    const panEl = e.target.closest("[data-scan-pan]");
    if (panEl) {
      const osmId = panEl.dataset.scanPan;
      const item = scanResults.find((x) => x.osmId === osmId);
      const sm = scanMarkers[osmId];
      if (sm) {
        map.setView(sm.getLatLng(), 17);
        sm.openPopup();
      } else if (item) {
        const savedPt = allPts().find((p) => p.osm === item.osmUrl);
        if (savedPt && markers[savedPt.id]) {
          map.setView(markers[savedPt.id].getLatLng(), 17);
          markers[savedPt.id].openPopup();
        }
      }
    }
  });

  document.getElementById("scan-save-all").onclick = () => {
    const items = filteredScanItems().filter((x) => !isScanItemSaved(x));
    if (!items.length) {
      alert("Semua hasil scan pada filter ini sudah tersimpan di Prospek.");
      return;
    }
    let count = 0;
    items.forEach((item) => {
      if (saveScanItemToProspects(item.osmId)) count++;
    });
    saveAll();
    renderPoints();
    renderScanResults();
    document.getElementById("scan-status").textContent = `${count} lokasi ditambahkan ke Prospek.`;
    showToast(`${count} lokasi ditambahkan ke Daftar Prospek!`, "ok");
  };
  // make it clear
  document.getElementById("scan-clear").onclick = () => {
    scanResults = [];
    document.getElementById("scan-status").textContent = "";
    renderScanResults();
  };

  // --- Initial Render ---
  initStaticFilters();
  refreshAll();
  fitMapToRadius();
  if (localStorage.getItem(LS_ONBOARD) !== "1") {
    openOnboarding(0);
  }
})();
