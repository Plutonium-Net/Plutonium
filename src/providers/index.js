import fm181 from './181fm.js';
import fip from './fip.js';
import radioparadise from './radioparadise.js';
import radiobrowser from './radiobrowser.js';

export const PROVIDERS = [fm181.provider, fip.provider, radioparadise.provider, radiobrowser.provider];

export const PROVIDER_BY_ID = new Map(PROVIDERS.map((provider) => [provider.id, provider]));

export const STATIC_CHANNELS = [
  ...fm181.channels,
  ...radioparadise.channels,
  ...fip.channels,
  ...radiobrowser.channels
];

export { fm181, fip, radioparadise, radiobrowser };
