import {
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUsageScanner, scanCodexUsage } from '../src/main/usageScanner';
import {
  USAGE_SCAN_CACHE_SCHEMA_VERSION,
  type UsageScanCacheStore,
} from '../src/main/usageScanCacheStore';

const TEST_DIRECTORY_PREFIX = 'codex-token-usage-';

describe('usageScanner', () => {
  let testDirectory = '';

  beforeEach(async () => {
    testDirectory = await mkdtemp(join(tmpdir(), TEST_DIRECTORY_PREFIX));
  });

  afterEach(async () => {
    await rm(testDirectory, { recursive: true, force: true });
  });

  it('discovers compressed names without reading or statting compressed sources', async () => {
    const compressedFile = join(testDirectory, 'archive.jsonl.zst');
    await writeFile(compressedFile, 'not opened automatically');
    const read = vi.fn((path: string, encoding: 'utf8') => readFile(path, encoding));
    const inspect = vi.fn((path: string) => stat(path));
    const scanner = createUsageScanner({ readFile: read, stat: inspect });
    const cycle = await scanner.scanCycle({ sessionsDir: testDirectory });
    expect(cycle.compressedSourceFiles).toEqual([compressedFile]);
    expect(cycle.result.summary.sessions).toEqual([]);
    expect(read.mock.calls.some(([path]) => path === compressedFile)).toBe(false);
    expect(inspect).not.toHaveBeenCalled();
  });

  it('does not commit another changed source or deletion during a failed cycle', async () => {
    const good = join(testDirectory, 'good.jsonl');
    const blocked = join(testDirectory, 'blocked.jsonl');
    const removed = join(testDirectory, 'removed.jsonl');
    await Promise.all(
      [good, blocked, removed].map((path) =>
        writeFile(path, validSession(path, '2026-07-16T00:00:00.000Z'))
      )
    );
    let denyRead = false;
    const scanner = createUsageScanner({
      readFile: (path, encoding) => {
        if (path === blocked && denyRead) {
          return Promise.reject(new Error('locked'));
        }
        return readFile(path, encoding);
      },
    });
    await scanner.scanCycle({ sessionsDir: testDirectory });
    await Promise.all([appendFile(good, '\n'), appendFile(blocked, '\n'), unlink(removed)]);
    denyRead = true;
    await expect(scanner.scanCycle({ sessionsDir: testDirectory })).rejects.toThrow();
    denyRead = false;
    const recovered = await scanner.scanCycle({ sessionsDir: testDirectory });
    expect(recovered.changes.upserted.map(({ sourceFile }) => sourceFile).sort()).toEqual(
      [blocked, good].sort()
    );
    expect(recovered.changes.removedSourceFiles).toEqual([removed]);
  });

  it('keeps stable session order and isolates invalid session data', async () => {
    const timestamp = '2026-07-16T00:00:00.000Z';
    await writeFile(join(testDirectory, 'b.jsonl'), validSession('b', timestamp));
    await writeFile(join(testDirectory, 'a.jsonl'), validSession('a', timestamp));
    await writeFile(join(testDirectory, 'broken.jsonl'), 'null');

    const result = await scanCodexUsage({ sessionsDir: testDirectory });

    expect(result.summary.sessions.map(({ sessionId }) => sessionId)).toEqual(['a', 'b', 'broken']);
    expect(result.warnings.some(({ sourceFile }) => sourceFile?.endsWith('broken.jsonl'))).toBe(
      true
    );
    expect(result.warnings.some(({ code }) => code === 'invalid-jsonl-record')).toBe(true);
  });

  it('rejects the cycle when the sessions directory cannot be discovered', async () => {
    const missingDirectory = join(testDirectory, 'missing');

    await expect(scanCodexUsage({ sessionsDir: missingDirectory })).rejects.toThrow(
      'Unable to discover sessions directory'
    );
  });

  it('keeps technical details when a session file cannot be read', async () => {
    const sessionFile = join(testDirectory, 'unreadable.jsonl');
    const missingIndexPath = join(testDirectory, 'missing-index.jsonl');
    await writeFile(sessionFile, validSession('unreadable', '2026-07-16T00:00:00.000Z'));
    const scanner = createUsageScanner({
      readFile: async (path, encoding) => {
        if (String(path) === sessionFile) {
          throw new Error('permission denied');
        }

        return readFile(path, encoding);
      },
    });

    const result = await scanner.scan({
      sessionsDir: testDirectory,
      sessionIndexPath: missingIndexPath,
    });

    expect(result.warnings).toContainEqual(
      expect.objectContaining({
        code: 'session-file-unreadable',
        details: 'permission denied',
      })
    );
  });

  it('codes malformed session index warnings', async () => {
    const sessionFile = join(testDirectory, 'indexed.jsonl');
    const sessionIndexPath = join(testDirectory, 'session-index.jsonl');
    await writeFile(sessionFile, validSession('indexed', '2026-07-16T00:00:00.000Z'));
    await writeFile(sessionIndexPath, '{bad json', 'utf8');

    const result = await scanCodexUsage({ sessionsDir: testDirectory, sessionIndexPath });

    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: 'malformed-session-index', line: 1 })
    );
  });

  it('derives the session index from the parent of a custom sessions directory', async () => {
    const sessionsDirectory = join(testDirectory, 'sessions');
    await mkdir(sessionsDirectory);
    await writeFile(
      join(sessionsDirectory, 'indexed.jsonl'),
      validSession('indexed', '2026-07-16T00:00:00.000Z')
    );
    await writeFile(
      join(testDirectory, 'session_index.jsonl'),
      JSON.stringify({ id: 'indexed', thread_name: 'Custom path thread' })
    );

    const result = await createUsageScanner().scan({ sessionsDir: sessionsDirectory });

    expect(result.summary.sessions[0]?.threadName).toBe('Custom path thread');
  });

  it('reuses unchanged parsed sessions and removes deleted files', async () => {
    const sessionFile = join(testDirectory, 'cached.jsonl');
    const missingIndexPath = join(testDirectory, 'missing-index.jsonl');
    let sessionReadCount = 0;
    await writeFile(sessionFile, validSession('cached', '2026-07-16T00:00:00.000Z'));
    const scanner = createUsageScanner({
      readFile: async (path, encoding) => {
        if (String(path) === sessionFile) {
          sessionReadCount += 1;
        }

        return readFile(path, encoding);
      },
    });

    await scanner.scan({ sessionsDir: testDirectory, sessionIndexPath: missingIndexPath });
    await scanner.scan({ sessionsDir: testDirectory, sessionIndexPath: missingIndexPath });
    expect(sessionReadCount).toBe(1);

    await appendFile(sessionFile, '\n');
    await scanner.scan({ sessionsDir: testDirectory, sessionIndexPath: missingIndexPath });
    expect(sessionReadCount).toBe(2);

    await unlink(sessionFile);
    const result = await scanner.scan({
      sessionsDir: testDirectory,
      sessionIndexPath: missingIndexPath,
    });
    expect(result.summary.sessions).toEqual([]);
  });

  it('starts reading the index while the startup cache is still loading', async () => {
    let releaseCache!: () => void;
    const pendingCache = new Promise<undefined>((resolve) => {
      releaseCache = () => resolve(undefined);
    });
    const read = vi.fn((path: string, encoding: 'utf8') => readFile(path, encoding));
    const scanner = createUsageScanner({
      cacheStore: { load: () => pendingCache, save: async () => undefined },
      readFile: read,
    });
    const sessionIndexPath = join(testDirectory, 'index');
    const scan = scanner.scan({ sessionsDir: testDirectory, sessionIndexPath });
    try {
      await vi.waitFor(() => expect(read).toHaveBeenCalledWith(sessionIndexPath, 'utf8'));
    } finally {
      releaseCache();
      await scan;
    }
  });

  it('delivers a changed scan before starting full-cache serialization', async () => {
    await writeFile(join(testDirectory, 'first.jsonl'), validSession('first', '2026-07-16'));
    const save = vi.fn(async () => undefined);
    const scanner = createUsageScanner({ cacheStore: { load: async () => undefined, save } });
    const cycle = await scanner.scanCycle({ sessionsDir: testDirectory });
    expect(cycle.result.summary.sessions).toHaveLength(1);
    expect(save).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  });

  it('hydrates unchanged sessions without rereading JSONL or rewriting their persistent cache', async () => {
    const sessionsDir = join(testDirectory, 'sessions');
    await mkdir(sessionsDir);
    const sessionFile = join(sessionsDir, 'cached.jsonl');
    const sessionIndexPath = join(testDirectory, 'session-index.jsonl');
    const content = validSession('cached', '2026-07-16T00:00:00.000Z');
    await writeFile(sessionFile, content);
    await writeFile(
      sessionIndexPath,
      JSON.stringify({ id: 'cached', thread_name: 'Latest thread name' })
    );
    const seedScanner = createUsageScanner();
    const seedCycle = await seedScanner.scanCycle({ sessionsDir, sessionIndexPath });
    const fileStat = await stat(sessionFile);
    const cacheStore: UsageScanCacheStore = {
      load: async () => ({
        schemaVersion: USAGE_SCAN_CACHE_SCHEMA_VERSION,
        sessionsDir,
        entries: {
          [sessionFile]: {
            fingerprint: `${fileStat.size}:${fileStat.mtimeMs}`,
            session: { ...seedCycle.result.summary.sessions[0], threadName: undefined },
          },
        },
      }),
      save: vi.fn(async () => undefined),
    };
    let sessionReadCount = 0;
    const scanner = createUsageScanner({
      cacheStore,
      readFile: async (path, encoding) => {
        if (String(path) === sessionFile) {
          sessionReadCount += 1;
        }

        return readFile(path, encoding);
      },
    });

    const result = await scanner.scan({ sessionsDir, sessionIndexPath });

    expect(sessionReadCount).toBe(0);
    expect(result.summary.sessions[0]?.threadName).toBe('Latest thread name');
    expect(cacheStore.save).not.toHaveBeenCalled();
  });

  it('does not fail a successful scan when the persistent cache cannot be saved', async () => {
    const sessionFile = join(testDirectory, 'cache-save-failure.jsonl');
    await writeFile(sessionFile, validSession('cache-save-failure', '2026-07-16T00:00:00.000Z'));
    const cacheError = new Error('cache unavailable');
    const onCacheError = vi.fn();
    const scanner = createUsageScanner({
      cacheStore: {
        load: async () => undefined,
        save: vi.fn(async () => Promise.reject(cacheError)),
      },
      onCacheError,
    });

    await expect(scanner.scan({ sessionsDir: testDirectory })).resolves.toMatchObject({
      sessionsDir: testDirectory,
    });
    await vi.waitFor(() => expect(onCacheError).toHaveBeenCalledWith(cacheError));
  });

  it('skips unchanged cache writes but persists updates and removals', async () => {
    const sessionFile = join(testDirectory, 'unchanged.jsonl');
    await writeFile(sessionFile, validSession('unchanged', '2026-07-16T00:00:00.000Z'));
    const save = vi.fn<UsageScanCacheStore['save']>(async () => undefined);
    const scanner = createUsageScanner({ cacheStore: { load: async () => undefined, save } });
    const options = { sessionsDir: testDirectory };
    await scanner.scan(options);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await scanner.scan(options);
    expect(save).toHaveBeenCalledTimes(1);
    await appendFile(sessionFile, '\n{}');
    await scanner.scan(options);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    await unlink(sessionFile);
    await scanner.scan(options);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(3));
    expect(save.mock.calls.at(-1)?.[0]).toMatchObject({ entries: {} });
  });

  it('retries failed cache writes on an unchanged scan', async () => {
    await writeFile(
      join(testDirectory, 'retry.jsonl'),
      validSession('retry', '2026-07-16T00:00:00.000Z')
    );
    const error = new Error('temporary cache failure');
    const save = vi
      .fn<UsageScanCacheStore['save']>()
      .mockRejectedValueOnce(error)
      .mockResolvedValue(undefined);
    const onCacheError = vi.fn();
    const scanner = createUsageScanner({
      cacheStore: { load: async () => undefined, save },
      onCacheError,
    });
    const options = { sessionsDir: testDirectory };
    await scanner.scan(options);
    await vi.waitFor(() => expect(onCacheError).toHaveBeenCalledWith(error));
    await scanner.scan(options);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    await scanner.scan(options);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('publishes only changed and removed sources in scan cycles', async () => {
    const sessionFile = join(testDirectory, 'delta.jsonl');
    const missingIndexPath = join(testDirectory, 'missing-index.jsonl');
    await writeFile(sessionFile, validSession('delta', '2026-07-16T00:00:00.000Z'));
    const scanner = createUsageScanner();

    const first = await scanner.scanCycle({
      sessionsDir: testDirectory,
      sessionIndexPath: missingIndexPath,
    });
    expect(first.changes.upserted.map(({ sourceFile }) => sourceFile)).toEqual([sessionFile]);
    expect(first.changes.removedSourceFiles).toEqual([]);

    const unchanged = await scanner.scanCycle({
      sessionsDir: testDirectory,
      sessionIndexPath: missingIndexPath,
    });
    expect(unchanged.changes.upserted).toEqual([]);
    expect(unchanged.changes.removedSourceFiles).toEqual([]);

    await appendFile(sessionFile, '\n');
    const modified = await scanner.scanCycle({
      sessionsDir: testDirectory,
      sessionIndexPath: missingIndexPath,
    });
    expect(modified.changes.upserted).toHaveLength(1);

    await unlink(sessionFile);
    const removed = await scanner.scanCycle({
      sessionsDir: testDirectory,
      sessionIndexPath: missingIndexPath,
    });
    expect(removed.changes.removedSourceFiles).toEqual([sessionFile]);
  });

  it('forces a full rebuild and drops old cached sources when the directory changes', async () => {
    const firstDirectory = join(testDirectory, 'first');
    const secondDirectory = join(testDirectory, 'second');
    await Promise.all([mkdir(firstDirectory), mkdir(secondDirectory)]);
    const firstFile = join(firstDirectory, 'first.jsonl');
    const secondFile = join(secondDirectory, 'second.jsonl');
    await writeFile(firstFile, validSession('first', '2026-07-16T00:00:00.000Z'));
    await writeFile(secondFile, validSession('second', '2026-07-16T00:00:00.000Z'));
    const scanner = createUsageScanner();

    const initial = await scanner.scanCycle({ sessionsDir: firstDirectory });
    const switched = await scanner.scanCycle({ sessionsDir: secondDirectory });

    expect(initial.changes.requiresFullRebuild).toBe(false);
    expect(switched.changes.requiresFullRebuild).toBe(true);
    expect(switched.changes.removedSourceFiles).toEqual([firstFile]);
    expect(switched.changes.upserted.map(({ sourceFile }) => sourceFile)).toEqual([secondFile]);
    expect(switched.result.summary.sessions.map(({ sessionId }) => sessionId)).toEqual(['second']);
  });

  it('rejects a transient cached-file read failure without converting it to removal', async () => {
    const sessionFile = join(testDirectory, 'transient.jsonl');
    const missingIndexPath = join(testDirectory, 'missing-index.jsonl');
    let denySessionRead = false;
    await writeFile(sessionFile, validSession('transient', '2026-07-16T00:00:00.000Z'));
    const scanner = createUsageScanner({
      readFile: async (path, encoding) => {
        if (String(path) === sessionFile && denySessionRead) {
          throw new Error('temporary file lock');
        }

        return readFile(path, encoding);
      },
    });

    await scanner.scanCycle({
      sessionsDir: testDirectory,
      sessionIndexPath: missingIndexPath,
    });
    await appendFile(sessionFile, '\n');
    denySessionRead = true;

    await expect(
      scanner.scanCycle({
        sessionsDir: testDirectory,
        sessionIndexPath: missingIndexPath,
      })
    ).rejects.toThrow('Unable to refresh cached session files');

    denySessionRead = false;
    const recovered = await scanner.scanCycle({
      sessionsDir: testDirectory,
      sessionIndexPath: missingIndexPath,
    });
    expect(recovered.changes.upserted).toHaveLength(1);
    expect(recovered.changes.removedSourceFiles).toEqual([]);
  });
});

const validSession = (sessionId: string, timestamp: string): string =>
  [
    JSON.stringify({
      timestamp,
      type: 'session_meta',
      payload: { session_id: sessionId, cwd: `C:\\repo\\${sessionId}` },
    }),
    JSON.stringify({
      timestamp,
      type: 'event_msg',
      payload: {
        type: 'token_count',
        info: {
          last_token_usage: {
            input_tokens: 10,
            cached_input_tokens: 0,
            output_tokens: 2,
            reasoning_output_tokens: 0,
            total_tokens: 12,
          },
        },
      },
    }),
  ].join('\n');
