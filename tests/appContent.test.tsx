import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import AppContent, { type AppContentViews } from '../src/renderer/components/AppContent';
import BudgetsView from '../src/renderer/components/BudgetsView';
import CostOptimizationView from '../src/renderer/components/CostOptimizationView';
import PerformanceView from '../src/renderer/components/PerformanceView';
import ProjectsView from '../src/renderer/components/ProjectsView';
import SessionsView from '../src/renderer/components/SessionsView';
import SettingsView from '../src/renderer/components/SettingsView';
import type { BudgetActions } from '../src/renderer/hooks/useBudgetSnapshot';
import type { AppContentModel } from '../src/renderer/utils/appContentModel';
import type { BudgetSnapshot } from '../src/shared/budgetTypes';
import { formatLocalDateKey } from '../src/shared/calendarDate';
import { buildUsageSummary } from '../src/shared/usageMath';
import type { UsageScanResult, UsageSession } from '../src/shared/usageTypes';
import { makeDiagnosisSummary } from './helpers/sessionDiagnosisFixtures';
import { renderWithI18n } from './helpers/renderWithI18n';

const SESSION: UsageSession = {
  sessionId: 'session-1',
  startedAt: '2026-07-19T08:00:00.000Z',
  endedAt: '2026-07-19T08:10:00.000Z',
  projectPath: 'C:\\repo',
  projectName: 'repo',
  turnOutcomes: [],
  usageSlices: [],
  inputTokens: 10,
  cachedInputTokens: 2,
  outputTokens: 4,
  reasoningOutputTokens: 1,
  totalTokens: 15,
  eventCount: 1,
  sourceFile: 'session-1.jsonl',
  warnings: [],
};

const SUMMARY = buildUsageSummary([SESSION]);
const RESULT: UsageScanResult = {
  sessionsDir: 'C:\\Users\\tester\\.codex\\sessions',
  scannedAt: '2026-07-19T08:15:00.000Z',
  summary: SUMMARY,
  warnings: [],
};
const FRESHNESS = { refreshing: false, staleReason: null };
const EAGER_VIEWS: AppContentViews = {
  BudgetsView,
  CostOptimizationView,
  PerformanceView,
  ProjectsView,
  SessionsView,
  SettingsView,
};

const makeBudgetSnapshot = (
  unknownModelPricing?: BudgetSnapshot['unknownModelPricing']
): BudgetSnapshot => ({
  generatedAt: '2026-08-03T00:00:00.000Z',
  dataState: 'fresh',
  thresholds: { warningPercent: 80, criticalPercent: 100 },
  statuses: [],
  alerts: [],
  summary: { warningCount: 0, overCount: 0, unpricedModelCount: 0 },
  pricing: [],
  ...(unknownModelPricing ? { unknownModelPricing } : {}),
  unpricedModels: [],
});

const BUDGET_ACTIONS: BudgetActions = {
  savePolicy: vi.fn(async () => makeBudgetSnapshot()),
  deletePolicy: vi.fn(async () => makeBudgetSnapshot()),
  updateThresholds: vi.fn(async () => makeBudgetSnapshot()),
  savePricingOverride: vi.fn(async () => makeBudgetSnapshot()),
  resetPricingOverride: vi.fn(async () => makeBudgetSnapshot()),
  saveUnknownModelPricing: vi.fn(async () => makeBudgetSnapshot()),
  deleteUnknownModelPricing: vi.fn(async () => makeBudgetSnapshot()),
};

const STATE_CASES: Array<{ model: AppContentModel; expectedText: string }> = [
  { model: { kind: 'error', message: 'Disk unavailable' }, expectedText: 'Scan failed' },
  { model: { kind: 'loading' }, expectedText: 'Scanning local Codex sessions' },
  {
    model: { kind: 'empty', result: RESULT, freshness: FRESHNESS },
    expectedText: 'No Codex sessions found',
  },
  {
    model: { kind: 'period-empty', period: 'week', result: RESULT, freshness: FRESHNESS },
    expectedText: 'No sessions in this period',
  },
];

const renderAppContent = (model: AppContentModel): string =>
  renderWithI18n(
    <AppContent
      activeView="overview"
      period="month"
      model={model}
      onRefresh={vi.fn()}
      onProjectSelect={vi.fn()}
      selectedProjectPath={null}
      onClearProjectFilter={vi.fn()}
    />
  );

