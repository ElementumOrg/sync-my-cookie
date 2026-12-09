// Smoke tests for the built extension with GitHub storage (run `yarn build` first).
const test = require('node:test');
const assert = require('node:assert');
const {
  createWorld, startWorker, openPage, click, sleep, legacy, GIST_FILE, COOKIE_VALUE,
} = require('./harness');

test('popup merges cookies from a Gist written by an older release', async () => {
  const world = createWorld(JSON.stringify(legacy));
  const window = await openPage('popup', world);
  await click(window, 'Merge');
  assert.strictEqual(world.merged[0] && world.merged[0].value, COOKIE_VALUE);
  assert.deepStrictEqual(world.errors, []);
  window.close();
});

test('popup pushes cookies in the format older releases read', async () => {
  const world = createWorld();
  const window = await openPage('popup', world);
  await click(window, 'Push');
  assert.strictEqual(JSON.parse(world.gist.content)['example.com'], legacy['example.com']);
  assert.deepStrictEqual(world.errors, []);
  window.close();
});

test('options page renders', async () => {
  const world = createWorld();
  const window = await openPage('options', world);
  assert.match(window.document.body.textContent, /GitHub/);
  assert.deepStrictEqual(world.errors, []);
  window.close();
});

// The stylesheet can be complete while no element uses it, which leaves the popup
// unsized and cut off.
test('pages apply their CSS module classes', async () => {
  const expected = {
    popup: ['popup-module__wrapper', 'console-module__wrapper', 'domain-list-module__wrapper', 'domain-module__wrapper'],
    options: ['options-module__wrapper', 'setting-module__wrapper'],
  };
  for (const [name, classes] of Object.entries(expected)) {
    const window = await openPage(name, createWorld(JSON.stringify(legacy)));
    for (const className of classes) {
      assert.ok(window.document.querySelector(`[class*="${className}__"]`), `${name}: no element uses ${className}`);
    }
    window.close();
  }
});

test('options page offers the storage provider and saves GitHub settings', async () => {
  const world = createWorld(JSON.stringify(legacy));
  Object.assign(world.store.sync, { __GIST_ID__: 'g1', __FILE_NAME__: GIST_FILE });
  Object.assign(world.store.local, { __AUTO_CONFIG__: '[]', __PROVIDER__: 'github' });
  const window = await openPage('options', world);
  assert.match(window.document.querySelector('.ant-select').textContent, /GitHub Gist/);

  await click(window, 'Set');
  assert.strictEqual(world.store.sync.__GIST_ID__, 'g1');
  // Set drops the auto push/merge rules but keeps the other local settings.
  assert.deepStrictEqual(world.store.local, { __PROVIDER__: 'github' });
  window.close();
});

test('popup opens the settings once the provider is configured', async () => {
  const world = createWorld(JSON.stringify(legacy));
  let opened = 0;
  world.chrome.runtime.openOptionsPage = () => { opened += 1; };
  const window = await openPage('popup', world);
  window.document.querySelector('button[aria-label="Settings"]').click();
  assert.strictEqual(opened, 1);
});

test('popup offers no push on pages that are not websites', async () => {
  const world = createWorld(JSON.stringify(legacy));
  world.chrome.tabs.query = (query, done) => done([{ url: 'chrome://extensions/' }]);
  const window = await openPage('popup', world);
  const push = [...window.document.querySelectorAll('button')].find((item) => item.textContent === 'Push');
  assert.match(window.document.querySelector('[class*="console-module__domain__"]').textContent, /SyncMyCookie/);
  assert.ok(push.disabled);
  assert.deepStrictEqual(world.errors, []);
  window.close();
});

test('popup names no particular storage before one is chosen', async () => {
  const world = createWorld();
  delete world.store.sync.__PASSWORD__;
  const window = await openPage('popup', world);
  assert.match(window.document.body.textContent, /Setup required.*GitHub Gist or Bitwarden/s);
  assert.doesNotMatch(window.document.body.textContent, /encryption key/);
  window.close();
});

test('popup asks for setup until the provider is configured', async () => {
  const world = createWorld();
  delete world.store.sync.__PASSWORD__;
  world.store.local.__PROVIDER__ = 'github';
  const window = await openPage('popup', world);
  assert.match(window.document.body.textContent, /Setup required.*encryption key/s);
  window.close();
});

test('service worker uses changed settings without a restart', async () => {
  const world = createWorld(JSON.stringify(legacy));
  world.store.local.__AUTO_CONFIG__ = JSON.stringify(
    [['example.com', { autoPush: false, autoMerge: true, autoPushName: [] }]]);
  startWorker(world);
  await world.listeners.window();
  assert.strictEqual(world.merged.length, 1);

  // A wrong key can only fail if the worker reopens the store.
  await new Promise((done) => world.chrome.storage.sync.set({ __PASSWORD__: 'another key' }, done));
  await world.listeners.window();
  assert.strictEqual(world.merged.length, 1);
  assert.strictEqual(world.errors.length, 1);
});

test('service worker does not push unchanged cookies', async () => {
  const world = createWorld(JSON.stringify(legacy));
  world.store.local.__AUTO_CONFIG__ = JSON.stringify(
    [['example.com', { autoPush: true, autoMerge: false, autoPushName: ['sid'] }]]);
  startWorker(world);

  world.listeners.cookie();
  await sleep(11000); // auto push is debounced by 10 seconds
  assert.strictEqual(world.gist.content, JSON.stringify(legacy));
  assert.deepStrictEqual(world.errors, []);
});

test('service worker auto pushes and auto merges', async () => {
  const world = createWorld();
  world.store.local.__AUTO_CONFIG__ = JSON.stringify(
    [['example.com', { autoPush: true, autoMerge: true, autoPushName: ['sid'] }]]);
  startWorker(world);

  world.listeners.cookie();
  await sleep(11000); // auto push is debounced by 10 seconds
  assert.strictEqual(JSON.parse(world.gist.content)['example.com'], legacy['example.com']);

  await world.listeners.window();
  assert.strictEqual(world.merged[0] && world.merged[0].value, COOKIE_VALUE);
  assert.deepStrictEqual(world.errors, []);
});

test('hovering a domain lists its cookie names', async () => {
  const world = createWorld(JSON.stringify(legacy));
  const window = await openPage('popup', world);
  const row = window.document.querySelector('[data-domain="example.com"]');
  row.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
  row.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true }));
  await sleep(1000);
  assert.match(window.document.querySelector('.ant-tooltip').textContent, /1 cookies.*sid/);
  assert.deepStrictEqual(world.errors, []);
  window.close();
});
