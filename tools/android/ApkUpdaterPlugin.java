package com.roguelineage.rattracker;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {
    // Only ever download this app's own release asset; a prefix check would accept
    // "../" paths that GitHub normalizes into another repository's releases.
    private static final String ALLOWED_URL = "https://github.com/roguelineageaccmanager/gymapptest2/releases/download/latest/rat-tracker.apk";
    private static final long MIN_BYTES = 1_000_000L;
    private static final long MAX_BYTES = 200_000_000L;

    @PluginMethod
    public void install(final PluginCall call) {
        final String url = call.getString("url");
        if (!ALLOWED_URL.equals(url)) {
            call.reject("Update URL not allowed");
            return;
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    File dir = new File(getContext().getCacheDir(), "updates");
                    if (!dir.exists()) dir.mkdirs();
                    File out = new File(dir, "rat-tracker.apk");
                    if (out.exists()) out.delete();

                    HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                    conn.setConnectTimeout(20000);
                    conn.setReadTimeout(60000);
                    conn.setInstanceFollowRedirects(true);
                    conn.setRequestProperty("User-Agent", "RatTracker-Updater");
                    int code = conn.getResponseCode();
                    if (code != 200) throw new Exception("Download failed (HTTP " + code + ")");
                    String type = conn.getContentType() == null ? "" : conn.getContentType();
                    if (type.startsWith("text/")) throw new Exception("The download is not an app file");
                    long declared = conn.getContentLengthLong();
                    if (declared > MAX_BYTES) throw new Exception("The download is too large");

                    long total = 0;
                    InputStream in = conn.getInputStream();
                    FileOutputStream fos = new FileOutputStream(out);
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        total += n;
                        if (total > MAX_BYTES) { fos.close(); in.close(); out.delete(); throw new Exception("The download is too large"); }
                        fos.write(buf, 0, n);
                    }
                    fos.close();
                    in.close();
                    conn.disconnect();
                    if (total < MIN_BYTES) throw new Exception("The download is incomplete");

                    // Android would refuse an update signed with another key anyway; checking
                    // first gives a clear message (e.g. after the release key changes).
                    if (!sameSigner(out)) {
                        out.delete();
                        call.reject("This update needs a one-time reinstall", "SIGNATURE_MISMATCH");
                        return;
                    }

                    Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", out);
                    Intent intent = new Intent(Intent.ACTION_VIEW);
                    intent.setDataAndType(uri, "application/vnd.android.package-archive");
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(intent);
                    call.resolve();
                } catch (Exception e) {
                    call.reject(e.getMessage() == null ? "Update failed" : e.getMessage());
                }
            }
        }).start();
    }

    // Accepts the same signer, or a newer key that the installed key rotated to
    // (APK signature scheme v3 lineage).
    private boolean sameSigner(File apk) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        String self = getContext().getPackageName();
        if (Build.VERSION.SDK_INT >= 28) {
            PackageInfo downloaded = pm.getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
            PackageInfo installed = pm.getPackageInfo(self, PackageManager.GET_SIGNING_CERTIFICATES);
            if (downloaded == null || downloaded.signingInfo == null || !self.equals(downloaded.packageName)) return false;
            Set<String> current = signatureSet(installed.signingInfo.getApkContentsSigners());
            Set<String> next = signatureSet(downloaded.signingInfo.getApkContentsSigners());
            if (next.equals(current)) return true;
            if (downloaded.signingInfo.hasMultipleSigners()) return false;
            Set<String> history = signatureSet(downloaded.signingInfo.getSigningCertificateHistory());
            return history.containsAll(current);
        }
        PackageInfo downloaded = pm.getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNATURES);
        PackageInfo installed = pm.getPackageInfo(self, PackageManager.GET_SIGNATURES);
        if (downloaded == null || downloaded.signatures == null || !self.equals(downloaded.packageName)) return false;
        return signatureSet(downloaded.signatures).equals(signatureSet(installed.signatures));
    }

    private static Set<String> signatureSet(Signature[] signatures) {
        Set<String> out = new HashSet<>();
        if (signatures != null) for (Signature s : signatures) out.add(Arrays.toString(s.toByteArray()));
        return out;
    }
}
