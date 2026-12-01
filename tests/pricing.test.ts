import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MODEL_PRICING } from '../src/main/defaultModelPricing';
import {
  buildDailyCostEstimates,
  buildOverviewCostEstimates,
  calculateEstimatedCost,
  mergeModelPricing,
  normalizeModelId,
  calculateUsageCost,
  calculateUsageCostBreakdown,
  getSessionUsageSlices,
} from '../src/shared/pricing';
import type { ModelPricingEntry, ModelPricingOverride } from '../src/shared/budgetTypes';
import type { UsageSlice } from '../src/shared/usageTypes';
import { getLatestModelSeriesIds } from '../src/shared/latestModelSeries';
import { astraPricing, requestUsage } from './helpers/conditionalPricingFixture';

const TEST_PRICING: ModelPricingEntry = {
  modelId: 'gpt-test',
  aliases: ['gpt-test-alias'],
  inputUsdPerMillion: 2,
  cachedInputUsdPerMillion: 0.5,
  outputUsdPerMillion: 10,
  effectiveAt: '2026-07-20',
  sourceKind: 'built-in',
  sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-test',
};

describe('pricing', () => {
  it.each([false, true])(
    'keeps combined totals and daily estimates equivalent (fallback: %s)',
    (useFallback) => {
      const firstDate = new Date(2026, 8, 9, 23, 30).toISOString();
      const secondDate = new Date(2026, 8, 10, 0, 30).toISOString();
      const slices: UsageSlice[] = [
        { ...requestUsage(300000), occurredAt: secondDate },
        { ...requestUsage(200000), occurredAt: firstDate, pricingContext: undefined },
        { ...requestUsage(), occurredAt: secondDate, modelId: ' Future-Model ' },
        { ...requestUsage(), occurredAt: firstDate, modelId: 'future-model' },
        { ...requestUsage(), occurredAt: secondDate, modelId: undefined },
        { ...requestUsage(), occurredAt: 'invalid-date' },
        {
          ...requestUsage(),
          occurredAt: secondDate,
          pricingRequests: {
            first: requestUsage(200000),
            second: requestUsage(300000),
          },
        },
      ];
      const sessions = [
        makeSession(slices),
        { ...makeSession([]), endedAt: firstDate, inputTokens: 100, totalTokens: 100 },
      ];
      const pricing = [astraPricing];
      const fallback = useFallback
        ? {
            inputUsdPerMillion: 1,
            cachedInputUsdPerMillion: 0.5,
            outputUsdPerMillion: 2,
            updatedAt: '2026-09-10',
          }
        : undefined;
      const original = structuredClone(sessions);
      slices.forEach(Object.freeze);
      sessions.forEach(Object.freeze);
      const { totalCost, dailyCosts } = buildOverviewCostEstimates(sessions, pricing, fallback);
      expect(totalCost).toEqual(
        calculateEstimatedCost(sessions.flatMap(getSessionUsageSlices), pricing, fallback)
      );
      expect([...dailyCosts].sort(([a], [b]) => a.localeCompare(b))).toEqual(
        buildDailyCostEstimates(sessions, pricing, fallback).map(({ date, ...estimate }) => [
          date,
          estimate,
        ])
      );
      expect(totalCost.unpricedModelIds).toEqual(
        useFallback ? ['Future-Model'] : ['Future-Model', 'Unknown model']
      );
      expect(totalCost.pricingIssues).toContain('mode-unknown');
      expect(dailyCosts.has('invalid-date')).toBe(false);
      expect(totalCost.pricedCostUsd).toBeCloseTo(
        [...dailyCosts.values()].reduce((sum, day) => sum + day.pricedCostUsd, 0) +
          calculateUsageCost(slices[5], astraPricing),
        10
      );
      expect(sessions).toEqual(original);
    }
  );

  it('returns empty independent totals for an empty overview', () => {
    const first = buildOverviewCostEstimates([], []);
    const second = buildOverviewCostEstimates([], []);
    expect(first.totalCost).toEqual(calculateEstimatedCost([], []));
    expect(first.dailyCosts.size).toBe(0);
    expect(first.totalCost).not.toBe(second.totalCost);
    expect(first.dailyCosts).not.toBe(second.dailyCosts);
  });

  it('keeps local-day attribution for out-of-order, offset and malformed timestamps', () => {
    const midnight = new Date(2026, 8, 10).getTime();
    const before = new Date(midnight - 1).toISOString();
    const after = new Date(midnight).toISOString();
    const timestamps = [
      after,
      new Date(midnight + 1).toISOString(),
      before,
      after,
      after.replace(/:\d{2}\.\d{3}Z$/, ':99.999Z'),
      after.replace('Z', '+08:45'),
      after.replace('.000Z', 'Z'),
      '2026-02-30T12:00:00.000Z',
    ];
    const sessions = [
      makeSession(
        timestamps.map((timestamp, index) => ({
          ...requestUsage(1000 + index),
          occurredAt: timestamp,
        }))
      ),
    ];
    const { dailyCosts, totalCost } = buildOverviewCostEstimates(sessions, [astraPricing]);
    expect([...dailyCosts].sort(([a], [b]) => a.localeCompare(b))).toEqual(
      buildDailyCostEstimates(sessions, [astraPricing]).map(({ date, ...estimate }) => [
        date,
        estimate,
      ])
    );
    expect(totalCost).toEqual(calculateEstimatedCost(sessions[0].usageSlices, [astraPricing]));
  });

  it('builds the model index once for all daily estimates', () => {
    const aliases = vi.fn(() => TEST_PRICING.aliases);
    const pricing = {
      ...TEST_PRICING,
      get aliases() {
        return aliases();
      },
    };
    const slices = [19, 20, 21].map((day) =>
      makeSlice(new Date(2026, 6, day, 12).toISOString(), 'gpt-test', 100, 0, 0, 0, 100)
    );
    const estimates = buildDailyCostEstimates([makeSession(slices)], [pricing]);
    expect(estimates).toHaveLength(3);
    expect(estimates.map(({ pricedCostUsd }) => pricedCostUsd)).toEqual([0.0002, 0.0002, 0.0002]);
    expect(aliases).toHaveBeenCalledTimes(1);
  });
  it('splits regular input, cached input, and output cost without changing the total', () => {
    const usage = makeSlice('2026-07-20T00:00:00.000Z', 'gpt-test', 100, 40, 20, 5, 120);
    const frozenUsage = Object.freeze({ ...usage });
    const frozenPricing = Object.freeze({ ...TEST_PRICING });

    const breakdown = calculateUsageCostBreakdown(frozenUsage, frozenPricing);

    expect(breakdown).toEqual({
      regularInputCostUsd: 0.00012,
      cachedInputCostUsd: 0.00002,
      outputCostUsd: 0.0002,
    });
    expect(
      breakdown.regularInputCostUsd + breakdown.cachedInputCostUsd + breakdown.outputCostUsd
    ).toBeCloseTo(calculateUsageCost(frozenUsage, frozenPricing), 12);
    expect(frozenUsage.reasoningOutputTokens).toBe(5);
    expect(frozenPricing.outputUsdPerMillion).toBe(10);
  });

  it('normalizes model ids for shared price matching', () => {
    expect(normalizeModelId('  GPT-Test  ')).toBe('gpt-test');
    expect(normalizeModelId('  İ-ΟΣ  ')).toBe('i\u0307-ος');
  });

  it('matches ASCII model ids without invoking locale conversion for every usage slice', () => {
    const convert = vi.spyOn(String.prototype, 'toLocaleLowerCase');
    try {
      const normalized = normalizeModelId('  GPT-5.6-SOL  ');
      expect(convert).not.toHaveBeenCalled();
      expect(normalized).toBe('gpt-5.6-sol');
    } finally {
      convert.mockRestore();
    }
  });

  it('prices cached input separately and does not add reasoning twice', () => {
    const estimate = calculateEstimatedCost(
      [makeSlice('2026-07-20T00:00:00.000Z', 'gpt-test', 100, 40, 20, 5, 120)],
      [TEST_PRICING]
    );

    expect(estimate.pricedCostUsd).toBeCloseTo(0.00034, 8);
    expect(estimate.unpricedTokens).toBe(0);
  });

  it('matches model aliases without changing their canonical price entry', () => {
    const slices = ['gpt-test-alias', ' GPT-TEST-ALIAS '].map((modelId) =>
      makeSlice('2026-07-20T00:00:00.000Z', modelId, 100, 0, 0, 0, 100)
    );
    const estimate = calculateEstimatedCost(slices, [TEST_PRICING]);

    expect(estimate.pricedCostUsd).toBeCloseTo(0.0004, 8);
    expect(buildOverviewCostEstimates([makeSession(slices)], [TEST_PRICING]).totalCost).toEqual(
      estimate
    );
    expect(TEST_PRICING.modelId).toBe('gpt-test');
  });

  it('keeps unknown model tokens unpriced', () => {
    const estimate = calculateEstimatedCost(
      [makeSlice('2026-07-20T00:00:00.000Z', 'future-model', 10, 0, 2, 0, 12)],
      []
    );

    expect(estimate).toEqual({
      pricedCostUsd: 0,
      assumedCostUsd: 0,
      assumedTokens: 0,
      unpricedTokens: 12,
      unpricedModelIds: ['future-model'],
    });
  });

  it('uses fallback pricing only when the model id is missing or blank', () => {
    const fallback = {
      inputUsdPerMillion: 2,
      cachedInputUsdPerMillion: 0.5,
      outputUsdPerMillion: 10,
      updatedAt: '2026-08-03T00:00:00.000Z',
    };
    const estimate = calculateEstimatedCost(
      [
        makeSlice('2026-07-20T00:00:00.000Z', '', 100, 40, 20, 5, 120),
        makeSlice('2026-07-20T00:01:00.000Z', 'future-model', 50, 0, 0, 0, 50),
      ],
      [],
      fallback
    );

    expect(estimate).toEqual({
      pricedCostUsd: 0.00034,
      assumedCostUsd: 0.00034,
      assumedTokens: 120,
      unpricedTokens: 50,
      unpricedModelIds: ['future-model'],
    });
  });

  it('lets user overrides replace a built-in model case-insensitively', () => {
    const override: ModelPricingOverride = {
      modelId: 'GPT-TEST',
      aliases: ['custom-alias'],
      inputUsdPerMillion: 3,
      cachedInputUsdPerMillion: 1,
      outputUsdPerMillion: 12,
      updatedAt: '2026-07-20T10:00:00.000Z',
    };

    expect(mergeModelPricing([TEST_PRICING], [override])).toEqual([
      expect.objectContaining({
        modelId: 'GPT-TEST',
        aliases: ['custom-alias'],
        inputUsdPerMillion: 3,
        effectiveAt: override.updatedAt,
        sourceKind: 'override',
        sourceUrl: TEST_PRICING.sourceUrl,
      }),
    ]);
  });

  it('includes prices for models currently emitted by Codex logs', () => {
    const modelIds = DEFAULT_MODEL_PRICING.map(({ modelId }) => modelId);

    expect(modelIds).toEqual(
      expect.arrayContaining(['gpt-5.5', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna'])
    );
    expect(
      DEFAULT_MODEL_PRICING.find(({ modelId }) => modelId === 'gpt-5.6-sol')?.aliases
    ).toContain('gpt-5.6');
  });

  it('limits the current optimization series to the built-in 5.6 variants', () => {
    expect(getLatestModelSeriesIds(DEFAULT_MODEL_PRICING)).toEqual([
      'gpt-5.6-sol',
      'gpt-5.6-terra',
      'gpt-5.6-luna',
    ]);
  });

  it('keeps an overridden latest model in the latest optimization series', () => {
    const override: ModelPricingOverride = {
      modelId: 'GPT-5.6-SOL',
      aliases: ['gpt-5.6'],
      inputUsdPerMillion: 4,
      cachedInputUsdPerMillion: 0.4,
      outputUsdPerMillion: 24,
      updatedAt: '2026-08-10T00:00:00.000Z',
    };
    const pricing = mergeModelPricing(DEFAULT_MODEL_PRICING, [override]);

    expect(getLatestModelSeriesIds(pricing)).toEqual([
      'GPT-5.6-SOL',
      'gpt-5.6-terra',
      'gpt-5.6-luna',
    ]);
  });

  it('groups cost estimates by the slice local day', () => {
    const firstDay = new Date(2026, 6, 19, 23, 30);
    const secondDay = new Date(2026, 6, 20, 0, 30);
    const estimates = buildDailyCostEstimates(
      [
        makeSession([
          makeSlice(firstDay.toISOString(), 'gpt-test', 100, 0, 0, 0, 100),
          makeSlice(secondDay.toISOString(), 'future-model', 50, 0, 0, 0, 50),
        ]),
      ],
      [TEST_PRICING]
    );

    expect(estimates).toEqual([
      expect.objectContaining({ date: '2026-07-19', unpricedTokens: 0 }),
      expect.objectContaining({ date: '2026-07-20', unpricedTokens: 50 }),
    ]);
  });
});

const makeSlice = (
  occurredAt: string,
  modelId: string,
  inputTokens: number,
  cachedInputTokens: number,
  outputTokens: number,
  reasoningOutputTokens: number,
  totalTokens: number
): UsageSlice => ({
  occurredAt,
  modelId,
  inputTokens,
  cachedInputTokens,
  outputTokens,
  reasoningOutputTokens,
  totalTokens,
});

const makeSession = (usageSlices: UsageSlice[]) => ({
  sessionId: 'pricing-session',
  startedAt: usageSlices[0]?.occurredAt ?? new Date(0).toISOString(),
  endedAt: usageSlices.at(-1)?.occurredAt ?? new Date(0).toISOString(),
  projectPath: 'C:\\repo',
  projectName: 'repo',
  turnOutcomes: [],
  usageSlices,
  inputTokens: usageSlices.reduce((total, slice) => total + slice.inputTokens, 0),
  cachedInputTokens: usageSlices.reduce((total, slice) => total + slice.cachedInputTokens, 0),
  outputTokens: usageSlices.reduce((total, slice) => total + slice.outputTokens, 0),
  reasoningOutputTokens: usageSlices.reduce(
    (total, slice) => total + slice.reasoningOutputTokens,
    0
  ),
  totalTokens: usageSlices.reduce((total, slice) => total + slice.totalTokens, 0),
  eventCount: usageSlices.length,
  sourceFile: 'pricing-session.jsonl',
  warnings: [],
});
