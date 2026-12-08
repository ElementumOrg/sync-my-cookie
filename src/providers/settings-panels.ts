// The settings panel of each provider, shown on the options page. A panel calls
// `onSet` once its settings are saved. The type requires an entry for every
// registered provider.
import { ComponentType } from 'react';
import BitwardenSettingsPanel from './bitwarden/settings-panel';
import GithubSettingsPanel from './github/settings-panel';
import { ProviderId } from './index';

export const settingsPanels: { [id in ProviderId]: ComponentType<{ onSet: () => void }> } = {
  github: GithubSettingsPanel,
  bitwarden: BitwardenSettingsPanel,
};
