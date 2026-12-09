import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import {
  readAccountTokenActivity,
  parseAccountTokenActivity,
} from '../src/main/accountTokenActivity';

class MockServer extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  kill = vi.fn();
  sent: unknown[] = [];

  constructor() {
    super();
    this.stdin.on('data', (chunk: Buffer) => this.sent.push(JSON.parse(chunk.toString())));
  }

  send(message: object): void {
    this.stdout.write(`${JSON.stringify(message)}\n`);
  }
}

describe('Codex account Token activity', () => {
  it('reads the account through the documented stdio handshake', async () => {
    const server = new MockServer();
    const result = readAccountTokenActivity(server, new AbortController().signal);
    expect(server.sent).toEqual([
      {
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'codex-token-usage', version: '1' } },
      },
    ]);
    server.send({ id: 1, result: {} });
    expect(server.sent.slice(1)).toEqual([
      { method: 'initialized' },
      { id: 2, method: 'account/usage/read' },
    ]);
    server.send({ id: 2, result: { summary: { lifetimeTokens: 0 } } });
    await expect(result).resolves.toEqual({ lifetimeTokens: 0, days: [] });
    expect(server.kill).toHaveBeenCalledOnce();
  });

  it('restarts the read after a startup account notification and discards the old response', async () => {
    const server = new MockServer();
    const result = readAccountTokenActivity(server, new AbortController().signal);
    server.send({ id: 1, result: {} });
    server.send({ method: 'account/updated', params: { authMode: 'chatgpt' } });
    expect(server.sent.at(-1)).toEqual({ id: 3, method: 'account/usage/read' });
    server.send({ id: 2, result: { summary: { lifetimeTokens: 120 } } });
    server.send({ id: 3, result: { summary: { lifetimeTokens: 240 } } });
    await expect(result).resolves.toEqual({ lifetimeTokens: 240, days: [] });
    expect(server.kill).toHaveBeenCalledOnce();
  });

  it('discards both in-flight responses when Codex reports another account change', async () => {
    const server = new MockServer();
    const result = readAccountTokenActivity(server, new AbortController().signal);
    server.send({ id: 1, result: {} });
    server.send({ method: 'account/updated', params: { authMode: 'chatgpt' } });
    server.send({ method: 'account/updated', params: { authMode: null } });
    server.send({ id: 2, result: { summary: { lifetimeTokens: 120 } } });
    server.send({ id: 3, result: { summary: { lifetimeTokens: 240 } } });
    await expect(result).resolves.toBeNull();
    expect(server.kill).toHaveBeenCalledOnce();
  });

  it('returns no activity when the server returns a protocol error', async () => {
    const server = new MockServer();
    const result = readAccountTokenActivity(server, new AbortController().signal);
    server.send({ id: 1, result: {} });
    server.send({ id: 2, error: { code: -32601 } });
    await expect(result).resolves.toBeNull();
  });

  it('kills a superseded or timed-out request via the abort signal', async () => {
    const server = new MockServer();
    const controller = new AbortController();
    const result = readAccountTokenActivity(server, controller.signal);
    controller.abort();
    await expect(result).resolves.toBeNull();
    expect(server.kill).toHaveBeenCalledOnce();
  });

  it('accepts independently valid daily and cumulative values without inventing or adding buckets', () => {
    expect(
      parseAccountTokenActivity({
        summary: { lifetimeTokens: -1 },
        dailyUsageBuckets: [
          { startDate: '2026-07-19', tokens: 0 },
          { startDate: '2026-07-19', tokens: 0 },
          { startDate: '2026-07-20', tokens: 2 },
          { startDate: '2026-07-20', tokens: 4 },
          { startDate: '2026-07-20', tokens: 2 },
          { startDate: '2026-02-31', tokens: 100 },
          { startDate: '2026-07-21', tokens: 1.5 },
        ],
      })
    ).toEqual({ lifetimeTokens: null, days: [{ date: '2026-07-19', tokens: 0 }] });
  });
});
