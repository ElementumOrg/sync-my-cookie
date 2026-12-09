// Bitwarden settings, kept in chrome.storage.local so that the access token is not
// copied to the user's Google account by Chrome sync.
export const CONFIG_KEY = '__BITWARDEN__';

export type Server = 'us' | 'eu' | 'self';

export interface BitwardenConfig {
  server: Server;
  /** Base URL of a self-hosted server. */
  serverUrl: string;
  token: string;
  projectId: string;
  /** The saved token was refused and removed; cleared by saving a new one. */
  rejected?: boolean;
}

export const DEFAULT_CONFIG: BitwardenConfig = { server: 'us', serverUrl: '', token: '', projectId: '' };

export interface ServerUrls {
  api: string;
  identity: string;
}

export function getServerUrls(server: Server, serverUrl: string): ServerUrls {
  if (server === 'us') {
    return { api: 'https://api.bitwarden.com', identity: 'https://identity.bitwarden.com' };
  }
  if (server === 'eu') {
    return { api: 'https://api.bitwarden.eu', identity: 'https://identity.bitwarden.eu' };
  }
  const base = serverUrl.trim().replace(/\/+$/, '');
  // The access token is sent to this server, so never over plain HTTP.
  if (!/^https:\/\/[^\s?#]+$/i.test(base)) {
    throw new Error('Enter the server URL, starting with https://');
  }
  return { api: `${base}/api`, identity: `${base}/identity` };
}

export function getConfig(): Promise<BitwardenConfig> {
  return new Promise((resolve) => {
    chrome.storage.local.get(CONFIG_KEY, (result) => {
      resolve({ ...DEFAULT_CONFIG, ...(result[CONFIG_KEY] as Partial<BitwardenConfig> | undefined) });
    });
  });
}

export function setConfig(config: BitwardenConfig): Promise<void> {
  return new Promise((resolve) => chrome.storage.local.set({ [CONFIG_KEY]: config }, () => resolve()));
}

/**
 * Removes the saved access token and project, keeping the server. With `rejected`,
 * only if `token` is still the saved one, so that a newer token is not lost.
 */
export async function forgetToken(rejected?: { token: string }): Promise<void> {
  const config = await getConfig();
  if (rejected && config.token !== rejected.token.trim()) {
    return;
  }
  await setConfig({ ...config, token: '', projectId: '', rejected: !!rejected });
}
