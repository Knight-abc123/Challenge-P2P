package org.challengep2p.app;

import android.content.Context;
import android.net.DhcpInfo;
import android.net.wifi.WifiManager;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.MulticastSocket;
import java.net.NetworkInterface;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.Enumeration;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLServerSocket;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

public class MeshNode {
    public interface Listener {
        void onMeshPacket(String jsonLine);
        void onPeersChanged(String peersJsonArray);
    }

    private static final int DISCOVERY_PORT = 41002;
    private static final String MULTICAST_GROUP = "239.255.42.99";
    private static final char[] P12_PASS = "challengep2p123".toCharArray();

    private final Context ctx;
    private volatile Listener listener;
    private SSLContext sslContext;
    private byte[] pinnedSha256;

    private SSLServerSocket serverSocket;
    private volatile int tlsPort = 0;
    private volatile boolean udpReady = false;
    private volatile String lastError = "";
    private MulticastSocket udpSocket;
    private WifiManager.MulticastLock multicastLock;
    private volatile boolean running = false;

    private volatile String myUserId = "";
    private volatile String myDisplayName = "User";
    private volatile String myLiveMeta = "";

    private static class PeerInfo {
        String userId, displayName, ip, liveMeta;
        int port;
        long firstSeen, lastSeen;
    }

    private final ConcurrentHashMap<String, PeerInfo> peers = new ConcurrentHashMap<String, PeerInfo>();
    private final ConcurrentHashMap<String, BufferedWriter> links = new ConcurrentHashMap<String, BufferedWriter>();
    private final Set<String> seenMsgIds = new LinkedHashSet<String>();

    public MeshNode(Context ctx, Listener listener) {
        this.ctx = ctx.getApplicationContext();
        this.listener = listener;
        initTls();
    }

    public void setListener(Listener listener) {
        this.listener = listener;
    }

