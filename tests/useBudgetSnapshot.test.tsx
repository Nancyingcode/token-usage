// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useBudgetSnapshot } from '../src/renderer/hooks/useBudgetSnapshot';
import type { BudgetSnapshot } from '../src/shared/budgetTypes';
import { PRICING } from './helpers/costOptimizationFixtures';

afterEach(() => vi.unstubAllGlobals());

it('retains pricing across a budget broadcast and adopts actual price changes', async () => {
  const initial: BudgetSnapshot = {
    generatedAt: '2026-11-29',
    dataState: 'fresh',
    thresholds: { warningPercent: 80, criticalPercent: 100 },
    statuses: [],
    alerts: [],
    summary: { warningCount: 0, overCount: 0, unpricedModelCount: 0 },
    pricing: PRICING,
    unpricedModels: [],
  };
  const onUpdated = vi.fn<(listener: (snapshot: BudgetSnapshot) => void) => () => void>(
    () => () => undefined
  );
  vi.stubGlobal('codexUsage', { budgets: { onUpdated, getSnapshot: async () => initial } });
  const { result, unmount } = renderHook(useBudgetSnapshot);
  await waitFor(() => expect(result.current.snapshot).toBe(initial));
  const [[publish]] = onUpdated.mock.calls;
  const updated = { ...structuredClone(initial), generatedAt: '2026-11-30' };
  act(() => publish(updated));
  expect(result.current.snapshot?.generatedAt).toBe(updated.generatedAt);
  expect(result.current.snapshot?.pricing).toBe(initial.pricing);
  const changed = structuredClone(updated);
  changed.pricing[0].inputUsdPerMillion += 1;
  act(() => publish(changed));
  expect(result.current.snapshot).toBe(changed);
  const withFallback = {
    ...changed,
    unknownModelPricing: {
      inputUsdPerMillion: 1,
      cachedInputUsdPerMillion: 0,
      outputUsdPerMillion: 2,
      updatedAt: '2026-11-30',
    },
  };
  act(() => publish(withFallback));
  expect(result.current.snapshot).toBe(withFallback);
  act(() => publish(structuredClone(withFallback)));
  expect(result.current.snapshot?.unknownModelPricing).toBe(withFallback.unknownModelPricing);
  act(() => publish(changed));
  expect(result.current.snapshot?.unknownModelPricing).toBeUndefined();
  unmount();
});
