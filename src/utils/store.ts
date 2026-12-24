import { Kevast } from 'kevast';
import { KevastChromeLocal, KevastChromeSync } from 'kevast-chrome';
import { KevastEncrypt } from 'kevast-encrypt';
import { KevastGist } from '../utils/kevast-gist';
import { Pair } from 'kevast/dist/Pair';
import { refreshToken } from './github-auth';
import * as keys from './keys';

const chromeLocal = new Kevast(new KevastChromeLocal());
const chromeSync = new Kevast(new KevastChromeSync());
let gistStore = new Kevast();
const REFRESH_MARGIN = 5 * 60 * 1000;

export interface TokenRefresh {
  refreshToken: string;
  expiresAt: number;
}

async function getTokenRefresh(): Promise<TokenRefresh | undefined> {
  return (await chrome.storage.local.get(keys.TOKEN_REFRESH_KEY))[keys.TOKEN_REFRESH_KEY];
}

function isExpiring(refresh?: TokenRefresh): refresh is TokenRefresh {
  return !!refresh && refresh.expiresAt - REFRESH_MARGIN < Date.now();
}

function getKey(name: string): string {
  switch (name) {
    case 'token':
      return keys.TOKEN_KEY;
    case 'password':
      return keys.PASSWORD_KEY;
    case 'gistId':
      return keys.GIST_ID_KEY;
    case 'filename':
      return keys.FILE_NAME_KEY;
    default:
      throw new Error('Unknown');
  }
}

export const setting = {
  async set(config: {
    token?: string,
    refresh?: TokenRefresh,
    password?: string,
    gistId?: string,
    filename?: string,
  }) {
    const { token, refresh, ...synced } = config;
    // The token stays on this device: Chrome sync would hand it to other browsers and overwrite theirs.
    if (token !== undefined) {
      // Not through Kevast, which drops '' instead of storing it.
      await new Promise<void>((resolve) => chrome.storage.local.set({
        [keys.TOKEN_KEY]: token,
        [keys.TOKEN_REFRESH_KEY]: refresh || null,
      }, resolve));
    }
    const bulk = Object.entries(synced).map((entry) => {
      return {
        key: getKey(entry[0]),
        value: entry[1],
      };
    });
    if (bulk.length === 0) {
      return;
    }
    await chromeSync.bulkSet(bulk);
  },
  async get(key: 'token' | 'password' | 'gistId' | 'filename'): Promise<string | undefined> {
    if (key === 'token') {
      if (isExpiring(await getTokenRefresh())) {
        // A refresh token works once, so popup, settings and background must not use it at the same time.
        await (navigator as any).locks.request('token-refresh', async () => {
          const refresh = await getTokenRefresh();
          const renewed = isExpiring(refresh) && await refreshToken(refresh);
          // Skip if the user signed in or out meanwhile.
          if (renewed && (await getTokenRefresh())?.refreshToken === refresh?.refreshToken) {
            await setting.set(renewed);
          }
        });
      }
      const local = await chromeLocal.get(keys.TOKEN_KEY);
      if (local !== undefined) {
        return local; // '' means signed out on this device
      }
      // Up to 3.1.3 the token lived in Chrome sync: adopt it once, then this device is independent.
      const legacy = await chromeSync.get(keys.TOKEN_KEY);
      if (legacy) {
        await chromeLocal.set(keys.TOKEN_KEY, legacy);
      }
      return legacy;
    }
    return chromeSync.get(getKey(key));
  },
  async remove(key: 'token' | 'password' | 'gistId' | 'filename') {
    await chromeSync.remove(getKey(key));
  },
};

export interface AutoConfiguration {
  autoPush: boolean;
  autoMerge: boolean;
  autoPushName: string[];
}

