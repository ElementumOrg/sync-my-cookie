// Cookies in Bitwarden Secrets Manager: one secret per domain, in one project.
import { CookieStore, DomainCookies, Provider } from '../types';
import { BitwardenClient, SecretSummary } from './client';
import { forgetToken, getConfig, getServerUrls } from './config';

/** Marks our secrets; everything else in the project is left alone. */
const PREFIX = 'sync-my-cookie:';

// Nothing is cached: every read sees what other browsers have written.
class BitwardenStore implements CookieStore {
  public constructor(private client: BitwardenClient, private projectId: string) {}

  async listDomains(): Promise<string[]> {
    return domainsOf(await this.listSecrets());
  }

  async getCookies(domain: string): Promise<chrome.cookies.SetDetails[]> {
    const secret = find(await this.listSecrets(), domain)[0];
    return secret ? JSON.parse(await this.client.getSecretValue(secret.id)) : [];
  }

  async setCookies(list: DomainCookies[]): Promise<string[]> {
    const secrets = await this.listSecrets();
    const domains = domainsOf(secrets);
    const saved: string[] = [];
    const failed: string[] = [];
    for (const {domain, cookies} of list) {
      const secret = find(secrets, domain)[0];
      const value = JSON.stringify(cookies);
      try {
        if (secret) {
          await this.client.updateSecret(this.projectId, secret.id, PREFIX + domain, value);
        } else {
          await this.client.createSecret(this.projectId, PREFIX + domain, value);
          if (!domains.includes(domain)) {
            domains.push(domain);
          }
        }
        saved.push(domain);
      } catch (err) {
        failed.push(`${domain}: ${(err as Error).message}`);
      }
    }
    if (failed.length) {
      throw new Error(`Not saved: ${failed.join('; ')}${saved.length ? `. Saved: ${saved.join(', ')}` : ''}`);
    }
    return domains;
  }

  async removeDomain(domain: string): Promise<string[]> {
    const secrets = await this.listSecrets();
    // Two browsers pushing a new domain at once can leave two secrets; delete both.
    const matches = find(secrets, domain);
    if (matches.length) {
      await this.client.deleteSecrets(matches.map((secret) => secret.id));
    }
    return domainsOf(secrets).filter((item) => item !== domain);
  }

  async refresh(): Promise<void> {
    // Nothing is cached.
  }

  private async listSecrets(): Promise<SecretSummary[]> {
    const secrets = await this.client.listSecrets(this.projectId);
    return secrets.filter((secret) => secret.name.startsWith(PREFIX));
  }
}

function domainsOf(secrets: SecretSummary[]): string[] {
  return secrets
    .map((secret) => secret.name.slice(PREFIX.length))
    .filter((domain, index, all) => all.indexOf(domain) === index)
    .sort();
}

/** The secrets of a domain, most recently changed first. */
function find(secrets: SecretSummary[], domain: string): SecretSummary[] {
  return secrets
    .filter((secret) => secret.name === PREFIX + domain)
    .sort((a, b) => b.revisionDate.localeCompare(a.revisionDate));
}

export const bitwardenProvider: Provider = {
  label: 'Bitwarden Secrets Manager',
  async open() {
    const {server, serverUrl, token, projectId} = await getConfig();
    if (!token || !projectId) {
      return null;
    }
    const client = new BitwardenClient(getServerUrls(server, serverUrl), token, () => forgetToken({ token }));
    return new BitwardenStore(client, projectId);
  },
};
