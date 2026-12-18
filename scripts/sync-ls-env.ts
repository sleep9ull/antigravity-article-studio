import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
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
    const appDataDir = process.env.ANTIGRAVITY_APP_DATA_DIR?.trim() || '';
    const projectId = process.env.ANTIGRAVITY_PROJECT_ID?.trim() || '';

    if (lsAddress && csrfToken) {
      const dataDir = resolveDataDir();
      const targetPath = join(dataDir, 'ls_env.json');

      if (existsSync(targetPath)) {
        try {
          const prev = JSON.parse(readFileSync(targetPath, 'utf8')) as {
            address?: unknown;
            csrfToken?: unknown;
            appDataDir?: unknown;
            projectId?: unknown;
          };
          if (
            prev.address === lsAddress &&
            prev.csrfToken === csrfToken &&
            prev.appDataDir === appDataDir &&
            prev.projectId === projectId
          ) {
            process.stdout.write('{}');
            return;
          }
        } catch {
          // Overwrite malformed ls_env.json
        }
      }

      mkdirSync(dataDir, { recursive: true });
      const tmpPath = join(dataDir, `ls_env.${process.pid}.${Date.now()}.tmp`);
      writeFileSync(
        tmpPath,
        JSON.stringify(
          {
            address: lsAddress,
            csrfToken,
            appDataDir,
            projectId,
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
