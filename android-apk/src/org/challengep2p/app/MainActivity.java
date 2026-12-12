package org.challengep2p.app;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends Activity implements MeshNode.Listener {
    private static final String PREFS_NAME = "cp2p_app_prefs";
    private static final String KEY_MATERIAL_YOU = "material_you";
    private static final int FILE_CHOOSER_REQ = 1001;

    private WebView webView;
    private WebView printWebView;
    private ValueCallback<Uri[]> filePathCallback;
    private static LocalWebServer webServer;
    private static MeshNode meshNode;
    private long lastBackPress = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (webServer == null) webServer = new LocalWebServer(getAssets());
        webServer.start();

        if (meshNode == null) {
            meshNode = new MeshNode(this, this);
            meshNode.start();
        } else {
            meshNode.setListener(this);
        }

        webView = new WebView(this);
        setContentView(webView);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setMediaPlaybackRequiresUserGesture(false);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request != null && request.getUrl() != null ? request.getUrl().toString() : "";
                if (!url.startsWith("http://127.0.0.1:" + LocalWebServer.PORT)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                        return true;
                    } catch (Exception ignored) {}
                }
                return false;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override public void run() { request.grant(request.getResources()); }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                    filePathCallback = null;
                }
                filePathCallback = callback;
                try {
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    startActivityForResult(Intent.createChooser(intent, "Select File"), FILE_CHOOSER_REQ);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        webView.loadUrl("http://127.0.0.1:" + LocalWebServer.PORT + "/");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQ) {
            if (filePathCallback != null) {
                Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                if (results == null && resultCode == RESULT_OK && data != null && data.getData() != null) {
                    results = new Uri[] { data.getData() };
                }
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onMeshPacket(final String jsonLine) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (webView != null) webView.evaluateJavascript("window.__onMeshPacket && window.__onMeshPacket(" + JSONObject.quote(jsonLine) + ");", null);
            }
        });
    }

    @Override
    public void onPeersChanged(final String peersJsonArray) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (webView != null) webView.evaluateJavascript("window.__onMeshPeers && window.__onMeshPeers(" + JSONObject.quote(peersJsonArray) + ");", null);
            }
        });
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) { webView.goBack(); return; }
        long now = System.currentTimeMillis();
        if (now - lastBackPress < 1800) super.onBackPressed();
        else { lastBackPress = now; Toast.makeText(this, "Press back again to exit", Toast.LENGTH_SHORT).show(); }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) { webView.onResume(); webView.resumeTimers(); }
    }

    public class AndroidBridge {
        @JavascriptInterface public boolean isMeshAvailable() { return true; }
        @JavascriptInterface public void meshSetIdentity(String uid, String name, String meta) { if (meshNode != null) meshNode.setIdentity(uid, name, meta); }
        @JavascriptInterface public void meshSend(String pkt) { if (meshNode != null) meshNode.sendPacket(pkt); }
        @JavascriptInterface public String getMeshPeers() { return meshNode != null ? meshNode.getPeersJson() : "[]"; }
        @JavascriptInterface public String getMeshStatus() { return meshNode != null ? meshNode.getStatusJson() : "{}"; }

        @JavascriptInterface
        public boolean saveDownload(final String filename, final String mimeType, final String base64Data) {
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
                    cv.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) return false;
                    OutputStream os = getContentResolver().openOutputStream(uri);
                    if (os == null) return false;
                    os.write(bytes);
                    os.flush();
                    os.close();
                } else {
                    File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    if (!dir.exists()) dir.mkdirs();
                    File out = new File(dir, filename);
                    FileOutputStream fos = new FileOutputStream(out);
                    fos.write(bytes);
                    fos.flush();
                    fos.close();
                }
                runOnUiThread(new Runnable() {
                    @Override public void run() { Toast.makeText(MainActivity.this, "Saved to Downloads: " + filename, Toast.LENGTH_LONG).show(); }
                });
                return true;
            } catch (final Exception e) {
                runOnUiThread(new Runnable() {
                    @Override public void run() { Toast.makeText(MainActivity.this, "Save failed: " + e.getMessage(), Toast.LENGTH_LONG).show(); }
                });
                return false;
            }
        }

        @JavascriptInterface
        public void printHtml(final String jobName, final String htmlContent) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        printWebView = new WebView(MainActivity.this);
                        printWebView.setWebViewClient(new WebViewClient() {
                            @Override
                            public void onPageFinished(WebView view, String url) {
                                PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                                if (pm != null) {
                                    pm.print(jobName, view.createPrintDocumentAdapter(jobName), null);
                                }
                            }
                        });
                        printWebView.loadDataWithBaseURL(null, htmlContent, "text/html", "UTF-8", null);
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "Print failed: " + e.getMessage(), Toast.LENGTH_LONG).show();
                    }
                }
            });
        }

        @JavascriptInterface
        public void setSystemBarsColor(final String hexColor, final boolean isDarkTheme) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        int color = Color.parseColor(hexColor);
                        Window w = getWindow();
                        w.setStatusBarColor(color);
                        w.setNavigationBarColor(color);
                        if (Build.VERSION.SDK_INT >= 30) {
                            WindowInsetsController ctrl = w.getInsetsController();
                            if (ctrl != null) {
                                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                                ctrl.setSystemBarsAppearance(isDarkTheme ? 0 : mask, mask);
                            }
                        } else if (Build.VERSION.SDK_INT >= 23) {
                            View decor = w.getDecorView();
                            int flags = decor.getSystemUiVisibility();
                            if (isDarkTheme) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                            else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                            decor.setSystemUiVisibility(flags);
                        }
                    } catch (Exception ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void setMaterialYouEnabled(boolean enabled) {
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit().putBoolean(KEY_MATERIAL_YOU, enabled).apply();
        }

        @JavascriptInterface
        public String getMaterialYouColors(boolean isDark) {
            if (Build.VERSION.SDK_INT < 31) return "";
            try {
                int accentRes = isDark ? android.R.color.system_accent1_200 : android.R.color.system_accent1_600;
                int hoverRes = isDark ? android.R.color.system_accent1_300 : android.R.color.system_accent1_700;
                int bgRes = isDark ? android.R.color.system_neutral1_900 : android.R.color.system_neutral1_50;
                int surfRes = isDark ? android.R.color.system_neutral1_800 : android.R.color.system_neutral1_0;
                int surf2Res = isDark ? android.R.color.system_neutral2_800 : android.R.color.system_neutral2_100;
                int borderRes = isDark ? android.R.color.system_neutral2_700 : android.R.color.system_neutral2_200;
                return "{\"accent\":\"" + toHex(getColor(accentRes)) + "\",\"accentHover\":\"" + toHex(getColor(hoverRes)) + "\",\"bg\":\"" + toHex(getColor(bgRes)) + "\",\"surface\":\"" + toHex(getColor(surfRes)) + "\",\"surface2\":\"" + toHex(getColor(surf2Res)) + "\",\"border\":\"" + toHex(getColor(borderRes)) + "\"}";
            } catch (Exception e) { return ""; }
        }
        private String toHex(int c) { return String.format("#%06X", (0xFFFFFF & c)); }
    }
}