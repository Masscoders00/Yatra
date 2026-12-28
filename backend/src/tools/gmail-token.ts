import http from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

// One-time helper: obtains a Gmail refresh token using GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET.
// Writes the token directly into backend/.env (never printed or logged).
const PORT = 53682;
const REDIRECT = `http://localhost:${PORT}/oauth2callback`;
const id = process.env.GMAIL_CLIENT_ID;
const secret = process.env.GMAIL_CLIENT_SECRET;
if (!id || !secret) throw new Error('Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in backend/.env first.');

const state = randomBytes(16).toString('hex');
const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: id, redirect_uri: REDIRECT, response_type: 'code', scope: 'https://mail.google.com/',
  access_type: 'offline', prompt: 'consent', state,
});
console.log(`\n1. In Google Cloud → Clients → your client, make sure this redirect URI is listed:\n   ${REDIRECT}\n`);
console.log(`2. Open this link in your browser and approve with the SENDING Gmail account:\n\n${url}\n`);

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url ?? '/', REDIRECT);
  if (u.pathname !== '/oauth2callback') { res.writeHead(404).end(); return; }
  const code = u.searchParams.get('code');
  if (u.searchParams.get('state') !== state || !code) { res.writeHead(400).end('Invalid or missing code/state.'); return; }
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: REDIRECT, grant_type: 'authorization_code' }),
  });
  const body = (await r.json()) as { refresh_token?: string; error_description?: string; error?: string };
  if (!body.refresh_token) {
    res.writeHead(500).end('No refresh token returned. See the terminal.');
    console.error('Failed:', body.error_description ?? body.error ?? 'no refresh_token (remove YATRA at myaccount.google.com/permissions and retry)');
  } else {
    res.end('Done. You can close this tab and return to the terminal.');
    const file = '.env';
    const line = `GMAIL_REFRESH_TOKEN=${body.refresh_token}`;
    const text = readFileSync(file, 'utf8');
    const next = /^GMAIL_REFRESH_TOKEN=.*$/m.test(text) ? text.replace(/^GMAIL_REFRESH_TOKEN=.*$/m, () => line) : text.replace(/\s*$/, '\n') + line + '\n';
    writeFileSync(file, next);
    console.log('\nSaved GMAIL_REFRESH_TOKEN to backend/.env. You can close this.');
  }
  server.close();
});
server.listen(PORT, '127.0.0.1');
