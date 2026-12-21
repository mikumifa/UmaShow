package io.github.mikumifa.umashow;

import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.util.Log;
import java.io.*;
import org.json.JSONArray;
import org.json.JSONObject;

/** Only the scoped game can read settings and resources explicitly selected for it. */
public final class ProfileProvider extends ContentProvider {
    static final String GAME = "com.bilibili.umamusu";
    static final String ADDRESS = "content://io.github.mikumifa.umashow.profile/config";
    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("localify", Context.MODE_PRIVATE);
    }
    static void allowGame(Context c) {
        try {
            c.grantUriPermission(GAME, Uri.parse(ADDRESS),
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        } catch (RuntimeException e) {
            Log.w("UmaShow", "Game not available for settings", e);
        }
    }
    private void checkGame() {
        try {
            if (GAME.equals(getCallingPackage())
                && getContext().getPackageManager().getPackageUid(GAME, 0)
                    == android.os.Binder.getCallingUid())
                return;
        } catch (android.content.pm.PackageManager.NameNotFoundException ignored) {
        }
        throw new SecurityException("Game only");
    }
    @Override
    public Bundle call(String method, String arg, Bundle extras) {
        checkGame();
        SharedPreferences p = prefs(getContext());
        Bundle result = new Bundle();
        if ("read".equals(method)) {
            result.putString("profile", p.getString("profile", "{}"));
            result.putLong("revision", p.getLong("revision", 0));
        } else if ("loaded".equals(method) && extras != null) {
            String report = extras.getString("report", "");
            if (report.length() <= 1024)
                p.edit()
                    .putLong("loaded", extras.getLong("revision", -1))
                    .putString("report", report)
                    .apply();
        } else if ("list".equals(method)) {
            File dir = selected(arg);
            String[] files = dir.list();
            if (files != null && files.length <= 512)
                result.putStringArray("names", files);
        } else
            throw new IllegalArgumentException("Unsupported action");
        return result;
    }
    private File selected(String path) {
        if (path == null || !path.matches("@files/[a-f0-9-]{36}/[^/]+(/[^/]+)?"))
            throw new SecurityException("Invalid resource");
        try {
            File root = new File(getContext().getFilesDir(), "resources");
            File file = new File(root, path.substring(7));
            if (!file.getCanonicalPath().equals(file.getAbsolutePath()))
                throw new SecurityException();
            JSONObject profile = new JSONObject(prefs(getContext()).getString("profile", "{}"));
            for (String key :
                new String[] {"fontAssetBundlePath", "textIdDict", "replaceAssetBundleFilePath"})
                if (path.equals(profile.optString(key)))
                    return file;
            String dir = profile.optString("replaceAssetsPath");
            if (path.equals(dir) || path.startsWith(dir + "/"))
                return file;
            JSONArray dicts = profile.optJSONArray("dicts");
            if (dicts != null)
                for (int i = 0; i < dicts.length(); i++)
                    if (path.equals(dicts.optString(i)))
                        return file;
        } catch (Exception ignored) {
        }
        throw new SecurityException("Resource not selected");
    }
    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        checkGame();
        if (!"r".equals(mode))
            throw new FileNotFoundException();
        File file = selected(uri.getQueryParameter("path"));
        if (!file.isFile())
            throw new FileNotFoundException();
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override
    public boolean onCreate() {
        return true;
    }
    @Override
    public String getType(Uri uri) {
        return null;
    }
    @Override
    public Cursor query(Uri u, String[] p, String s, String[] a, String o) {
        return null;
    }
    @Override
    public Uri insert(Uri u, ContentValues v) {
        throw new UnsupportedOperationException();
    }
    @Override
    public int delete(Uri u, String s, String[] a) {
        throw new UnsupportedOperationException();
    }
    @Override
    public int update(Uri u, ContentValues v, String s, String[] a) {
        throw new UnsupportedOperationException();
    }
}
