package io.github.mikumifa.umashow;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.*;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import com.getcapacitor.JSObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.X509Certificate;
import java.util.concurrent.*;
import javax.net.ssl.*;

final class WifiRelay extends Thread {
    private static final int PORT = 4640;
    private static final String KEY = "umashow-relay-tls";
    private final ConnectivityManager networks;
    private final SharedPreferences prefs;
    private final ArrayBlockingQueue<byte[]> packets = new ArrayBlockingQueue<>(8);
    private volatile boolean running = true;
    private volatile ServerSocket listener;
    private volatile Socket client;
    private volatile String address = "", peer = "", pending = "", code = "", status = "";
    private volatile boolean connected;

    WifiRelay(Context context, SharedPreferences preferences) {
        super("UmaShow Wi-Fi");
        networks = context.getSystemService(ConnectivityManager.class);
        prefs = preferences;
    }

    void describe(JSObject out) {
        out.put("address", address);
        out.put("peer", peer);
        out.put("code", code);
        String identity = prefs.getString("peer", "");
        if (connected && identity.length() >= 6) out.put("pairedCode", identity.substring(0, 6).toUpperCase(java.util.Locale.ROOT));
        out.put("connected", connected);
        out.put("paired", prefs.contains("peer"));
        out.put("status", status);
    }

    synchronized void accept(String confirmation) {
        if (!pending.isEmpty() && !code.isEmpty() && code.equals(confirmation))
            prefs.edit().putString("peer", pending).apply();
    }

    void publish(byte[] packet) {
        if (connected && !packets.offer(packet)) {
            packets.poll();
            packets.offer(packet);
        }
    }

    void shutdown() {
        running = false;
        interrupt();
        new Thread(() -> {
            try {
                Socket open = client;
                if (open != null) open.close();
                ServerSocket server = listener;
                if (server != null) server.close();
            } catch (IOException ignored) {}
        }, "UmaShow disconnect").start();
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder();
        for (byte value : bytes) out.append(String.format("%02x", value & 255));
        return out.toString();
    }

    private static SSLContext serverContext() throws GeneralSecurityException, IOException {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (!keys.containsAlias(KEY)) {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("EC", "AndroidKeyStore");
            generator.initialize(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY)
                // Conscrypt passes the already-hashed TLS transcript to AndroidKeyStore.
                .setDigests(KeyProperties.DIGEST_NONE, KeyProperties.DIGEST_SHA256,
                    KeyProperties.DIGEST_SHA384, KeyProperties.DIGEST_SHA512).build());
            generator.generateKeyPair();
        }
        PrivateKey key = (PrivateKey) keys.getKey(KEY, null);
        X509Certificate certificate = (X509Certificate) keys.getCertificate(KEY);
        // Never let the TLS provider choose unrelated keys from this app's keystore.
        X509ExtendedKeyManager manager = new X509ExtendedKeyManager() {
            @Override public String[] getClientAliases(String type, Principal[] issuers) { return null; }
            @Override public String chooseClientAlias(String[] types, Principal[] issuers, Socket s) { return null; }
            @Override public String[] getServerAliases(String type, Principal[] issuers) {
                return "EC".equals(type) ? new String[]{KEY} : null;
            }
            @Override public String chooseServerAlias(String type, Principal[] issuers, Socket s) {
                return "EC".equals(type) ? KEY : null;
            }
            @Override public String chooseEngineServerAlias(String type, Principal[] issuers, SSLEngine engine) {
                return chooseServerAlias(type, issuers, null);
            }
            @Override public PrivateKey getPrivateKey(String alias) { return KEY.equals(alias) ? key : null; }
            @Override public X509Certificate[] getCertificateChain(String alias) {
                return KEY.equals(alias) ? new X509Certificate[]{certificate} : null;
            }
        };
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(new KeyManager[]{manager}, null, null);
        return context;
    }

    private InterfaceAddress wifi() throws SocketException {
        Network active = networks.getActiveNetwork();
        NetworkCapabilities capabilities = networks.getNetworkCapabilities(active);
        if (capabilities == null || !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                || capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return null;
        LinkProperties link = networks.getLinkProperties(active);
        if (link == null || link.getInterfaceName() == null) return null;
        NetworkInterface iface = NetworkInterface.getByName(link.getInterfaceName());
        if (iface == null) return null;
        for (InterfaceAddress addr : iface.getInterfaceAddresses()) {
            if (addr.getBroadcast() != null && addr.getAddress().isSiteLocalAddress()) return addr;
        }
        return null;
    }

    private void serve(SSLSocket socket, InterfaceAddress bind) throws Exception {
        socket.setSoTimeout(6000);
        socket.startHandshake();
        byte[] token = new byte[32];
        new DataInputStream(socket.getInputStream()).readFully(token);
        String identity = hex(MessageDigest.getInstance("SHA-256").digest(token));
        if (prefs.contains("peer") && !identity.equals(prefs.getString("peer", ""))) return;
        peer = socket.getInetAddress().getHostAddress();
        DataOutputStream output = new DataOutputStream(socket.getOutputStream());
        if (!prefs.contains("peer")) {
            synchronized (this) {
                pending = identity;
                code = identity.substring(0, 6).toUpperCase(java.util.Locale.ROOT);
            }
            for (int n = 0; running && !prefs.contains("peer") && n < 60; n++) {
                output.writeInt(-1);
                output.flush();
                Thread.sleep(1000);
            }
            if (!identity.equals(prefs.getString("peer", ""))) return;
        }
        code = pending = "";
        connected = true;
        output.writeInt(0);
        output.flush();
        while (running && bind.equals(wifi())) {
            byte[] packet = packets.poll(3, TimeUnit.SECONDS);
            if (!running) break;
            output.writeInt(packet == null ? 0 : packet.length);
            if (packet != null) output.write(packet);
            output.flush();
        }
    }

    @Override public void run() {
        while (running) {
            try {
                InterfaceAddress bind = wifi();
                if (bind == null) {
                    status = "请连接 Wi-Fi 并关闭 VPN";
                    Thread.sleep(2000);
                    continue;
                }
                SSLContext tls = serverContext();
                try (ServerSocket server = tls.getServerSocketFactory().createServerSocket();
                     DatagramSocket beacon = new DatagramSocket(new InetSocketAddress(bind.getAddress(), 0))) {
                    listener = server;
                    server.setReuseAddress(true);
                    server.bind(new InetSocketAddress(bind.getAddress(), PORT));
                    server.setSoTimeout(2000);
                    address = bind.getAddress().getHostAddress() + ":" + PORT;
                    status = "";
                    beacon.setBroadcast(true);
                    byte[] bytes = "UmaShow/1".getBytes(StandardCharsets.US_ASCII);
                    while (running && bind.equals(wifi())) {
                        beacon.send(new DatagramPacket(bytes, bytes.length, bind.getBroadcast(), PORT));
                        try (SSLSocket socket = (SSLSocket) server.accept()) {
                            client = socket;
                            if (running) serve(socket, bind);
                        } catch (SocketTimeoutException timeout) {
                            // Repeat discovery while no desktop is attached.
                        } catch (IOException disconnected) {
                            if (!running) break;
                        } finally {
                            connected = false;
                            peer = pending = code = "";
                            client = null;
                            packets.clear();
                        }
                    }
                }
            } catch (InterruptedException stopped) {
                break;
            } catch (Exception e) {
                status = "共享启动失败，正在重试 · " + e.getClass().getSimpleName();
                android.os.SystemClock.sleep(2500);
            } finally {
                address = "";
            }
        }
    }
}
