package id.draftpick.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Membungkus aplikasi web DraftPick (assets/www) di WebView, disajikan dari https://draftpick.local/. */
public class MainActivity extends Activity {
    static final String HOST = "draftpick.local";
    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setUserAgentString(s.getUserAgentString() + " DraftPickApp/1.0");
        web.addJavascriptInterface(new Native(), "DPNative");
        web.setWebChromeClient(new WebChromeClient()); // dialog JS bawaan ikut tampil (pengaman)
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return serveAsset(u.getPath());
                return null; // gambar hero/item dari internet
            }
            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                Uri u = Uri.parse(url);
                if (HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                return true;
            }
        });
        setContentView(web);
        web.loadUrl("https://" + HOST + "/");
    }

    private WebResourceResponse serveAsset(String path) {
        if (path == null || path.equals("/")) path = "/index.html";
        try {
            return new WebResourceResponse(mimeOf(path), "UTF-8", getAssets().open("www" + path));
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
        }
    }

    private static String mimeOf(String n) {
        if (n.endsWith(".html")) return "text/html";
        if (n.endsWith(".js")) return "application/javascript";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".json") || n.endsWith(".webmanifest")) return "application/json";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    @Override
    public void onBackPressed() {
        // Biarkan halaman menangani tombol kembali (tutup pemilih hero / kembali ke tab Draft).
        web.evaluateJavascript("window.onAndroidBack ? window.onAndroidBack() : false",
            new android.webkit.ValueCallback<String>() {
                @Override public void onReceiveValue(String v) {
                    if (!"true".equals(v)) finish();
                }
            });
    }

    // ---------- Jembatan JS ↔ Native: versi & update aplikasi ----------
    final class Native {
        @JavascriptInterface
        public String version() {
            try {
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                return new JSONObject().put("name", pi.versionName).put("code", pi.versionCode).toString();
            } catch (Exception e) { return "{}"; }
        }

        /** Dijalankan di thread terpisah; hasil dikirim ke window.__dpResolve(id, json). */
        @JavascriptInterface
        public void call(final String method, final String argsJson) {
            new Thread(new Runnable() { public void run() {
                String id = "", result;
                try {
                    JSONObject a = new JSONObject(argsJson);
                    id = a.optString("id", "");
                    if ("checkUpdate".equals(method)) result = checkUpdate(a.optString("url")).toString();
                    else if ("update".equals(method)) result = doUpdate(a.optString("url")).toString();
                    else result = new JSONObject().put("error", "metode tidak dikenal").toString();
                } catch (Exception e) {
                    try { result = new JSONObject().put("error", String.valueOf(e.getMessage())).toString(); }
                    catch (Exception e2) { result = "{}"; }
                }
                final String fid = id, fr = result;
                web.post(new Runnable() { public void run() {
                    web.evaluateJavascript("window.__dpResolve&&window.__dpResolve(" + JSONObject.quote(fid) + "," + fr + ")", null);
                } });
            } }).start();
        }
    }

    private int currentVersionCode() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode; } catch (Exception e) { return 0; }
    }

    private JSONObject checkUpdate(String base) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(base + "/version").openConnection();
        c.setConnectTimeout(4000); c.setReadTimeout(5000);
        JSONObject srv;
        try {
            InputStream in = c.getInputStream();
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[4096]; int n;
            while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            in.close();
            srv = new JSONObject(bo.toString("UTF-8"));
        } finally { c.disconnect(); }
        int cur = currentVersionCode();
        return new JSONObject().put("current", cur).put("latest", srv).put("newer", srv.optInt("versionCode", 0) > cur);
    }

    private JSONObject doUpdate(String base) throws Exception {
        File out = new File(getExternalFilesDir(null), ApkProvider.FILE_NAME);
        HttpURLConnection c = (HttpURLConnection) new URL(base + "/DraftPick.apk").openConnection();
        c.setConnectTimeout(5000); c.setReadTimeout(30000);
        long total = 0;
        try {
            InputStream in = c.getInputStream();
            FileOutputStream fo = new FileOutputStream(out);
            byte[] buf = new byte[65536]; int n;
            while ((n = in.read(buf)) > 0) { fo.write(buf, 0, n); total += n; }
            fo.flush(); fo.close(); in.close();
        } finally { c.disconnect(); }
        if (total <= 0) throw new Exception("unduhan kosong");
        final Uri uri = Uri.parse("content://" + ApkProvider.AUTHORITY + "/" + ApkProvider.FILE_NAME);
        runOnUiThread(new Runnable() { public void run() {
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            try { startActivity(i); } catch (Exception ignored) {}
        } });
        return new JSONObject().put("ok", true).put("bytes", total);
    }
}
