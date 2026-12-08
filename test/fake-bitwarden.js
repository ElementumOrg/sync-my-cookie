// A stand-in for Bitwarden's identity and API servers. Its encryption is written
// separately from the extension's, with Node's crypto.
const crypto = require('node:crypto');

const SEED = Buffer.alloc(16, 7);
const TOKEN = `0.11111111-2222-3333-4444-555555555555.fake-secret:${SEED.toString('base64')}`;
const ORG = 'org-1';
const PROJECT = 'project-1';
const ORG_KEY = crypto.randomBytes(64);

const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

function tokenKey() {
  const prk = hmac('bitwarden-accesstoken', SEED);
  const first = hmac(prk, Buffer.concat([Buffer.from('sm-access-token'), Buffer.from([1])]));
  const second = hmac(prk, Buffer.concat([first, Buffer.from('sm-access-token'), Buffer.from([2])]));
  return Buffer.concat([first, second]);
}

function encrypt(text, key = ORG_KEY) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', key.subarray(0, 32), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const mac = hmac(key.subarray(32), Buffer.concat([iv, data]));
  return `2.${iv.toString('base64')}|${data.toString('base64')}|${mac.toString('base64')}`;
}

function decrypt(value, key = ORG_KEY) {
  const [iv, data, mac] = value.slice(2).split('|').map((part) => Buffer.from(part, 'base64'));
  if (!mac.equals(hmac(key.subarray(32), Buffer.concat([iv, data])))) {
    throw new Error('bad MAC');
  }
  const decipher = crypto.createDecipheriv('aes-256-cbc', key.subarray(0, 32), iv);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

function createBitwarden() {
  const secrets = new Map();
  const requests = [];
  let next = 0;
  const add = (name, value) => {
    const id = `secret-${++next}`;
    secrets.set(id, { id, key: encrypt(name), value: encrypt(value), note: encrypt(''), revisionDate: new Date().toISOString() });
    return id;
  };
  const find = (name) => [...secrets.values()].find((secret) => decrypt(secret.key) === name);
  const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });

  async function fetch(url, options = {}) {
    const { pathname } = new URL(url);
    const method = options.method || 'GET';
    requests.push({ method, url, options });
    if (pathname === '/connect/token') {
      const form = new URLSearchParams(options.body);
      if (form.get('client_secret') !== 'fake-secret') {
        return reply(400, { error: 'invalid_client' });
      }
      const claims = Buffer.from(JSON.stringify({ organization: ORG })).toString('base64url');
      return reply(200, {
        access_token: `x.${claims}.y`,
        expires_in: 3600,
        encrypted_payload: encrypt(JSON.stringify({ encryptionKey: ORG_KEY.toString('base64') }), tokenKey()),
      });
    }
    const body = options.body && JSON.parse(options.body);
    const id = pathname.split('/')[2];
    if (pathname === `/organizations/${ORG}/projects`) {
      return reply(200, { data: [{ id: PROJECT, name: encrypt('Cookies'), read: true, write: true }] });
    }
    if (pathname === `/projects/${PROJECT}/secrets`) {
      return reply(200, { secrets: [...secrets.values()].map(({ id, key, revisionDate }) => ({ id, key, revisionDate })) });
    }
    if (pathname === '/secrets/delete') {
      body.forEach((item) => secrets.delete(item));
      return reply(200, { data: body.map((item) => ({ id: item, error: '' })) });
    }
    if (method === 'POST' && pathname === `/organizations/${ORG}/secrets`) {
      const created = `secret-${++next}`;
      secrets.set(created, { id: created, ...body, revisionDate: new Date().toISOString() });
      return reply(200, secrets.get(created));
    }
    if (secrets.has(id)) {
      if (method === 'PUT') {
        Object.assign(secrets.get(id), body, { revisionDate: new Date().toISOString() });
      }
      return reply(200, secrets.get(id));
    }
    return reply(404, { message: 'Resource not found.' });
  }

  return { fetch, secrets, requests, add, find, decrypt };
}

module.exports = { createBitwarden, TOKEN, PROJECT };
