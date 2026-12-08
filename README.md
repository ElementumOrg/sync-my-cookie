# SyncMyCookie
[English](https://github.com/ElementumOrg/sync-my-cookie/blob/master/README.md) | [中文](https://blog.andiedie.cn/posts/abbd/)

SyncMyCookie is a Chrome extension to synchronize your cookies. This is the maintained v3 fork by [ElementumOrg](https://github.com/ElementumOrg); the original project is [Andiedie/sync-my-cookie](https://github.com/Andiedie/sync-my-cookie).

You can specify to sync cookies for any website, configure rules for `Auto Merge` and `Auto Push`.

## Install

Current builds require Chrome (or another Chromium-based browser) **130 or newer** (see `minimum_chrome_version` in `manifest.json`).

### From the Chrome Web Store

[SyncMyCookie v3](https://chromewebstore.google.com/detail/syncmycookie-v3/nbjjnnaeffojibdlfkbafbjnknafefac)

### From a release build

1. Download the latest `sync-my-cookie-<version>.zip` from [Releases](../../releases).
2. Unzip it.
3. Open `chrome://extensions` and enable **Developer mode**.
4. Click **Load unpacked** and select the unzipped folder. It must contain `manifest.json` at its root.

### From source

Requirements: [Node.js](https://nodejs.org/) 24.15 or newer (22.22.2+ also works) and [Yarn](https://yarnpkg.com/) 4, which [Corepack](https://github.com/nodejs/corepack) installs from the version in `package.json`: run `corepack enable` once (Node.js 25 and later need `npm install -g corepack` first). On Windows, run the commands in Git Bash or WSL, since the build scripts use Unix shell commands.

```bash
git clone https://github.com/ElementumOrg/sync-my-cookie.git
cd sync-my-cookie
corepack enable      # once per machine
yarn install
yarn build
yarn test           # smoke tests against build/
```

`yarn build` compiles the extension into `build/`. Then open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select that `build` folder. GitHub sign-in uses the extension's registered OAuth App; see [GitHub OAuth app (builds)](#github-oauth-app-builds) to use a different one.

### Dev container

The dev container creates any missing `~/.claude`, `~/.vscode/extensions`, and `~/.ssh` directories on the Linux or macOS host before binding them into the `node` user's home. A newly created `~/.ssh` has mode `700`; existing directory permissions are left unchanged. Their files must be accessible to the container user; SSH also requires appropriately restrictive permissions. With a remote Docker daemon, the mount sources must also exist on the daemon host.

These are read-write mounts: container processes can read and modify host files, including SSH private keys and Claude credentials. Only use the container with trusted code. Claude settings outside `~/.claude` (such as `~/.claude.json`) and credentials stored in a host keychain are not mounted. VS Code extensions may need a separate container-compatible version when the host and container platforms differ.

### Development build

```bash
yarn dev:chrome
```

This watches the source files and rebuilds into `build/`. It does not type check; run `yarn typecheck` for that (`yarn build` does it automatically). Click the reload icon for the extension on `chrome://extensions` after a rebuild; reopen the popup after popup-only changes.

To build the distributable zip locally:

```bash
make
```

It produces `dist/sync-my-cookie-<version>.zip`.

### Releases

Every push to `master` publishes `sync-my-cookie-<version>.zip` to this repository's [Releases](../../releases).

1. The patch number advances automatically from the latest `v<version>` tag.
1. To bump major or minor, raise `version` in `package.json`.
1. CI commits the released version to `package.json` and `manifest.json` on `master`, so pull before your next push.

If GitHub Actions is unavailable, release by hand with the [GitHub CLI](https://cli.github.com/), signed in using `gh auth login`:

1. Raise `version` in `package.json`, then commit and push.
1. Run `make upload`. It publishes to the `origin` repository and refuses to overwrite an existing version.

## Scenes to be used
### Avoid frequent logins
Some cookies that remain login status will expire when the browser is closed, which causes us to log in frequently.

You can save the cookies of this website after login and enable `Auto Merge`. This way, even if the browser is closed, the login status of the website will not disappear.

### Share account
Maybe you have the following requirements:
- Share account with friends
- Break the limit of single sign-on
- Sync login status across multiple browsers

Using SyncMyCookie can easily meet the above requirements.

You can log in on one browser and enable `Auto Push`. On other browsers, enable `Auto Merge` so your login status will sync across these browsers.
  
## Configuration
In order to share cookies across devices, this extension encrypts your cookies and saves them in a GitHub Gist. You need a GitHub account.

If you have suggestions for using other types of storage to save data, please create an issue [here](https://github.com/ElementumOrg/sync-my-cookie/issues).

### Sign in with GitHub
Click the gear icon in the popup, or right click on the extension and click on `Options`.

![right click](./assets/docs/right_click.jpg)

Click **Sign in with GitHub**. A dialog shows a short code; enter it on <https://github.com/login/device> and authorize the extension. Only the `gist` scope is requested; you don't need to create a personal access token.

### Configure Extension
After signing in, set an encryption key to encrypt the data and click `Set`. The key is used to encrypt the Gist data, so use the same key on every browser.

Now feel free to use this extension.

Note: If the optional `Gist ID` and `Filename` fields are empty, the extension reuses the newest existing sync Gist, or creates one if none exists. To synchronize cookies between two browsers, sign in on one browser, click `Export` there and `Import` + `Set` on the other. Export copies the GitHub authorization, encryption key, Gist ID and Filename, so keep the exported string private. Don't sign in with GitHub on each browser: GitHub keeps a single token for the extension, and every new sign-in invalidates it on all other browsers.

When `Gist ID` is empty, clicking `Set` lets you pick an existing sync Gist (showing its last update and number of domains). The Settings page also lists the domains in the selected Gist with their cookie counts and last push times. For Gists created before per-domain timestamps were recorded, the Gist's last update time is shown until the next push.

### GitHub OAuth app (builds)
The extension ships with the public Client ID of its registered GitHub OAuth App, so a normal build needs no OAuth configuration. The registered app must have **Device Flow** enabled in GitHub's settings; the Authorization callback URL is unused by the device flow.

To build against a different OAuth App, create one, enable **Device Flow** in its settings, and override the Client ID:

   ```bash
   GITHUB_CLIENT_ID=<client-id> yarn build
   ```

Because the device flow uses only a public client ID, it works for unpacked/manual installs regardless of the extension ID, and no secret is embedded in the extension.

## Usage
### Push cookies
To push your cookies for specific website to gist storage, just open this extension while browsing that website and click `Push`.

![push](./assets/docs/push.jpg)

### Merge cookies
To read saved cookies for specific website from gist and make chrome take them, just select that website from list and click `Merge`.

![merge](./assets/docs/merge.jpg)

### Auto Merge
When the `Auto Merge` feature is turned on for a given site, the extension automatically reads the saved cookies of the site from Gist and merge them **each time the browser is opened**.

![Auto Merge](./assets/docs/auto_merge.jpg)

When the browser starts, you can see a red badge on the extension indicating the number of websites that successfully perform `Auto Merge`.

![Auto Merge Badge](./assets/docs/auto_merge_badge.jpg)

### Auto Push
When the `Auto Push` feature is turned on for a given site, the extension automatically push the cookies of the site to Gist **when they change**.

![Auto Push](./assets/docs/auto_push.jpg)

You can see a green badge on the extension indicating the number of websites that successfully perform `Auto Push`.

![Auto Push Badge](./assets/docs/auto_push_badge.jpg)

#### Configure Auto Push
Usually, only a few values in cookies are critical. Configuring `Auto Push` rules allows the extension to perform `Auto Push` only when the specified value is updated.

Hover over the `Push` icon and click the configuration button that appears.

![Config Auto Push Entry](./assets/docs/config_auto_push_entry.jpg)

Select or input any name that you want to `Auto Push` when they change:

![Config Auto Push](./assets/docs/config_auto_push.jpg)

## Security
Since cookies are a very important security credential, please use this extension very carefully.

By using `HTTPS` and `AES-128-CBC`, this extension guarantees that your cookies are safe during the transfer and storage process, but you still need to be aware of the following:

- To keep your cookies safe, please don't disclose your configuration, especially your encryption key. This will cause your cookies to be completely exposed to others.
- This extension requests only the `gist` scope during GitHub authorization.
- In theory, multiple devices using the same cookie can use some services at the same time, but this is related to the service provider's detection mechanism. So the risk of using this extension for account sharing is uncertain.

## LICENSE
MIT