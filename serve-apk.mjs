// Menyajikan APK DraftPick terbaru di http://localhost:8096 untuk diunduh & dipasang dari browser HP.
import http from 'node:http';
import fs from 'node:fs';
import { execSync } from 'node:child_process';
const DIR = '/root/mlbb-draft/android/dist';
const APK = DIR + '/' + fs.readdirSync(DIR).filter((f) => /^DraftPick-.*\.apk$/.test(f))
  .map((f) => [f, fs.statSync(DIR + '/' + f).mtimeMs]).sort((a, b) => b[1] - a[1])[0][0];
const PORT = 8096, size = fs.statSync(APK).size;
// versionCode/versionName dari APK (untuk tombol "Cek Update Aplikasi")
let VER = { versionCode: 0, versionName: '' };
try {
  const b = execSync(`aapt dump badging "${APK}"`, { encoding: 'utf8' });
  VER = { versionCode: +(b.match(/versionCode='(\d+)'/) || [])[1] || 0, versionName: (b.match(/versionName='([^']*)'/) || [])[1] || '' };
} catch (e) {}
const PAGE = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Install DraftPick ML</title><style>body{margin:0;background:#0f1220;color:#e8eaf5;font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px}
.box{max-width:360px;text-align:center}h1{font-size:26px;margin:12px 0 4px}h1 b{color:#f5c451}p,ol{color:#8b91b3;font-size:14px;line-height:1.65}ol{text-align:left}
a.btn{display:block;margin-top:20px;background:#f5c451;color:#111;text-decoration:none;font-weight:800;padding:16px;border-radius:14px}</style></head>
<body><div class="box"><img src="/icon.svg" width="80" height="80"><h1>Draft<b>Pick</b> ML</h1><p>Asisten draft pick Mobile Legends.</p>
<a class="btn" href="/DraftPick.apk" download>Unduh &amp; Install (${(size / 1024).toFixed(0)} KB)</a>
<ol><li>Ketuk tombol di atas.</li><li>Buka notifikasi unduhan / folder <b>Download</b>, lalu ketuk <b>DraftPick.apk</b>.</li>
<li>Kalau muncul "Instal aplikasi tidak dikenal", izinkan untuk Chrome, lalu ulangi.</li><li>Ketuk <b>Install</b>.</li></ol></div></body></html>`;
http.createServer((req, res) => {
  if (req.url.split('?')[0] === '/version') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(VER));
  }
  if (req.url.startsWith('/DraftPick.apk')) {
    res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Length': size, 'Content-Disposition': 'attachment; filename="DraftPick.apk"' });
    return fs.createReadStream(APK).pipe(res);
  }
  if (req.url === '/icon.svg') { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(fs.readFileSync('/root/mlbb-draft/app/icon.svg')); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(PAGE);
}).listen(PORT, '0.0.0.0', () => console.log('menyajikan', APK, VER, 'di http://localhost:' + PORT));
