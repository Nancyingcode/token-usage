/**
 * @file Electron 动效测试数据
 * @description 从合成快照启动真实应用，提供可控的后台更新和预算确认。
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import App from '../../src/renderer/App';
import { saveUsagePeriodPreference } from '../../src/renderer/utils/usagePeriodPreference';
import { evaluateBudgets } from '../../src/shared/budgetEvaluation';
import type { BudgetPolicy, ModelPricingEntry } from '../../src/shared/budgetTypes';
import { formatLocalDateKey } from '../../src/shared/calendarDate';
import { evaluateCostOptimization } from '../../src/shared/costOptimizationEvaluation';
import { rebuildCostOptimizationIndex } from '../../src/shared/costOptimizationIndex';
import { DEFAULT_COST_OPTIMIZATION_SETTINGS } from '../../src/shared/costOptimizationValidation';
import type {
  CostOptimizationQuery,
  CostOptimizationSnapshot,
} from '../../src/shared/costOptimizationTypes';
import { resolveRendererLocale } from '../../src/renderer/i18n';
import {
  getThemeColorScheme,
  isThemeId,
  resolveThemePreference,
  type ThemePreference,
} from '../../src/shared/theme';
import { buildUsageSummary } from '../../src/shared/usageMath';
import type { UsagePeriod, UsageScanResult, UsageSession } from '../../src/shared/usageTypes';
import { createTestI18n } from '../helpers/renderWithI18n';
import { SNAPSHOT as COST_SNAPSHOT } from '../helpers/costOptimizationFixtures';

const params = new URLSearchParams(window.location.search);
const resultsScenario = params.get('scenario') === 'results';
const workspaceScenario = params.get('scenario') === 'workspaces';
const locale = resolveRendererLocale(params.get('locale') ?? undefined);
const requestedTheme = params.get('theme');
const theme = isThemeId(requestedTheme) ? requestedTheme : 'mint-light';
const i18n = createTestI18n(locale);
document.documentElement.lang = locale;
document.documentElement.dataset.theme = theme;
saveUsagePeriodPreference('week', window.localStorage);

const now = new Date();
const today = formatLocalDateKey(now);
const dateBefore = (days: number): Date => {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - days);
  return date;
};
const modelId = workspaceScenario ? 'codex-preview-2026-11-18' : 'motion-test';
const economyModelId = 'gpt-1.0-fixture-mini';
const sessionsDir = 'C:\\synthetic-motion-fixture';
const defaultProjectName = 'Synthetic project';
const resultProjectNames = Array.from(
  { length: 8 },
  (_, index) => `Fixture project ${String.fromCharCode('A'.charCodeAt(0) + index)}`
);
const projectPath = (name: string): string => `${sessionsDir}\\${name}`;
const makeSession = (
  id: string,
  daysAgo: number,
  tokens: number,
  projectName = defaultProjectName
): UsageSession => {
  const startedAt = dateBefore(daysAgo).toISOString();
  const usage = {
    inputTokens: tokens,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningOutputTokens: 0,
    totalTokens: tokens,
  };
  return {
    ...usage,
    sessionId: id,
    threadName: id,
    startedAt,
    endedAt: startedAt,
    projectPath: projectName === defaultProjectName ? sessionsDir : projectPath(projectName),
    projectName,
    usageSlices: [{ ...usage, occurredAt: startedAt, modelId }],
    turnOutcomes: [],
    reasoningEfforts: [
      { modelId, effort: 'ultra', turnCount: 1, totalTokens: tokens, reasoningOutputTokens: 0 },
    ],
    speedHistory: [
      { serviceTier: 'default', occurredAt: startedAt },
      { serviceTier: 'priority', occurredAt: startedAt },
    ],
    speedUsage: {
      tokens: { standard: 0, fast: tokens, ultrafast: 0, unknown: 0 },
      turns: { standard: 0, fast: 1, ultrafast: 0, unknown: 0 },
    },
    sourceFile: `${id}.jsonl`,
    eventCount: 1,
    warnings: [],
  };
};
const makeResult = (sessions: UsageSession[]): UsageScanResult => ({
  sessionsDir,
  scannedAt: `${today}T12:00:00.000Z`,
  summary: buildUsageSummary(sessions),
  warnings: [],
});
const standardSessions = [
  makeSession('recent', 0, 800),
  makeSession('week', 3, 240),
  makeSession('month', 12, 1_800),
];
const resultSessions = Array.from({ length: 30 }, (_, index) => {
  const projectIndex = index % resultProjectNames.length;
  const label = String(index + 1).padStart(2, '0');
  return makeSession(
    `Fixture session ${label}`,
    0,
    (resultProjectNames.length - projectIndex) * 100,
    resultProjectNames[projectIndex]
  );
});
const makeOverviewSessions = (): UsageSession[] =>
  [
    { daysAgo: 0, tokens: 22_589_102, project: 'token-usage' },
    { daysAgo: 0, tokens: 8_342_615, project: 'comics-reader' },
    { daysAgo: 1, tokens: 14_768_040, project: 'token-usage' },
    { daysAgo: 1, tokens: 6_874_316, project: 'quiz-desktop' },
    { daysAgo: 2, tokens: 3_118_560, project: 'token-usage' },
    { daysAgo: 3, tokens: 9_652_148, project: 'comics-reader' },
    { daysAgo: 4, tokens: 1_264_832, project: 'token-usage' },
  ].map(({ daysAgo, tokens, project }, index) => {
    const session = makeSession(`overview-${index}`, daysAgo, tokens, project);
    const outputTokens = Math.round(tokens * 0.036);
    const inputTokens = tokens - outputTokens;
    const usage = {
      inputTokens,
      outputTokens,
      cachedInputTokens: Math.round(inputTokens * 0.67),
      reasoningOutputTokens: Math.round(outputTokens * 0.26),
    };
    return {
      ...session,
      ...usage,
      usageSlices: session.usageSlices.map((slice) => ({ ...slice, ...usage })),
    };
  });
const makeWorkspaceSessions = (): UsageSession[] =>
  Array.from({ length: 35 }, (_, day) => {
    const totals = [2_600_000, 590_000, 1_240_000, 870_000, 930_000, 640_000, 770_000];
    const total = totals[day % totals.length];
    const session = makeSession(
      `review-${day}`,
      day,
      total,
      day % 3 ? 'token-usage' : 'comics-reader'
    );
    const time = dateBefore(day);
    time.setHours(day === 0 ? 0 : day % 2 ? 10 : 15);
    const occurredAt = time.toISOString();
    const inputTokens = Math.round(total * 0.9);
    const usage = {
      inputTokens,
      cachedInputTokens: Math.round(inputTokens * (0.78 - (day % 5) * 0.06)),
      outputTokens: total - inputTokens,
      reasoningOutputTokens: 0,
    };
    return {
      ...session,
      ...usage,
      startedAt: occurredAt,
      endedAt: occurredAt,
      usageSlices: [
        {
          ...usage,
          totalTokens: total,
          occurredAt,
          modelId: day === 5 ? 'fixture-preview' : modelId,
        },
      ],
      turnOutcomes: Array.from({ length: 10 }, (_, turn) => ({
        turnId: `${day}-${turn}`,
        occurredAt,
        status: day === 3 && turn === 0 ? 'failed' : 'completed',
      })),
    };
  });
const sessions = workspaceScenario
  ? makeWorkspaceSessions()
  : params.get('scenario') === 'overview-week'
    ? makeOverviewSessions()
    : resultsScenario
      ? resultSessions
      : standardSessions;
const policy: BudgetPolicy = {
  id: 'synthetic-policy',
  scope: 'global',
  period: 'month',
  modelTarget: { kind: 'all' },
  tokenLimit: 10_000,
  createdAt: now.toISOString(),
  updatedAt: now.toISOString(),
};
const pricing: ModelPricingEntry[] = [
  {
    modelId,
    aliases: [],
    inputUsdPerMillion: 10,
    cachedInputUsdPerMillion: 5,
    outputUsdPerMillion: 20,
    effectiveAt: '2026-01-01',
    sourceKind: 'built-in',
  },
];
const workspacePolicies: BudgetPolicy[] = [
  { ...policy, period: 'day', tokenLimit: 3_000_000 },
  {
    ...policy,
    id: 'review-project',
    period: 'week',
    scope: 'project',
    projectPath: projectPath('comics-reader'),
    tokenLimit: 2_000_000,
  },
];
const workspacePricing = [
  ...pricing,
  {
    ...pricing[0],
    modelId: economyModelId,
    inputUsdPerMillion: 4,
    cachedInputUsdPerMillion: 2,
    outputUsdPerMillion: 8,
  },
];
const budgetSnapshot = (policies: BudgetPolicy[]) =>
  evaluateBudgets({
    sessions,
    dataState: 'fresh',
    policies,
    pricing: workspaceScenario ? workspacePricing : pricing,
    thresholds: { warningPercent: 80, criticalPercent: 90 },
    now,
  });
const workspaceIndex = workspaceScenario
  ? rebuildCostOptimizationIndex(
      sessionsDir,
      sessions.map((session) => ({
        session,
        sourceFile: session.sourceFile,
        fingerprint: session.sessionId,
      })),
      now
    )
  : undefined;

let result = makeResult(sessions);
let usageListener: ((next: UsageScanResult) => void) | undefined;
let costListener: ((next: CostOptimizationSnapshot) => void) | undefined;
let deletedPolicies = 0;
const subscribeToNothing = () => () => undefined;
const requests: Array<{
  query: CostOptimizationQuery;
  resolve: (snapshot: CostOptimizationSnapshot) => void;
  reject: (error: Error) => void;
}> = [];
const findCostRequest = (name: string, period: UsagePeriod) =>
  requests.findIndex(
    ({ query }) => query.projectPath === projectPath(name) && query.period === period
  );

Object.defineProperty(window, 'codexUsage', {
  value: {
    startUsageUpdates: async () => usageListener?.(result),
    scan: async () => result,
    onUsageUpdated: (listener: (next: UsageScanResult) => void) => {
      usageListener = listener;
      return () => {
        usageListener = undefined;
      };
    },
    window: { getState: async () => ({ isMaximized: false }), onStateChanged: subscribeToNothing },
    compressedData: {
      getStatus: async () => ({
        sessionsDir,
        phase: 'idle',
        unimportedCount: 0,
        discoveredCount: 0,
      }),
      onUpdated: subscribeToNothing,
    },
    theme: {
      get: async () => ({
        preference: workspaceScenario && theme === 'mint-light' ? 'system' : theme,
        resolvedTheme: theme,
      }),
      set: async (preference: ThemePreference) => ({
        preference,
        resolvedTheme: resolveThemePreference(preference, getThemeColorScheme(theme) === 'dark'),
      }),
      onUpdated: subscribeToNothing,
    },
    dataPath: {
      get: async () => ({ sessionsDir, defaultSessionsDir: sessionsDir, usingDefault: true }),
    },
    appUpdate: {
      get: async () => ({ revision: 1, phase: 'up-to-date', currentVersion: '0.1.0' }),
      onUpdated: subscribeToNothing,
    },
    budgets: {
      getSnapshot: async () => budgetSnapshot(workspaceScenario ? workspacePolicies : [policy]),
      onUpdated: subscribeToNothing,
      onNavigate: subscribeToNothing,
      deletePolicy: async () => {
        deletedPolicies += 1;
        return budgetSnapshot([]);
      },
    },
    costOptimization: {
      getSnapshot: (query: CostOptimizationQuery): Promise<CostOptimizationSnapshot> => {
        if (workspaceIndex) {
          return Promise.resolve(
            evaluateCostOptimization({
              index: workspaceIndex,
              query,
              settings: {
                ...DEFAULT_COST_OPTIMIZATION_SETTINGS,
                candidateModelIds: [economyModelId],
              },
              pricing: workspacePricing,
              budgets: budgetSnapshot(workspacePolicies).statuses,
              now,
              dataState: 'fresh',
              warnings: [],
              cacheStats: { upsertedSources: 0, removedSources: 0, reusedSources: sessions.length },
            })
          );
        }
        if (!resultsScenario || !query.projectPath) {
          return Promise.resolve({ ...COST_SNAPSHOT, query });
        }
        return new Promise((resolve, reject) => requests.push({ query, resolve, reject }));
      },
      onUpdated: (listener: typeof costListener) => {
        costListener = listener;
        return () => {
          costListener = undefined;
        };
      },
    },
  },
});

const motionStarts: Array<{
  name: string;
  target: string | null;
  pseudoElement: string;
  duration: string;
  delay: string;
}> = [];
document.addEventListener('animationstart', (event) => {
  if (!(event.target instanceof Element)) {
    return;
  }
  const style = getComputedStyle(event.target, event.pseudoElement || null);
  motionStarts.push({
    name: event.animationName,
    target: event.target.getAttribute('class'),
    pseudoElement: event.pseudoElement,
    duration: style.animationDuration,
    delay: style.animationDelay,
  });
});
document.addEventListener('transitionrun', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  const isTrendOpacity =
    event.propertyName === 'opacity' && target.classList.contains('trend-range-enter');
  if (!isTrendOpacity) {
    return;
  }
  const style = getComputedStyle(target);
  motionStarts.push({
    name: 'trend-range-enter',
    target: target.getAttribute('class'),
    pseudoElement: event.pseudoElement,
    duration: style.transitionDuration,
    delay: style.transitionDelay,
  });
});

Object.defineProperty(window, 'motionFixture', {
  value: {
    today,
    yesterday: formatLocalDateKey(dateBefore(1)),
    motionStarts,
    labels: {
      overview: i18n.t('navigation.overview'),
      sessions: i18n.t('navigation.sessions'),
      projects: i18n.t('navigation.tools'),
      performance: i18n.t('navigation.performance'),
      settings: i18n.t('navigation.wrapped'),
      budgets: i18n.t('navigation.budgets'),
      costOptimization: i18n.t('navigation.costOptimization'),
    },
    getDeletedPolicies: () => deletedPolicies,
    publishUsage: () => {
      result = makeResult([...sessions, makeSession('pushed', 0, 2_400)]);
      usageListener?.(result);
    },
    resultProjectNames,
    publishProjectChange: (change: 'add' | 'reorder' | 'remove') => {
      const firstProject = resultProjectNames[0];
      const existing = result.summary.sessions;
      const next =
        change === 'add'
          ? [...existing, makeSession('Fixture added session', 0, 20, 'Fixture project I')]
          : existing.flatMap((session) => {
              if (session.projectName !== firstProject) {
                return [session];
              }
              return change === 'reorder'
                ? [makeSession(session.sessionId, 0, 1, firstProject)]
                : [];
            });
      result = makeResult(next);
      usageListener?.(result);
    },
    hasCostRequest: (name: string, period: UsagePeriod) => findCostRequest(name, period) >= 0,
    settleCostRequest: (name: string, period: UsagePeriod, outcome: number | string) => {
      const index = findCostRequest(name, period);
      if (index < 0) {
        throw new Error('No matching synthetic cost request.');
      }
      const [request] = requests.splice(index, 1);
      if (typeof outcome === 'string') {
        request.reject(new Error(outcome));
      } else {
        request.resolve({ ...COST_SNAPSHOT, query: request.query, currentCostUsd: outcome });
      }
    },
    publishCost: (name: string, period: UsagePeriod, currentCostUsd: number) => {
      const query = { period, projectPath: projectPath(name) };
      costListener?.({ ...COST_SNAPSHOT, query, currentCostUsd });
    },
  },
});

const container = document.getElementById('root');
if (!container) {
  throw new Error('Missing motion fixture root.');
}
createRoot(container).render(
  <I18nextProvider i18n={i18n}>
    <App />
  </I18nextProvider>
);
