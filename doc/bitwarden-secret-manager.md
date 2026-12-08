# Bitwarden Secrets Manager as a cookie storage option

Context for people and AI coding agents working on this feature.

**Status (2026-12-07): decided to add it; no Bitwarden code exists yet.** The next step
is the [feasibility spike](#next-step-feasibility-spike).

**Scope: add Bitwarden Secrets Manager as an option next to GitHub Gist.** The GitHub
backend stays as it is. Changing it, including its encryption or data format, is out of
scope; do not remove it or refactor it beyond what is needed to add the second option.

## Goal

Keep synced cookies in [Bitwarden Secrets Manager](https://bitwarden.com/products/secrets-manager/)
(BSM), a dedicated secret store, with its access token held in the browser.

Users choosing this option rely on Bitwarden to keep the secrets: they set no
encryption password, and the extension manages no salt or key derivation.

## Current design

Storage goes through persistence providers. GitHub Gist is the only one so far.

| Concern | Where |
| --- | --- |
| Provider interface (`Provider`, `CookieStore`) | `src/providers/types.ts` |
| Provider registry, and `cookieStore` used by the popup and service worker | `src/providers/index.ts` |
| Settings panel of each provider | `src/providers/settings-panels.ts` |
| Popup setup help of each provider | `src/providers/setup-help.ts` |
| GitHub: store, config, Gist backend, sign-in, settings panel | `src/providers/github/` |
| Options page frame with the provider drop-down | `src/components/setting/setting.tsx` |
| Auto push/merge rules (shared by all providers) | `src/utils/store.ts` |
| Encryption (vendored, GitHub only) | `vendor/kevast-encrypt/dist/index.js` |

Data in the Gist is one JSON object. Each **value** is encrypted separately; the
**keys are readable**:

| Key | Value |
| --- | --- |
| `<domain>` | JSON array of `chrome.cookies.SetDetails` |
| `__DOMAIN_LIST__` | JSON array of domains |
| `__DOMAIN_META__` | JSON map of domain to last push time |
| `__userAgent` | user agent of the last browser that pushed |

GitHub settings (token, encryption password, Gist ID, filename) are stored in
`chrome.storage.sync`. The selected provider and the per-domain auto push/merge rules
are in `chrome.storage.local`.
Export/Import moves the settings as base64 JSON, which is encoding, not encryption.

Known weaknesses of the GitHub backend, recorded for context only (not part of this work):

- The AES-128-CBC key is derived from the password with unsalted, single-round MD5.
- Tampering with the ciphertext is not detected.
- Domain names are readable by anyone who can read the Gist.
- The token and password are in `chrome.storage.sync`, so Chrome sync copies them to
  the user's Google account.

## Design direction

- Cookies are stored as BSM secrets.
- **Add no encryption of our own on top of BSM.** Protecting secrets at rest and in
  transit is BSM's job; a second layer adds a password to manage and no meaningful
  security.
- BSM is end-to-end encrypted: its client encrypts before sending, using key material
  carried in the access token. Our client has to produce Bitwarden's format itself.
  That is the BSM protocol, not an extra layer.
- The access token is the only credential. Anyone who copies it can read the cookies,
  and so use the logged-in sessions. Therefore:
  - store it in `chrome.storage.local`, never `chrome.storage.sync`;
  - give its machine account access to one dedicated project only;
  - set an expiry on it;
  - never log it or put it in error messages.  

## Approach: our own client over REST

Preferred: `fetch` plus Web Crypto, with no Bitwarden SDK. The responses are encrypted,
so plain REST calls are not enough; the client must decrypt and encrypt in Bitwarden's
format.

Protocol as read from Bitwarden's source on 2026-12-07
([sdk-internal](https://github.com/bitwarden/sdk-internal)); not yet run by us:

1. Access token: `0.<client_id>.<client_secret>:<base64 of 16 bytes>`.
2. Token key (64 bytes: AES key, then MAC key):
   `prk = HMAC-SHA256(key="bitwarden-accesstoken", data=<16 bytes>)`, then HKDF-**Expand**
   only, with info `sm-access-token`. Web Crypto's HKDF also runs Extract, so build the
   Expand step from HMAC.
3. `POST <identity>/connect/token` with `grant_type=client_credentials`,
   `scope=api.secrets`, the client ID and secret.
4. Decrypt `encrypted_payload` from the response with the token key. The JSON inside has
   `encryptionKey`, the organization key. The organization ID is a claim in the JWT.
5. Call the API with the JWT:
   `/organizations/{organizationId}/secrets`, `/projects/{projectId}/secrets`,
   `/secrets/{id}`, `/secrets/get-by-ids`, `/secrets/delete`.
6. Encrypted strings seen today are type 2, `2.<iv>|<data>|<mac>` (base64):
   AES-256-CBC with HMAC-SHA256 over `iv || data`. Verify the MAC before decrypting.

Licensing: this ships no Bitwarden code, so the SDK licence should not apply. Do not
copy or port their source into this MIT project; it is GPL-3.0 or SDK-licensed. This is
not legal advice.

## Plan (agreed)

**One secret per domain.**

- The secret's name is `sync-my-cookie:<domain>` and its value is that domain's cookies.
  The prefix is hard-coded, not a setting, so that browsers cannot disagree on it.
- Push, merge and delete touch only that domain's secret.
- Only secrets with the prefix are listed, changed or deleted. Others in the project are
  left alone.
- The domain list is the list of prefixed secrets in the project (prefix removed), and each secret's revision date
  is the last push time. No `__DOMAIN_LIST__` or `__DOMAIN_META__` equivalent is needed.
- Splitting a domain that exceeds the size limit is not designed yet. Until it is, fail
  that push with a clear message; never truncate.

**The user selects an existing project. The extension never creates one**, which keeps
it clear of project limits.

- Settings lists the projects the access token can reach
  (`/organizations/{organizationId}/projects`) and stores the chosen project ID with the
  token in `chrome.storage.local`.
- Pushing needs write access to the project; each project in the response has `read`
  and `write` flags. Say so if the selected project is read-only.
- If there are no projects, tell the user to create one in Bitwarden and give the
  machine account access to it.

## Risks and unknowns

Researched 2026-12-07. Check again before relying on any of it.

| Topic | State |
| --- | --- |
| Protocol changes | Not a published, stable API for third parties as far as we found. Bitwarden's SDK already contains newer encryption formats; if Secrets Manager organizations move to them, this client stops working until updated. Fail with a clear error on an unknown type. |
| SDK (not chosen) | The [SDK licence](https://github.com/bitwarden/sdk-sm/blob/main/LICENSE) likely forbids distributing an app built with it, and [browser support](https://bitwarden.com/help/secrets-manager-sdk/) is not documented. |
| Secret size | The server limits a secret's **encrypted** value to [35,000 characters](https://github.com/bitwarden/server/blob/main/src/Api/SecretsManager/Models/Request/SecretCreateRequestModel.cs), about 26,000 bytes of plain text. |
| Rate limits | Not found. Auto push writes whenever watched cookies change (debounced 10 s). |
| Plan limits | Free plan: [3 projects and 3 machine accounts](https://bitwarden.com/help/secrets-manager-plans/). A machine account can have several access tokens, so this does not limit the number of browsers. |

## Next step: feasibility spike

Use a throwaway organization, project and token, and fake cookie data. Keep the code
out of the shipped extension.

It succeeds if our own REST client in an unpacked Manifest V3 extension can, **from its service worker**:

1. authenticate with a machine account access token;
2. create a secret, then read, update and delete it;
3. confirm the size limit: a 25 KB value is accepted, and a 30 KB value fails cleanly;
4. work again after the service worker has been stopped and restarted.

Record the results in this document.

## Integration notes

To add Bitwarden:

1. Create `src/providers/bitwarden/` with a `Provider` whose `open()` returns a
   `CookieStore`, or `null` until server, token and project are set.
2. Register it in `src/providers/index.ts`, then add its panel to `settings-panels.ts`
   and its help to `setup-help.ts`. The type check fails if either entry is missing.

- Keep UI code out of everything `src/providers/index.ts` imports; the service worker
  bundles it.
- The cached store is reopened when `chrome.storage.sync` changes or the selected
  provider changes. Bitwarden settings will live in `chrome.storage.local`, so **add
  their keys to that listener** in `src/providers/index.ts`.
- `setCookies` may receive several domains. With one secret per domain it can fail part
  way, so report which domains were saved.
- Do not use Kevast or `KevastEncrypt` for Bitwarden.
- Switching providers does not copy cookies. Auto push/merge rules are per domain and
  apply to whichever provider is selected.
- `host_permissions` already includes `<all_urls>`.

## Working on this repository

Requires Node.js 24.15+ (or 22.22.2+) and **Yarn** only; do not add `package-lock.json`.

```bash
yarn install
yarn build       # type check, then bundle into build/
yarn test        # smoke tests against build/, so build first
yarn dev:chrome  # rebuild on change (no type check)
```

Load `build/` in Chrome 130+ with **Load unpacked**. `yarn lint` currently fails on
existing style issues.

Rules:

- Existing Gists must stay readable. `test/fixtures/legacy-gist.json` was written by an
  older release; never regenerate it to make a test pass.
- Tests use a fake `chrome` API and fake servers in a simulated browser. They do not
  replace checking in real Chrome.
- Never commit real tokens or cookies.
- Signing in with GitHub on one browser signs out the others. Use Export/Import when
  testing against a real account.
- webpack does not polyfill Node built-ins. A successful build does not prove that a
  new dependency runs in the browser.
