package com.etherealspectrum.mathglass;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends BridgeActivity {
    private static final long MAX_APK_BYTES = 150L * 1024L * 1024L;
    private static final long MAX_IMAGE_BYTES = 25L * 1024L * 1024L;
    private static final int MAX_REDIRECTS = 5;

    private final ExecutorService updateExecutor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean updateInProgress = new AtomicBoolean(false);
    private volatile File pendingApkFile = null;
    private volatile boolean awaitingInstallPermission = false;
    private volatile boolean suppressOsKeyboard = true;
    private ActivityResultLauncher<String[]> imagePickerLauncher;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        imagePickerLauncher = registerForActivityResult(
            new ActivityResultContracts.OpenDocument(),
            this::handlePickedImageUri
        );
        configureSystemBars();
        configureWebViewBridge();
        configureBackHandler();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (suppressOsKeyboard) {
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
        updateExecutor.shutdownNow();
        super.onDestroy();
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
        public void hideSoftKeyboard() {
            hideSoftKeyboardInternal();
        }

        @JavascriptInterface
        public void setSoftKeyboardSuppressed(boolean suppressed) {
            suppressOsKeyboard = suppressed;
            if (suppressed) {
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