export const auto = {
  async get(domain: string): Promise<AutoConfiguration> {
    const origin = await auto.getAll();
    const result = origin.get(domain);
    return result || {autoPush: false, autoMerge: false, autoPushName: []};
  },
  async set(domain: string, config: AutoConfiguration) {
    const origin = await auto.getAll();
    origin.set(domain, config);
    await chromeLocal.set(keys.AUTO_CONFIG_KEY, JSON.stringify([...origin]));
  },
  async getAutoPush(): Promise<Array<[string, AutoConfiguration]>> {
    const origin = await auto.getAll();
    return [...origin].filter(([_, config]) => config.autoPush);
  },
  async getAutoMerge(): Promise<Array<[string, AutoConfiguration]>> {
    const origin = await auto.getAll();
    return [...origin].filter(([_, config]) => config.autoMerge);
  },
  async getAll(): Promise<Map<string, AutoConfiguration>> {
    const json = await chromeLocal.get(keys.AUTO_CONFIG_KEY) || '[]';
    return new Map(JSON.parse(json));
  },
  async remove(domain: string) {
    const origin = await auto.getAll();
    origin.delete(domain);
    await chromeLocal.set(keys.AUTO_CONFIG_KEY, JSON.stringify([...origin]));
  },
};

let initialized = false;
let gistToken: string | undefined;
let kevastGist: KevastGist | null = null
// Rebuild with the new token/password/gist after a sign-in or import; the background worker can outlive that change.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' || keys.TOKEN_KEY in changes) {
    initialized = false;
  }
});
export const gist = {
  async init(): Promise<boolean> {
    const token = await setting.get('token');
    if (initialized && token === gistToken) {
      return true;
    }
    const password = await setting.get('password');
    if (!token || !password) {
      return false;
    }
    const gistId = await setting.get('gistId');
    const filename = await setting.get('filename');
    kevastGist = new KevastGist(token, gistId, filename)
    gistStore = new Kevast();
    gistStore.add(kevastGist);
    gistStore.use(new KevastEncrypt(password));
    gistToken = token;
    initialized = true;
    return true;
  },
  async getDomainList(): Promise<string[]> {
    return JSON.parse(await gistStore.get(keys.DOMAIN_LIST_KEY) || '[]');
  },
  async getCookies(domain: string): Promise<chrome.cookies.SetDetails[]> {
    return JSON.parse(await gistStore.get(domain) || '[]');
  },
  async set(list: Array<{domain: string, cookies: chrome.cookies.SetDetails[]}>,
            domainList?: string[]): Promise<string[]> {
    if (!domainList) {
      domainList = await gist.getDomainList();
    }
    const bulk: Pair[] = [];
    const newDomainList = [...domainList];
    for (const {domain, cookies} of list) {
      if (!newDomainList.includes(domain)) {
        newDomainList.push(domain);
      }
      bulk.push({key: domain, value: JSON.stringify(cookies)});
    }
    // Record the last sync time for each domain written by this call.
    let meta: {[domain: string]: string} = {};
    try {
      meta = JSON.parse(await gistStore.get(keys.DOMAIN_META_KEY) || '{}');
    } catch (err) {
      meta = {};
    }
    const previousUpdatedAt = kevastGist ? kevastGist.getUpdatedAt() : undefined;
    const now = new Date().toISOString();
    for (const {domain} of list) {
      meta[domain] = now;
    }
    if (previousUpdatedAt) {
      for (const domain of newDomainList) {
        if (!meta[domain]) {
          meta[domain] = previousUpdatedAt;
        }
      }
    }
    // Add current userAgent to store for referer
    bulk.push({key: "__userAgent", value: navigator.userAgent});
    bulk.push({key: keys.DOMAIN_LIST_KEY, value: JSON.stringify(newDomainList)});
    bulk.push({key: keys.DOMAIN_META_KEY, value: JSON.stringify(meta)});
    await gistStore.bulkSet(bulk);
    return newDomainList;
  },
  async remove(domain: string, domainList?: string[]): Promise<string[]> {
    if (!domainList) {
      domainList = await gist.getDomainList();
    }
    const newDomainList = [...domainList].filter((d) => d !== domain);
    let meta: {[domain: string]: string} = {};
    try {
      meta = JSON.parse(await gistStore.get(keys.DOMAIN_META_KEY) || '{}');
    } catch (err) {
      meta = {};
    }
    delete meta[domain];
    const bulk: Pair[] = [
      {key: keys.DOMAIN_LIST_KEY, value: JSON.stringify(newDomainList)},
      {key: keys.DOMAIN_META_KEY, value: JSON.stringify(meta)},
      {key: domain, value: undefined},
    ];
    await gistStore.bulkSet(bulk);
    return newDomainList;
  },
  async updateData() {
    await kevastGist?.update()
  }
};
