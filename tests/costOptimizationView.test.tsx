import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import CostOptimizationView from '../src/renderer/components/CostOptimizationView';
import CostOptimizationOverview from '../src/renderer/components/CostOptimizationOverview';
import { READY_FORECAST, SNAPSHOT } from './helpers/costOptimizationFixtures';
import { renderWithI18n } from './helpers/renderWithI18n';

describe('CostOptimizationView', () => {
  it('renders overview metrics, coverage and settings entry', () => {
    const markup = renderWithI18n(
      <CostOptimizationView
        period="month"
        model={{ kind: 'ready', snapshot: SNAPSHOT }}
        projectOptions={['C:\\repo']}
        projectPath={null}
        activeTab="overview"
        onActiveTabChange={vi.fn()}
        diagnosisId={null}
        diagnosisDetailModel={{ kind: 'idle' }}
        onDiagnosisOpen={vi.fn()}
        onDiagnosisClose={vi.fn()}
        onProjectPathChange={vi.fn()}
        onUpdateSettings={vi.fn()}
      />
    );

    expect(markup).toContain('Cost Optimization');
    expect(markup).toContain('Pricing coverage');
    expect(markup).toContain('$48.20');
    expect(markup).toContain('Analysis settings');
    expect(markup).toContain('<h1>Cost Optimization</h1>');
    expect(markup).toContain('Jun 26 – Jul 25');
    expect(markup).toContain('Local estimated cost');
    expect(markup).toContain('class="accessible-tabs"');
  });

  it('shows the horizon estimate alongside cumulative lower and upper bounds', () => {
    const forecast = {
      ...READY_FORECAST,
      projectedCostUsd: 7,
      points: [
        ...READY_FORECAST.points,
        { date: '2026-07-27', predictedCostUsd: 5, lowerCostUsd: 2, upperCostUsd: 9 },
      ],
    };
    const markup = renderWithI18n(
      <CostOptimizationOverview snapshot={{ ...SNAPSHOT, forecast }} />
    );

    expect(markup).toContain('$63.70');
    expect(markup).toContain('Next 30 days');
    expect(markup).toContain('$7.00');
    expect(markup).toContain('Lower $3.00, estimate $7.00, upper $12.00');
    expect(markup).toContain('gpt-source → gpt-target');
  });

  it('explains missing prices without forecasting a safe budget or showing a zero estimate', () => {
    const coverage = {
      ...SNAPSHOT.coverage,
      pricedTokens: 0,
      exactPricedTokens: 0,
      unpricedTokens: SNAPSHOT.coverage.totalTokens,
      percentage: 0,
      exactPercentage: 0,
    };
    const markup = renderWithI18n(
      <CostOptimizationOverview
        snapshot={{
          ...SNAPSHOT,
          coverage,
          currentCostUsd: 0,
          forecast: {
            kind: 'pricing-incomplete',
            actualHistoryDays: 60,
            requiredHistoryDays: 7,
            coverage,
            budgetCrossings: [],
          },
        }}
      />
    );

    expect(markup).toContain('Pricing required');
    expect(markup).toContain('1,100,000');
    expect(markup).not.toContain('$0.00');
    expect(markup).not.toContain('Insufficient history');
    expect(markup).not.toContain('No budget crossing reported');
  });

  it('renders loading and error states independently of usage content', () => {
    const loadingMarkup = renderWithI18n(
      <CostOptimizationView
        period="month"
        model={{ kind: 'loading' }}
        projectOptions={[]}
        projectPath={null}
        activeTab="overview"
        onActiveTabChange={vi.fn()}
        diagnosisId={null}
        diagnosisDetailModel={{ kind: 'idle' }}
        onDiagnosisOpen={vi.fn()}
        onDiagnosisClose={vi.fn()}
        onProjectPathChange={vi.fn()}
        onUpdateSettings={vi.fn()}
      />
    );
    const errorMarkup = renderWithI18n(
      <CostOptimizationView
        period="month"
        model={{ kind: 'error', message: 'analysis unavailable' }}
        projectOptions={[]}
        projectPath={null}
        activeTab="overview"
        onActiveTabChange={vi.fn()}
        diagnosisId={null}
        diagnosisDetailModel={{ kind: 'idle' }}
        onDiagnosisOpen={vi.fn()}
        onDiagnosisClose={vi.fn()}
        onProjectPathChange={vi.fn()}
        onUpdateSettings={vi.fn()}
      />
    );

    expect(loadingMarkup).toContain('Loading cost analysis');
    expect(loadingMarkup).toContain('class="loading-skeleton"');
    expect(errorMarkup).toContain('analysis unavailable');
  });

  it('renders all six tabs with accessible selection state', () => {
    const markup = renderWithI18n(
      <CostOptimizationView
        period="month"
        model={{ kind: 'ready', snapshot: SNAPSHOT }}
        projectOptions={['C:\\repo']}
        projectPath={null}
        activeTab="overview"
        onActiveTabChange={vi.fn()}
        diagnosisId={null}
        diagnosisDetailModel={{ kind: 'idle' }}
        onDiagnosisOpen={vi.fn()}
        onDiagnosisClose={vi.fn()}
        onProjectPathChange={vi.fn()}
        onUpdateSettings={vi.fn()}
      />
    );

    expect(markup).toContain('Overview');
    expect(markup).toContain('Model comparison');
    expect(markup).toContain('Anomalies');
    expect(markup).toContain('Forecast');
    expect(markup).toContain('Savings');
    expect(markup).toContain('Session diagnostics');
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain('id="cost-optimization-tab-overview"');
    expect(markup).toContain('aria-controls="cost-optimization-panel-overview"');
    expect(markup).toContain('id="cost-optimization-panel-overview"');
    expect(markup).toContain('aria-labelledby="cost-optimization-tab-overview"');
  });

  it('renders the controlled diagnostics tab and workspace', () => {
    const markup = renderWithI18n(
      <CostOptimizationView
        period="month"
        model={{ kind: 'ready', snapshot: SNAPSHOT }}
        projectOptions={['C:\\repo']}
        projectPath={undefined}
        activeTab="diagnostics"
        onActiveTabChange={vi.fn()}
        diagnosisId={null}
        diagnosisDetailModel={{ kind: 'idle' }}
        onDiagnosisOpen={vi.fn()}
        onDiagnosisClose={vi.fn()}
        onProjectPathChange={vi.fn()}
        onUpdateSettings={vi.fn()}
      />
    );

    expect(markup).toContain('Session diagnostics');
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain('Session scope');
  });
});
