const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const DesktopMesh = require('./desktop-mesh');

const PORT = 41005;
const PUBLIC_DIR = app.isPackaged ? path.join(process.resourcesPath, 'public') : path.join(__dirname, '..', 'public');
const CERTS_DIR = app.isPackaged ? path.join(process.resourcesPath, 'certs') : path.join(__dirname, '..', 'certs');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon'
};

let win, server, mesh;

function startStaticServer() {
  server = http.createServer((req, res) => {
    let p = (req.url || '/').split('?')[0];
    if (p === '/') p = '/index.html';
    else if (p === '/favicon.ico') p = '/favicon.png';
    else if (p === '/archived' || p === '/deleted') p = '/challenges.html';
    else if (!path.extname(p)) p += '.html';

    const filePath = path.resolve(PUBLIC_DIR, p.replace(/^\/+/, ''));
    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath)) {
      res.writeHead(404); return res.end('Not Found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise(resolve => server.listen(PORT, '127.0.0.1', resolve));
}

app.whenReady().then(async () => {
  await startStaticServer();

  mesh = new DesktopMesh(
    CERTS_DIR,
    line => { if (win && !win.isDestroyed()) win.webContents.executeJavaScript(`window.__onMeshPacket && window.__onMeshPacket(${JSON.stringify(line)});`).catch(() => {}); },
    peers => { if (win && !win.isDestroyed()) win.webContents.executeJavaScript(`window.__onMeshPeers && window.__onMeshPeers(${JSON.stringify(peers)});`).catch(() => {}); }
  );
  mesh.start();

  win = new BrowserWindow({
    width: 1180, height: 780, minWidth: 420, minHeight: 600,
    title: 'Challenge-P2P',
    icon: path.join(PUBLIC_DIR, 'icon-512.png'),
    autoHideMenuBar: true,
    backgroundColor: '#09090b',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(`http://127.0.0.1:${PORT}`)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`http://127.0.0.1:${PORT}`)) { e.preventDefault(); shell.openExternal(url); }
  });

  win.loadURL(`http://127.0.0.1:${PORT}/`);
});

ipcMain.on('mesh-set-identity', (_, uid, name, meta) => mesh?.setIdentity(uid, name, meta));
ipcMain.on('mesh-send', (_, pkt) => mesh?.sendPacket(pkt));
ipcMain.on('get-mesh-peers', e => { e.returnValue = mesh ? mesh.getPeersJson() : '[]'; });
ipcMain.on('get-mesh-status', e => { e.returnValue = mesh ? mesh.getStatusJson() : '{}'; });

ipcMain.handle('save-download', async (_, filename, mimeType, base64Data) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: filename });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, Buffer.from(base64Data, 'base64'));
  return true;
});

ipcMain.handle('print-html', async (_, jobName, htmlContent) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: `${jobName}.pdf`,
    filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
  });
  if (canceled || !filePath) return false;
  const pWin = new BrowserWindow({ show: false });
  await pWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(htmlContent));
  const pdf = await pWin.webContents.printToPDF({ printBackground: true });
  fs.writeFileSync(filePath, pdf);
  pWin.destroy();
  return true;
});

app.on('window-all-closed', () => { mesh?.stop(); server?.close(); app.quit(); });
