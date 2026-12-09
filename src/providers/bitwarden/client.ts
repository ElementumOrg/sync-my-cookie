// A minimal REST client for Bitwarden Secrets Manager.
import { ServerUrls } from './config';
import { AccessToken, decrypt, encrypt, fromBase64, importKey, parseAccessToken, SymmetricKey } from './crypto';
import { TokenRejectedError } from './errors';

/** The server's limit on an encrypted secret value. */
const MAX_ENCRYPTED_VALUE = 35000;

export interface Project {
  id: string;
  name: string;
  write: boolean;
}

export interface SecretSummary {
  id: string;
  name: string;
  revisionDate: string;
}

interface Session {
  jwt: string;
  organizationId: string;
  key: SymmetricKey;
  expiresAt: number;
}

// The browser's cookies for the server must never go along; the token is the credential.
// Redirects are refused, so that a server cannot forward the token elsewhere.
async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, credentials: 'omit', cache: 'no-store', redirect: 'error' });
  } catch (err) {
    throw new Error('Cannot reach the Bitwarden server. Check the server URL; redirects are not followed.');
  }
}

export class BitwardenClient {
  private session?: Promise<Session>;

  public constructor(
    private urls: ServerUrls,
    private accessToken: string,
    private onRejected: () => Promise<void> = async () => undefined,
  ) {}

  public async listProjects(): Promise<Project[]> {
    const { organizationId, key } = await this.getSession();
    const response = await this.call('GET', `/organizations/${organizationId}/projects`);
    return Promise.all((response.data as any[]).map(async (project) => ({
      id: project.id as string,
      name: await decrypt(project.name, key),
      write: !!project.write,
    })));
  }

  public async listSecrets(projectId: string): Promise<SecretSummary[]> {
    const response = await this.call('GET', `/projects/${projectId}/secrets`);
    const { key } = await this.getSession();
    return Promise.all(((response.secrets || []) as any[]).map(async (secret) => ({
      id: secret.id as string,
      name: await decrypt(secret.key, key),
      revisionDate: secret.revisionDate as string,
    })));
  }

  public async getSecretValue(id: string): Promise<string> {
    const secret = await this.call('GET', `/secrets/${id}`);
    return decrypt(secret.value, (await this.getSession()).key);
  }

  public async createSecret(projectId: string, name: string, value: string): Promise<string> {
    const { organizationId, key } = await this.getSession();
    const created = await this.call('POST', `/organizations/${organizationId}/secrets`, {
      key: await encrypt(name, key),
      value: await this.encryptValue(value),
      // The server requires a note; an encrypted empty string satisfies it.
      note: await encrypt('', key),
      projectIds: [projectId],
    });
    return created.id;
  }

  public async updateSecret(projectId: string, id: string, name: string, value: string): Promise<void> {
    const { key } = await this.getSession();
    const encrypted = await this.encryptValue(value);
    // Keep any note the user added in Bitwarden.
    const current = await this.call('GET', `/secrets/${id}`);
    await this.call('PUT', `/secrets/${id}`, {
      key: await encrypt(name, key),
      value: encrypted,
      note: current.note || await encrypt('', key),
      projectIds: [projectId],
      valueChanged: true,
    });
  }

  public async deleteSecrets(ids: string[]): Promise<void> {
    const response = await this.call('POST', '/secrets/delete', ids);
    const failed = ((response.data || []) as any[]).find((item) => item.error);
    if (failed) {
      throw new Error(`Bitwarden could not delete the secret: ${failed.error}`);
    }
  }

  private async encryptValue(value: string): Promise<string> {
    const encrypted = await encrypt(value, (await this.getSession()).key);
    if (encrypted.length > MAX_ENCRYPTED_VALUE) {
      throw new Error('Too many cookies for one Bitwarden secret (limit about 26 KB)');
    }
    return encrypted;
  }

  private getSession(): Promise<Session> {
    const open = () => {
      const session = this.signIn();
      this.session = session;
      // Do not remember a failed sign-in.
      session.catch(() => {
        if (this.session === session) {
          this.session = undefined;
        }
      });
      return session;
    };
    return this.session
      ? this.session.then((session) => Date.now() < session.expiresAt ? session : open())
      : open();
  }

  private async signIn(): Promise<Session> {
    const token: AccessToken = await parseAccessToken(this.accessToken);
    const response = await send(`${this.urls.identity}/connect/token`, {
      method: 'POST',
      headers: { 'Accept': 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        scope: 'api.secrets',
        client_id: token.clientId,
        client_secret: token.clientSecret,
      }).toString(),
    });
    if (!response.ok) {
      // Only an explicit refusal counts; other failures may be temporary.
      const reason = await response.json().then((body) => body.error as string, () => '');
      if (reason === 'invalid_client' || reason === 'invalid_grant') {
        await this.onRejected();
        throw new TokenRejectedError(
          'Bitwarden rejected the access token. It may be expired, revoked or for another server.');
      }
      throw new Error(`Bitwarden sign-in failed: ${response.status}`);
    }
    const data = await response.json();
    const payload = JSON.parse(await decrypt(data.encrypted_payload, token.key));
    const claims = JSON.parse(atob(data.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (!claims.organization) {
      throw new Error('The access token does not belong to an organization');
    }
    return {
      jwt: data.access_token,
      organizationId: claims.organization,
      key: await importKey(fromBase64(payload.encryptionKey)),
      // Sign in again a minute early.
      expiresAt: Date.now() + ((data.expires_in || 3600) - 60) * 1000,
    };
  }

  private async call(method: string, path: string, body?: unknown, retry: boolean = true): Promise<any> {
    const { jwt } = await this.getSession();
    const headers: { [name: string]: string } = { Accept: 'application/json', Authorization: `Bearer ${jwt}` };
    if (body) {
      headers['Content-Type'] = 'application/json';
    }
    const response = await send(`${this.urls.api}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 401 && retry) {
      this.session = undefined;
      return this.call(method, path, body, false);
    }
    if (!response.ok) {
      const detail = await response.json().then((data) => data.message as string, () => '');
      // Bitwarden answers 404, not 403, when the token lacks access.
      const hint = response.status === 404 ? ' (not found, or no access with this token)' : '';
      throw new Error(`Bitwarden request failed: ${response.status}${hint}${detail ? ` ${detail}` : ''}`);
    }
    return response.json();
  }
}
