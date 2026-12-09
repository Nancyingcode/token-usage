// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAccountTokenActivity } from '../src/renderer/hooks/useAccountTokenActivity';
import type { AccountTokenActivity } from '../src/shared/accountTokenActivityTypes';

const FIRST = { lifetimeTokens: 100, days: [] };
const SECOND = { lifetimeTokens: 300, days: [] };

describe('useAccountTokenActivity', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('only reads on entering overview, then ignores old responses after losing focus', async () => {
    let resolveFirst: (activity: AccountTokenActivity) => void = () => undefined;
    const first = new Promise<AccountTokenActivity>((resolve) => {
      resolveFirst = resolve;
    });
    const readAccountTokenActivity = vi
      .fn()
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(SECOND)
      .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('codexUsage', { readAccountTokenActivity });
    const { result, rerender } = renderHook(useAccountTokenActivity, {
      initialProps: false,
    });
    expect(readAccountTokenActivity).not.toHaveBeenCalled();

    rerender(true);
    expect(readAccountTokenActivity).toHaveBeenCalledOnce();
    await act(async () => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(result.current.activity).toEqual(SECOND);

    await act(async () => resolveFirst(FIRST));
    expect(result.current.activity).toEqual(SECOND);
    await act(result.current.refresh);
    expect(result.current.activity).toBeNull();
  });
});
