// A fake browser for the tests: the real bundles run in jsdom (pages) and a bare VM
// context (service worker) against a fake `chrome` API and a fake GitHub.
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('node:crypto');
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
    setTimeout, clearTimeout, URL, URLSearchParams, TextEncoder, TextDecoder, atob, btoa, crypto: webcrypto,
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
  window.TextEncoder = TextEncoder;
  window.TextDecoder = TextDecoder;
  Object.defineProperty(window, 'crypto', { value: webcrypto });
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

module.exports = { createWorld, startWorker, openPage, click, sleep, legacy, GIST_FILE, PASSWORD, COOKIE_VALUE };
