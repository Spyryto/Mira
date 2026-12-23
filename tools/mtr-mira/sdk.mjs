import {homedir} from 'node:os';
import {resolve} from 'node:path';

export const sdk = resolve(process.env.MIRA_SDK ||
  resolve(process.env.MIRA_HOME || resolve(homedir(), '.mira'), 'versions', '0.110'));
