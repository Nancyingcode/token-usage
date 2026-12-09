/**
 * @file Codex 账号 Token 活动
 * @description 通过一次性 App Server 进程读取资料页聚合值，登录与凭据由 Codex 管理。
 */
import { execFile, spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { promisify } from 'node:util';
import type { AccountTokenActivity } from '../shared/accountTokenActivityTypes';
import { isRecord } from '../shared/runtimeTypes';

const ACCOUNT_READ_TIMEOUT_MS = 10_000;
const MAX_RPC_BUFFER_CHARACTERS = 1_048_576;
const ISO_DATE_LENGTH = 'YYYY-MM-DD'.length;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const INITIALIZE_ID = 1;
const ACCOUNT_USAGE_ID = 2;
const ACCOUNT_USAGE_RETRY_ID = 3;
const execFileAsync = promisify(execFile);

const isValidDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, ISO_DATE_LENGTH) === value;
};

const isTokenCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export const parseAccountTokenActivity = (value: unknown): AccountTokenActivity | null => {
  if (!isRecord(value)) return null;

  const total = isRecord(value.summary) ? value.summary.lifetimeTokens : undefined;
  const lifetimeTokens = isTokenCount(total) ? total : null;
  const buckets: unknown[] = Array.isArray(value.dailyUsageBuckets) ? value.dailyUsageBuckets : [];
  const byDate = new Map<string, number | null>();

  for (const bucket of buckets) {
    if (!isRecord(bucket) || !isValidDate(bucket.startDate) || !isTokenCount(bucket.tokens)) {
      continue;
    }
    const previous = byDate.get(bucket.startDate);
    // 冲突的日桶无法确认哪个值有效，后续重复项也不能恢复该日期。
    byDate.set(
      bucket.startDate,
      previous === undefined || previous === bucket.tokens ? bucket.tokens : null
    );
  }

  const days = [...byDate].flatMap(([date, tokens]) => (tokens === null ? [] : [{ date, tokens }]));
  return lifetimeTokens === null && days.length === 0 ? null : { lifetimeTokens, days };
};

interface AccountAppServer {
  stdin: Writable;
  stdout: Readable;
  once: (event: 'error' | 'close', listener: () => void) => unknown;
  kill: () => unknown;
}

export const readAccountTokenActivity = (
  child: AccountAppServer,
  signal: AbortSignal
): Promise<AccountTokenActivity | null> =>
  new Promise((resolve) => {
    let buffer = '';
    let awaiting = INITIALIZE_ID;
    let finished = false;

    const finish = (result: AccountTokenActivity | null): void => {
      if (finished) return;
      finished = true;
      signal.removeEventListener('abort', cancel);
      child.stdout.off('data', receive);
      child.kill();
      resolve(result);
    };

    const cancel = (): void => {
      finish(null);
    };

    const send = (message: object): void => {
      child.stdin.write(`${JSON.stringify(message)}\n`);
    };

    const requestUsage = (id: number): void => {
      awaiting = id;
      send({ id, method: 'account/usage/read' });
    };

    const handleMessage = (message: unknown): void => {
      if (!isRecord(message)) return;
      if (message.method === 'account/updated') {
        // Codex 也会在启动时发布登录状态。用新请求 ID 重读一次，仅接受当前登录的响应。
        if (awaiting === ACCOUNT_USAGE_ID) {
          requestUsage(ACCOUNT_USAGE_RETRY_ID);
        } else if (awaiting === ACCOUNT_USAGE_RETRY_ID) {
          cancel();
        }
        return;
      }
      if (message.id !== awaiting) return;
      if ('error' in message || !('result' in message)) {
        cancel();
        return;
      }
      if (awaiting === INITIALIZE_ID) {
        send({ method: 'initialized' });
        requestUsage(ACCOUNT_USAGE_ID);
        return;
      }
      finish(parseAccountTokenActivity(message.result));
    };

    const receive = (chunk: string): void => {
      buffer += chunk;
      if (buffer.length > MAX_RPC_BUFFER_CHARACTERS) {
        cancel();
        return;
      }
      let boundary = buffer.indexOf('\n');
      while (!finished && boundary !== -1) {
        const line = buffer.slice(0, boundary).trim();
        buffer = buffer.slice(boundary + 1);
        try {
          if (line) handleMessage(JSON.parse(line));
        } catch {
          cancel();
        }
        boundary = buffer.indexOf('\n');
      }
    };

    child.once('error', cancel);
    child.once('close', cancel);
    child.stdin.once('error', cancel);
    child.stdout.once('error', cancel);
    child.stdout.setEncoding('utf8').on('data', receive);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) {
      cancel();
      return;
    }
    send({
      id: INITIALIZE_ID,
      method: 'initialize',
      params: { clientInfo: { name: 'codex-token-usage', version: '1' } },
    });
  });

const resolveCodexExecutable = async (signal: AbortSignal): Promise<string | undefined> => {
  const windows = process.platform === 'win32';
  const executableName = windows ? 'codex.exe' : 'codex';
  const paths = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute);
  for (const directory of paths) {
    if (signal.aborted) return undefined;
    const candidate = join(directory, executableName);
    if (
      await access(candidate).then(
        () => true,
        () => false
      )
    )
      return candidate;
  }

  const systemRoot = process.env.SystemRoot;
  if (!windows || !systemRoot || !isAbsolute(systemRoot)) return undefined;
  // 独立启动的 Electron 通常没有 Codex 桌面版注入的 PATH，直接查询当前用户的包安装位置。
  const { stdout } = await execFileAsync(
    join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "(Get-AppxPackage -Name 'OpenAI.Codex' | Where-Object PackageFamilyName -EQ 'OpenAI.Codex_2p2nqsd0c76g0').InstallLocation",
    ],
    { signal, windowsHide: true }
  );
  const installDirectory = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(isAbsolute);
  return installDirectory ? join(installDirectory, 'app', 'resources', executableName) : undefined;
};

export const createAccountTokenActivityReader = () => {
  // 此实例由主进程 IPC 持有。刷新会取消前一次读取，注销 IPC 时也释放在途进程。
  let request: AbortController | undefined;

  return {
    read: async (): Promise<AccountTokenActivity | null> => {
      request?.abort();
      const current = new AbortController();
      request = current;
      const timer = setTimeout(() => current.abort(), ACCOUNT_READ_TIMEOUT_MS);
      try {
        const executable = await resolveCodexExecutable(current.signal);
        if (!executable || current.signal.aborted) return null;

        const child = spawn(executable, ['app-server'], {
          cwd: homedir(),
          stdio: ['pipe', 'pipe', 'ignore'],
          windowsHide: true,
        });
        return await readAccountTokenActivity(child, current.signal);
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        if (request === current) request = undefined;
      }
    },
    cancel: (): void => request?.abort(),
  };
};
