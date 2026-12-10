const http = require("http");
const fs = require("fs");
const path = require("path");
const ScanHelper = require("./js/scanner.js");

const ROOT = __dirname;
const APP_DIR = ROOT;
const PORT = Number(process.env.PORT) || 3000;
const SCAN_CACHE = new Map();
const SCAN_CACHE_TTL_MS = 5 * 60 * 1000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".csv": "text/csv; charset=utf-8",
  ".txt": "text/plain; charset=utf-8"
};

function isInsideRoot(targetPath) {
  const rel = path.relative(ROOT, targetPath);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function safeJoin(baseDir, urlPath) {
  const cleaned = path.posix.normalize(urlPath).replace(/^\/+/, "");
  const full = path.resolve(baseDir, cleaned);
  return isInsideRoot(full) ? full : null;
}

function sendFile(res, filePath, isHead = false) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      send404(res, filePath);
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(isHead ? undefined : data);
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

async function handleScanApi(reqUrl, res) {
  const lat = parseFloat(reqUrl.searchParams.get("lat"));
  const lon = parseFloat(reqUrl.searchParams.get("lon"));
  const rawRad = parseFloat(reqUrl.searchParams.get("radius"));

  if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    sendJson(res, 400, { ok: false, error: "Koordinat lat/lon tidak valid." });
    return;
  }

  const radius = Math.max(50, Math.min(10000, Math.round(isFinite(rawRad) ? rawRad : 1000)));
  const cacheKey = `${lat.toFixed(4)}:${lon.toFixed(4)}:${radius}`;
  const cached = SCAN_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.ts < SCAN_CACHE_TTL_MS) {
    sendJson(res, 200, { ...cached.data, cached: true });
    return;
  }

  const query = ScanHelper.buildOverpassQuery(lat, lon, radius);
  const attemptScan = async () => {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 18000);
    try {
      const result = await Promise.any(
        ScanHelper.OVERPASS_MIRRORS.map(async (url) => {
          const resp = await fetch(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              "User-Agent": "BranchX-Mapping3PI/1.0"
            },
            body: "data=" + encodeURIComponent(query),
            signal: ac.signal
          });
          if (!resp.ok) throw new Error(`${url} HTTP ${resp.status}`);
          const data = await resp.json();
          if (!Array.isArray(data.elements)) throw new Error(`${url} invalid JSON`);
          return { url, elements: data.elements };
        })
      );
      ac.abort();
      return result;
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let result;
    try {
      result = await attemptScan();
    } catch {
      await new Promise((r) => setTimeout(r, 700));
      result = await attemptScan();
    }

    const items = ScanHelper.classifyElements(result.elements, lat, lon, radius);
    const payload = {
      ok: true,
      center: { lat, lon },
      radius,
      source: result.url,
      count: items.length,
      items
    };

    if (SCAN_CACHE.size >= 30) {
      const oldestKey = SCAN_CACHE.keys().next().value;
      SCAN_CACHE.delete(oldestKey);
    }
    SCAN_CACHE.set(cacheKey, { ts: Date.now(), data: payload });

    sendJson(res, 200, payload);
  } catch (err) {
    const detail = err && err.errors ? err.errors.map((e) => e.message).join("; ") : (err && err.message) || "Timeout";
    sendJson(res, 502, { ok: false, error: `Gagal scanning dari server peta publik (${detail}).` });
  }
}

function sendRedirect(res, location, code = 301) {
  res.writeHead(code, { Location: location });
  res.end();
}

