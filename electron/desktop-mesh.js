const dgram = require('dgram');
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const DISCOVERY_PORT = 41002;
const MCAST_GROUP = '239.255.42.99';

class DesktopMesh {
  constructor(certsDir, onPacket, onPeers) {
    this.onPacket = onPacket;
    this.onPeers = onPeers;
    this.myUserId = '';
    this.myDisplayName = 'User';
    this.myLiveMeta = '';
    this.tlsPort = 0;
    this.peers = new Map();
    this.links = new Map();
    this.seen = new Set();
    this.running = false;
    this.lastError = '';

    try {
      this.certPem = fs.readFileSync(path.join(certsDir, 'cert.pem'));
      this.keyPem = fs.readFileSync(path.join(certsDir, 'key.pem'));
      const x509 = new crypto.X509Certificate(this.certPem);
      this.pinnedSha = crypto.createHash('sha256').update(x509.raw).digest();
      this.tlsReady = true;
    } catch (e) {
      this.tlsReady = false;
      this.lastError = e.message;
    }
  }

  setIdentity(uid, name, meta) {
    this.myUserId = uid || '';
    this.myDisplayName = name || 'User';
    this.myLiveMeta = meta || '';
  }

  start() {
    if (this.running || !this.tlsReady) return;
    this.running = true;

    this.srv = tls.createServer({
      key: this.keyPem,
      cert: this.certPem,
      ca: [this.certPem],
      requestCert: true,
      rejectUnauthorized: true
    }, sock => this._handleSocket(sock, null));

    this.srv.listen(0, '0.0.0.0', () => { this.tlsPort = this.srv.address().port; });

    this.udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    this.udp.on('message', (buf, rinfo) => this._handleBeacon(buf.toString('utf8'), rinfo.address));
    this.udp.bind(DISCOVERY_PORT, () => {
      try { this.udp.setBroadcast(true); this.udp.addMembership(MCAST_GROUP); } catch {}
    });

    this.txTimer = setInterval(() => {
      if (this.myUserId && this.tlsPort > 0) {
        const msg = `CP2P1|${this.myUserId}|${Buffer.from(this.myDisplayName).toString('base64')}|${this.tlsPort}|${Buffer.from(this.myLiveMeta).toString('base64')}`;
        const data = Buffer.from(msg);
        try { this.udp.send(data, DISCOVERY_PORT, MCAST_GROUP); } catch {}
        try { this.udp.send(data, DISCOVERY_PORT, '255.255.255.255'); } catch {}
        for (const nics of Object.values(os.networkInterfaces())) {
          for (const x of (nics || [])) {
            if (x.family === 'IPv4' && !x.internal && x.netmask) {
              const ip = x.address.split('.').map(Number), nm = x.netmask.split('.').map(Number);
              const bcast = ip.map((v, i) => (v & nm[i]) | (~nm[i] & 255)).join('.');
              try { this.udp.send(data, DISCOVERY_PORT, bcast); } catch {}
            }
          }
        }
      }
      const now = Date.now(); let changed = false;
      for (const [k, p] of this.peers) {
        if (now - p.lastSeen > 12000 && !this.links.has(k)) { this.peers.delete(k); changed = true; }
      }
      if (changed) this.onPeers(this.getPeersJson());
    }, 2500);
  }

  _handleBeacon(raw, ip) {
    if (!raw.startsWith('CP2P1|')) return;
    const p = raw.split('|', 5);
    const pid = p[1], port = parseInt(p[3], 10);
    if (!pid || pid === this.myUserId || !port) return;
    const name = Buffer.from(p[2] || '', 'base64').toString('utf8') || 'Peer';
    const meta = p[4] ? Buffer.from(p[4], 'base64').toString('utf8') : '';
    const now = Date.now(), prev = this.peers.get(pid);
    const changed = !prev || prev.displayName !== name || prev.liveMeta !== meta;
    const info = prev || { userId: pid, firstSeen: now };
    Object.assign(info, { displayName: name, ip, port, liveMeta: meta, lastSeen: now });
    this.peers.set(pid, info);
    if (changed) this.onPeers(this.getPeersJson());
    if (!this.links.has(pid) && (this.myUserId < pid || now - info.firstSeen > 4500)) this._dial(info);
  }

  _dial(target) {
    if (this.links.has(target.userId)) return;
    const sock = tls.connect({
      host: target.ip, port: target.port,
      key: this.keyPem, cert: this.certPem, ca: [this.certPem],
      checkServerIdentity: (_, cert) => {
        const sha = crypto.createHash('sha256').update(cert.raw).digest();
        return sha.equals(this.pinnedSha) ? undefined : new Error('Cert mismatch');
      }
    }, () => this._handleSocket(sock, target.userId));
    sock.on('error', () => {});
  }

  _handleSocket(sock, expectedId) {
    let remoteId = expectedId, buf = '';
    sock.write(`HELLO|${this.myUserId}|${Buffer.from(this.myDisplayName).toString('base64')}\n`);
    sock.on('data', chunk => {
      buf += chunk.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line.startsWith('HELLO|')) { remoteId = line.split('|')[1]; if (remoteId) this.links.set(remoteId, sock); }
        else if (line.startsWith('{')) this._onIncoming(line, remoteId);
      }
    });
    const drop = () => { if (remoteId) this.links.delete(remoteId); };
    sock.on('close', drop); sock.on('error', drop);
  }

  _markSeen(id) {
    if (!id || this.seen.has(id)) return false;
    this.seen.add(id);
    if (this.seen.size > 2000) this.seen.delete(this.seen.values().next().value);
    return true;
  }

  _onIncoming(line, fromId) {
    try {
      const obj = JSON.parse(line);
      if (!this._markSeen(obj.msgId)) return;
      if (obj.to === '*' || obj.to === this.myUserId) this.onPacket(line);
      if ((obj.ttl || 4) > 1 && (obj.to === '*' || obj.to !== this.myUserId)) {
        obj.ttl = (obj.ttl || 4) - 1;
        this._forward(JSON.stringify(obj), fromId);
      }
    } catch {}
  }

  sendPacket(jsonStr) {
    try {
      const obj = JSON.parse(jsonStr);
      if (obj.msgId) this._markSeen(obj.msgId);
      this._forward(JSON.stringify(obj), null);
    } catch {}
  }

  _forward(line, exclude) {
    for (const [id, sock] of this.links) {
      if (id === exclude) continue;
      try { sock.write(line + '\n'); } catch { this.links.delete(id); }
    }
  }

  getPeersJson() {
    return JSON.stringify(Array.from(this.peers.values()).map(p => ({
      userId: p.userId, displayName: p.displayName, liveMeta: p.liveMeta, directLink: this.links.has(p.userId)
    })));
  }

  getStatusJson() {
    return JSON.stringify({ tlsReady: this.tlsReady, tlsPort: this.tlsPort, udpReady: Boolean(this.udp), peerCount: this.peers.size, linkCount: this.links.size, lastError: this.lastError });
  }

  stop() {
    this.running = false;
    clearInterval(this.txTimer);
    try { this.srv?.close(); } catch {}
    try { this.udp?.close(); } catch {}
  }
}

module.exports = DesktopMesh;