describe('AppContent', () => {
  it('renders only the available account metrics when local scanning fails', () => {
    const today = formatLocalDateKey(new Date());
    const markup = renderWithI18n(
      <AppContent
        activeView="overview"
        period="today"
        model={{ kind: 'error', message: 'Disk unavailable' }}
        accountActivity={{ lifetimeTokens: 0, days: [{ date: today, tokens: 37 }] }}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={null}
        onClearProjectFilter={vi.fn()}
      />
    );
    expect(markup).toContain('Account total (all time)');
    expect(markup).toContain('Account activity · 37 tokens');
    expect(markup).toContain('Disk unavailable');
    expect(markup).toContain('Token Usage Trend');
    expect(markup).not.toContain('Estimated cost');
  });

  it('applies the custom overview date range to account data when local usage is empty', () => {
    const range = { startDate: '2026-07-18', endDate: '2026-07-19' };
    const markup = renderWithI18n(
      <AppContent
        activeView="overview"
        period="month"
        model={{ kind: 'date-range-empty', range, result: RESULT, freshness: FRESHNESS }}
        overviewDateFilter={{ range, today: '2026-07-20' }}
        accountActivity={{
          lifetimeTokens: null,
          days: [
            { date: '2026-07-18', tokens: 17 },
            { date: '2026-07-20', tokens: 38 },
          ],
        }}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={null}
        onClearProjectFilter={vi.fn()}
      />
    );
    expect(markup).toContain('Account activity · 17 tokens');
    expect(markup).not.toContain('Account activity · 38 tokens');
    expect(markup).not.toContain('Account total (all time)');
  });

  it.each(STATE_CASES)('renders the $model.kind model', ({ model, expectedText }) => {
    const markup = renderWithI18n(
      <AppContent
        activeView="overview"
        period="month"
        model={model}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={null}
        onClearProjectFilter={vi.fn()}
      />
    );

    expect(markup).toContain(expectedText);
  });

  it('renders the selected page for a ready model', () => {
    const markup = renderWithI18n(
      <AppContent
        activeView="overview"
        period="month"
        model={{ kind: 'ready', result: RESULT, summary: SUMMARY, freshness: FRESHNESS }}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={null}
        onClearProjectFilter={vi.fn()}
      />
    );

    expect(markup).toContain('Token Usage Trend');
    expect(markup).toContain('<strong>15</strong>');
    expect(markup).not.toContain('animated-value');
  });

  it('updates the overview total cost after unknown-model fallback pricing is configured', () => {
    const sessionWithoutModelId: UsageSession = {
      ...SESSION,
      inputTokens: 1_000_000,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningOutputTokens: 0,
      totalTokens: 1_000_000,
    };
    const summary = buildUsageSummary([sessionWithoutModelId]);
    const result = { ...RESULT, summary };
    const renderOverview = (snapshot: BudgetSnapshot): string =>
      renderWithI18n(
        <AppContent
          activeView="overview"
          period="month"
          model={{ kind: 'ready', result, summary, freshness: FRESHNESS }}
          onRefresh={vi.fn()}
          onProjectSelect={vi.fn()}
          selectedProjectPath={null}
          onClearProjectFilter={vi.fn()}
          budgetModel={{ kind: 'ready', snapshot }}
        />
      );

    const beforePricing = renderOverview(makeBudgetSnapshot());
    const afterPricing = renderOverview(
      makeBudgetSnapshot({
        inputUsdPerMillion: 2,
        cachedInputUsdPerMillion: 0.5,
        outputUsdPerMillion: 10,
        updatedAt: '2026-08-03T00:00:00.000Z',
      })
    );

    expect(beforePricing).toContain('$0.00');
    expect(beforePricing).toContain('Pricing incomplete');
    expect(afterPricing).toContain('$2.00');
    expect(afterPricing).toContain('Fallback pricing applied');

    const afterPricingInChinese = renderWithI18n(
      <AppContent
        activeView="overview"
        period="month"
        model={{ kind: 'ready', result, summary, freshness: FRESHNESS }}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={null}
        onClearProjectFilter={vi.fn()}
        budgetModel={{
          kind: 'ready',
          snapshot: makeBudgetSnapshot({
            inputUsdPerMillion: 2,
            cachedInputUsdPerMillion: 0.5,
            outputUsdPerMillion: 10,
            updatedAt: '2026-08-03T00:00:00.000Z',
          }),
        }}
      />,
      'zh-CN'
    );

    expect(afterPricingInChinese).toContain('已使用兜底价格');
  });

  it('renders no markup for idle', () => {
    const markup = renderWithI18n(
      <AppContent
        activeView="overview"
        period="month"
        model={{ kind: 'idle' }}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={null}
        onClearProjectFilter={vi.fn()}
      />
    );

    expect(markup).toBe('');
  });

  it('renders budget state before usage scan errors', () => {
    const markup = renderWithI18n(
      <AppContent
        activeView="budgets"
        period="month"
        model={{ kind: 'error', message: 'Disk unavailable' }}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={null}
        onClearProjectFilter={vi.fn()}
        budgetModel={{
          kind: 'ready',
          snapshot: {
            generatedAt: '2026-07-20T00:00:00.000Z',
            dataState: 'fresh',
            thresholds: { warningPercent: 80, criticalPercent: 100 },
            statuses: [],
            alerts: [],
            summary: { warningCount: 0, overCount: 0, unpricedModelCount: 0 },
            pricing: [],
            unpricedModels: [],
          },
        }}
        budgetActions={BUDGET_ACTIONS}
        budgetTab="policies"
        views={EAGER_VIEWS}
        onBudgetTabChange={vi.fn()}
      />
    );

    expect(markup).toContain('Budget center');
    expect(markup).toContain('aria-labelledby="budget-tab-policies"');
    expect(markup).not.toContain('Scan failed');
  });

  it('keeps the budget workspace visible while its snapshot is loading', () => {
    const markup = renderWithI18n(
      <AppContent
        activeView="budgets"
        period="month"
        model={{ kind: 'error', message: 'Disk unavailable' }}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={null}
        onClearProjectFilter={vi.fn()}
        budgetModel={{ kind: 'loading' }}
        budgetActions={BUDGET_ACTIONS}
        budgetTab="overview"
        views={EAGER_VIEWS}
        onBudgetTabChange={vi.fn()}
      />
    );

    expect(markup).toContain('Budget center');
    expect(markup).toContain('Loading budgets');
    expect(markup).toContain('class="loading-skeleton"');
    expect(markup).not.toContain('Scan failed');
  });

  it('keeps the Settings page available when the usage scan fails', () => {
    const markup = renderWithI18n(
      <AppContent
        activeView="wrapped"
        period="month"
        model={{ kind: 'error', message: 'Disk unavailable' }}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={null}
        onClearProjectFilter={vi.fn()}
        dataPathSettings={{
          sessionsDir: 'D:\\Codex\\sessions',
          defaultSessionsDir: 'C:\\Users\\tester\\.codex\\sessions',
          usingDefault: false,
        }}
        onUpdateDataPath={vi.fn()}
        onResetDataPath={vi.fn()}
        views={EAGER_VIEWS}
      />
    );

    expect(markup).toContain('Sessions directory');
    expect(markup).toContain('D:\\Codex\\sessions');
    expect(markup).toContain('Disk unavailable');
    expect(markup).not.toContain('<h2>Scan failed</h2>');
  });

  it('renders state copy in Chinese', () => {
    const markup = renderWithI18n(
      <AppContent
        activeView="overview"
        period="month"
        model={{ kind: 'loading' }}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={null}
        onClearProjectFilter={vi.fn()}
        views={EAGER_VIEWS}
      />,
      'zh-CN'
    );

    expect(markup).toContain('正在扫描本地 Codex 会话');
    expect(markup).toContain('aria-label="正在扫描本地 Codex 会话"');
  });

  it('renders the interactive project donut in the Tools view', () => {
    const markup = renderWithI18n(
      <AppContent
        activeView="tools"
        period="month"
        model={{ kind: 'ready', result: RESULT, summary: SUMMARY, freshness: FRESHNESS }}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={null}
        periodDateRange={{ startDate: '2026-07-01', endDate: '2026-07-24' }}
        onClearProjectFilter={vi.fn()}
        views={EAGER_VIEWS}
      />
    );

    expect(markup).toContain('project-donut-chart');
    expect(markup).toContain('project-donut-legend');
    expect(markup).toContain('role="button"');
    expect(markup).toContain('project-summary-grid');
    expect(markup).toContain('project-table');
    expect(markup).toContain('Jul 1 – Jul 24');
  });

  it('passes the active project filter to Sessions', () => {
    const markup = renderWithI18n(
      <AppContent
        activeView="sessions"
        period="month"
        model={{ kind: 'ready', result: RESULT, summary: SUMMARY, freshness: FRESHNESS }}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={'C:\\repo'}
        periodDateRange={{ startDate: '2026-07-01', endDate: '2026-07-24' }}
        onClearProjectFilter={vi.fn()}
        views={EAGER_VIEWS}
      />
    );

    expect(markup).toContain('Project: repo');
    expect(markup).toContain('Jul 1 – Jul 24');
  });

  it('renders a diagnosis entry for a matching session source', () => {
    const markup = renderWithI18n(
      <AppContent
        activeView="sessions"
        period="month"
        model={{ kind: 'ready', result: RESULT, summary: SUMMARY, freshness: FRESHNESS }}
        onRefresh={vi.fn()}
        onProjectSelect={vi.fn()}
        selectedProjectPath={null}
        onClearProjectFilter={vi.fn()}
        globalDiagnostics={[
          makeDiagnosisSummary('session-1', {
            sourceFile: 'session-1.jsonl',
          }),
        ]}
        onDiagnosisOpen={vi.fn()}
        views={EAGER_VIEWS}
      />
    );

    expect(markup).toContain('Open diagnosis: Input footprint growth');
  });

  it('renders a structural skeleton only for the initial load', () => {
    const markup = renderAppContent({ kind: 'loading' });

    expect(markup).toContain('class="loading-skeleton"');
    expect(markup).toContain('aria-busy="true"');
  });

  it('keeps ready content visible with a retry action when data is stale', () => {
    const markup = renderAppContent({
      kind: 'ready',
      result: RESULT,
      summary: SUMMARY,
      freshness: { refreshing: false, staleReason: 'Disk unavailable' },
    });

    expect(markup).toContain('Token Usage Trend');
    expect(markup).toContain('Showing previous data');
    expect(markup).toContain('Disk unavailable');
    expect(markup).toContain('Retry scan');
  });
});
