/**
 * @file 模型价格与成本计算
 * @description
 * 合并默认价格和用户覆盖项，并按模型、会话及日期计算可追溯的成本估算。
 */
import type {
  CachedInputPricingRates,
  CostEstimate,
  DailyCostEstimate,
  ModelPricingEntry,
  ModelPricingOverride,
  UnknownModelPricing,
  UnknownModelPricingInput,
} from './budgetTypes';
import type { UsageSession, UsageSlice, UsageSummary } from './usageTypes';
import {
  evaluateConditionalUsage,
  type ConditionalCostBreakdown,
  type ConditionalCostResult,
} from './conditionalPricing';
import type { PriceableUsage, ConditionalPricingFields } from './conditionalPricingTypes';

const UNKNOWN_MODEL_ID = 'Unknown model';
const DATE_PART_LENGTH = 2;
const UTC_MILLISECOND_HOUR = /^(\d{4}-\d{2}-\d{2}T\d{2}):[0-5]\d:[0-5]\d\.\d{3}Z$/u;

export interface PricingContext {
  pricingById: Map<string, ModelPricingEntry>;
  unknownModelPricing?: UnknownModelPricingInput;
}

export type UsagePricingResult =
  | ({
      kind: 'exact' | 'partial';
      costUsd: number;
      pricing: ModelPricingEntry;
    } & ConditionalCostResult)
  | { kind: 'assumed'; costUsd: number; pricing: UnknownModelPricingInput }
  | { kind: 'unpriced'; costUsd: 0 };

export type UsageCostBreakdown = ConditionalCostBreakdown;

export const getPricingSignature = (
  pricing: ModelPricingEntry[],
  unknownModelPricing?: UnknownModelPricing
): string => JSON.stringify([pricing, unknownModelPricing ?? null]);

export const normalizeModelId = (modelId: string): string => {
  const trimmed = modelId.trim();
  // 常见模型名只含 ASCII，逐请求匹配可省去区域转换；自定义别名保留原有的英文大小写规则。
  return /\P{ASCII}/u.test(trimmed) ? trimmed.toLocaleLowerCase('en-US') : trimmed.toLowerCase();
};

const toOverrideEntry = (
  override: ModelPricingOverride,
  base?: ModelPricingEntry
): ModelPricingEntry => {
  const { updatedAt, ...pricing } = override;

  return {
    modelId: pricing.modelId,
    aliases: [...pricing.aliases],
    inputUsdPerMillion: pricing.inputUsdPerMillion,
    cachedInputUsdPerMillion: pricing.cachedInputUsdPerMillion,
    outputUsdPerMillion: pricing.outputUsdPerMillion,
    ...(pricing.useCatalogConditions ? { useCatalogConditions: true } : {}),
    effectiveAt: updatedAt,
    sourceKind: 'override',
    ...(!override.useCatalogConditions ? { manualFlat: true } : {}),
    ...(base?.sourceUrl ? { sourceUrl: base.sourceUrl } : {}),
    ...(base?.conditions ? { availableConditions: base.conditions } : {}),
    ...(override.useCatalogConditions
      ? base?.conditions
        ? { conditions: base.conditions }
        : { rulesStatus: 'unavailable' as const }
      : {}),
  };
};

export const mergeModelPricing = (
  defaults: ModelPricingEntry[],
  overrides: ModelPricingOverride[]
): ModelPricingEntry[] => {
  const overridesById = new Map(
    overrides.map((override) => [normalizeModelId(override.modelId), override])
  );
  const defaultIds = new Set(defaults.map(({ modelId }) => normalizeModelId(modelId)));
  const mergedDefaults = defaults.map((entry) => {
    const override = overridesById.get(normalizeModelId(entry.modelId));
    return override ? toOverrideEntry(override, entry) : entry;
  });
  const customEntries = overrides
    .filter(({ modelId }) => !defaultIds.has(normalizeModelId(modelId)))
    .map((override) => toOverrideEntry(override));

  return [...mergedDefaults, ...customEntries];
};

const buildPricingIndex = (pricingEntries: ModelPricingEntry[]): Map<string, ModelPricingEntry> => {
  const index = new Map<string, ModelPricingEntry>();

  // 用户显式指定的别名必须优先于目录更新新增的同名模型，不能因目录顺序改变估算假设。
  const orderedEntries = [
    ...pricingEntries.filter((entry) => entry.sourceKind !== 'override'),
    ...pricingEntries.filter((entry) => entry.sourceKind === 'override'),
  ];
  orderedEntries.forEach((entry) => {
    [entry.modelId, ...entry.aliases].forEach((modelId) => {
      const normalizedModelId = normalizeModelId(modelId);

      if (normalizedModelId) {
        index.set(normalizedModelId, entry);
      }
    });
  });

  return index;
};

export const createPricingContext = (
  pricingEntries: ModelPricingEntry[],
  unknownModelPricing?: UnknownModelPricingInput
): PricingContext => ({
  pricingById: buildPricingIndex(pricingEntries),
  ...(unknownModelPricing ? { unknownModelPricing } : {}),
});

