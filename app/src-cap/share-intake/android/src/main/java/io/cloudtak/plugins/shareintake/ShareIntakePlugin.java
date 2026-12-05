package io.cloudtak.plugins.shareintake;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Receives files that other apps share or open with CloudTAK, copies them into
 * the app cache and hands them to the web layer for import.
 */
@CapacitorPlugin(name = "ShareIntake")
public class ShareIntakePlugin extends Plugin {
    private static final String SHARED_DIR = "shared";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ExecutorService uploads = Executors.newSingleThreadExecutor();
    private final List<JSObject> pending = new ArrayList<>();

    @Override
    public void load() {
        final Intent launch = getActivity().getIntent();

        executor.execute(() -> {
            deleteRecursive(sharedDir());
            intake(launch);
        });
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        executor.execute(() -> intake(intent));
    }

    @Override
    protected void handleOnDestroy() {
        executor.shutdown();
        uploads.shutdown();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getPending(PluginCall call) {
        JSArray files = new JSArray();

        synchronized (pending) {
            for (JSObject file : pending) files.put(file);
            pending.clear();
        }

        JSObject ret = new JSObject();
        ret.put("files", files);
        call.resolve(ret);
    }

    @PluginMethod
    public void remove(PluginCall call) {
        File file = sharedFile(call.getString("path"));
        if (file == null) {
            call.reject("path is not a shared file");
            return;
        }

        deleteRecursive(file.getParentFile());
        call.resolve();
    }

    /**
     * Stream a shared file to the server as a multipart upload without
     * loading it into memory
     */
    @PluginMethod
    public void upload(PluginCall call) {
        File file = sharedFile(call.getString("path"));
        String target = call.getString("url");

        if (file == null || !file.isFile() || target == null) {
            call.reject("path and url are required");
            return;
        }

        String id = call.getString("id", "");
        String method = call.getString("method", "PUT");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        JSObject headers = call.getObject("headers", new JSObject());

        uploads.execute(() -> {
            HttpURLConnection conn = null;

            try {
                String boundary = "----CloudTAK" + UUID.randomUUID().toString().replace("-", "");
                String filename = file.getName().replace("\"", "%22");

                byte[] prefix = ("--" + boundary + "\r\n"
                    + "Content-Disposition: form-data; name=\"file\"; filename=\"" + filename + "\"\r\n"
                    + "Content-Type: " + mimeType + "\r\n\r\n").getBytes(StandardCharsets.UTF_8);
                byte[] suffix = ("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8);

                long size = file.length();

                conn = (HttpURLConnection) new URL(target).openConnection();
                conn.setRequestMethod(method);
                conn.setDoOutput(true);
                conn.setConnectTimeout(30_000);
                conn.setReadTimeout(300_000);

                for (Iterator<String> keys = headers.keys(); keys.hasNext();) {
                    String key = keys.next();
                    if (!key.equalsIgnoreCase("Content-Type")) conn.setRequestProperty(key, headers.getString(key));
                }

                conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
                conn.setFixedLengthStreamingMode(prefix.length + size + suffix.length);

                try (OutputStream out = conn.getOutputStream(); InputStream in = new FileInputStream(file)) {
                    out.write(prefix);

                    byte[] buffer = new byte[64 * 1024];
                    long sent = 0;
                    int percent = -1;
                    int read;

                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        sent += read;

                        int next = size > 0 ? (int) (sent * 100 / size) : 100;
                        if (next != percent) {
                            percent = next;

                            JSObject progress = new JSObject();
                            progress.put("id", id);
                            progress.put("percent", percent);
                            notifyListeners("uploadProgress", progress);
                        }
                    }

                    out.write(suffix);
                }

                int status = conn.getResponseCode();
                InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();

                JSObject ret = new JSObject();
                ret.put("status", status);
                ret.put("body", stream != null ? readText(stream) : "");
                call.resolve(ret);
            } catch (Exception err) {
                call.reject("Upload failed: " + err.getMessage(), err);
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private static String readText(InputStream stream) throws Exception {
        try (InputStream in = stream; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
            return out.toString("UTF-8");
        }
    }

    // Resolves the file:// URI of a received file, or null when it is outside the shared directory
    private File sharedFile(String uri) {
        String path = uri != null ? Uri.parse(uri).getPath() : null;
        if (path == null) return null;

        try {
            File root = sharedDir().getCanonicalFile();
            File file = new File(path).getCanonicalFile();
            File parent = file.getParentFile();

            if (parent == null || !root.equals(parent.getParentFile())) return null;
            return file;
        } catch (Exception err) {
            return null;
        }
    }

    private void intake(Intent intent) {
        if (intent == null) return;

        // A task restored from Recents redelivers the Intent that first launched it
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;

        boolean received = false;

        for (Uri uri : uris(intent)) {
            try {
                JSObject file = copy(uri, intent.getType());

                synchronized (pending) {
                    pending.add(file);
                }

                received = true;
            } catch (Exception err) {
                android.util.Log.e("ShareIntake", "Failed to receive " + uri, err);
            }
        }

        if (received) notifyListeners("shareReceived", new JSObject());
    }

    private Set<Uri> uris(Intent intent) {
        Set<Uri> uris = new LinkedHashSet<>();
        String action = intent.getAction();

        if (Intent.ACTION_VIEW.equals(action)) {
            Uri data = intent.getData();
            if (data != null && isFileUri(data)) uris.add(data);
        } else if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ClipData clip = intent.getClipData();

            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri uri = clip.getItemAt(i).getUri();
                    if (uri != null && isFileUri(uri)) uris.add(uri);
                }
            }

            Object stream = intent.getExtras() != null ? intent.getExtras().get(Intent.EXTRA_STREAM) : null;

            if (stream instanceof Uri) {
                if (isFileUri((Uri) stream)) uris.add((Uri) stream);
            } else if (stream instanceof List) {
                for (Object item : (List<?>) stream) {
                    if (item instanceof Uri && isFileUri((Uri) item)) uris.add((Uri) item);
                }
            }
        }

        return uris;
    }

    private boolean isFileUri(Uri uri) {
        String scheme = uri.getScheme();
        return ContentResolver.SCHEME_CONTENT.equals(scheme) || ContentResolver.SCHEME_FILE.equals(scheme);
    }

    private JSObject copy(Uri uri, String intentType) throws Exception {
        ContentResolver resolver = getContext().getContentResolver();

        String mimeType = resolver.getType(uri);
        if (mimeType == null) mimeType = intentType;
        if (mimeType == null || mimeType.contains("*")) mimeType = "application/octet-stream";

        String name = displayName(resolver, uri, mimeType);

        File dir = new File(sharedDir(), UUID.randomUUID().toString());
        if (!dir.mkdirs()) throw new IllegalStateException("Failed to create " + dir);

        File dest = new File(dir, name);

        try (InputStream in = resolver.openInputStream(uri); OutputStream out = new FileOutputStream(dest)) {
            if (in == null) throw new IllegalStateException("Failed to open " + uri);

            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
        } catch (Exception err) {
            deleteRecursive(dir);
            throw err;
        }

        JSObject file = new JSObject();
        file.put("path", Uri.fromFile(dest).toString());
        file.put("name", name);
        file.put("mimeType", mimeType);
        file.put("size", dest.length());
        return file;
    }

    private String displayName(ContentResolver resolver, Uri uri, String mimeType) {
        String name = null;

        if (ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) name = cursor.getString(0);
            } catch (Exception err) {
                name = null;
            }
        }

        if (name == null) name = uri.getLastPathSegment();
        if (name == null) name = "shared";

        name = new File(name).getName().replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        if (name.isEmpty() || name.equals(".") || name.equals("..")) name = "shared";

        if (!name.contains(".")) {
            String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType);
            if (ext != null) name = name + "." + ext;
        }

        return name;
    }

    private File sharedDir() {
        return new File(getContext().getCacheDir(), SHARED_DIR);
    }

    private static void deleteRecursive(File file) {
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) deleteRecursive(child);
        }

        file.delete();
    }
}
