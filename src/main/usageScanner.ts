/**
 * @file Codex 用量扫描器
 * @description
 * 发现并并发读取会话文件，关联任务名称、复用文件缓存，并发布完整结果和来源变更集。
 */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { setImmediate as yieldToEventLoop } from 'node:timers/promises';
import type { UsageChangeSet, UsageSourceChange } from '../shared/costOptimizationTypes';
import { isRecord } from '../shared/runtimeTypes';
import getSessionId from '../shared/sessionId';
import { buildUsageSummary } from '../shared/usageMath';
import type { UsageScanResult, UsageSession, UsageWarning } from '../shared/usageTypes';
import { getDefaultCodexSessionsDir, getSessionIndexPathForSessionsDir } from './codexPaths';
import { parseSessionJsonlAsync } from './sessionParser';
import {
  USAGE_SCAN_CACHE_SCHEMA_VERSION,
  type UsageScanCache,
  type UsageScanCacheStore,
} from './usageScanCacheStore';

export interface ScanOptions {
  sessionsDir?: string;
  sessionIndexPath?: string;
}

export interface UsageScanner {
  scan: (options?: ScanOptions) => Promise<UsageScanResult>;
  scanCycle: (options?: ScanOptions) => Promise<UsageScanCycle>;
}

export interface UsageScanCycle {
  sequence?: number;
  result: UsageScanResult;
  changes: UsageChangeSet;
  compressedSourceFiles?: string[];
  plainSourceFiles?: string[];
  threadNames?: Record<string, string>;
  sources?: UsageSourceChange[];
}

export interface UsageScannerDependencies {
  readFile: (path: string, encoding: 'utf8') => Promise<string>;
  stat: (path: string) => Promise<{ size: number; mtimeMs: number }>;
  cacheStore: UsageScanCacheStore;
  onCacheError: (error: unknown) => void;
}

interface FileDiscoveryResult {
  files: string[];
  compressedFiles: string[];
  warnings: UsageWarning[];
}

interface ThreadNameResult {
  names: Map<string, string>;
  warnings: UsageWarning[];
}

interface SessionFileResult {
  session?: UsageSession;
  fingerprint?: string;
  cacheHit: boolean;
  cachedReadFailure?: boolean;
  warnings: UsageWarning[];
}

interface IndexedResult<Value> {
  value: Value;
}

interface CachedSessionFile {
  fingerprint: string;
  session: UsageSession;
}

const MAX_CONCURRENT_FILE_READS = 8;

