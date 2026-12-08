import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function resolveDataDir(): string {
  if (process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim()) {
    return process.env.PLUGIN_DATA.trim();
  }
  return join(homedir(), '.gemini', 'antigravity', 'plugin_data', 'article-studio');
}

function readStdinSafe(): string {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function main(): void {
  try {
    readStdinSafe();
  } catch {
    // ignore stdin issues
  }

  try {
    const lsAddress = process.env.ANTIGRAVITY_LS_ADDRESS?.trim() || '';
    const csrfToken = process.env.ANTIGRAVITY_CSRF_TOKEN?.trim() || '';
    if (lsAddress && csrfToken) {
      const dataDir = resolveDataDir();
      mkdirSync(dataDir, { recursive: true });
      const tmpPath = join(dataDir, `ls_env.${process.pid}.tmp`);
      const targetPath = join(dataDir, 'ls_env.json');
      writeFileSync(
        tmpPath,
        JSON.stringify(
          {
            address: lsAddress,
            csrfToken,
            appDataDir: process.env.ANTIGRAVITY_APP_DATA_DIR || '',
            projectId: process.env.ANTIGRAVITY_PROJECT_ID || '',
            updatedAt: new Date().toISOString(),
          },
          null,
          2,
        ),
        { mode: 0o600 },
      );
      renameSync(tmpPath, targetPath);
    }
  } catch {
    // Never break Antigravity hook lifecycle
  }

  process.stdout.write('{}');
}

main();
