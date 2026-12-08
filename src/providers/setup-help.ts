// What the popup shows while the selected provider is not configured. Kept apart
// from the settings panels so that the popup does not bundle them.
import { ComponentType } from 'react';
import BitwardenSetupHelp from './bitwarden/setup-help';
import GithubSetupHelp from './github/setup-help';
import { ProviderId } from './index';

export const setupHelp: { [id in ProviderId]: ComponentType } = {
  github: GithubSetupHelp,
  bitwarden: BitwardenSetupHelp,
};
