/**
 * @file 已导入原文的分块哈希
 * 每个恢复任务独占一个校验器。小批次直接读取，大批次可在独立线程上同步读取和计算。
 */
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import type { FileHandle } from 'node:fs/promises';
import { Worker } from 'node:worker_threads';

// 小于 32 MiB 的历史直接分块校验，避免线程启动成本超过 SHA-256 计算时间。
export const THREADED_HISTORY_MIN_BYTES = 33_554_432;

interface OriginalHash {
  bytes: number;
  sha256: string;
}

export interface OriginalHasher {
  hash: (file: FileHandle) => Promise<OriginalHash>;
  close?: () => Promise<void>;
}

export const createLocalOriginalHasher = (bufferBytes: number): OriginalHasher => {
  const buffer = Buffer.allocUnsafe(bufferBytes);
  return {
    hash: async (file) => {
      const hash = createHash('sha256');
      let bytes = 0;
      while (true) {
        const { bytesRead } = await file.read(buffer, 0, buffer.length, null);
        if (bytesRead === 0) {
          break;
        }
        bytes += bytesRead;
        hash.update(buffer.subarray(0, bytesRead));
      }
      return { bytes, sha256: hash.digest('hex') };
    },
  };
};

export const createThreadedOriginalHasher = (script: URL, bufferBytes: number): OriginalHasher => {
  const worker = new Worker(script, { workerData: { bufferBytes } });
  const lifetime = new AbortController();
  worker.once('error', (error: Error) => lifetime.abort(error));
  worker.once('exit', (code) => lifetime.abort(new Error(`Hash worker exited (${code}).`)));
  return {
    hash: async (file) => {
      lifetime.signal.throwIfAborted();
      const reply = once(worker, 'message', { signal: lifetime.signal });
      worker.postMessage(file.fd);
      try {
        const [result] = await reply;
        return result as OriginalHash;
      } catch (error) {
        throw lifetime.signal.reason ?? error;
      }
    },
    close: async () => {
      await worker.terminate();
    },
  };
};
