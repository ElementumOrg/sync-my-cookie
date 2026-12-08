// Smoke tests for the built extension (run `yarn build` first). The real bundles
// run in jsdom (pages) and a bare VM context (service worker) against a fake
// `chrome` API and a fake GitHub.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM, VirtualConsole } = require('jsdom');

const BUILD = path.resolve(__dirname, '../build');
const GIST_FILE = 'kevast-gist-default.json';
// Written by a webpack 4 / node-forge 0.7 build. Existing users' Gists look like
// this, so it must stay readable. Do not regenerate it from a newer build.
const legacy = require('./fixtures/legacy-gist.json');
const PASSWORD = 'correct horse ☃';
const COOKIE_VALUE = 'sécret-123';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const read = (file) => fs.readFileSync(path.join(BUILD, file), 'utf8');

function createWorld(gistContent = '{}') {
  const store = { sync: { __TOKEN__: 't', __PASSWORD__: PASSWORD }, local: {} };
  const gist = { content: gistContent };
  const merged = [];
  const listeners = {};
  const errors = [];
  const event = (name) => ({ addListener: (listener) => { listeners[name] = listener; } });
  const changeListeners = [];
  const changed = (mode, values) => changeListeners.forEach((listener) => listener(values, mode));
  const area = (mode) => ({
    get: (key, done) => done({ [key]: store[mode][key] }),
    set: (values, done) => { Object.assign(store[mode], values); changed(mode, values); done(); },
    remove: (key, done) => { delete store[mode][key]; changed(mode, { [key]: undefined }); done(); },
  });
  const cookie = {
    name: 'sid', value: COOKIE_VALUE, domain: '.example.com', path: '/', secure: true,
    httpOnly: true, sameSite: 'lax', storeId: '0', hostOnly: false, session: true,
  };
  const chrome = {
    storage: { sync: area('sync'), local: area('local'), onChanged: { addListener: (listener) => changeListeners.push(listener) } },
    tabs: { query: (query, done) => done([{ url: 'https://www.example.com/x' }]) },
    cookies: {
      getAll: (query, done) => done([cookie]),
      set: (details, done) => { merged.push(details); done(); },
      onChanged: event('cookie'),
    },
    windows: { onCreated: event('window') },
    alarms: { create() {}, onAlarm: event('alarm') },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
    runtime: {
      getURL: (file) => `chrome-extension://test/${file}`,
      getManifest: () => ({ version: '0' }),
      openOptionsPage() {},
    },
  };
  const reply = (body) => ({ ok: true, status: 200, json: async () => body, headers: { get: () => null } });
  const fetch = async (url, options = {}) => {
    if (options.method === 'PATCH') {
      gist.content = JSON.parse(options.body).files[GIST_FILE].content;
      return reply({});
    }
    const body = {
      id: 'g1', public: false, description: 'This file is used by KevastGist.',
      updated_at: '2026-01-01T00:00:00Z',
      files: { [GIST_FILE]: { content: gist.content, size: gist.content.length } },
    };
    return reply(url.includes('/gists?') ? [body] : body);
  };
  return { store, gist, merged, listeners, errors, chrome, fetch };
}

function startWorker(world) {
  const context = {
    chrome: world.chrome, fetch: world.fetch, navigator: { userAgent: 'test' },
    console: { log() {}, warn() {}, error: (...args) => world.errors.push(args.join(' ')) },
    setTimeout, clearTimeout, URL, TextEncoder, TextDecoder,
  };
  context.self = context;
  vm.runInNewContext(read('background.js'), context);
}

async function openPage(name, world) {
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error) => world.errors.push(error.message));
  virtualConsole.on('error', (...args) => world.errors.push(args.join(' ')));
  const { window } = new JSDOM(read(`${name}.html`), {
    runScripts: 'outside-only', url: 'https://extension.test/', pretendToBeVisual: true, virtualConsole,
  });
  window.chrome = world.chrome;
  window.fetch = world.fetch;
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  const scripts = window.document.querySelectorAll('script[src]');
  assert.ok(scripts.length, `${name}.html loads no script`);
  scripts.forEach((script) => window.eval(read(script.getAttribute('src'))));
  await sleep(500);
  return window;
}

async function click(window, label) {
  const button = [...window.document.querySelectorAll('button')]
    .find((item) => item.textContent.replace(/\s/g, '') === label);
  assert.ok(button && !button.disabled, `no usable ${label} button`);
  button.click();
  await sleep(500);
}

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

test('popup asks for setup until the provider is configured', async () => {
  const world = createWorld();
  delete world.store.sync.__PASSWORD__;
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
  await assert.rejects(async () => world.listeners.window());
  assert.strictEqual(world.merged.length, 1);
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