export const createUsageScanner = (
  dependencies: Partial<UsageScannerDependencies> = {}
): UsageScanner => {
  const readFile =
    dependencies.readFile ??
    ((path: string, encoding: 'utf8'): Promise<string> => fs.readFile(path, encoding));
  const stat =
    dependencies.stat ??
    (async (path: string): Promise<{ size: number; mtimeMs: number }> => fs.stat(path));
  const cacheStore = dependencies.cacheStore;
  const onCacheError = dependencies.onCacheError ?? (() => undefined);
  const cache = new Map<string, CachedSessionFile>();
  let lastSessionsDir: string | undefined;
  // 扫描器拥有水合与写入队列；首次扫描等待一次水合，缓存写入按扫描顺序后台串行保存。
  let cacheHydration: Promise<void> | undefined;
  let cacheWriteQueue: Promise<void> = Promise.resolve();
  // 扫描器实例拥有脏标记；有变更时写入，写入失败后保留重试需求，避免空刷新序列化全库。
  let cacheDirty = true;

  const hydrateCache = (sessionsDir: string): Promise<void> => {
    if (!cacheStore) {
      return Promise.resolve();
    }

    cacheHydration ??= cacheStore
      .load()
      .then((persistedCache) => {
        if (persistedCache?.sessionsDir !== sessionsDir) {
          return;
        }

        Object.entries(persistedCache.entries).forEach(([sourceFile, entry]) => {
          cache.set(sourceFile, entry);
        });
        cacheDirty = false;
      })
      .catch(onCacheError);

    return cacheHydration;
  };

  const getPersistedCache = (sessionsDir: string): UsageScanCache => ({
    schemaVersion: USAGE_SCAN_CACHE_SCHEMA_VERSION,
    sessionsDir,
    entries: Object.fromEntries(
      [...cache.entries()].map(([sourceFile, entry]) => [
        sourceFile,
        {
          fingerprint: entry.fingerprint,
          session: { ...entry.session, threadName: undefined },
        },
      ])
    ),
  });

  const persistCache = (sessionsDir: string): void => {
    if (!cacheStore || !cacheDirty) {
      return;
    }

    const snapshot = getPersistedCache(sessionsDir);
    cacheDirty = false;
    cacheWriteQueue = cacheWriteQueue
      .then(async () => {
        // 先交付本轮用量。save 在首次 I/O 前会同步校验和序列化全库，微任务不足以让出主进程。
        await yieldToEventLoop();
        await cacheStore.save(snapshot);
      })
      .catch((error: unknown) => {
        cacheDirty = true;
        try {
          onCacheError(error);
        } catch {
          // 缓存诊断回调不能破坏后续写入队列或已经成功的用量扫描。
        }
      });
  };

  const scanCycle = async (options: ScanOptions = {}): Promise<UsageScanCycle> => {
    const sessionsDir = options.sessionsDir ?? getDefaultCodexSessionsDir();
    const sessionIndexPath =
      options.sessionIndexPath ?? getSessionIndexPathForSessionsDir(sessionsDir);
    const [discovery, threadNameResult] = await Promise.all([
      findJsonlFiles(sessionsDir),
      loadThreadNames(sessionIndexPath, readFile),
      hydrateCache(sessionsDir),
    ]);
    const previousCachedPaths = new Set(cache.keys());
    // 失败轮不得提前推进缓存，否则恢复后会漏发其他已读取来源的费用变更。
    const nextCache = new Map(cache);
    let nextCacheDirty = cacheDirty;
    const discoveredPaths = new Set(discovery.files);
    const removedSourceFiles = new Set(
      [...previousCachedPaths].filter((path) => !discoveredPaths.has(path))
    );

    removedSourceFiles.forEach((path) => {
      nextCache.delete(path);
      nextCacheDirty = true;
    });

    const fileResults = await mapWithConcurrency(
      discovery.files,
      MAX_CONCURRENT_FILE_READS,
      async (file): Promise<SessionFileResult> => {
        try {
          const fileStat = await stat(file);
          const fingerprint = `${fileStat.size}:${fileStat.mtimeMs}`;
          const cached = cache.get(file);
          const cacheHit = cached?.fingerprint === fingerprint;
          const parsedSession =
            cacheHit && cached
              ? cached.session
              : await parseSessionJsonlAsync(file, await readFile(file, 'utf8'));

          nextCache.set(file, { fingerprint, session: parsedSession });
          if (!cacheHit) {
            nextCacheDirty = true;
          }

          const session = {
            ...parsedSession,
            threadName: threadNameResult.names.get(getSessionId(file)),
          };

          return { session, fingerprint, cacheHit, warnings: session.warnings };
        } catch (error) {
          const wasCached = previousCachedPaths.has(file);
          const sourceWasRemoved = isFileNotFoundError(error);

          if (wasCached && sourceWasRemoved) {
            nextCache.delete(file);
            nextCacheDirty = true;
            removedSourceFiles.add(file);
          }

          return {
            cacheHit: false,
            cachedReadFailure: wasCached && !sourceWasRemoved,
            warnings: [
              {
                sourceFile: file,
                code: 'session-file-unreadable',
                details: errorMessage(error),
              },
            ],
          };
        }
      }
    );
    const cachedReadFailed = fileResults.some(
      ({ cachedReadFailure }) => cachedReadFailure === true
    );

    if (cachedReadFailed) {
      const details = fileResults.flatMap(({ cachedReadFailure, warnings }) =>
        cachedReadFailure
          ? warnings.map((warning) => `${warning.sourceFile}: ${warning.details}`)
          : []
      );
      throw new Error(`Unable to refresh cached session files. ${details.join('; ')}`);
    }

    const sessions = fileResults.flatMap(({ session }) => (session ? [session] : []));
    const warnings = [
      ...discovery.warnings,
      ...threadNameResult.warnings,
      ...fileResults.flatMap((result) => result.warnings),
    ];
    const upserted = fileResults.flatMap(({ session, fingerprint, cacheHit }) =>
      session && fingerprint && !cacheHit
        ? [{ sourceFile: session.sourceFile, fingerprint, session }]
        : []
    );
    const scannedAt = new Date().toISOString();

    const requiresFullRebuild = lastSessionsDir !== undefined && lastSessionsDir !== sessionsDir;
    cache.clear();
    nextCache.forEach((entry, path) => cache.set(path, entry));
    cacheDirty = nextCacheDirty || requiresFullRebuild;
    lastSessionsDir = sessionsDir;
    persistCache(sessionsDir);

    return {
      compressedSourceFiles: discovery.compressedFiles,
      plainSourceFiles: discovery.files,
      threadNames: Object.fromEntries(threadNameResult.names),
      sources: fileResults.flatMap(({ session, fingerprint }) =>
        session && fingerprint ? [{ sourceFile: session.sourceFile, fingerprint, session }] : []
      ),
      result: {
        sessionsDir,
        scannedAt,
        summary: buildUsageSummary(sessions),
        warnings,
      },
      changes: {
        upserted,
        removedSourceFiles: [...removedSourceFiles].sort((first, second) =>
          first.localeCompare(second)
        ),
        requiresFullRebuild,
      },
    };
  };

  const scan = async (options: ScanOptions = {}): Promise<UsageScanResult> =>
    (await scanCycle(options)).result;

  return { scan, scanCycle };
};