function send404(res, reqPath = "", wantsHtml = true) {
  if (!wantsHtml) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("404 Not Found");
    return;
  }

  const safeText = String(reqPath).replace(/[&<>"]/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;"
  }[c]));

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>404 · Halaman Tidak Ditemukan</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:Arial,Helvetica,sans-serif;background:#F6F7F9;color:#1B1F27;padding:20px}
    .card{max-width:440px;width:100%;background:#fff;border:1px solid #E1E4EA;border-top:4px solid #0B2F5B;border-radius:6px;padding:24px;box-shadow:0 6px 20px rgba(0,0,0,.08)}
    .code{font-size:12px;font-weight:700;letter-spacing:1px;color:#0B2F5B;text-transform:uppercase}
    h1{margin:6px 0 8px;font-size:20px;color:#0B2F5B}
    p{margin:0 0 16px;font-size:13px;color:#5A6170;line-height:1.5}
    code{background:#F6F7F9;padding:2px 6px;border-radius:4px;color:#1B1F27}
    .links{display:flex;gap:8px;flex-wrap:wrap}
    a{display:inline-block;padding:8px 14px;border-radius:4px;font-size:13px;text-decoration:none;border:1px solid #0B2F5B}
    a.primary{background:#0B2F5B;color:#fff}
    a.secondary{background:#fff;color:#0B2F5B}
  </style>
</head>
<body>
  <div class="card">
    <div class="code">Error 404</div>
    <h1>Halaman tidak ditemukan</h1>
    <p>Alamat <code>${safeText}</code> tidak tersedia. Silakan kembali ke halaman utama atau halaman Mapping 3PI.</p>
    <div class="links">
      <a class="primary" href="/">Halaman Utama</a>
      <a class="secondary" href="/mapping-3pi">Mapping 3PI</a>
    </div>
  </div>
</body>
</html>`;

  res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
  res.end(html);
}

function tryExistingFile(candidates, onFound, onNone) {
  const list = [...candidates];
  function next() {
    if (!list.length) return onNone();
    const candidate = list.shift();
    if (!candidate) return next();
    fs.stat(candidate, (err, stat) => {
      if (!err && stat.isFile()) return onFound(candidate);
      next();
    });
  }
  next();
}

const server = http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  let reqUrl;
  let pathname;
  try {
    reqUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    pathname = decodeURIComponent(reqUrl.pathname);
  } catch {
    send404(res, req.url, true);
    return;
  }

  if (pathname.includes("\0")) {
    send404(res, pathname, true);
    return;
  }

  const search = reqUrl.search || "";
  const lower = pathname.toLowerCase();

  if (lower === "/api/scan") {
    handleScanApi(reqUrl, res);
    return;
  }

  // 1. Redirect legacy .html URLs to clean URLs
  if (lower === "/index.html") {
    sendRedirect(res, "/" + search);
    return;
  }
  if (
    lower === "/mapping-3pi.html" ||
    lower === "/mapping_3pi/index.html" ||
    lower === "/mapping_3pi/peta_prospek.html" ||
    lower === "/peta_prospek.html"
  ) {
    sendRedirect(res, "/mapping-3pi" + search);
    return;
  }
  if (lower.endsWith(".html")) {
    const clean = pathname.slice(0, -5).replace(/\/index$/i, "") || "/";
    sendRedirect(res, clean + search);
    return;
  }

  // 2. Redirect legacy /Mapping_3PI directory URL to /mapping-3pi
  if (lower === "/mapping_3pi" || lower === "/mapping_3pi/") {
    sendRedirect(res, "/mapping-3pi" + search);
    return;
  }

  // 3. Primary clean page routes (no .html extension)
  const isHead = req.method === "HEAD";
  if (pathname === "/" || lower === "/mapping-3pi" || lower === "/mapping-3pi/") {
    sendFile(res, path.join(APP_DIR, "index.html"), isHead);
    return;
  }

  // Block internal server/config/hidden files
  const baseName = path.posix.basename(lower);
  if (baseName.startsWith(".") || lower === "/server.js" || lower === "/package.json" || lower === "/package-lock.json") {
    send404(res, pathname, false);
    return;
  }

  // 4. Static assets (supports /, /mapping-3pi/, and /Mapping_3PI/ prefixes)
  const assetCandidates = [];
  if (lower.startsWith("/mapping-3pi/")) {
    const subPath = pathname.slice("/mapping-3pi".length);
    assetCandidates.push(safeJoin(APP_DIR, subPath));
  }
  if (lower.startsWith("/mapping_3pi/")) {
    const subPath = pathname.slice("/mapping_3pi".length);
    assetCandidates.push(safeJoin(APP_DIR, subPath));
  }
  assetCandidates.push(safeJoin(APP_DIR, pathname));

  const ext = path.extname(pathname).toLowerCase();
  const wantsHtml = !ext && String(req.headers.accept || "text/html").includes("text/html");

  tryExistingFile(
    assetCandidates,
    (filePath) => sendFile(res, filePath, isHead),
    () => {
      // 5. Support any future clean-URL HTML pages without .html extension
      if (!ext) {
        const trimmed = pathname.replace(/\/+$/, "");
        const htmlCandidates = [
          safeJoin(APP_DIR, trimmed + ".html"),
          safeJoin(APP_DIR, trimmed + "/index.html")
        ];
        tryExistingFile(
          htmlCandidates,
          (filePath) => sendFile(res, filePath, isHead),
          () => send404(res, pathname, wantsHtml)
        );
        return;
      }
      send404(res, pathname, false);
    }
  );
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Server berjalan di:`);
  console.log(`- http://localhost:${PORT}/`);
  console.log(`- http://localhost:${PORT}/mapping-3pi`);
});