    private void initTls() {
        try {
            InputStream certIs = ctx.getResources().openRawResource(R.raw.server_cert);
            CertificateFactory cf = CertificateFactory.getInstance("X.509");
            X509Certificate cert = (X509Certificate) cf.generateCertificate(certIs);
            certIs.close();
            pinnedSha256 = MessageDigest.getInstance("SHA-256").digest(cert.getEncoded());

            KeyStore ks = KeyStore.getInstance("PKCS12");
            InputStream p12Is = ctx.getResources().openRawResource(R.raw.mesh_identity);
            ks.load(p12Is, P12_PASS);
            p12Is.close();

            KeyManagerFactory kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
            kmf.init(ks, P12_PASS);

            TrustManager[] pinnedTrust = new TrustManager[] {
                new X509TrustManager() {
                    @Override public void checkClientTrusted(X509Certificate[] chain, String authType) throws java.security.cert.CertificateException { verifyChain(chain); }
                    @Override public void checkServerTrusted(X509Certificate[] chain, String authType) throws java.security.cert.CertificateException { verifyChain(chain); }
                    @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
                    private void verifyChain(X509Certificate[] chain) throws java.security.cert.CertificateException {
                        if (chain == null || chain.length == 0 || pinnedSha256 == null) throw new java.security.cert.CertificateException("Missing cert");
                        try {
                            byte[] sha = MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());
                            if (!MessageDigest.isEqual(sha, pinnedSha256)) throw new java.security.cert.CertificateException("Cert mismatch");
                        } catch (Exception e) { throw new java.security.cert.CertificateException(e); }
                    }
                }
            };

            sslContext = SSLContext.getInstance("TLS");
            sslContext.init(kmf.getKeyManagers(), pinnedTrust, null);
        } catch (Exception e) {
            lastError = "TLS init failed: " + e.getMessage();
        }
    }

    public void setIdentity(String userId, String displayName, String liveMetaJson) {
        this.myUserId = userId != null ? userId : "";
        this.myDisplayName = displayName != null ? displayName : "User";
        this.myLiveMeta = liveMetaJson != null ? liveMetaJson : "";
    }

    public String getStatusJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("tlsReady", sslContext != null);
            o.put("tlsPort", tlsPort);
            o.put("udpReady", udpReady);
            o.put("peerCount", peers.size());
            o.put("linkCount", links.size());
            o.put("lastError", lastError);
            return o.toString();
        } catch (Exception e) { return "{}"; }
    }

    public synchronized void start() {
        if (running || sslContext == null) return;
        running = true;

        try {
            WifiManager wm = (WifiManager) ctx.getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                multicastLock = wm.createMulticastLock("cp2p_mesh");
                multicastLock.setReferenceCounted(false);
                multicastLock.acquire();
            }
        } catch (Exception ignored) {}

        startTlsServer();
        startUdpDiscovery();
    }

    public synchronized void stop() {
        running = false;
        try { if (serverSocket != null) serverSocket.close(); } catch (Exception ignored) {}
        try { if (udpSocket != null) udpSocket.close(); } catch (Exception ignored) {}
        try { if (multicastLock != null && multicastLock.isHeld()) multicastLock.release(); } catch (Exception ignored) {}
    }

    private void startTlsServer() {
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    serverSocket = (SSLServerSocket) sslContext.getServerSocketFactory().createServerSocket(0);
                    serverSocket.setNeedClientAuth(true);
                    tlsPort = serverSocket.getLocalPort();
                    while (running) {
                        final SSLSocket sock = (SSLSocket) serverSocket.accept();
                        new Thread(new Runnable() {
                            @Override public void run() { handleSocket(sock, null); }
                        }).start();
                    }
                } catch (Exception e) { lastError = "TLS server: " + e.getMessage(); }
            }
        });
        t.setDaemon(true);
        t.start();
    }

    private void startUdpDiscovery() {
        Thread rx = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    udpSocket = new MulticastSocket(null);
                    udpSocket.setReuseAddress(true);
                    udpSocket.setBroadcast(true);
                    udpSocket.bind(new InetSocketAddress(DISCOVERY_PORT));
                    udpReady = true;
                    try { udpSocket.joinGroup(InetAddress.getByName(MULTICAST_GROUP)); } catch (Exception ignored) {}

                    byte[] buf = new byte[4096];
                    while (running) {
                        DatagramPacket pkt = new DatagramPacket(buf, buf.length);
                        udpSocket.receive(pkt);
                        String raw = new String(pkt.getData(), 0, pkt.getLength(), "UTF-8");
                        String senderIp = pkt.getAddress().getHostAddress();
                        handleBeacon(raw, senderIp);
                    }
                } catch (Exception e) { lastError = "UDP rx: " + e.getMessage(); }
            }
        });
        rx.setDaemon(true);
        rx.start();

        Thread tx = new Thread(new Runnable() {
            @Override
            public void run() {
                while (running) {
                    try {
                        if (myUserId.length() > 0 && tlsPort > 0) {
                            String nameB64 = Base64.encodeToString(myDisplayName.getBytes("UTF-8"), Base64.NO_WRAP);
                            String metaB64 = Base64.encodeToString(myLiveMeta.getBytes("UTF-8"), Base64.NO_WRAP);
                            String msg = "CP2P1|" + myUserId + "|" + nameB64 + "|" + tlsPort + "|" + metaB64;
                            sendUdpTargets(msg.getBytes("UTF-8"));
                        }
                        pruneStalePeers();
                        Thread.sleep(2500);
                    } catch (Exception ignored) {}
                }
            }
        });
        tx.setDaemon(true);
        tx.start();
    }

    private void sendUdpTargets(byte[] data) {
        try {
            DatagramSocket ds = new DatagramSocket();
            ds.setBroadcast(true);
            try { ds.send(new DatagramPacket(data, data.length, InetAddress.getByName(MULTICAST_GROUP), DISCOVERY_PORT)); } catch (Exception ignored) {}
            try { ds.send(new DatagramPacket(data, data.length, InetAddress.getByName("255.255.255.255"), DISCOVERY_PORT)); } catch (Exception ignored) {}
            try {
                WifiManager wm = (WifiManager) ctx.getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    DhcpInfo dhcp = wm.getDhcpInfo();
                    if (dhcp != null && dhcp.ipAddress != 0) {
                        int mask = dhcp.netmask != 0 ? dhcp.netmask : 0x00FFFFFF;
                        int bcast = (dhcp.ipAddress & mask) | ~mask;
                        byte[] q = new byte[] { (byte)(bcast & 0xff), (byte)(bcast >> 8 & 0xff), (byte)(bcast >> 16 & 0xff), (byte)(bcast >> 24 & 0xff) };
                        ds.send(new DatagramPacket(data, data.length, InetAddress.getByAddress(q), DISCOVERY_PORT));
                    }
                }
            } catch (Exception ignored) {}
            try {
                Enumeration<NetworkInterface> nics = NetworkInterface.getNetworkInterfaces();
                for (NetworkInterface nic : Collections.list(nics)) {
                    if (!nic.isUp() || nic.isLoopback()) continue;
                    for (InterfaceAddress ia : nic.getInterfaceAddresses()) {
                        if (ia.getBroadcast() != null) ds.send(new DatagramPacket(data, data.length, ia.getBroadcast(), DISCOVERY_PORT));
                    }
                }
            } catch (Throwable ignored) {}
            ds.close();
        } catch (Exception ignored) {}
    }

    private void handleBeacon(String raw, String ip) {
        if (!raw.startsWith("CP2P1|")) return;
        String[] p = raw.split("\\|", 5);
        if (p.length < 4) return;
        final String pid = p[1];
        if (pid.isEmpty() || pid.equals(myUserId)) return;

        String name = "Peer", meta = "";
        try { name = new String(Base64.decode(p[2], Base64.DEFAULT), "UTF-8"); } catch (Exception ignored) {}
        try { if (p.length > 4 && p[4].length() > 0) meta = new String(Base64.decode(p[4], Base64.DEFAULT), "UTF-8"); } catch (Exception ignored) {}
        int port = 0;
        try { port = Integer.parseInt(p[3]); } catch (Exception ignored) { return; }

        long now = System.currentTimeMillis();
        PeerInfo info = peers.get(pid);
        boolean changed = (info == null);
        if (info == null) { info = new PeerInfo(); info.userId = pid; info.firstSeen = now; }
        else if (!name.equals(info.displayName) || !meta.equals(info.liveMeta)) changed = true;
        info.displayName = name; info.ip = ip; info.port = port; info.liveMeta = meta; info.lastSeen = now;
        peers.put(pid, info);

        if (changed) notifyPeersChanged();

        if (!links.containsKey(pid) && (myUserId.compareTo(pid) < 0 || (now - info.firstSeen) > 4500)) {
            final PeerInfo target = info;
            new Thread(new Runnable() { @Override public void run() { dialPeer(target); } }).start();
        }
    }

    private void dialPeer(PeerInfo target) {
        if (links.containsKey(target.userId) || sslContext == null) return;
        try {
            SSLSocket sock = (SSLSocket) sslContext.getSocketFactory().createSocket();
            sock.connect(new InetSocketAddress(target.ip, target.port), 4000);
            sock.startHandshake();
            handleSocket(sock, target.userId);
        } catch (Exception e) { lastError = "Dial peer: " + e.getMessage(); }
    }

    private void handleSocket(SSLSocket sock, String expectedId) {
        String remoteId = expectedId;
        try {
            BufferedWriter out = new BufferedWriter(new OutputStreamWriter(sock.getOutputStream(), "UTF-8"));
            BufferedReader in = new BufferedReader(new InputStreamReader(sock.getInputStream(), "UTF-8"));
            String nameB64 = Base64.encodeToString(myDisplayName.getBytes("UTF-8"), Base64.NO_WRAP);
            out.write("HELLO|" + myUserId + "|" + nameB64 + "\n");
            out.flush();

            String line;
            while (running && (line = in.readLine()) != null) {
                if (line.startsWith("HELLO|")) {
                    String[] hp = line.split("\\|", 3);
                    if (hp.length >= 2) { remoteId = hp[1]; links.put(remoteId, out); }
                    continue;
                }
                if (line.startsWith("{")) onIncomingMeshPacket(line, remoteId);
            }
        } catch (Exception ignored) {
        } finally {
            if (remoteId != null) links.remove(remoteId);
            try { sock.close(); } catch (Exception ignored) {}
        }
    }

    private boolean markSeen(String msgId) {
        synchronized (seenMsgIds) {
            if (seenMsgIds.contains(msgId)) return false;
            seenMsgIds.add(msgId);
            if (seenMsgIds.size() > 2000) {
                Iterator<String> it = seenMsgIds.iterator();
                if (it.hasNext()) { it.next(); it.remove(); }
            }
            return true;
        }
    }

    private void onIncomingMeshPacket(String line, String fromNeighborId) {
        try {
            JSONObject obj = new JSONObject(line);
            String msgId = obj.optString("msgId", "");
            if (msgId.isEmpty() || !markSeen(msgId)) return;
            String to = obj.optString("to", "*");
            int ttl = obj.optInt("ttl", 4);
            Listener l = listener;
            if (l != null && ("*".equals(to) || myUserId.equals(to))) l.onMeshPacket(line);
            if (ttl > 1 && ("*".equals(to) || !myUserId.equals(to))) {
                obj.put("ttl", ttl - 1);
                forwardToNeighbors(obj.toString(), fromNeighborId);
            }
        } catch (Exception ignored) {}
    }

    public void sendPacket(String jsonString) {
        try {
            JSONObject obj = new JSONObject(jsonString);
            String msgId = obj.optString("msgId", "");
            if (!msgId.isEmpty()) markSeen(msgId);
            forwardToNeighbors(obj.toString(), null);
        } catch (Exception ignored) {}
    }

    private void forwardToNeighbors(String line, String excludePeerId) {
        for (Map.Entry<String, BufferedWriter> entry : links.entrySet()) {
            if (excludePeerId != null && excludePeerId.equals(entry.getKey())) continue;
            try {
                BufferedWriter w = entry.getValue();
                synchronized (w) { w.write(line + "\n"); w.flush(); }
            } catch (Exception e) { links.remove(entry.getKey()); }
        }
    }

    private void pruneStalePeers() {
        long now = System.currentTimeMillis();
        boolean removed = false;
        for (Map.Entry<String, PeerInfo> e : peers.entrySet()) {
            if ((now - e.getValue().lastSeen) > 12000 && !links.containsKey(e.getKey())) {
                peers.remove(e.getKey());
                removed = true;
            }
        }
        if (removed) notifyPeersChanged();
    }

    public String getPeersJson() {
        JSONArray arr = new JSONArray();
        for (PeerInfo p : peers.values()) {
            try {
                JSONObject o = new JSONObject();
                o.put("userId", p.userId);
                o.put("displayName", p.displayName);
                o.put("liveMeta", p.liveMeta);
                o.put("directLink", links.containsKey(p.userId));
                arr.put(o);
            } catch (Exception ignored) {}
        }
        return arr.toString();
    }

    private void notifyPeersChanged() {
        Listener l = listener;
        if (l != null) l.onPeersChanged(getPeersJson());
    }
}
