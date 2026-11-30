/**
 * @file 已导入原文的 SHA-256 校验线程
 * 主进程持有已通过路径检查的只读描述符，收到结果后才关闭它；线程只复用一个分块缓冲区。
 */
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';

const buffer = Buffer.allocUnsafe(workerData.bufferBytes);
parentPort.on('message', (fd) => {
  const hash = createHash('sha256');
  let bytes = 0;
  let count;
  while ((count = readSync(fd, buffer)) > 0) {
    hash.update(buffer.subarray(0, count));
    bytes += count;
  }
  parentPort.postMessage({ bytes, sha256: hash.digest('hex') });
});
