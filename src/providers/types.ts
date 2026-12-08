export interface DomainCookies {
  domain: string;
  cookies: chrome.cookies.SetDetails[];
}

/** Where cookies are persisted. One instance per configuration of a provider. */
export interface CookieStore {
  listDomains(): Promise<string[]>;
  getCookies(domain: string): Promise<chrome.cookies.SetDetails[]>;
  /**
   * Replaces the cookies of each listed domain and returns the new domain list.
   * `domainList` is the list the caller already has, to save a read.
   */
  setCookies(list: DomainCookies[], domainList?: string[]): Promise<string[]>;
  /** Deletes a domain and returns the new domain list. */
  removeDomain(domain: string, domainList?: string[]): Promise<string[]>;
  /** Discards cached data, so that later reads see other browsers' changes. */
  refresh(): Promise<void>;
}

/**
 * A persistence provider. It is also used by the service worker, so it must not
 * depend on any UI code; see `settings-panels.ts` and `setup-help.ts` for that.
 */
export interface Provider {
  label: string;
  /** Returns null while the provider is not fully configured. */
  open(): Promise<CookieStore | null>;
}