const requireCompleteCost = (
  usage: PriceableUsage,
  pricing: CachedInputPricingRates & ConditionalPricingFields
): ConditionalCostResult => {
  const result = evaluateConditionalUsage(usage, pricing);
  // 数值入口无法携带未计价证据；需要已知部分费用的调用方必须使用结构化结果。
  if (result.unpricedTokens > 0) {
    throw new TypeError('Incomplete pricing requires a structured cost result.');
  }
  return result;
};

export const calculateUsageCostBreakdown = (
  usage: PriceableUsage,
  pricing: CachedInputPricingRates & ConditionalPricingFields
): UsageCostBreakdown => requireCompleteCost(usage, pricing).breakdown;

export const calculateUsageCost = (
  usage: PriceableUsage,
  pricing: CachedInputPricingRates & ConditionalPricingFields
): number => requireCompleteCost(usage, pricing).costUsd;

export const priceTokenUsage = (
  usage: PriceableUsage,
  modelId: string | undefined,
  context: PricingContext
): UsagePricingResult => {
  const trimmedModelId = modelId?.trim();

  if (trimmedModelId) {
    const pricing = context.pricingById.get(normalizeModelId(trimmedModelId));
    if (!pricing) {
      return { kind: 'unpriced', costUsd: 0 };
    }
    const result = evaluateConditionalUsage(usage, pricing);
    return { kind: result.unpricedTokens > 0 ? 'partial' : 'exact', ...result, pricing };
  }

  return context.unknownModelPricing
    ? {
        kind: 'assumed',
        costUsd: calculateUsageCost(usage, context.unknownModelPricing),
        pricing: context.unknownModelPricing,
      }
    : { kind: 'unpriced', costUsd: 0 };
};

const appendUniqueModelId = (modelIds: string[], modelId: string | undefined): void => {
  const displayModelId = modelId?.trim() || UNKNOWN_MODEL_ID;
  const normalizedModelId = normalizeModelId(displayModelId);
  const modelIsKnown = modelIds.some(
    (existingModelId) => normalizeModelId(existingModelId) === normalizedModelId
  );

  if (!modelIsKnown) modelIds.push(displayModelId);
};

export const calculateEstimatedCost = (
  slices: UsageSlice[],
  pricingEntries: ModelPricingEntry[],
  unknownModelPricing?: UnknownModelPricing
): CostEstimate => {
  const context = createPricingContext(pricingEntries, unknownModelPricing);
  return calculateEstimatedCostWithContext(slices, context);
};

// 总计和每个日期独占本次调用创建的累计值，逐条更新可避免为每条用量复制对象与问题列表。
const createCostAccumulator = () => {
  const estimate: CostEstimate = {
    pricedCostUsd: 0,
    assumedCostUsd: 0,
    assumedTokens: 0,
    unpricedTokens: 0,
    unpricedModelIds: [],
  };

  const add = (
    slice: UsageSlice,
    pricingResult: UsagePricingResult | ConditionalCostResult
  ): void => {
    if ('kind' in pricingResult && pricingResult.kind === 'unpriced') {
      estimate.unpricedTokens += slice.totalTokens;
      appendUniqueModelId(estimate.unpricedModelIds, slice.modelId);
      return;
    }

    estimate.pricedCostUsd += pricingResult.costUsd;
    if ('kind' in pricingResult && pricingResult.kind === 'assumed') {
      estimate.assumedCostUsd += pricingResult.costUsd;
      estimate.assumedTokens += slice.totalTokens;
      return;
    }

    if (pricingResult.unpricedTokens > 0) {
      estimate.unpricedTokens += pricingResult.unpricedTokens;
      appendUniqueModelId(estimate.unpricedModelIds, slice.modelId);
    }
    if (pricingResult.conditionAssumedTokens > 0) {
      estimate.conditionAssumedTokens =
        (estimate.conditionAssumedTokens ?? 0) + pricingResult.conditionAssumedTokens;
      estimate.conditionAssumedCostUsd =
        (estimate.conditionAssumedCostUsd ?? 0) + pricingResult.conditionAssumedCostUsd;
    }
    if (pricingResult.issues.length > 0) {
      const issues = (estimate.pricingIssues ??= []);
      for (const issue of pricingResult.issues) {
        if (!issues.includes(issue)) issues.push(issue);
      }
    }
  };

  return { estimate, add };
};

const calculateEstimatedCostWithContext = (
  slices: UsageSlice[],
  context: PricingContext
): CostEstimate => {
  const total = createCostAccumulator();
  for (const slice of slices) {
    total.add(slice, priceTokenUsage(slice, slice.modelId, context));
  }
  return total.estimate;
};

