// @vitest-environment jsdom
/**
 * @file Overview trend and activity tests
 * @description Verifies overview pricing, trend geometry, and accessible calendar interaction.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import * as pricingCalculations from '../src/shared/pricing';
import * as conditionalPricing from '../src/shared/conditionalPricing';
import Overview, {
  buildOverviewMotionKey,
  buildTrendPoints,
} from '../src/renderer/components/Overview';
import type { CostEstimate, ModelPricingEntry } from '../src/shared/budgetTypes';
import { buildUsageSummary } from '../src/shared/usageMath';
import type { UsageDay, UsageSession, UsageSummary } from '../src/shared/usageTypes';
import { createTestI18n, renderWithI18n } from './helpers/renderWithI18n';

describe('buildTrendPoints', () => {
  it('prices each slice once for both the total and daily trend', () => {
    const evaluate = vi.spyOn(conditionalPricing, 'evaluateConditionalUsage');
    try {
      renderWithI18n(
        <Overview
          summary={buildUsageSummary([PRICED_SESSION])}
          pricing={PRICING}
          period="month"
          scannedAt="2026-07-20T12:00:00.000Z"
        />
      );
      expect(evaluate).toHaveBeenCalledTimes(PRICED_SESSION.usageSlices.length);
    } finally {
      evaluate.mockRestore();
    }
  });
  it('reuses overview costs until sessions or pricing inputs change', () => {
    const calculate = vi.spyOn(pricingCalculations, 'buildOverviewCostEstimates');
    const i18n = createTestI18n('en');
    let props: React.ComponentProps<typeof Overview> & { summary: UsageSummary } = {
      summary: buildUsageSummary([PRICED_SESSION]),
      pricing: PRICING,
      period: 'month',
      scannedAt: '2026-07-20T12:00:00.000Z',
    };
    const view = () => (
      <I18nextProvider i18n={i18n}>
        <Overview {...props} />
      </I18nextProvider>
    );
    try {
      const { rerender } = render(view());
      expect(calculate).toHaveBeenCalledTimes(1);

      props = { ...props, scannedAt: '2026-07-21T12:00:00.000Z' };
      rerender(view());
      expect(calculate).toHaveBeenCalledTimes(1);

      props = { ...props, summary: { ...props.summary } };
      rerender(view());
      expect(calculate).toHaveBeenCalledTimes(1);

      props = { ...props, summary: buildUsageSummary([PRICED_SESSION, UNKNOWN_SESSION]) };
      rerender(view());
      expect(calculate).toHaveBeenCalledTimes(2);

      props = { ...props, pricing: [{ ...PRICING[0], inputUsdPerMillion: 4 }] };
      rerender(view());
      expect(calculate).toHaveBeenCalledTimes(3);

      props = {
        ...props,
        unknownModelPricing: {
          inputUsdPerMillion: 2,
          cachedInputUsdPerMillion: 0.5,
          outputUsdPerMillion: 10,
          updatedAt: '2026-07-21T12:00:00.000Z',
        },
      };
      rerender(view());
      expect(calculate).toHaveBeenCalledTimes(4);
      expect(calculate).toHaveBeenLastCalledWith(
        props.summary.sessions,
        props.pricing,
        props.unknownModelPricing
      );

      props = { ...props, unknownModelPricing: undefined };
      rerender(view());
      expect(calculate).toHaveBeenCalledTimes(5);
    } finally {
      calculate.mockRestore();
    }
  });

  it('reuses activity date formatters across cells and hover updates', () => {
    const DateFormatter = Intl.DateTimeFormat;
    const dates = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (locales, options) {
      return new DateFormatter(locales, options);
    });
    try {
      render(
        <I18nextProvider i18n={createTestI18n('en')}>
          <Overview
            summary={buildUsageSummary([PRICED_SESSION])}
            pricing={PRICING}
            period="month"
            scannedAt="2026-07-20T12:00:00.000Z"
          />
        </I18nextProvider>
      );
      expect(dates.mock.calls.length).toBeLessThanOrEqual(2);
      const initialCalls = dates.mock.calls.length;
      fireEvent.mouseEnter(screen.getByTestId('activity-day-2026-07-20'));
      expect(screen.getByRole('tooltip').textContent).toContain('July 20, 2026');
      expect(dates).toHaveBeenCalledTimes(initialCalls);
    } finally {
      dates.mockRestore();
    }
  });

  it.each([0, 1, 7, 9, 24])('aligns date labels with their points for %i days', (count) => {
    const days = Array.from({ length: count }, (_, index) =>
      makeDay(`2026-07-${String(index + 1).padStart(2, '0')}`, 100)
    );
    const { container } = render(
      <I18nextProvider i18n={createTestI18n('en')}>
        <Overview
          summary={{ ...buildUsageSummary([]), byDay: days }}
          pricing={PRICING}
          period="month"
          scannedAt="2026-07-24T12:00:00.000Z"
        />
      </I18nextProvider>
    );
    const chart = container.querySelector('.trend-chart svg');
    const labels = chart?.querySelectorAll('.trend-x-axis text');
    const step = Math.max(1, Math.ceil(count / 8));
    const labeledDays = days.filter((_, index) => index % step === 0);

    expect(labels?.length).toBe(labeledDays.length);
    labels?.forEach((label, index) => {
      const day = labeledDays[index];
      const point = chart?.querySelector(`.trend-hit-target[aria-label^="${day.date},"]`);
      expect(point).toBeTruthy();
      expect(label.textContent).toBe(day.date.slice(5));
      expect(label.getAttribute('x')).toBe(point?.getAttribute('cx'));
      expect(label.getAttribute('text-anchor')).toBe('middle');
    });
  });

  it('maps boundaries, cost, and placement for chart points', () => {
    const dailyCosts = new Map<string, CostEstimate>([
      [
        '2026-07-14',
        {
          pricedCostUsd: 0.25,
          assumedCostUsd: 0,
          assumedTokens: 0,
          unpricedTokens: 0,
          unpricedModelIds: [],
        },
      ],
    ]);
    const points = buildTrendPoints(
      [makeDay('2026-07-14', 100), makeDay('2026-07-15', 50), makeDay('2026-07-16', 25)],
      100,
      dailyCosts
    );

    expect(points.map(({ x }) => x)).toEqual([24, 292, 560]);
    expect(points.map(({ placement }) => placement)).toEqual(['left', 'center', 'right']);
    expect(points[0].y).toBe(42);
    expect(points[0].cost).toBe(0.25);
    expect(points[0].pricingIncomplete).toBe(false);
    expect(points[1].pricingIncomplete).toBe(false);
    expect(points[0].day.inputTokens).toBe(60);
    expect(points[0].day.outputTokens).toBe(25);
    expect(points[0].day.cachedInputTokens).toBe(15);
  });

  it('returns no points for an empty period', () => {
    expect(buildTrendPoints([], 1, new Map())).toEqual([]);
  });

  it('renders model-priced total cost and incomplete pricing state', () => {
    const markup = renderWithI18n(
      <Overview
        summary={buildUsageSummary([PRICED_SESSION, UNKNOWN_SESSION])}
        pricing={PRICING}
        period="month"
        scannedAt="2026-07-20T12:00:00.000Z"
      />
    );

    expect(markup).toContain('$0.0003');
    expect(markup).toContain('Pricing incomplete');
    expect(markup).toContain('Token Usage Trend');
    expect(markup).toContain('class="page-header"');
    expect(markup).toContain('class="page-stack"');
    expect(markup.match(/Total Tokens/g)).toHaveLength(1);
    expect(markup).not.toContain('Cost Trends');
    expect(markup).not.toContain('>Input<');
    expect(markup).toContain('data-motion="overview-story"');
    expect(markup).toContain('pathLength="1"');
    expect(markup).toContain(
      'role="img" tabindex="0" aria-label="July 20, 2026, Local usage · 220 tokens"'
    );
    expect(markup).toContain('class="activity-cell outside-period" aria-hidden="true"');
    expect(markup).toContain('class="activity-months"');
    expect(markup).toContain('data-week-count="53"');
    expect(markup).toContain('data-day-count="371"');
    expect(markup).toContain('class="activity-cell future" aria-hidden="true"');
    expect(markup).toContain('Less');
    expect(markup).toContain('More');
  });

  it('renders Chinese labels and locale-aware currency', () => {
    const markup = renderWithI18n(
      <Overview
        summary={buildUsageSummary([PRICED_SESSION])}
        pricing={PRICING}
        period="month"
        scannedAt="2026-07-20T12:00:00.000Z"
      />,
      'zh-CN'
    );

    expect(markup).toContain('Token 用量趋势');
    expect(markup).toContain('US$0.0003');
    expect(markup).toContain('已在本地扫描 1 个会话');
  });

  it('builds a stable motion key that changes with the selected period', () => {
    const summary = buildUsageSummary([PRICED_SESSION]);

    expect(buildOverviewMotionKey(summary, 'week')).toBe(buildOverviewMotionKey(summary, 'week'));
    expect(buildOverviewMotionKey(summary, 'week')).not.toBe(
      buildOverviewMotionKey(summary, 'month')
    );
  });

  it('shows the same activity tooltip on mouse hover and keyboard focus', () => {
    render(
      <I18nextProvider i18n={createTestI18n('en')}>
        <Overview
          summary={buildUsageSummary([PRICED_SESSION, UNKNOWN_SESSION])}
          pricing={PRICING}
          period="month"
          scannedAt="2026-07-20T12:00:00.000Z"
        />
      </I18nextProvider>
    );
    const day = screen.getByTestId('activity-day-2026-07-20');

    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseEnter(day);
    expect(screen.getByRole('tooltip').textContent).toContain('July 20, 2026');
    expect(screen.getByRole('tooltip').textContent).toContain('220 tokens');

    fireEvent.mouseLeave(day);
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.focus(day);
    expect(screen.getByRole('tooltip').textContent).toContain('July 20, 2026');

    fireEvent.blur(day);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('uses account-only dates, distinguishes missing values and shows both sources on overlap', () => {
    render(
      <I18nextProvider i18n={createTestI18n('en')}>
        <Overview
          summary={buildUsageSummary([PRICED_SESSION])}
          pricing={PRICING}
          period="week"
          scannedAt="2026-07-20T12:00:00.000Z"
          accountActivity={{
            lifetimeTokens: 500,
            days: [
              { date: '2026-07-20', tokens: 1000 },
              { date: '2026-07-19', tokens: 0 },
              { date: '2026-07-18', tokens: 55 },
              { date: '2026-07-13', tokens: 777 },
            ],
          }}
        />
      </I18nextProvider>
    );
    expect(screen.getByText('Account total (all time) · 500 tokens')).toBeTruthy();
    expect(screen.getByTestId('activity-day-2026-07-20').getAttribute('aria-label')).toContain(
      'Local usage · 110 tokens, Account activity · 1,000 tokens'
    );
    expect(screen.getByTestId('activity-day-2026-07-18').getAttribute('aria-label')).toContain(
      'Account activity · 55 tokens'
    );
    expect(screen.getByTestId('activity-day-2026-07-19').getAttribute('aria-label')).toContain(
      'Account activity · 0 tokens'
    );
    expect(screen.getByTestId('activity-day-2026-07-17').getAttribute('aria-label')).toContain(
      'No records'
    );
    expect(screen.queryByTestId('activity-day-2026-07-13')).toBeNull();
  });

  it('localizes the activity calendar labels and tooltip in Chinese', () => {
    render(
      <I18nextProvider i18n={createTestI18n('zh-CN')}>
        <Overview
          summary={buildUsageSummary([PRICED_SESSION])}
          pricing={PRICING}
          period="month"
          scannedAt="2026-07-20T12:00:00.000Z"
        />
      </I18nextProvider>
    );

    expect(screen.getByText('少')).toBeTruthy();
    expect(screen.getByText('多')).toBeTruthy();
    fireEvent.focus(screen.getByTestId('activity-day-2026-07-20'));
    expect(screen.getByRole('tooltip').textContent).toContain('2026年7月20日');
    expect(screen.getByRole('tooltip').textContent).toContain('110 Token');
  });
});

const PRICING: ModelPricingEntry[] = [
  {
    modelId: 'gpt-test',
    aliases: [],
    inputUsdPerMillion: 2,
    cachedInputUsdPerMillion: 0.5,
    outputUsdPerMillion: 10,
    effectiveAt: '2026-07-20',
    sourceKind: 'built-in',
  },
];

const makeSession = (sessionId: string, modelId: string | undefined): UsageSession => ({
  sessionId,
  startedAt: '2026-07-20T10:00:00.000Z',
  endedAt: '2026-07-20T10:00:00.000Z',
  projectPath: 'C:\\repo',
  projectName: 'repo',
  turnOutcomes: [],
  usageSlices: [
    {
      occurredAt: '2026-07-20T10:00:00.000Z',
      modelId,
      inputTokens: 100,
      cachedInputTokens: 0,
      outputTokens: 10,
      reasoningOutputTokens: 2,
      totalTokens: 110,
    },
  ],
  inputTokens: 100,
  cachedInputTokens: 0,
  outputTokens: 10,
  reasoningOutputTokens: 2,
  totalTokens: 110,
  eventCount: 1,
  sourceFile: `${sessionId}.jsonl`,
  warnings: [],
});

const PRICED_SESSION = makeSession('priced', 'gpt-test');
const UNKNOWN_SESSION = makeSession('unknown', undefined);

const makeDay = (date: string, totalTokens: number): UsageDay => ({
  date,
  inputTokens: 60,
  cachedInputTokens: 15,
  outputTokens: 25,
  reasoningOutputTokens: 10,
  totalTokens,
  sessionCount: 1,
});
