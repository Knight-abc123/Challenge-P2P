const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('DesktopBridge', {
  isMeshAvailable: () => true,
  meshSetIdentity: (uid, name, meta) => ipcRenderer.send('mesh-set-identity', uid, name, meta),
  meshSend: (pkt) => ipcRenderer.send('mesh-send', pkt),
  getMeshPeers: () => ipcRenderer.sendSync('get-mesh-peers'),
  getMeshStatus: () => ipcRenderer.sendSync('get-mesh-status'),
  saveDownload: (filename, mimeType, base64Data) => ipcRenderer.invoke('save-download', filename, mimeType, base64Data),
  printHtml: (jobName, htmlContent) => ipcRenderer.invoke('print-html', jobName, htmlContent)
});