export const getSessionUsageSlices = (session: UsageSession): UsageSlice[] => {
  if (session.usageSlices.length > 0) {
    return session.usageSlices;
  }

  return session.totalTokens > 0
    ? [
        {
          occurredAt: session.endedAt,
          inputTokens: session.inputTokens,
          cachedInputTokens: session.cachedInputTokens,
          outputTokens: session.outputTokens,
          reasoningOutputTokens: session.reasoningOutputTokens,
          totalTokens: session.totalTokens,
        },
      ]
    : [];
};

export const getSummaryCostEstimate = (
  summary: UsageSummary,
  pricingEntries: ModelPricingEntry[],
  unknownModelPricing?: UnknownModelPricing
): CostEstimate =>
  calculateEstimatedCost(
    summary.sessions.flatMap(getSessionUsageSlices),
    pricingEntries,
    unknownModelPricing
  );

const toLocalDateKey = (date: Date): string | undefined => {
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }

  const month = String(date.getMonth() + 1).padStart(DATE_PART_LENGTH, '0');
  const day = String(date.getDate()).padStart(DATE_PART_LENGTH, '0');

  return `${date.getFullYear()}-${month}-${day}`;
};

const createOverviewDateLookup = () => {
  let previousUtcHour: string | undefined;
  let previousLocalDate: string | undefined;
  return (timestamp: string): string | undefined => {
    const utcHour = UTC_MILLISECOND_HOUR.exec(timestamp)?.[1];
    if (utcHour && utcHour === previousUtcHour && previousLocalDate) return previousLocalDate;

    const date = new Date(timestamp);
    const localDate = toLocalDateKey(date);
    if (utcHour && utcHour !== previousUtcHour && localDate && timestamp === date.toISOString()) {
      const start = new Date(`${utcHour}:00:00.000Z`);
      const end = new Date(`${utcHour}:59:59.999Z`);
      previousUtcHour = utcHour;
      // 切片常连续落在同一 UTC 小时。遇到本地跨日或时区偏移变化时，仍逐条取本地日期。
      previousLocalDate =
        start.getDate() === end.getDate() && start.getTimezoneOffset() === end.getTimezoneOffset()
          ? localDate
          : undefined;
    }
    return localDate;
  };
};

export const buildDailyCostEstimates = (
  sessions: UsageSession[],
  pricingEntries: ModelPricingEntry[],
  unknownModelPricing?: UnknownModelPricing
): DailyCostEstimate[] => {
  const slicesByDate = new Map<string, UsageSlice[]>();
  // 同一次汇总使用相同价格快照；索引仅在本次调用内复用，下一次调用重新读取价格。
  const context = createPricingContext(pricingEntries, unknownModelPricing);

  sessions.flatMap(getSessionUsageSlices).forEach((slice) => {
    const date = toLocalDateKey(new Date(slice.occurredAt));

    if (!date) {
      return;
    }

    const dateSlices = slicesByDate.get(date) ?? [];
    dateSlices.push(slice);
    slicesByDate.set(date, dateSlices);
  });

  return [...slicesByDate.entries()]
    .sort(([firstDate], [secondDate]) => firstDate.localeCompare(secondDate))
    .map(([date, slices]) => ({
      date,
      ...calculateEstimatedCostWithContext(slices, context),
    }));
};

export const buildOverviewCostEstimates = (
  sessions: UsageSession[],
  pricingEntries: ModelPricingEntry[],
  unknownModelPricing?: UnknownModelPricing,
  getSessionCostDate?: (session: UsageSession) => string | undefined
): { totalCost: CostEstimate; dailyCosts: Map<string, CostEstimate> } => {
  const context = createPricingContext(pricingEntries, unknownModelPricing);
  const total = createCostAccumulator();
  const days = new Map<string, ReturnType<typeof createCostAccumulator>>();
  const getSliceDate = createOverviewDateLookup();

  // 每条用量只执行一次条件计价，分别按原始顺序累加，保持总计和每日金额的浮点求和顺序。
  for (const session of sessions) {
    // 自定义日期按会话开始日筛选，跨午夜片段的费用也随整场会话归入同一日期段。
    const sessionCostDate = getSessionCostDate?.(session);
    for (const slice of getSessionUsageSlices(session)) {
      // 原始模型名命中本次价格索引时直接累计条件计价结果；其他拼写和缺失模型沿用完整匹配规则。
      const pricing = slice.modelId && context.pricingById.get(slice.modelId);
      const result = pricing
        ? evaluateConditionalUsage(slice, pricing)
        : priceTokenUsage(slice, slice.modelId, context);
      total.add(slice, result);
      const date = getSessionCostDate ? sessionCostDate : getSliceDate(slice.occurredAt);
      // 无效日期仍计入总费用，但不能归属到任何自然日。
      if (date) {
        let day = days.get(date);
        if (!day) {
          day = createCostAccumulator();
          days.set(date, day);
        }
        day.add(slice, result);
      }
    }
  }

  return {
    totalCost: total.estimate,
    dailyCosts: new Map([...days].map(([date, day]) => [date, day.estimate])),
  };
};
