const dns = require('dns');
try { dns.setDefaultResultOrder('ipv4first'); } catch {}

const express = require('express');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { ExpressPeerServer } = require('peer');

const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq === -1) continue;
    const k = t.slice(0, eq).trim();
    let v = t.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
}

const HTTP_PORT = Number(process.env.PORT || 3000);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 3443);
const PUBLIC_DIR = path.join(__dirname, 'public');
const CERT_PATH = path.join(__dirname, 'certs', 'cert.pem');
const KEY_PATH = path.join(__dirname, 'certs', 'key.pem');
const HAS_TLS = fs.existsSync(CERT_PATH) && fs.existsSync(KEY_PATH);

const app = express();
app.use(express.json({ limit: '4mb' }));

const primaryServer = HAS_TLS
  ? https.createServer({ key: fs.readFileSync(KEY_PATH), cert: fs.readFileSync(CERT_PATH) }, app)
  : http.createServer(app);

// Local LAN PeerJS Signaling Server (works over wss:// when TLS is enabled)
const peerServer = ExpressPeerServer(primaryServer, { path: '/', allow_discovery: false });
app.use('/peerjs', peerServer);

app.get('/api/p2p-config', (req, res) => {
  res.json({
    localSignaling: true,
    path: '/peerjs',
    noorEnabled: Boolean(process.env.GEMMA_API_KEY || process.env.GEMINI_API_KEY)
  });
});

const PAGES = ['challenges', 'editor', 'host', 'student', 'archived', 'deleted', 'results', 'auth', 'settings', 'leaderboard', 'history', 'install', 'privacy'];
app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
for (const page of PAGES) {
  app.get(`/${page}`, (req, res) => {
    if (page === 'archived' || page === 'deleted') return res.sendFile(path.join(PUBLIC_DIR, 'challenges.html'));
    if (page === 'leaderboard' && req.query.role !== 'student') return res.sendFile(path.join(PUBLIC_DIR, 'challenges.html'));
    res.sendFile(path.join(PUBLIC_DIR, `${page}.html`));
  });
}

// Optional NOOR-O AI Proxy (No login wall)
app.post('/api/noor/chat', async (req, res) => {
  const apiKey = (process.env.GEMMA_API_KEY || process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return res.json({ reply: 'NOOR-O AI is offline (no GEMMA_API_KEY configured in .env).', generatedChallenge: null });
  }
  const { message, history, role } = req.body || {};
  const cleanMsg = String(message || '').trim().slice(0, 1800);
  if (!cleanMsg) return res.status(400).json({ error: 'Message is required.' });

  const sysPrompt = role === 'teacher'
    ? 'You are NOOR-O, an AI assistant for teachers on Challenge-P2P. When generating MCQ or Written Quizzes, output valid JSON inside ```json ... ``` blocks.'
    : 'You are NOOR-O, a friendly study buddy for students on Challenge-P2P. Keep answers concise and helpful.';

  const contents = [];
  for (const h of (Array.isArray(history) ? history.slice(-8) : [])) {
    if (h && h.text) contents.push({ role: h.role === 'model' ? 'model' : 'user', parts: [{ text: String(h.text).slice(0, 2000) }] });
  }
  contents.push({ role: 'user', parts: [{ text: cleanMsg }] });

  try {
    const model = (process.env.GEMMA_MODEL || 'gemini-2.5-flash').trim();
    const apiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ system_instruction: { parts: [{ text: sysPrompt }] }, contents, generationConfig: { temperature: 0.65, maxOutputTokens: 2048 } })
    });
    const data = await apiRes.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const reply = parts.map(p => p.text || '').join('').trim() || 'No response received.';
    res.json({ reply, generatedChallenge: null });
  } catch (err) {
    res.json({ reply: `NOOR-O unavailable: ${err.message}`, generatedChallenge: null });
  }
});

app.use(express.static(PUBLIC_DIR, { etag: false, setHeaders: res => res.setHeader('Cache-Control', 'no-store') }));

if (HAS_TLS) {
  primaryServer.listen(HTTPS_PORT, '0.0.0.0', () => {
    console.log(`Challenge-P2P HTTPS running on https://0.0.0.0:${HTTPS_PORT}`);
  });
  http.createServer((req, res) => {
    const host = String(req.headers.host || 'localhost').split(':')[0];
    res.writeHead(301, { Location: `https://${host}:${HTTPS_PORT}${req.url}` });
    res.end();
  }).listen(HTTP_PORT, '0.0.0.0', () => {
    console.log(`HTTP redirect running on http://0.0.0.0:${HTTP_PORT} -> HTTPS :${HTTPS_PORT}`);
  });
} else {
  primaryServer.listen(HTTP_PORT, '0.0.0.0', () => {
    console.log(`Challenge-P2P HTTP running on http://0.0.0.0:${HTTP_PORT}`);
  });
}
