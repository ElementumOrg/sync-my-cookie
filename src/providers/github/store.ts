// Cookies in one GitHub Gist file, each value encrypted with the user's key.
import { Kevast } from 'kevast';
import { KevastEncrypt } from 'kevast-encrypt';
import { Pair } from 'kevast/dist/Pair';
import { CookieStore, DomainCookies, Provider } from '../types';
import { setting } from './config';
import { KevastGist } from './gist-storage';
import * as keys from './keys';

class GithubStore implements CookieStore {
  private store: Kevast;

  public constructor(private gist: KevastGist, password: string) {
    this.store = new Kevast(gist);
    this.store.use(new KevastEncrypt(password));
  }

  async listDomains(): Promise<string[]> {
    return JSON.parse(await this.store.get(keys.DOMAIN_LIST_KEY) || '[]');
  }

  async getCookies(domain: string): Promise<chrome.cookies.SetDetails[]> {
    return JSON.parse(await this.store.get(domain) || '[]');
  }

  async setCookies(list: DomainCookies[], domainList?: string[]): Promise<string[]> {
    if (!domainList) {
      domainList = await this.listDomains();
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
      meta = JSON.parse(await this.store.get(keys.DOMAIN_META_KEY) || '{}');
    } catch (err) {
      meta = {};
    }
    const previousUpdatedAt = this.gist.getUpdatedAt();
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
    bulk.push({key: '__userAgent', value: navigator.userAgent});
    bulk.push({key: keys.DOMAIN_LIST_KEY, value: JSON.stringify(newDomainList)});
    bulk.push({key: keys.DOMAIN_META_KEY, value: JSON.stringify(meta)});
    await this.store.bulkSet(bulk);
    return newDomainList;
  }

  async removeDomain(domain: string, domainList?: string[]): Promise<string[]> {
    if (!domainList) {
      domainList = await this.listDomains();
    }
    const newDomainList = [...domainList].filter((d) => d !== domain);
    let meta: {[domain: string]: string} = {};
    try {
      meta = JSON.parse(await this.store.get(keys.DOMAIN_META_KEY) || '{}');
    } catch (err) {
      meta = {};
    }
    delete meta[domain];
    const bulk: Pair[] = [
      {key: keys.DOMAIN_LIST_KEY, value: JSON.stringify(newDomainList)},
      {key: keys.DOMAIN_META_KEY, value: JSON.stringify(meta)},
      {key: domain, value: undefined},
    ];
    await this.store.bulkSet(bulk);
    return newDomainList;
  }

  async refresh(): Promise<void> {
    await this.gist.update();
  }
}

export const githubProvider: Provider = {
  label: 'GitHub Gist',
  async open() {
    const token = await setting.get('token');
    const password = await setting.get('password');
    if (!token || !password) {
      return null;
    }
    const gistId = await setting.get('gistId');
    const filename = await setting.get('filename');
    return new GithubStore(new KevastGist(token, gistId, filename), password);
  },
};
