package org.challengep2p.app;

import android.content.res.AssetManager;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class LocalWebServer {
    public static final int PORT = 41000;
    private final AssetManager assets;
    private ServerSocket serverSocket;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private volatile boolean running = false;

    public LocalWebServer(AssetManager assets) {
        this.assets = assets;
    }

    public synchronized void start() {
        if (running) return;
        try {
            serverSocket = new ServerSocket();
            serverSocket.setReuseAddress(true);
            serverSocket.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), PORT), 50);
            running = true;
        } catch (Exception e) {
            running = false;
            return;
        }
        Thread acceptThread = new Thread(new Runnable() {
            @Override
            public void run() {
                while (running) {
                    try {
                        final Socket client = serverSocket.accept();
                        pool.execute(new Runnable() {
                            @Override public void run() { handleClient(client); }
                        });
                    } catch (Exception ignored) {}
                }
            }
        });
        acceptThread.setDaemon(true);
        acceptThread.start();
    }

    public synchronized void stop() {
        running = false;
        try { if (serverSocket != null) serverSocket.close(); } catch (Exception ignored) {}
    }

    private void handleClient(Socket client) {
        try {
            BufferedReader in = new BufferedReader(new InputStreamReader(client.getInputStream(), "UTF-8"));
            String reqLine = in.readLine();
            if (reqLine == null) { client.close(); return; }
            String line;
            while ((line = in.readLine()) != null && line.length() > 0) {}

            String[] parts = reqLine.split(" ");
            String rawPath = parts.length > 1 ? parts[1] : "/";
            int qIdx = rawPath.indexOf('?');
            if (qIdx != -1) rawPath = rawPath.substring(0, qIdx);

            if (rawPath.equals("/") || rawPath.isEmpty()) rawPath = "/index.html";
            else if (rawPath.equals("/favicon.ico")) rawPath = "/favicon.png";
            else if (rawPath.equals("/archived") || rawPath.equals("/deleted")) rawPath = "/challenges.html";
            else if (!rawPath.contains(".")) rawPath = rawPath + ".html";

            String assetPath = rawPath.startsWith("/") ? rawPath.substring(1) : rawPath;
            byte[] data = readAsset(assetPath);
            OutputStream out = client.getOutputStream();

            if (data == null) {
                byte[] nf = "Not Found".getBytes("UTF-8");
                out.write(("HTTP/1.1 404 Not Found\r\nContent-Length: " + nf.length + "\r\nConnection: close\r\n\r\n").getBytes("UTF-8"));
                out.write(nf);
            } else {
                String hdr = "HTTP/1.1 200 OK\r\nContent-Type: " + mimeType(assetPath)
                    + "\r\nContent-Length: " + data.length
                    + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
                out.write(hdr.getBytes("UTF-8"));
                out.write(data);
            }
            out.flush();
            client.close();
        } catch (Exception ignored) {
            try { client.close(); } catch (Exception ignored2) {}
        }
    }

    private byte[] readAsset(String path) {
        try {
            InputStream is = assets.open(path);
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] tmp = new byte[8192];
            int n;
            while ((n = is.read(tmp)) != -1) buf.write(tmp, 0, n);
            is.close();
            return buf.toByteArray();
        } catch (Exception e) { return null; }
    }

    private String mimeType(String p) {
        if (p.endsWith(".html")) return "text/html; charset=utf-8";
        if (p.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".json")) return "application/json; charset=utf-8";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }
}
