// The provider registry and the cookie store of the selected provider.
// To add a provider: add it here, then to `settings-panels.ts` and `setup-help.ts`.
import * as keys from '../utils/keys';
import { CONFIG_KEY as BITWARDEN_CONFIG_KEY } from './bitwarden/config';
import { bitwardenProvider } from './bitwarden/store';
import { githubProvider } from './github/store';
import { CookieStore, DomainCookies, Provider } from './types';

export const providers = {
  github: githubProvider,
  bitwarden: bitwardenProvider,
};

export type ProviderId = keyof typeof providers;

const DEFAULT_PROVIDER: ProviderId = 'github';

export function getProviderId(): Promise<ProviderId> {
  return new Promise((resolve) => {
    chrome.storage.local.get(keys.PROVIDER_KEY, (result) => {
      const id = result[keys.PROVIDER_KEY] as string;
      resolve(Object.prototype.hasOwnProperty.call(providers, id) ? id as ProviderId : DEFAULT_PROVIDER);
    });
  });
}

/** False until the user picks a provider, while `getProviderId` returns the default. */
export function hasChosenProvider(): Promise<boolean> {
  return new Promise((resolve) => {
    chrome.storage.local.get(keys.PROVIDER_KEY, (result) => resolve(!!result[keys.PROVIDER_KEY]));
  });
}

export function setProviderId(id: ProviderId): Promise<void> {
  return new Promise((resolve) => chrome.storage.local.set({ [keys.PROVIDER_KEY]: id }, () => resolve()));
}

let current: Promise<CookieStore | null> | null = null;

// Reopen after the provider or its settings change. GitHub's settings live in
// `sync`; Bitwarden's and the selected provider live in `local`.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' || changes[keys.PROVIDER_KEY] || changes[BITWARDEN_CONFIG_KEY]) {
    current = null;
  }
});

function open(): Promise<CookieStore | null> {
  if (!current) {
    const opening: Promise<CookieStore | null> = getProviderId()
      .then((id) => (providers[id] as Provider).open())
      .then((store) => {
        // Not configured yet: try again next time.
        if (!store && current === opening) {
          current = null;
        }
        return store;
      });
    current = opening;
  }
  return current;
}

async function requireStore(): Promise<CookieStore> {
  const store = await open();
  if (!store) {
    throw new Error('The storage provider is not configured');
  }
  return store;
}

export const cookieStore = {
  async init(): Promise<boolean> {
    return !!await open();
  },
  async listDomains(): Promise<string[]> {
    return (await requireStore()).listDomains();
  },
  async getCookies(domain: string): Promise<chrome.cookies.SetDetails[]> {
    return (await requireStore()).getCookies(domain);
  },
  async setCookies(list: DomainCookies[], domainList?: string[]): Promise<string[]> {
    return (await requireStore()).setCookies(list, domainList);
  },
  async removeDomain(domain: string, domainList?: string[]): Promise<string[]> {
    return (await requireStore()).removeDomain(domain, domainList);
  },
  async refresh(): Promise<void> {
    if (current) {
      const store = await current;
      if (store) {
        await store.refresh();
      }
    }
  },
};
