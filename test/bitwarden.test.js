const test = require('node:test');
const assert = require('node:assert');
const { createBitwarden, TOKEN, PROJECT } = require('./fake-bitwarden');
const { createWorld, startWorker, openPage, click, sleep } = require('./harness');

const NAME = 'sync-my-cookie:example.com';
const config = { server: 'us', serverUrl: '', token: TOKEN, projectId: PROJECT };

function createBitwardenWorld(saved = config) {
  const world = createWorld();
  const bitwarden = createBitwarden();
  world.store.sync = {};
  Object.assign(world.store.local, { __PROVIDER__: 'bitwarden', __BITWARDEN__: saved });
  world.fetch = bitwarden.fetch;
  world.chrome.storage.local.get = (key, done) => done({ [key]: world.store.local[key] });
  return { world, bitwarden };
}

const cookiesIn = (bitwarden) => JSON.parse(bitwarden.decrypt(bitwarden.find(NAME).value));
const modal = (window) => window.document.querySelector('.ant-modal-confirm').textContent;

test('Bitwarden settings list projects and save to local storage only', async () => {
  const { world } = createBitwardenWorld({ ...config, projectId: '' });
  const window = await openPage('options', world);
  // The only project is preselected, with its name decrypted.
  assert.match(window.document.body.textContent, /Cookies/);
  await click(window, 'Set');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(world.store.local.__BITWARDEN__)), config);
  assert.deepStrictEqual(world.store.sync, {});
  assert.deepStrictEqual(world.errors, []);
  window.close();
});

test('popup pushes one prefixed secret per domain and merges it back', async () => {
  const { world, bitwarden } = createBitwardenWorld();
  bitwarden.add('API_KEY', 'not ours');
  let window = await openPage('popup', world);
  await click(window, 'Push');
  assert.strictEqual(cookiesIn(bitwarden)[0].name, 'sid');
  assert.strictEqual(bitwarden.secrets.size, 2);
  assert.doesNotMatch(window.document.body.textContent, /API_KEY/);
  window.close();

  window = await openPage('popup', world);
  await click(window, 'Merge');
  assert.strictEqual(world.merged[0] && world.merged[0].name, 'sid');
  // The server sees no readable names or values, and gets no browser cookies.
  assert.doesNotMatch(JSON.stringify([...bitwarden.secrets.values()]), /example\.com|sid/);
  assert.ok(bitwarden.requests.every(({ options }) => options.credentials === 'omit' && options.redirect === 'error'));
  assert.deepStrictEqual(world.errors, []);
  window.close();
});

test('popup deletes only the secret of the removed domain', async () => {
  const { world, bitwarden } = createBitwardenWorld();
  bitwarden.add('API_KEY', 'not ours');
  bitwarden.add(NAME, '[]');
  const window = await openPage('popup', world);
  window.document.querySelector('[class*="domain-module__close__"]').click();
  await sleep(500);
  await click(window, 'Yes');
  assert.strictEqual(bitwarden.find(NAME), undefined);
  assert.ok(bitwarden.find('API_KEY'));
  window.close();
});

test('popup reports a push that is too large for a secret', async () => {
  const { world, bitwarden } = createBitwardenWorld();
  world.chrome.cookies.getAll = (query, done) => done([
    { name: 'big', value: 'x'.repeat(30000), domain: 'example.com', path: '/', hostOnly: true, session: true },
  ]);
  const window = await openPage('popup', world);
  await click(window, 'Push');
  assert.match(modal(window), /Push failed.*example\.com: Too many cookies/);
  assert.strictEqual(bitwarden.secrets.size, 0);
  window.close();
});

const revoked = { ...config, token: TOKEN.replace('fake-secret', 'revoked-secret') };
const stored = (world) => JSON.parse(JSON.stringify(world.store.local.__BITWARDEN__));
const removed = { ...config, token: '', projectId: '', rejected: true };

test('a rejected token is removed and the popup returns to setup', async () => {
  const { world } = createBitwardenWorld(revoked);
  for (let opening = 0; opening < 2; opening++) {
    const window = await openPage('popup', world);
    const text = window.document.body.textContent;
    assert.match(text, /Setup required.*token was rejected and removed/s);
    assert.doesNotMatch(text, /revoked-secret/);
    window.close();
  }
  assert.deepStrictEqual(stored(world), removed);
});

test('settings start over when the saved token is rejected', async () => {
  const { world } = createBitwardenWorld(revoked);
  const window = await openPage('options', world);
  assert.match(window.document.body.textContent, /rejected/);
  assert.strictEqual(window.document.querySelector('input[type="password"]').value, '');
  assert.deepStrictEqual(stored(world), removed);
  window.close();
});

test('a server failure does not remove the token', async () => {
  const { world, bitwarden } = createBitwardenWorld();
  world.fetch = async (url, options) => url.endsWith('/connect/token')
    ? { ok: false, status: 503, json: async () => ({}) }
    : bitwarden.fetch(url, options);
  const window = await openPage('popup', world);
  assert.match(window.document.body.textContent, /sign-in failed: 503/);
  assert.deepStrictEqual(stored(world), config);
  window.close();
});

test('settings can remove the saved token', async () => {
  const { world } = createBitwardenWorld();
  const window = await openPage('options', world);
  await click(window, 'Removetoken');
  await click(window, 'Remove');
  assert.deepStrictEqual(stored(world), { ...config, token: '', projectId: '', rejected: false });
  assert.strictEqual(window.document.querySelector('input[type="password"]').value, '');
  assert.deepStrictEqual(world.errors, []);
  window.close();
});

test('service worker reports a rejected token during auto merge', async () => {
  const { world } = createBitwardenWorld(revoked);
  const badges = [];
  world.chrome.action.setBadgeText = ({ text }) => badges.push(text);
  world.store.local.__AUTO_CONFIG__ = JSON.stringify(
    [['example.com', { autoPush: false, autoMerge: true, autoPushName: [] }]]);
  startWorker(world);
  await world.listeners.window();
  assert.deepStrictEqual(badges, ['err']);
  assert.deepStrictEqual(stored(world), removed);
});

test('service worker auto pushes to and auto merges from Bitwarden', async () => {
  const { world, bitwarden } = createBitwardenWorld();
  bitwarden.add(NAME, JSON.stringify([{ name: 'sid', value: 'old', url: 'https://example.com/' }]));
  world.store.local.__AUTO_CONFIG__ = JSON.stringify(
    [['example.com', { autoPush: true, autoMerge: true, autoPushName: ['sid'] }]]);
  startWorker(world);

  world.listeners.cookie();
  await sleep(11000); // auto push is debounced by 10 seconds
  assert.notStrictEqual(cookiesIn(bitwarden)[0].value, 'old');
  assert.strictEqual(bitwarden.secrets.size, 1);

  await world.listeners.window();
  assert.strictEqual(world.merged[0] && world.merged[0].value, cookiesIn(bitwarden)[0].value);
  assert.deepStrictEqual(world.errors, []);
});
