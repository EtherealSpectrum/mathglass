package com.etherealspectrum.mathglass;

import android.Manifest;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import java.util.ArrayList;
import java.util.List;

import com.getcapacitor.BridgeActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends BridgeActivity {
    private static final long MAX_APK_BYTES = 150L * 1024L * 1024L;
    private static final long MAX_IMAGE_BYTES = 25L * 1024L * 1024L;
    private static final int MAX_REDIRECTS = 5;
    private static final String FORUM_DEFAULT_URL = "https://www.mathematica.gr/forum/";
    private static final String FORUM_LAST_URL_PREF = "forum_last_url";
    private static final String FORUM_LIGHT_THEME_PREF = "forum_is_light";
    private static final String INLINE_ASSET_HOST = "appassets.mathglass.local";
    private static final String INLINE_PREFS_NAME = "mathglass_inline_prefs";

    private static class ForumTab {
        final String id;
        String url;
        String title;
        boolean isBlank;
        final WebView webView;

        ForumTab(String id, String url, String title, boolean isBlank, WebView webView) {
            this.id = id;
            this.url = url;
            this.title = title;
            this.isBlank = isBlank;
            this.webView = webView;
        }
    }

    private final ExecutorService updateExecutor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean updateInProgress = new AtomicBoolean(false);
    private volatile File pendingApkFile = null;
    private volatile boolean awaitingInstallPermission = false;
    private volatile boolean suppressOsKeyboard = true;
    private ActivityResultLauncher<String[]> imagePickerLauncher;
    private ActivityResultLauncher<String> notificationPermissionLauncher;
    private volatile boolean requestedNotificationPermissionOnce = false;

    private LinearLayout forumContainer = null;
    private LinearLayout forumTabStripRow = null;
    private LinearLayout forumTabBarLinear = null;
    private LinearLayout forumNavRow = null;
    private LinearLayout forumOmniboxWrap = null;
    private TextView forumLockBadge = null;
    private EditText forumUrlEdit = null;
    private Button forumBackToAppBtn = null;
    private Button forumNewTabBtn = null;
    private Button forumNavBackBtn = null;
    private Button forumNavFwdBtn = null;
    private Button forumNavReloadBtn = null;
    private Button forumNavHomeBtn = null;
    private Button forumMoreBtn = null;
    private FrameLayout forumWebStack = null;
    private LinearLayout forumNewTabCardWrap = null;
    private LinearLayout forumNewTabCard = null;
    private TextView forumNewTabTitle = null;
    private TextView forumNewTabDesc = null;
    private final List<ForumTab> forumTabs = new ArrayList<>();
    private String activeForumTabId = null;
    private int nextForumTabSeq = 1;
    private volatile boolean forumLightTheme = false;
    private final Map<String, String> assetTextCache = new HashMap<>();

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        imagePickerLauncher = registerForActivityResult(
            new ActivityResultContracts.OpenDocument(),
            this::handlePickedImageUri
        );
        notificationPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            ignored -> { }
        );
        MusicPlaybackService.setActivityListener(this);
        configureSystemBars();
        configureWebViewBridge();
        configureBackHandler();
        handleForumIntentIfPresent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleForumIntentIfPresent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        MusicPlaybackService.setActivityListener(this);
        if (suppressOsKeyboard && !isForumVisible()) {
            hideSoftKeyboardInternal();
        }
        if (awaitingInstallPermission && pendingApkFile != null) {
            awaitingInstallPermission = false;
            File apk = pendingApkFile;
            pendingApkFile = null;
            if (apk.exists() && canInstallPackagesCompat()) {
                launchApkInstaller(apk);
            } else {
                emitUpdateEvent(
                    "error",
                    "Δεν δόθηκε άδεια εγκατάστασης άγνωστων εφαρμογών. Πατήστε ξανά Λήψη αν θέλετε να συνεχίσετε.",
                    ""
                );
            }
        }
    }

    @Override
    public void onDestroy() {
        MusicPlaybackService.setActivityListener(null);
        try {
            stopService(new Intent(this, MusicPlaybackService.class));
        } catch (Exception ignored) { }
        updateExecutor.shutdownNow();
        for (ForumTab tab : forumTabs) {
            if (tab != null && tab.webView != null) {
                try {
                    tab.webView.stopLoading();
                    tab.webView.loadUrl("about:blank");
                    tab.webView.removeAllViews();
                    tab.webView.destroy();
                } catch (Exception ignored) { }
            }
        }
        forumTabs.clear();
        activeForumTabId = null;
        super.onDestroy();
    }

    public void dispatchMusicActionFromNotification(String jsAction) {
        final String actionJson = JSONObject.quote(jsAction == null ? "" : jsAction);
        runOnUiThread(() -> {
            WebView webView = bridge != null ? bridge.getWebView() : null;
            if (webView == null) return;
            webView.evaluateJavascript(
                "if (window.__onMathGlassAndroidMusicAction) { window.__onMathGlassAndroidMusicAction(" + actionJson + "); }",
                null
            );
        });
    }

    private void ensureNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED) {
            return;
        }
        if (requestedNotificationPermissionOnce) return;
        requestedNotificationPermissionOnce = true;
        if (notificationPermissionLauncher != null) {
            try {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS);
            } catch (Exception ignored) { }
        }
    }

    private void handleForumIntentIfPresent(Intent intent) {
        if (intent == null) return;
        if (!Intent.ACTION_VIEW.equals(intent.getAction())) return;
        Uri data = intent.getData();
        if (data == null) return;
        String raw = data.toString();
        if (raw.startsWith("https://www.mathematica.gr/forum")) {
            openForumBrowserInternal(raw);
        }
    }

    private boolean isForumVisible() {
        return forumContainer != null && forumContainer.getVisibility() == View.VISIBLE;
    }

    private static boolean isTargetOverrideUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            Uri u = Uri.parse(rawUrl.trim());
            if (!"https".equalsIgnoreCase(u.getScheme())) return false;
            if (!"www.mathematica.gr".equalsIgnoreCase(u.getHost())) return false;
            String path = u.getPath();
            if ("/forum/".equals(path)) {
                String q = u.getQuery();
                return q == null || q.isEmpty();
            }
            if ("/forum/viewtopic.php".equals(path)) {
                for (String key : new String[]{"p", "t", "f"}) {
                    String val = u.getQueryParameter(key);
                    if (val != null && !val.trim().isEmpty()) return true;
                }
                return false;
            }
            if ("/forum/posting.php".equals(path)) {
                String mode = u.getQueryParameter("mode");
                return mode != null && !mode.trim().isEmpty();
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isTargetReplyUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            Uri u = Uri.parse(rawUrl.trim());
            if (!"https".equalsIgnoreCase(u.getScheme())) return false;
            if (!"www.mathematica.gr".equalsIgnoreCase(u.getHost())) return false;
            if (!"/forum/posting.php".equals(u.getPath())) return false;
            String mode = u.getQueryParameter("mode");
            return mode != null && !mode.trim().isEmpty();
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isBlankWebUrl(String rawUrl) {
        if (rawUrl == null) return true;
        String s = rawUrl.trim().toLowerCase(Locale.ROOT);
        return s.isEmpty() || "about:blank".equals(s);
    }

    private static String normalizeForumUrl(String rawUrl) {
        return normalizeWebUrl(rawUrl, FORUM_DEFAULT_URL);
    }

    private static String normalizeWebUrl(String rawUrl, String fallback) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return fallback;
        String trimmed = rawUrl.trim();
        if ("about:blank".equalsIgnoreCase(trimmed)) return "about:blank";
        try {
            String candidate = trimmed.matches("^[a-zA-Z][a-zA-Z0-9+.-]*://.*") ? trimmed : ("https://" + trimmed);
            Uri u = Uri.parse(candidate);
            String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
            if ("https".equals(scheme) || "http".equals(scheme)) {
                return u.toString();
            }
        } catch (Exception ignored) { }
        return fallback;
    }

    private void saveLastForumUrl(String url) {
        if (isBlankWebUrl(url)) return;
        String low = url.toLowerCase(Locale.ROOT);
        if (!low.startsWith("http://") && !low.startsWith("https://")) return;
        try {
            getSharedPreferences(INLINE_PREFS_NAME, MODE_PRIVATE)
                .edit()
                .putString(FORUM_LAST_URL_PREF, url)
                .apply();
        } catch (Exception ignored) { }
    }

    private String getSavedLastForumUrl() {
        try {
            String saved = getSharedPreferences(INLINE_PREFS_NAME, MODE_PRIVATE).getString(FORUM_LAST_URL_PREF, null);
            if (saved != null && (saved.startsWith("http://") || saved.startsWith("https://"))) {
                return saved;
            }
        } catch (Exception ignored) { }
        return FORUM_DEFAULT_URL;
    }

    private static String deriveTabTitleFromUrl(String url) {
        if (isBlankWebUrl(url)) return "Νέα καρτέλα";
        try {
            Uri u = Uri.parse(url);
            String host = u.getHost();
            if (host != null && !host.isEmpty()) {
                return host.replaceFirst("^www\\.", "");
            }
        } catch (Exception ignored) { }
        return url;
    }

    private static String guessMimeType(String path) {
        String lower = path == null ? "" : path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".wasm")) return "application/wasm";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".ogg")) return "audio/ogg";
        if (lower.endsWith(".m4a")) return "audio/mp4";
        if (lower.endsWith(".aac")) return "audio/aac";
        if (lower.endsWith(".flac")) return "audio/flac";
        if (lower.endsWith(".opus")) return "audio/opus";
        if (lower.endsWith(".webm")) return "audio/webm";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".txt")) return "text/plain";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".otf")) return "font/otf";
        if (lower.endsWith(".data") || lower.endsWith(".bcmap") || lower.endsWith(".pfb")) return "application/octet-stream";
        return "application/octet-stream";
    }

    private String readPublicAssetText(String relPath) {
        synchronized (assetTextCache) {
            if (assetTextCache.containsKey(relPath)) {
                return assetTextCache.get(relPath);
            }
        }
        String clean = relPath.replaceAll("^/+", "");
        try (InputStream is = getAssets().open("public/" + clean);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            String text = bos.toString(StandardCharsets.UTF_8.name());
            synchronized (assetTextCache) {
                assetTextCache.put(relPath, text);
            }
            return text;
        } catch (Exception e) {
            return "";
        }
    }

    private static final class BoundedInputStream extends InputStream {
        private final InputStream delegate;
        private long remaining;

        BoundedInputStream(InputStream delegate, long limit) {
            this.delegate = delegate;
            this.remaining = Math.max(0L, limit);
        }

        @Override
        public int read() throws IOException {
            if (remaining <= 0L) return -1;
            int b = delegate.read();
            if (b != -1) remaining--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (remaining <= 0L) return -1;
            int toRead = (int) Math.min(len, remaining);
            int n = delegate.read(b, off, toRead);
            if (n > 0) remaining -= n;
            return n;
        }

        @Override
        public void close() throws IOException {
            delegate.close();
        }
    }

    private static void skipFully(InputStream is, long bytesToSkip) throws IOException {
        long remaining = bytesToSkip;
        byte[] scratch = null;
        while (remaining > 0L) {
            long skipped = is.skip(remaining);
            if (skipped > 0L) {
                remaining -= skipped;
            } else {
                if (scratch == null) scratch = new byte[8192];
                int n = is.read(scratch, 0, (int) Math.min(scratch.length, remaining));
                if (n < 0) break;
                remaining -= n;
            }
        }
    }

    private WebResourceResponse serveLocalInlineAsset(Uri uri, WebResourceRequest request) {
        String rawPath = uri.getPath();
        if (rawPath == null || rawPath.isEmpty() || "/".equals(rawPath)) {
            rawPath = "/popup.html";
        }
        String clean = rawPath.replaceFirst("^/+", "");
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Accept-Ranges", "bytes");
        headers.put("Cache-Control", "no-cache");
        if (clean.contains("..") || clean.contains("\\")) {
            return new WebResourceResponse(
                "text/plain",
                "utf-8",
                404,
                "Not Found",
                headers,
                new ByteArrayInputStream(new byte[0])
            );
        }
        String assetPath = "public/" + clean;
        String mime = guessMimeType(clean);
        String encoding = (mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("svg"))
            ? "utf-8"
            : null;
        String rangeHeader = null;
        if (request != null && request.getRequestHeaders() != null) {
            for (Map.Entry<String, String> entry : request.getRequestHeaders().entrySet()) {
                if (entry.getKey() != null && "range".equalsIgnoreCase(entry.getKey())) {
                    rangeHeader = entry.getValue();
                    break;
                }
            }
        }
        try {
            long totalSize = -1L;
            InputStream fullStream = null;
            byte[] bufferedBytes = null;
            try {
                AssetFileDescriptor afd = getAssets().openFd(assetPath);
                totalSize = afd.getLength();
                fullStream = afd.createInputStream();
            } catch (IOException compressedOrMissing) {
                fullStream = getAssets().open(assetPath);
            }

            if (rangeHeader != null && rangeHeader.trim().toLowerCase(Locale.ROOT).startsWith("bytes=")) {
                if (totalSize < 0L) {
                    try (InputStream tmp = fullStream; ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = tmp.read(buf)) != -1) {
                            bos.write(buf, 0, n);
                        }
                        bufferedBytes = bos.toByteArray();
                        totalSize = bufferedBytes.length;
                    }
                    fullStream = new ByteArrayInputStream(bufferedBytes);
                }
                String spec = rangeHeader.trim().substring(6).trim();
                int commaIdx = spec.indexOf(',');
                if (commaIdx >= 0) spec = spec.substring(0, commaIdx).trim();
                int dashIdx = spec.indexOf('-');
                String startPart = dashIdx >= 0 ? spec.substring(0, dashIdx).trim() : "";
                String endPart = dashIdx >= 0 ? spec.substring(dashIdx + 1).trim() : "";
                long start = 0L;
                long end = totalSize - 1L;
                boolean valid = totalSize > 0L && dashIdx >= 0 && (!startPart.isEmpty() || !endPart.isEmpty());
                if (valid) {
                    try {
                        if (startPart.isEmpty()) {
                            long suffix = Long.parseLong(endPart);
                            start = Math.max(0L, totalSize - suffix);
                            end = totalSize - 1L;
                        } else {
                            start = Long.parseLong(startPart);
                            if (!endPart.isEmpty()) {
                                end = Math.min(Long.parseLong(endPart), totalSize - 1L);
                            }
                        }
                    } catch (NumberFormatException nfe) {
                        valid = false;
                    }
                }
                if (!valid || start < 0L || start >= totalSize || end < start) {
                    try { fullStream.close(); } catch (Exception ignored) { }
                    headers.put("Content-Range", "bytes */" + Math.max(0L, totalSize));
                    return new WebResourceResponse(mime, encoding, 416, "Range Not Satisfiable", headers, new ByteArrayInputStream(new byte[0]));
                }
                long len = (end - start) + 1L;
                skipFully(fullStream, start);
                headers.put("Content-Range", "bytes " + start + "-" + end + "/" + totalSize);
                headers.put("Content-Length", String.valueOf(len));
                return new WebResourceResponse(mime, encoding, 206, "Partial Content", headers, new BoundedInputStream(fullStream, len));
            }

            if (totalSize >= 0L) {
                headers.put("Content-Length", String.valueOf(totalSize));
            }
            return new WebResourceResponse(mime, encoding, 200, "OK", headers, fullStream);
        } catch (IOException e) {
            return new WebResourceResponse(
                "application/octet-stream",
                null,
                404,
                "Not Found",
                headers,
                new ByteArrayInputStream(new byte[0])
            );
        }
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private ForumTab getActiveForumTab() {
        if (activeForumTabId == null) return null;
        for (ForumTab t : forumTabs) {
            if (t.id.equals(activeForumTabId)) return t;
        }
        return forumTabs.isEmpty() ? null : forumTabs.get(0);
    }

    private ForumTab findForumTabByWebView(WebView view) {
        if (view == null) return null;
        for (ForumTab t : forumTabs) {
            if (t.webView == view) return t;
        }
        return null;
    }

    private Button makeChromeToolbarBtn(String label, int minWidthDp, float textSp) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setSingleLine(true);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, textSp);
        b.setMinWidth(0);
        b.setMinimumWidth(dp(minWidthDp));
        b.setMinHeight(0);
        b.setMinimumHeight(dp(34));
        int ph = dp(8);
        int pv = dp(4);
        b.setPadding(ph, pv, ph, pv);
        return b;
    }

    private void applyForumThemeColors() {
        if (forumContainer == null) return;
        boolean light = forumLightTheme;
        int bgMain = Color.parseColor(light ? "#dee1e6" : "#14161f");
        int bgNav = Color.parseColor(light ? "#ffffff" : "#222536");
        int bgOmni = Color.parseColor(light ? "#f1f3f6" : "#12141e");
        int ink = Color.parseColor(light ? "#111318" : "#eceef2");
        int inkSoft = Color.parseColor(light ? "#4b5563" : "#9aa2b4");
        int border = Color.parseColor(light ? "#26111214" : "#26ffffff");
        int accent = Color.parseColor(light ? "#5b4cf0" : "#8b7bff");
        int accentSoft = Color.parseColor(light ? "#225b4cf0" : "#338b7bff");

        forumContainer.setBackgroundColor(bgMain);
        if (forumTabStripRow != null) forumTabStripRow.setBackgroundColor(bgMain);
        if (forumNavRow != null) forumNavRow.setBackgroundColor(bgNav);
        if (forumOmniboxWrap != null) {
            GradientDrawable omniBg = new GradientDrawable();
            omniBg.setColor(bgOmni);
            omniBg.setCornerRadius(dp(999));
            omniBg.setStroke(dp(1), border);
            forumOmniboxWrap.setBackground(omniBg);
        }
        if (forumUrlEdit != null) {
            forumUrlEdit.setTextColor(ink);
            forumUrlEdit.setHintTextColor(inkSoft);
        }
        if (forumBackToAppBtn != null) {
            GradientDrawable backBg = new GradientDrawable();
            backBg.setColor(accentSoft);
            backBg.setCornerRadius(dp(999));
            backBg.setStroke(dp(1), accent);
            forumBackToAppBtn.setBackground(backBg);
            forumBackToAppBtn.setTextColor(ink);
        }
        for (Button btn : new Button[]{forumNewTabBtn, forumNavBackBtn, forumNavFwdBtn, forumNavReloadBtn, forumNavHomeBtn, forumMoreBtn}) {
            if (btn == null) continue;
            btn.setBackgroundColor(Color.TRANSPARENT);
            btn.setTextColor(ink);
        }
        if (forumNewTabCardWrap != null) forumNewTabCardWrap.setBackgroundColor(Color.parseColor(light ? "#f4f6fb" : "#151722"));
        if (forumNewTabCard != null) {
            GradientDrawable cardBg = new GradientDrawable();
            cardBg.setColor(bgNav);
            cardBg.setCornerRadius(dp(16));
            cardBg.setStroke(dp(1), border);
            forumNewTabCard.setBackground(cardBg);
        }
        if (forumNewTabTitle != null) forumNewTabTitle.setTextColor(ink);
        if (forumNewTabDesc != null) forumNewTabDesc.setTextColor(inkSoft);
        renderForumTabsUi();
        syncForumNavUi();
    }

    private void renderForumTabsUi() {
        if (forumTabBarLinear == null) return;
        forumTabBarLinear.removeAllViews();
        boolean light = forumLightTheme;
        int activeBg = Color.parseColor(light ? "#ffffff" : "#222536");
        int inactiveBg = Color.parseColor(light ? "#10000000" : "#12ffffff");
        int activeInk = Color.parseColor(light ? "#111318" : "#eceef2");
        int softInk = Color.parseColor(light ? "#4b5563" : "#9aa2b4");

        for (final ForumTab tab : forumTabs) {
            boolean isActive = tab.id.equals(activeForumTabId);
            LinearLayout pill = new LinearLayout(this);
            pill.setOrientation(LinearLayout.HORIZONTAL);
            pill.setGravity(Gravity.CENTER_VERTICAL);
            GradientDrawable pillBg = new GradientDrawable();
            pillBg.setColor(isActive ? activeBg : inactiveBg);
            pillBg.setCornerRadii(new float[]{dp(10), dp(10), dp(10), dp(10), 0, 0, 0, 0});
            pill.setBackground(pillBg);
            int pH = dp(10);
            int pV = dp(6);
            pill.setPadding(pH, pV, dp(4), pV);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                dp(32)
            );
            lp.setMargins(dp(2), 0, dp(2), 0);
            pill.setLayoutParams(lp);
            pill.setOnClickListener(v -> activateForumTab(tab.id));

            TextView titleTv = new TextView(this);
            titleTv.setText(tab.title != null && !tab.title.isEmpty() ? tab.title : "Νέα καρτέλα");
            titleTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            titleTv.setTextColor(isActive ? activeInk : softInk);
            titleTv.setSingleLine(true);
            titleTv.setEllipsize(TextUtils.TruncateAt.END);
            titleTv.setMaxWidth(dp(140));
            pill.addView(titleTv);

            TextView closeTv = new TextView(this);
            closeTv.setText("×");
            closeTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            closeTv.setTextColor(isActive ? activeInk : softInk);
            closeTv.setGravity(Gravity.CENTER);
            closeTv.setPadding(dp(8), 0, dp(6), 0);
            closeTv.setOnClickListener(v -> closeForumTab(tab.id));
            pill.addView(closeTv);

            forumTabBarLinear.addView(pill);
        }
    }

    private void syncForumNavUi() {
        ForumTab active = getActiveForumTab();
        boolean hasTab = active != null;
        boolean isBlank = !hasTab || active.isBlank || isBlankWebUrl(active.url);
        if (forumNavBackBtn != null) {
            boolean canBack = hasTab && !isBlank && active.webView.canGoBack();
            forumNavBackBtn.setEnabled(canBack);
            forumNavBackBtn.setAlpha(canBack ? 1f : 0.35f);
        }
        if (forumNavFwdBtn != null) {
            boolean canFwd = hasTab && active.webView.canGoForward();
            forumNavFwdBtn.setEnabled(canFwd);
            forumNavFwdBtn.setAlpha(canFwd ? 1f : 0.35f);
        }
        if (forumUrlEdit != null && !forumUrlEdit.hasFocus()) {
            forumUrlEdit.setText(isBlank ? "" : active.url);
        }
        if (forumLockBadge != null) {
            boolean isHttps = hasTab && !isBlank && active.url.toLowerCase(Locale.ROOT).startsWith("https://");
            forumLockBadge.setText(isHttps ? "🔒" : "🌐");
            forumLockBadge.setTextColor(Color.parseColor(isHttps ? "#10b981" : "#94a3b8"));
        }
        if (forumNewTabCardWrap != null) {
            forumNewTabCardWrap.setVisibility(isBlank ? View.VISIBLE : View.GONE);
        }
        for (ForumTab t : forumTabs) {
            boolean visible = active != null && t.id.equals(active.id) && !t.isBlank && !isBlankWebUrl(t.url);
            t.webView.setVisibility(visible ? View.VISIBLE : View.GONE);
        }
    }

    private void navigateForumTab(ForumTab tab, String rawUrl) {
        if (tab == null) return;
        String nextUrl = normalizeWebUrl(rawUrl, FORUM_DEFAULT_URL);
        if (isBlankWebUrl(nextUrl)) {
            tab.isBlank = true;
            tab.url = "about:blank";
            tab.title = "Νέα καρτέλα";
            tab.webView.loadUrl("about:blank");
        } else {
            tab.isBlank = false;
            tab.url = nextUrl;
            tab.title = deriveTabTitleFromUrl(nextUrl);
            saveLastForumUrl(nextUrl);
            tab.webView.loadUrl(nextUrl);
        }
        renderForumTabsUi();
        syncForumNavUi();
    }

    private void activateForumTab(String tabId) {
        for (ForumTab t : forumTabs) {
            if (t.id.equals(tabId)) {
                activeForumTabId = t.id;
                if (!t.isBlank) saveLastForumUrl(t.url);
                renderForumTabsUi();
                syncForumNavUi();
                t.webView.requestFocus();
                return;
            }
        }
    }

    private void closeForumTab(String tabId) {
        int idx = -1;
        for (int i = 0; i < forumTabs.size(); i++) {
            if (forumTabs.get(i).id.equals(tabId)) {
                idx = i;
                break;
            }
        }
        if (idx < 0) return;
        ForumTab removed = forumTabs.remove(idx);
        if (removed != null && removed.webView != null) {
            try {
                if (forumWebStack != null) forumWebStack.removeView(removed.webView);
                removed.webView.stopLoading();
                removed.webView.loadUrl("about:blank");
                removed.webView.removeAllViews();
                removed.webView.destroy();
            } catch (Exception ignored) { }
        }
        if (forumTabs.isEmpty()) {
            activeForumTabId = null;
            hideForumBrowserInternal();
            return;
        }
        if (tabId.equals(activeForumTabId)) {
            activeForumTabId = forumTabs.get(Math.min(idx, forumTabs.size() - 1)).id;
        }
        renderForumTabsUi();
        syncForumNavUi();
    }

    private ForumTab createForumTab(String initialUrl, boolean activate) {
        ensureForumBrowserCreated();
        if (forumWebStack == null) return null;

        final String cleanUrl = isBlankWebUrl(initialUrl) ? "about:blank" : normalizeWebUrl(initialUrl, FORUM_DEFAULT_URL);
        final boolean blank = isBlankWebUrl(cleanUrl);
        final WebView wv = new WebView(this);
        wv.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        WebSettings settings = wv.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        wv.setFocusable(true);
        wv.setFocusableInTouchMode(true);
        wv.addJavascriptInterface(new MathGlassAndroidBridge(), "MathGlassAndroid");

        final ForumTab tab = new ForumTab(
            "tab-" + (nextForumTabSeq++),
            cleanUrl,
            deriveTabTitleFromUrl(cleanUrl),
            blank,
            wv
        );

        wv.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onReceivedTitle(WebView view, String title) {
                super.onReceivedTitle(view, title);
                ForumTab owner = findForumTabByWebView(view);
                if (owner != null && !owner.isBlank && title != null && !title.trim().isEmpty()) {
                    owner.title = title.trim();
                    renderForumTabsUi();
                }
            }
        });

        wv.setWebViewClient(new WebViewClient() {
            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                super.doUpdateVisitedHistory(view, url, isReload);
                ForumTab owner = findForumTabByWebView(view);
                if (owner != null && url != null && !isBlankWebUrl(url) && url.startsWith("http")) {
                    owner.isBlank = false;
                    owner.url = url;
                    saveLastForumUrl(url);
                    if (owner.id.equals(activeForumTabId)) syncForumNavUi();
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request != null ? request.getUrl() : null;
                if (u == null) return false;
                String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
                if ("https".equals(scheme) || "http".equals(scheme)) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) { }
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request != null ? request.getUrl() : null;
                if (u != null) {
                    String host = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
                    if ("https".equalsIgnoreCase(u.getScheme()) && INLINE_ASSET_HOST.equals(host)) {
                        WebResourceResponse localResp = serveLocalInlineAsset(u, request);
                        if (localResp != null) return localResp;
                    }
                    String raw = u.toString().toLowerCase(Locale.ROOT);
                    ForumTab owner = findForumTabByWebView(view);
                    String pageUrl = owner != null ? owner.url : "";
                    if (host.contains("jsdelivr.net") && raw.contains("katex") && isTargetOverrideUrl(pageUrl) && readInlineForumOverridePref()) {
                        return new WebResourceResponse(
                            "text/plain",
                            "utf-8",
                            200,
                            "OK",
                            new HashMap<>(),
                            new ByteArrayInputStream(new byte[0])
                        );
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                ForumTab owner = findForumTabByWebView(view);
                if (owner != null && url != null && !isBlankWebUrl(url)) {
                    owner.isBlank = false;
                    owner.url = url;
                    owner.title = deriveTabTitleFromUrl(url);
                    renderForumTabsUi();
                    if (owner.id.equals(activeForumTabId)) syncForumNavUi();
                }
                if (isTargetOverrideUrl(url) && readInlineForumOverridePref()) {
                    injectEarlyKatexBlocker(view);
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                ForumTab owner = findForumTabByWebView(view);
                if (owner != null && url != null && !isBlankWebUrl(url)) {
                    owner.isBlank = false;
                    owner.url = url;
                    saveLastForumUrl(url);
                    String t = view.getTitle();
                    if (t != null && !t.trim().isEmpty()) owner.title = t.trim();
                    renderForumTabsUi();
                    if (owner.id.equals(activeForumTabId)) syncForumNavUi();
                }
                if (isTargetOverrideUrl(url)) {
                    injectForumOverrideAndInline(view, url);
                }
            }
        });

        forumTabs.add(tab);
        forumWebStack.addView(wv, 0);
        if (activate) activeForumTabId = tab.id;
        if (!blank) {
            saveLastForumUrl(cleanUrl);
            wv.loadUrl(cleanUrl);
        }
        renderForumTabsUi();
        syncForumNavUi();
        return tab;
    }

    private void showForumOverflowMenu(View anchor) {
        PopupMenu popup = new PopupMenu(this, anchor);
        popup.getMenu().add(0, 1, 0, "Νέα καρτέλα");
        popup.getMenu().add(0, 2, 1, "Αρχική mathematica.gr");
        popup.getMenu().add(0, 3, 2, "Άνοιγμα σε εξωτερικό browser");
        popup.getMenu().add(0, 4, 3, "Κλείσιμο τρέχουσας καρτέλας");
        popup.getMenu().add(0, 5, 4, "Επιστροφή στο MathGlass");
        popup.setOnMenuItemClickListener(item -> {
            int id = item.getItemId();
            if (id == 1) {
                createForumTab("about:blank", true);
                return true;
            }
            if (id == 2) {
                ForumTab active = getActiveForumTab();
                if (active != null) navigateForumTab(active, FORUM_DEFAULT_URL);
                else createForumTab(FORUM_DEFAULT_URL, true);
                return true;
            }
            if (id == 3) {
                ForumTab active = getActiveForumTab();
                String url = (active != null && !active.isBlank) ? active.url : FORUM_DEFAULT_URL;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) { }
                return true;
            }
            if (id == 4) {
                if (activeForumTabId != null) closeForumTab(activeForumTabId);
                return true;
            }
            if (id == 5) {
                hideForumBrowserInternal();
                return true;
            }
            return false;
        });
        popup.show();
    }

    private void ensureForumBrowserCreated() {
        if (forumContainer != null) return;
        ViewGroup root = findViewById(android.R.id.content);
        if (root == null) return;

        try {
            forumLightTheme = getSharedPreferences(INLINE_PREFS_NAME, MODE_PRIVATE).getBoolean(FORUM_LIGHT_THEME_PREF, false);
        } catch (Exception ignored) { }

        forumContainer = new LinearLayout(this);
        forumContainer.setOrientation(LinearLayout.VERTICAL);
        forumContainer.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        forumContainer.setVisibility(View.GONE);

        // Top Bar Row 1: Top-left ← MathGlass + Chrome Tabs + New Tab (+)
        forumTabStripRow = new LinearLayout(this);
        forumTabStripRow.setOrientation(LinearLayout.HORIZONTAL);
        forumTabStripRow.setGravity(Gravity.CENTER_VERTICAL);
        forumTabStripRow.setPadding(dp(6), dp(6), dp(6), 0);

        forumBackToAppBtn = makeChromeToolbarBtn("← MathGlass", 88, 12f);
        LinearLayout.LayoutParams backLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            dp(30)
        );
        backLp.setMargins(0, 0, dp(6), dp(4));
        forumBackToAppBtn.setLayoutParams(backLp);
        forumBackToAppBtn.setOnClickListener(v -> hideForumBrowserInternal());
        forumTabStripRow.addView(forumBackToAppBtn);

        HorizontalScrollView tabScroll = new HorizontalScrollView(this);
        tabScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout.LayoutParams scrollLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        tabScroll.setLayoutParams(scrollLp);
        forumTabBarLinear = new LinearLayout(this);
        forumTabBarLinear.setOrientation(LinearLayout.HORIZONTAL);
        forumTabBarLinear.setGravity(Gravity.BOTTOM);
        tabScroll.addView(forumTabBarLinear);
        forumTabStripRow.addView(tabScroll);

        forumNewTabBtn = makeChromeToolbarBtn("+", 34, 17f);
        forumNewTabBtn.setOnClickListener(v -> createForumTab("about:blank", true));
        forumTabStripRow.addView(forumNewTabBtn);
        forumContainer.addView(forumTabStripRow);

        // Top Bar Row 2: Back, Forward, Reload, Home, Omnibox, 3-dot Menu
        forumNavRow = new LinearLayout(this);
        forumNavRow.setOrientation(LinearLayout.HORIZONTAL);
        forumNavRow.setGravity(Gravity.CENTER_VERTICAL);
        forumNavRow.setPadding(dp(4), dp(4), dp(4), dp(6));

        forumNavBackBtn = makeChromeToolbarBtn("◀", 34, 13f);
        forumNavBackBtn.setOnClickListener(v -> {
            ForumTab t = getActiveForumTab();
            if (t != null && !t.isBlank && t.webView.canGoBack()) t.webView.goBack();
        });
        forumNavFwdBtn = makeChromeToolbarBtn("▶", 34, 13f);
        forumNavFwdBtn.setOnClickListener(v -> {
            ForumTab t = getActiveForumTab();
            if (t != null && t.webView.canGoForward()) t.webView.goForward();
        });
        forumNavReloadBtn = makeChromeToolbarBtn("↻", 34, 16f);
        forumNavReloadBtn.setOnClickListener(v -> {
            ForumTab t = getActiveForumTab();
            if (t != null && !t.isBlank) t.webView.reload();
        });
        forumNavHomeBtn = makeChromeToolbarBtn("⌂", 34, 16f);
        forumNavHomeBtn.setOnClickListener(v -> {
            ForumTab t = getActiveForumTab();
            if (t != null) navigateForumTab(t, FORUM_DEFAULT_URL);
            else createForumTab(FORUM_DEFAULT_URL, true);
        });

        forumOmniboxWrap = new LinearLayout(this);
        forumOmniboxWrap.setOrientation(LinearLayout.HORIZONTAL);
        forumOmniboxWrap.setGravity(Gravity.CENTER_VERTICAL);
        forumOmniboxWrap.setPadding(dp(10), 0, dp(10), 0);
        LinearLayout.LayoutParams omniLp = new LinearLayout.LayoutParams(0, dp(34), 1f);
        omniLp.setMargins(dp(4), 0, dp(4), 0);
        forumOmniboxWrap.setLayoutParams(omniLp);

        forumLockBadge = new TextView(this);
        forumLockBadge.setText("🌐");
        forumLockBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        forumLockBadge.setPadding(0, 0, dp(6), 0);
        forumOmniboxWrap.addView(forumLockBadge);

        forumUrlEdit = new EditText(this);
        forumUrlEdit.setHint("Πληκτρολογήστε διεύθυνση URL...");
        forumUrlEdit.setSingleLine(true);
        forumUrlEdit.setBackground(null);
        forumUrlEdit.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        forumUrlEdit.setPadding(0, 0, 0, 0);
        forumUrlEdit.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        forumUrlEdit.setImeOptions(EditorInfo.IME_ACTION_GO);
        forumUrlEdit.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        forumUrlEdit.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO
                || actionId == EditorInfo.IME_ACTION_DONE
                || (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN)) {
                String raw = forumUrlEdit.getText() != null ? forumUrlEdit.getText().toString().trim() : "";
                if (!raw.isEmpty()) {
                    ForumTab t = getActiveForumTab();
                    if (t != null) navigateForumTab(t, raw);
                    else createForumTab(raw, true);
                }
                forumUrlEdit.clearFocus();
                hideSoftKeyboardInternal();
                return true;
            }
            return false;
        });
        forumOmniboxWrap.addView(forumUrlEdit);

        forumMoreBtn = makeChromeToolbarBtn("⋮", 34, 17f);
        forumMoreBtn.setOnClickListener(this::showForumOverflowMenu);

        forumNavRow.addView(forumNavBackBtn);
        forumNavRow.addView(forumNavFwdBtn);
        forumNavRow.addView(forumNavReloadBtn);
        forumNavRow.addView(forumNavHomeBtn);
        forumNavRow.addView(forumOmniboxWrap);
        forumNavRow.addView(forumMoreBtn);
        forumContainer.addView(forumNavRow);

        // Content Stack: per-tab WebViews + clean New Tab empty state
        forumWebStack = new FrameLayout(this);
        forumWebStack.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        ));

        forumNewTabCardWrap = new LinearLayout(this);
        forumNewTabCardWrap.setGravity(Gravity.CENTER);
        forumNewTabCardWrap.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        forumNewTabCardWrap.setVisibility(View.GONE);

        forumNewTabCard = new LinearLayout(this);
        forumNewTabCard.setOrientation(LinearLayout.VERTICAL);
        forumNewTabCard.setGravity(Gravity.CENTER_HORIZONTAL);
        forumNewTabCard.setPadding(dp(22), dp(22), dp(22), dp(22));
        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(dp(300), ViewGroup.LayoutParams.WRAP_CONTENT);
        forumNewTabCard.setLayoutParams(cardLp);

        forumNewTabTitle = new TextView(this);
        forumNewTabTitle.setText("Νέα Καρτέλα · MathGlass Web");
        forumNewTabTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        forumNewTabTitle.setGravity(Gravity.CENTER);
        forumNewTabCard.addView(forumNewTabTitle);

        forumNewTabDesc = new TextView(this);
        forumNewTabDesc.setText("Πληκτρολογήστε οποιαδήποτε διεύθυνση στη γραμμή URL επάνω ή ανοίξτε το mathematica.gr.");
        forumNewTabDesc.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        forumNewTabDesc.setGravity(Gravity.CENTER);
        forumNewTabDesc.setPadding(0, dp(8), 0, dp(16));
        forumNewTabCard.addView(forumNewTabDesc);

        Button openForumBtn = new Button(this);
        openForumBtn.setText("Άνοιγμα mathematica.gr");
        openForumBtn.setAllCaps(false);
        openForumBtn.setTextColor(Color.WHITE);
        GradientDrawable btnBg = new GradientDrawable();
        btnBg.setColor(Color.parseColor("#8b7bff"));
        btnBg.setCornerRadius(dp(10));
        openForumBtn.setBackground(btnBg);
        openForumBtn.setPadding(dp(16), dp(8), dp(16), dp(8));
        openForumBtn.setOnClickListener(v -> {
            ForumTab t = getActiveForumTab();
            if (t != null) navigateForumTab(t, FORUM_DEFAULT_URL);
            else createForumTab(FORUM_DEFAULT_URL, true);
        });
        forumNewTabCard.addView(openForumBtn);
        forumNewTabCardWrap.addView(forumNewTabCard);
        forumWebStack.addView(forumNewTabCardWrap);

        forumContainer.addView(forumWebStack);
        root.addView(forumContainer);
        applyForumThemeColors();
    }

    private void openForumBrowserInternal(String targetUrl) {
        final boolean hasExplicit = targetUrl != null && !targetUrl.trim().isEmpty();
        final String resolvedUrl = hasExplicit ? normalizeWebUrl(targetUrl, FORUM_DEFAULT_URL) : getSavedLastForumUrl();
        runOnUiThread(() -> {
            ensureForumBrowserCreated();
            if (forumContainer == null) return;
            suppressOsKeyboard = false;
            WebView capWebView = bridge != null ? bridge.getWebView() : null;
            if (capWebView != null) {
                capWebView.clearFocus();
                capWebView.evaluateJavascript("try{window.__enterMobileWebMode&&window.__enterMobileWebMode();}catch(e){}", null);
            }
            forumContainer.setVisibility(View.VISIBLE);
            forumContainer.bringToFront();

            if (forumTabs.isEmpty()) {
                createForumTab(resolvedUrl, true);
            } else if (hasExplicit) {
                ForumTab active = getActiveForumTab();
                if (active != null && !resolvedUrl.equals(active.url)) {
                    navigateForumTab(active, resolvedUrl);
                }
            }
            applyForumThemeColors();
            ForumTab active = getActiveForumTab();
            if (active != null && !active.isBlank) {
                active.webView.requestFocus();
            }
        });
    }

    private void hideForumBrowserInternal() {
        runOnUiThread(() -> {
            hideSoftKeyboardInternal();
            if (forumUrlEdit != null) forumUrlEdit.clearFocus();
            if (forumContainer != null) {
                forumContainer.setVisibility(View.GONE);
            }
            WebView capWebView = bridge != null ? bridge.getWebView() : null;
            if (capWebView != null) {
                capWebView.requestFocus();
                capWebView.evaluateJavascript("try{window.__exitMobileWebMode&&window.__exitMobileWebMode();}catch(e){}", null);
            }
        });
    }

    private void injectEarlyKatexBlocker(WebView view) {
        updateExecutor.execute(() -> {
            String blockerJs = readPublicAssetText("js/content/mathematica-katex-blocker.js");
            if (blockerJs.isEmpty()) return;
            runOnUiThread(() -> {
                if (findForumTabByWebView(view) != null) {
                    view.evaluateJavascript(blockerJs, null);
                }
            });
        });
    }

    private static String normalizeMathEngine(String raw) {
        if ("katex".equals(raw)) return "katex";
        if ("classic".equals(raw)) return "classic";
        if ("cm".equals(raw)) return "cm";
        if ("busytex".equals(raw)) return "busytex";
        return "latex";
    }

    private static String normalizeBusyTexFallback(String raw) {
        if ("none".equals(raw) || "off".equals(raw)) return "none";
        if ("latex".equals(raw)) return "latex";
        if ("katex".equals(raw)) return "katex";
        if ("cm".equals(raw)) return "cm";
        return "classic";
    }

    private String readInlineMathEnginePref() {
        try {
            SharedPreferences prefs = getSharedPreferences(INLINE_PREFS_NAME, MODE_PRIVATE);
            String rawVal = prefs.getString("latex_math_engine", null);
            if (rawVal != null) {
                JSONObject wrapped = new JSONObject(rawVal);
                return normalizeMathEngine(wrapped.optString("v", "cm"));
            }
        } catch (Exception ignored) { }
        return "cm";
    }

    private String readInlineBusyTexFallbackPref() {
        try {
            SharedPreferences prefs = getSharedPreferences(INLINE_PREFS_NAME, MODE_PRIVATE);
            String rawVal = prefs.getString("latex_busytex_fallback_engine", null);
            if (rawVal != null) {
                JSONObject wrapped = new JSONObject(rawVal);
                return normalizeBusyTexFallback(wrapped.optString("v", "none"));
            }
        } catch (Exception ignored) { }
        return "none";
    }

    private boolean readInlineForumOverridePref() {
        try {
            SharedPreferences prefs = getSharedPreferences(INLINE_PREFS_NAME, MODE_PRIVATE);
            String rawVal = prefs.getString("latex_forum_override_enabled", null);
            if (rawVal != null) {
                JSONObject wrapped = new JSONObject(rawVal);
                return wrapped.optBoolean("v", true);
            }
        } catch (Exception ignored) { }
        return true;
    }

    private static String buildCssInjectorJs(String styleId, String cssText) {
        return buildCssInjectorJs(styleId, cssText, false);
    }

    private static String buildCssInjectorJs(String styleId, String cssText, boolean markKatex) {
        String idJson = JSONObject.quote(styleId);
        String cssJson = JSONObject.quote(cssText);
        String attrJs = markKatex ? "s.setAttribute('data-mg-katex','1');" : "";
        return "(function(){try{var id=" + idJson + ";if(document.getElementById(id))return;"
            + "var s=document.createElement('style');s.id=id;" + attrJs + "s.textContent=" + cssJson + ";"
            + "(document.head||document.documentElement).appendChild(s);}catch(e){}})();";
    }

    private static String buildInlineRuntimeBridgeJs() {
        String baseUrl = JSONObject.quote("https://" + INLINE_ASSET_HOST + "/");
        return "(function(){"
            + "if(window.__mathglassInlineRuntime)return;"
            + "var BASE=" + baseUrl + ";"
            + "window.__mathglassInlineRuntime={"
            + "getURL:function(p){return BASE+String(p||'').replace(/^\\/+/, '');},"
            + "storageGet:function(keys){try{var arr=Array.isArray(keys)?keys:[keys];"
            + "var raw=window.MathGlassAndroid&&window.MathGlassAndroid.inlineStorageGet?window.MathGlassAndroid.inlineStorageGet(JSON.stringify(arr)):'{}';"
            + "return Promise.resolve(JSON.parse(raw||'{}'));}catch(e){return Promise.resolve({});}},"
            + "storageSet:function(obj){try{if(window.MathGlassAndroid&&window.MathGlassAndroid.inlineStorageSet){"
            + "window.MathGlassAndroid.inlineStorageSet(JSON.stringify(obj||{}));}}catch(e){}return Promise.resolve();}"
            + "};})();";
    }

    private void injectForumOverrideAndInline(WebView view, String pageUrl) {
        final boolean isReply = isTargetReplyUrl(pageUrl);
        final boolean overrideEnabled = readInlineForumOverridePref();
        updateExecutor.execute(() -> {
            String blockerJs = overrideEnabled ? readPublicAssetText("js/content/mathematica-katex-blocker.js") : "";
            String overrideCss = overrideEnabled ? readPublicAssetText("css/mathematica-latex-override.css") : "";
            String mjConfigJs = overrideEnabled ? readPublicAssetText("js/content/mathematica-mathjax-config.js") : "";
            String mjBundleJs = overrideEnabled ? readPublicAssetText("lib/mathjax/tex-svg-full.js") : "";
            String mjCmBundleJs = overrideEnabled ? readPublicAssetText("lib/mathjax-cm/tex-svg-cm.js") : "";
            String katexCssRaw = overrideEnabled ? readPublicAssetText("lib/katex/katex.min.css") : "";
            String katexJs = overrideEnabled ? readPublicAssetText("lib/katex/katex.min.js") : "";
            String overrideJs = overrideEnabled ? readPublicAssetText("js/content/mathematica-latex-override.js") : "";
            String engineVal = overrideEnabled ? readInlineMathEnginePref() : "cm";
            String fallbackVal = overrideEnabled ? readInlineBusyTexFallbackPref() : "none";

            String katexCss = katexCssRaw.isEmpty()
                ? ""
                : katexCssRaw.replace("url(fonts/", "url(https://" + INLINE_ASSET_HOST + "/lib/katex/fonts/");

            String inlineCss = isReply ? readPublicAssetText("css/inline-mathematica.css") : "";
            String inlineJs = isReply ? readPublicAssetText("js/content/mathematica-inline.js") : "";

            runOnUiThread(() -> {
                if (findForumTabByWebView(view) == null) return;
                if (overrideEnabled || isReply) {
                    view.evaluateJavascript(buildInlineRuntimeBridgeJs(), null);
                }
                if (overrideEnabled) {
                    if (!blockerJs.isEmpty()) view.evaluateJavascript(blockerJs, null);
                    if (!overrideCss.isEmpty()) {
                        view.evaluateJavascript(buildCssInjectorJs("mg-override-css", overrideCss), null);
                    }
                    if (!katexCss.isEmpty()) {
                        view.evaluateJavascript(buildCssInjectorJs("mg-katex-css", katexCss, true), null);
                    }
                    if (!katexJs.isEmpty()) {
                        String katexLoader = "(function(){try{if(window.__mathglassKatex&&typeof window.__mathglassKatex.renderToString==='function')return;"
                            + "var module={exports:{}};var exports=module.exports;\n"
                            + katexJs
                            + "\nwindow.__mathglassKatex=(module.exports&&module.exports.default)||module.exports||exports.katex;}catch(e){}})();";
                        view.evaluateJavascript(katexLoader, null);
                    }
                    view.evaluateJavascript(
                        "window.__mathglassOverrideEnabled=true;window.__mathglassOverrideEngine=" + JSONObject.quote(engineVal) + ";window.__mathglassOverrideBusytexFallback=" + JSONObject.quote(fallbackVal) + ";",
                        null
                    );
                    if (!mjConfigJs.isEmpty() && !mjBundleJs.isEmpty()) {
                        String mathJaxLoader = "(function(){if(!window.MathJax||typeof window.MathJax.tex2svg!=='function'){"
                            + mjConfigJs + "\n" + mjBundleJs
                            + "}})();";
                        view.evaluateJavascript(mathJaxLoader, null);
                    }
                    if (!mjCmBundleJs.isEmpty()) {
                        String mathJaxCmLoader = "(function(){if(!window.MathJaxCM||typeof window.MathJaxCM.tex2svg!=='function'){"
                            + mjCmBundleJs
                            + "}})();";
                        view.evaluateJavascript(mathJaxCmLoader, null);
                    }
                    if (!overrideJs.isEmpty()) {
                        view.evaluateJavascript(overrideJs, null);
                    }
                }
                if (isReply) {
                    if (!inlineCss.isEmpty()) {
                        view.evaluateJavascript(buildCssInjectorJs("mg-inline-css", inlineCss), null);
                    }
                    if (!inlineJs.isEmpty()) {
                        view.evaluateJavascript(inlineJs, null);
                    }
                }
            });
        });
    }

    private void configureSystemBars() {
        Window window = getWindow();
        if (window == null) return;
        int barColor = Color.parseColor("#14161b");
        window.setStatusBarColor(barColor);
        window.setNavigationBarColor(barColor);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
    }

    private void configureWebViewBridge() {
        if (this.bridge == null) return;
        WebView webView = this.bridge.getWebView();
        if (webView == null) return;

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportZoom(false);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);

        webView.addJavascriptInterface(new MathGlassAndroidBridge(), "MathGlassAndroid");
    }

    private String resolveDisplayName(Uri uri) {
        String name = null;
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) name = cursor.getString(idx);
            }
        } catch (Exception ignored) { }
        if (name == null || name.trim().isEmpty()) {
            name = "image_" + System.currentTimeMillis() + ".png";
        }
        String safe = name.trim().replaceAll("[^A-Za-z0-9._-]+", "_").replaceAll("^\\.+", "");
        if (safe.isEmpty()) safe = "image_" + System.currentTimeMillis() + ".png";
        return safe;
    }

    private void handlePickedImageUri(Uri uri) {
        if (uri == null) return;
        updateExecutor.execute(() -> {
            try {
                File dir = new File(getFilesDir(), "picked-images");
                if (!dir.exists() && !dir.mkdirs()) {
                    throw new IOException("Αδυναμία δημιουργίας φακέλου εικόνων.");
                }
                String safeName = System.currentTimeMillis() + "_" + resolveDisplayName(uri);
                File destFile = new File(dir, safeName);
                String canonicalRoot = dir.getCanonicalPath() + File.separator;
                if (!destFile.getCanonicalPath().startsWith(canonicalRoot)) {
                    throw new SecurityException("Μη έγκυρη διαδρομή εικόνας.");
                }

                long total = 0L;
                byte[] buf = new byte[16384];
                try (InputStream in = getContentResolver().openInputStream(uri);
                     FileOutputStream fos = new FileOutputStream(destFile)) {
                    if (in == null) throw new IOException("Αδυναμία ανάγνωσης εικόνας.");
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        total += n;
                        if (total > MAX_IMAGE_BYTES) {
                            throw new SecurityException("Η εικόνα υπερβαίνει το όριο των 25MB.");
                        }
                        fos.write(buf, 0, n);
                    }
                    fos.flush();
                }

                final String fileUrlJson = JSONObject.quote("file://" + destFile.getAbsolutePath());
                runOnUiThread(() -> {
                    WebView webView = bridge != null ? bridge.getWebView() : null;
                    if (webView == null) return;
                    webView.evaluateJavascript(
                        "if (window.__onMathGlassAndroidImagePicked) { window.__onMathGlassAndroidImagePicked(" + fileUrlJson + "); }",
                        null
                    );
                });
            } catch (Exception ignored) { }
        });
    }

    private void configureBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (isForumVisible()) {
                    ForumTab active = getActiveForumTab();
                    if (active != null && !active.isBlank && active.webView.canGoBack()) {
                        active.webView.goBack();
                    } else {
                        hideForumBrowserInternal();
                    }
                    return;
                }
                WebView webView = bridge != null ? bridge.getWebView() : null;
                if (webView == null) {
                    moveTaskToBack(true);
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){try{return !!(window.__handleAndroidBack && window.__handleAndroidBack());}catch(e){return false;}})()",
                    value -> {
                        if (!"true".equals(value)) {
                            moveTaskToBack(true);
                        }
                    }
                );
            }
        });
    }

    private void hideSoftKeyboardInternal() {
        runOnUiThread(() -> {
            try {
                InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm == null) return;
                View focusView = getCurrentFocus();
                if (focusView != null && focusView.getWindowToken() != null) {
                    imm.hideSoftInputFromWindow(focusView.getWindowToken(), 0);
                }
                WebView webView = bridge != null ? bridge.getWebView() : null;
                if (webView != null && webView.getWindowToken() != null) {
                    imm.hideSoftInputFromWindow(webView.getWindowToken(), 0);
                }
            } catch (Exception ignored) { }
        });
    }

    private boolean canInstallPackagesCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return getPackageManager().canRequestPackageInstalls();
        }
        return true;
    }

    private static boolean isTrustedGitHubDownloadHost(String host) {
        if (host == null || host.trim().isEmpty()) return false;
        String h = host.trim().toLowerCase(Locale.ROOT);
        return h.equals("github.com")
            || h.endsWith(".github.com")
            || h.equals("githubusercontent.com")
            || h.endsWith(".githubusercontent.com");
    }

    private void emitUpdateEvent(String status, String message, String details) {
        String jsonPayload;
        try {
            JSONObject obj = new JSONObject();
            obj.put("status", status != null ? status : "");
            obj.put("message", message != null ? message : "");
            obj.put("details", details != null ? details : "");
            jsonPayload = JSONObject.quote(obj.toString());
        } catch (Exception e) {
            return;
        }

        runOnUiThread(() -> {
            if (this.bridge == null) return;
            WebView webView = this.bridge.getWebView();
            if (webView == null) return;
            String script = "if (window.__onMathGlassAndroidUpdateEvent) { window.__onMathGlassAndroidUpdateEvent(JSON.parse(" + jsonPayload + ")); }";
            webView.evaluateJavascript(script, null);
        });
    }

    private void launchApkInstaller(File apkFile) {
        runOnUiThread(() -> {
            try {
                Uri apkUri = FileProvider.getUriForFile(
                    MainActivity.this,
                    getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(installIntent);
                emitUpdateEvent(
                    "installer_launched",
                    "Το πρόγραμμα εγκατάστασης Android άνοιξε. Ολοκληρώστε την ενημέρωση από το παράθυρο συστήματος.",
                    apkFile.getName()
                );
            } catch (Exception e) {
                emitUpdateEvent(
                    "error",
                    "Αδυναμία ανοίγματος του προγράμματος εγκατάστασης Android.",
                    e.getMessage()
                );
            }
        });
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    private static String sanitizeApkFileName(String raw) {
        String trimmed = raw == null ? "" : raw.trim();
        String base = trimmed.replaceAll("[^A-Za-z0-9._-]+", "_").replaceAll("^\\.+", "");
        if (base.isEmpty()) base = "MathGlass-Android-update.apk";
        if (!base.toLowerCase(Locale.ROOT).endsWith(".apk")) {
            base = base + ".apk";
        }
        return base;
    }

    private class MathGlassAndroidBridge {
        @JavascriptInterface
        public void openForumBrowser(String url) {
            openForumBrowserInternal(url);
        }

        @JavascriptInterface
        public void hideForumBrowser() {
            hideForumBrowserInternal();
        }

        @JavascriptInterface
        public void setForumTheme(boolean isLight) {
            forumLightTheme = isLight;
            try {
                getSharedPreferences(INLINE_PREFS_NAME, MODE_PRIVATE)
                    .edit()
                    .putBoolean(FORUM_LIGHT_THEME_PREF, isLight)
                    .apply();
            } catch (Exception ignored) { }
            runOnUiThread(() -> applyForumThemeColors());
        }

        @JavascriptInterface
        public String inlineStorageGet(String keysJson) {
            try {
                SharedPreferences prefs = getSharedPreferences(INLINE_PREFS_NAME, MODE_PRIVATE);
                JSONObject out = new JSONObject();
                JSONArray keys = new JSONArray(keysJson == null ? "[]" : keysJson);
                for (int i = 0; i < keys.length(); i++) {
                    String k = keys.optString(i, "");
                    if (k.isEmpty() || !prefs.contains(k)) continue;
                    String rawVal = prefs.getString(k, null);
                    if (rawVal == null) continue;
                    try {
                        JSONObject wrapped = new JSONObject(rawVal);
                        out.put(k, wrapped.opt("v"));
                    } catch (Exception ignored) { }
                }
                return out.toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void inlineStorageSet(String patchJson) {
            try {
                JSONObject patch = new JSONObject(patchJson == null ? "{}" : patchJson);
                SharedPreferences prefs = getSharedPreferences(INLINE_PREFS_NAME, MODE_PRIVATE);
                SharedPreferences.Editor editor = prefs.edit();
                Iterator<String> it = patch.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    JSONObject wrapped = new JSONObject();
                    wrapped.put("v", patch.opt(k));
                    editor.putString(k, wrapped.toString());
                }
                editor.apply();
                if (patch.has("latex_math_engine")) {
                    final String nextEng = normalizeMathEngine(patch.optString("latex_math_engine", "cm"));
                    final String engJson = JSONObject.quote(nextEng);
                    runOnUiThread(() -> {
                        for (ForumTab tab : forumTabs) {
                            if (tab != null && tab.webView != null && !tab.isBlank && isTargetOverrideUrl(tab.url)) {
                                tab.webView.evaluateJavascript(
                                    "try{window.__mathglassOverrideEngine=" + engJson + ";window.__mathglassSetForumEngine&&window.__mathglassSetForumEngine(" + engJson + ");}catch(e){}",
                                    null
                                );
                            }
                        }
                        WebView capWebView = bridge != null ? bridge.getWebView() : null;
                        if (capWebView != null) {
                            capWebView.evaluateJavascript(
                                "try{window.__mathglassOnSharedEngineChanged&&window.__mathglassOnSharedEngineChanged(" + engJson + ");}catch(e){}",
                                null
                            );
                        }
                    });
                }
                if (patch.has("latex_busytex_fallback_engine")) {
                    final String nextFb = normalizeBusyTexFallback(patch.optString("latex_busytex_fallback_engine", "classic"));
                    final String fbJson = JSONObject.quote(nextFb);
                    runOnUiThread(() -> {
                        for (ForumTab tab : forumTabs) {
                            if (tab != null && tab.webView != null && !tab.isBlank && isTargetOverrideUrl(tab.url)) {
                                tab.webView.evaluateJavascript(
                                    "try{window.__mathglassOverrideBusytexFallback=" + fbJson + ";window.__mathglassSetForumBusytexFallback&&window.__mathglassSetForumBusytexFallback(" + fbJson + ");}catch(e){}",
                                    null
                                );
                            }
                        }
                        WebView capWebView = bridge != null ? bridge.getWebView() : null;
                        if (capWebView != null) {
                            capWebView.evaluateJavascript(
                                "try{window.__mathglassOnSharedBusytexFallbackChanged&&window.__mathglassOnSharedBusytexFallbackChanged(" + fbJson + ");}catch(e){}",
                                null
                            );
                        }
                    });
                }
                if (patch.has("latex_forum_override_enabled")) {
                    final boolean nextOverride = patch.optBoolean("latex_forum_override_enabled", true);
                    final String nextBoolJs = nextOverride ? "true" : "false";
                    runOnUiThread(() -> {
                        for (final ForumTab tab : forumTabs) {
                            if (tab != null && tab.webView != null && !tab.isBlank && isTargetOverrideUrl(tab.url)) {
                                if (nextOverride) {
                                    tab.webView.evaluateJavascript("Boolean(window.__mathglassOverrideMounted)", val -> {
                                        if ("true".equals(val)) {
                                            tab.webView.evaluateJavascript(
                                                "try{window.__mathglassOverrideEnabled=true;window.__mathglassSetForumOverrideEnabled&&window.__mathglassSetForumOverrideEnabled(true);}catch(e){}",
                                                null
                                            );
                                        } else {
                                            injectForumOverrideAndInline(tab.webView, tab.url);
                                        }
                                    });
                                } else {
                                    tab.webView.evaluateJavascript(
                                        "try{window.__mathglassOverrideEnabled=false;window.__mathglassSetForumOverrideEnabled&&window.__mathglassSetForumOverrideEnabled(false);}catch(e){}",
                                        null
                                    );
                                }
                            }
                        }
                        WebView capWebView = bridge != null ? bridge.getWebView() : null;
                        if (capWebView != null) {
                            capWebView.evaluateJavascript(
                                "try{window.__mathglassOnSharedForumOverrideChanged&&window.__mathglassOnSharedForumOverrideChanged(" + nextBoolJs + ");}catch(e){}",
                                null
                            );
                        }
                    });
                }
            } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public void hideSoftKeyboard() {
            if (!isForumVisible()) {
                hideSoftKeyboardInternal();
            }
        }

        @JavascriptInterface
        public void setSoftKeyboardSuppressed(boolean suppressed) {
            suppressOsKeyboard = suppressed;
            if (suppressed && !isForumVisible()) {
                hideSoftKeyboardInternal();
            }
        }

        @JavascriptInterface
        public boolean pickLocalImage() {
            if (imagePickerLauncher == null) return false;
            runOnUiThread(() -> {
                try {
                    imagePickerLauncher.launch(new String[]{"image/*"});
                } catch (Exception ignored) { }
            });
            return true;
        }

        @JavascriptInterface
        public String readClipboardText() {
            final FutureTask<String> task = new FutureTask<>(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null || !cm.hasPrimaryClip()) return "";
                ClipData clip = cm.getPrimaryClip();
                if (clip == null || clip.getItemCount() == 0) return "";
                CharSequence text = clip.getItemAt(0).coerceToText(MainActivity.this);
                return text != null ? text.toString() : "";
            });
            runOnUiThread(task);
            try {
                String res = task.get(500, TimeUnit.MILLISECONDS);
                return res != null ? res : "";
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void updateMusicNotification(
            boolean enabled,
            boolean isPlaying,
            String title,
            String artist,
            String album,
            double currentSec,
            double durationSec
        ) {
            if (!enabled && !isPlaying) {
                clearMusicNotification();
                return;
            }
            if (isPlaying) {
                runOnUiThread(MainActivity.this::ensureNotificationPermissionIfNeeded);
            }
            Intent serviceIntent = new Intent(MainActivity.this, MusicPlaybackService.class);
            serviceIntent.setAction(MusicPlaybackService.ACTION_UPDATE);
            serviceIntent.putExtra(MusicPlaybackService.EXTRA_ENABLED, enabled);
            serviceIntent.putExtra(MusicPlaybackService.EXTRA_PLAYING, isPlaying);
            serviceIntent.putExtra(MusicPlaybackService.EXTRA_TITLE, title == null ? "MathGlass Ambient" : title);
            serviceIntent.putExtra(MusicPlaybackService.EXTRA_ARTIST, artist == null ? "MathGlass" : artist);
            serviceIntent.putExtra(MusicPlaybackService.EXTRA_ALBUM, album == null ? "MathGlass Ambient Playlist" : album);
            long posMs = Double.isFinite(currentSec) && currentSec > 0d ? Math.round(currentSec * 1000d) : 0L;
            long durMs = Double.isFinite(durationSec) && durationSec > 0d ? Math.round(durationSec * 1000d) : 0L;
            serviceIntent.putExtra(MusicPlaybackService.EXTRA_POSITION_MS, posMs);
            serviceIntent.putExtra(MusicPlaybackService.EXTRA_DURATION_MS, durMs);
            try {
                if (isPlaying && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(serviceIntent);
                } else {
                    startService(serviceIntent);
                }
            } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public void clearMusicNotification() {
            Intent stopIntent = new Intent(MainActivity.this, MusicPlaybackService.class);
            stopIntent.setAction(MusicPlaybackService.ACTION_STOP);
            try {
                stopService(stopIntent);
            } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public String downloadAndInstallApk(String apkUrl, String fileName, String expectedSha256) {
            if (apkUrl == null || apkUrl.trim().isEmpty()) {
                return "invalid_url";
            }

            try {
                URL initialUrl = new URL(apkUrl.trim());
                if (!"https".equalsIgnoreCase(initialUrl.getProtocol())
                    || !isTrustedGitHubDownloadHost(initialUrl.getHost())) {
                    return "invalid_url";
                }
            } catch (Exception e) {
                return "invalid_url";
            }

            if (!updateInProgress.compareAndSet(false, true)) {
                return "busy";
            }

            final String safeName = sanitizeApkFileName(fileName);
            final String normalizedExpectedSha = expectedSha256 == null ? "" : expectedSha256.trim().toLowerCase(Locale.ROOT);

            updateExecutor.execute(() -> {
                File partFile = null;
                try {
                    if (!normalizedExpectedSha.isEmpty() && !normalizedExpectedSha.matches("^[a-f0-9]{64}$")) {
                        throw new SecurityException("Μη έγκυρο SHA-256 checksum.");
                    }

                    File updatesDir = new File(getCacheDir(), "updates");
                    if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                        throw new IOException("Αδυναμία δημιουργίας προσωρινού φακέλου ενημέρωσης.");
                    }

                    File[] staleFiles = updatesDir.listFiles();
                    if (staleFiles != null) {
                        for (File stale : staleFiles) {
                            if (stale.isFile()) {
                                //noinspection ResultOfMethodCallIgnored
                                stale.delete();
                            }
                        }
                    }

                    String canonicalRoot = updatesDir.getCanonicalPath() + File.separator;
                    partFile = new File(updatesDir, safeName + ".part");
                    File targetFile = new File(updatesDir, safeName);
                    if (!partFile.getCanonicalPath().startsWith(canonicalRoot)
                        || !targetFile.getCanonicalPath().startsWith(canonicalRoot)) {
                        throw new SecurityException("Μη έγκυρη διαδρομή αρχείου .apk.");
                    }

                    emitUpdateEvent("downloading", "Γίνεται λήψη του πακέτου Android (.apk)...", safeName);

                    URL currentUrl = new URL(apkUrl.trim());
                    HttpURLConnection conn = null;
                    for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
                        if (!"https".equalsIgnoreCase(currentUrl.getProtocol())
                            || !isTrustedGitHubDownloadHost(currentUrl.getHost())) {
                            throw new SecurityException("Απορρίφθηκε μη αξιόπιστη ανακατεύθυνση λήψης.");
                        }

                        conn = (HttpURLConnection) currentUrl.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(20000);
                        conn.setReadTimeout(60000);
                        conn.setRequestMethod("GET");
                        conn.setRequestProperty("User-Agent", "MathGlass-Android");
                        conn.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream");

                        int code = conn.getResponseCode();
                        if (code == HttpURLConnection.HTTP_MOVED_PERM
                            || code == HttpURLConnection.HTTP_MOVED_TEMP
                            || code == HttpURLConnection.HTTP_SEE_OTHER
                            || code == 307
                            || code == 308) {
                            String location = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (location == null || location.trim().isEmpty()) {
                                throw new IOException("Κενή ανακατεύθυνση λήψης.");
                            }
                            currentUrl = new URL(currentUrl, location.trim());
                            continue;
                        }
                        if (code != HttpURLConnection.HTTP_OK) {
                            conn.disconnect();
                            throw new IOException("HTTP " + code);
                        }
                        break;
                    }

                    if (conn == null) {
                        throw new IOException("Υπέρβαση ορίου ανακατευθύνσεων.");
                    }

                    try {
                        long contentLength = conn.getContentLengthLong();
                        if (contentLength > MAX_APK_BYTES) {
                            throw new SecurityException("Το αρχείο .apk υπερβαίνει το επιτρεπτό όριο μεγέθους.");
                        }

                        MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
                        long totalRead = 0L;
                        byte[] buffer = new byte[16384];

                        try (InputStream in = new BufferedInputStream(conn.getInputStream());
                             FileOutputStream fos = new FileOutputStream(partFile)) {
                            int n;
                            while ((n = in.read(buffer)) != -1) {
                                totalRead += n;
                                if (totalRead > MAX_APK_BYTES) {
                                    throw new SecurityException("Το αρχείο .apk υπερβαίνει το επιτρεπτό όριο μεγέθους.");
                                }
                                sha256.update(buffer, 0, n);
                                fos.write(buffer, 0, n);
                            }
                            fos.flush();
                        }

                        if (totalRead <= 0L) {
                            throw new IOException("Κατέβηκε κενό αρχείο .apk.");
                        }

                        String actualSha = bytesToHex(sha256.digest());
                        if (!normalizedExpectedSha.isEmpty() && !actualSha.equals(normalizedExpectedSha)) {
                            throw new SecurityException("Αποτυχία επαλήθευσης SHA-256 για το " + safeName + ".");
                        }
                    } finally {
                        conn.disconnect();
                    }

                    if (targetFile.exists() && !targetFile.delete()) {
                        throw new IOException("Αδυναμία αντικατάστασης παλαιού .apk.");
                    }
                    if (!partFile.renameTo(targetFile)) {
                        throw new IOException("Αδυναμία οριστικοποίησης του .apk.");
                    }
                    partFile = null;

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !canInstallPackagesCompat()) {
                        pendingApkFile = targetFile;
                        awaitingInstallPermission = true;
                        emitUpdateEvent(
                            "permission_required",
                            "Επιτρέψτε την «Εγκατάσταση άγνωστων εφαρμογών» για το MathGlass και επιστρέψτε στην εφαρμογή.",
                            safeName
                        );
                        runOnUiThread(() -> {
                            Toast.makeText(
                                MainActivity.this,
                                "Επιτρέψτε την εγκατάσταση από αυτή την πηγή για να συνεχίσει η ενημέρωση.",
                                Toast.LENGTH_LONG
                            ).show();
                            Intent permIntent = new Intent(
                                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + getPackageName())
                            );
                            permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(permIntent);
                        });
                        return;
                    }

                    launchApkInstaller(targetFile);
                } catch (Exception e) {
                    if (partFile != null && partFile.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        partFile.delete();
                    }
                    String msg = e.getMessage() != null && !e.getMessage().trim().isEmpty()
                        ? e.getMessage()
                        : "Σφάλμα κατά τη λήψη της ενημέρωσης Android.";
                    emitUpdateEvent("error", msg, safeName);
                } finally {
                    updateInProgress.set(false);
                }
            });

            return "started";
        }

        @JavascriptInterface
        public boolean saveBase64File(String base64Data, String mimeType, String fileName) {
            if (base64Data == null || base64Data.isEmpty()) return false;
            final String safeName = sanitizeFileName(fileName);
            final String safeMime = (mimeType != null && !mimeType.trim().isEmpty())
                ? mimeType.trim()
                : "application/octet-stream";

            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/MathGlass");
                    values.put(MediaStore.Downloads.IS_PENDING, 1);

                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return false;
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) return false;
                        out.write(bytes);
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(uri, values, null, null);
                } else {
                    File baseDir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (baseDir == null) baseDir = getFilesDir();
                    File outDir = new File(baseDir, "MathGlass");
                    if (!outDir.exists() && !outDir.mkdirs()) return false;
                    File outFile = new File(outDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                    }
                }

                runOnUiThread(() -> Toast.makeText(
                    MainActivity.this,
                    "Αποθηκεύτηκε στα Downloads/MathGlass: " + safeName,
                    Toast.LENGTH_LONG
                ).show());
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        private String sanitizeFileName(String raw) {
            String trimmed = raw == null ? "" : raw.trim();
            String cleaned = trimmed.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]+", "_");
            return cleaned.isEmpty() ? "mathglass-export.bin" : cleaned;
        }
    }
}