const defaultUsageScanner = createUsageScanner();

export const scanCodexUsage = (options: ScanOptions = {}): Promise<UsageScanResult> =>
  defaultUsageScanner.scan(options);

const findJsonlFiles = async (dir: string): Promise<FileDiscoveryResult> => {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const discoveries = await Promise.all(
      entries.map(async (entry): Promise<FileDiscoveryResult> => {
        const fullPath = join(dir, entry.name);

        if (entry.isDirectory()) {
          return findJsonlFiles(fullPath);
        }

        if (entry.isFile() && entry.name.endsWith('.jsonl')) {
          return { files: [fullPath], compressedFiles: [], warnings: [] };
        }

        if (entry.isFile() && entry.name.endsWith('.jsonl.zst')) {
          return { files: [], compressedFiles: [fullPath], warnings: [] };
        }

        return { files: [], compressedFiles: [], warnings: [] };
      })
    );

    return {
      files: discoveries.flatMap((discovery) => discovery.files).sort((a, b) => a.localeCompare(b)),
      compressedFiles: discoveries
        .flatMap((discovery) => discovery.compressedFiles)
        .sort((a, b) => a.localeCompare(b)),
      warnings: discoveries.flatMap((discovery) => discovery.warnings),
    };
  } catch (error) {
    throw new Error('Unable to discover sessions directory.', { cause: error });
  }
};

export const findCompressedSessionFiles = async (sessionsDir: string): Promise<string[]> =>
  (await findJsonlFiles(sessionsDir)).compressedFiles;

const loadThreadNames = async (
  sessionIndexPath: string,
  readFile: UsageScannerDependencies['readFile']
): Promise<ThreadNameResult> => {
  const names = new Map<string, string>();
  const warnings: UsageWarning[] = [];

  try {
    const content = await readFile(sessionIndexPath, 'utf8');
    const lines = content.split(/\r?\n/);

    lines.forEach((line, index) => {
      const trimmed = line.trim();

      if (!trimmed) {
        return;
      }

      try {
        const record: unknown = JSON.parse(trimmed);

        if (!isRecord(record)) {
          throw new TypeError('Session index line must be an object.');
        }

        if (typeof record.id === 'string' && typeof record.thread_name === 'string') {
          names.set(record.id, record.thread_name);
        }
      } catch {
        warnings.push({
          sourceFile: sessionIndexPath,
          line: index + 1,
          code: 'malformed-session-index',
        });
      }
    });
  } catch {
    return { names, warnings };
  }

  return { names, warnings };
};

const mapWithConcurrency = async <Input, Output>(
  items: Input[],
  concurrency: number,
  mapper: (item: Input) => Promise<Output>
): Promise<Output[]> => {
  const results = new Map<number, IndexedResult<Output>>();
  let nextIndex = 0;

  const runNext = async (): Promise<void> => {
    const currentIndex = nextIndex;
    nextIndex += 1;

    if (currentIndex >= items.length) {
      return;
    }

    results.set(currentIndex, { value: await mapper(items[currentIndex]) });
    await runNext();
  };

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runNext()));

  return items.map((_, index) => {
    const result = results.get(index);

    if (!result) {
      throw new Error(`Missing concurrent result at index ${index}.`);
    }

    return result.value;
  });
};

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const isFileNotFoundError = (error: unknown): boolean => isRecord(error) && error.code === 'ENOENT';
