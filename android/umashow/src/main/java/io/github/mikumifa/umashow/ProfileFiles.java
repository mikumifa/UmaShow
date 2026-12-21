package io.github.mikumifa.umashow;

import android.content.ContentResolver;
import android.content.Context;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

final class ProfileFiles {
    private static final long MAX_SIZE = 512L * 1024 * 1024;

    static long copy(InputStream input, OutputStream output, long limit) throws IOException {
        if (input == null)
            throw new FileNotFoundException();
        long total = 0;
        byte[] buffer = new byte[65536];
        int n;
        while ((n = input.read(buffer)) != -1) {
            if ((total += n) > limit)
                throw new IOException("超出文件大小限制");
            output.write(buffer, 0, n);
        }
        return total;
    }
    static String config(ContentResolver resolver, Uri uri) throws IOException {
        try (var in = resolver.openInputStream(uri); var out = new ByteArrayOutputStream()) {
            copy(in, out, 256 * 1024);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }
    private static String name(String value) throws IOException {
        if (value == null || value.isEmpty() || value.equals(".") || value.equals("..")
            || value.contains("/") || value.contains("\\") || value.indexOf(0) >= 0)
            throw new IOException("文件名无效");
        return value;
    }
    private static long save(ContentResolver resolver, Uri uri, File dest, long limit) throws IOException {
        if (!dest.createNewFile())
            throw new IOException("文件重名");
        try (var in = resolver.openInputStream(uri); var out = new FileOutputStream(dest)) {
            return copy(in, out, limit);
        }
    }
    static void remove(File root) {
        File[] files = root.listFiles();
        if (files != null)
            for (File child : files) remove(child);
        root.delete();
    }
    static String pick(Context context, Uri uri, boolean folder) throws IOException {
        ContentResolver resolver = context.getContentResolver();
        String id = UUID.randomUUID().toString();
        File root = new File(context.getFilesDir(), "resources/" + id);
        if (!root.mkdirs())
            throw new IOException("无法保存文件");
        try {
            if (!folder) {
                try (var cursor = resolver.query(
                         uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (cursor == null || !cursor.moveToFirst())
                        throw new FileNotFoundException();
                    String file = name(cursor.getString(0));
                    save(resolver, uri, new File(root, file), MAX_SIZE);
                    return "@files/" + id + "/" + file;
                }
            }
            File dir = new File(root, "assets");
            if (!dir.mkdir())
                throw new IOException("无法保存目录");
            Uri tree = DocumentsContract.buildChildDocumentsUriUsingTree(
                uri, DocumentsContract.getTreeDocumentId(uri));
            String[] columns = {DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE};
            try (var cursor = resolver.query(tree, columns, null, null, null)) {
                int count = 0;
                long remaining = MAX_SIZE;
                while (cursor != null && cursor.moveToNext()) {
                    if (DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(2)))
                        continue;
                    if (++count > 512)
                        throw new IOException("目录超过 512 个文件");
                    Uri child = DocumentsContract.buildDocumentUriUsingTree(uri, cursor.getString(0));
                    remaining -= save(resolver, child, new File(dir, name(cursor.getString(1))), remaining);
                }
                if (count == 0)
                    throw new IOException("目录内没有文件");
            }
            return "@files/" + id + "/assets";
        } catch (Exception e) {
            remove(root);
            throw e;
        }
    }
}
