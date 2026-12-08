// GitHub provider settings, kept in chrome.storage.sync.
import { Kevast } from 'kevast';
import { KevastChromeSync } from 'kevast-chrome';
import * as keys from './keys';

const chromeSync = new Kevast(new KevastChromeSync());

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
    password?: string,
    gistId?: string,
    filename?: string,
  }) {
    const bulk = Object.entries(config).map((entry) => {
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
    return chromeSync.get(getKey(key));
  },
  async remove(key: 'token' | 'password' | 'gistId' | 'filename') {
    await chromeSync.remove(getKey(key));
  },
};
