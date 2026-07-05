import { join } from 'node:path';

export function getPitDir(cwd: string = process.cwd()): string {
  return join(cwd, '.pit');
}

export function getConfigPath(cwd: string = process.cwd()): string {
  return join(getPitDir(cwd), 'config.json');
}
