/**
 * @file 成本预测摘要
 * @description 区间沿用趋势图逐日上下界的累计值，覆盖与预测额相同的未来天数。
 */
import React from 'react';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CostOptimizationSnapshot } from '../../shared/costOptimizationTypes';
import { ICON_SIZE_MEDIUM } from '../constants/ui';
import { resolveRendererLocale } from '../i18n';
import { formatPercent, formatUsd } from '../utils/formatters';
import { buildCumulativeForecastPoints } from './CostForecast';

const PERCENT_BASE = 100;
const INTERVAL_MIDPOINT = 0.5;

const CostForecastSummary: React.FC<{ forecast: CostOptimizationSnapshot['forecast'] }> = ({
  forecast,
}) => {
  const { t, i18n } = useTranslation('costOptimization');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const ready = forecast.kind === 'ready';
  const bounds = ready ? buildCumulativeForecastPoints(forecast.points, 0).at(-1) : undefined;
  const crossing = forecast.budgetCrossings[0];
  const BudgetIcon = crossing ? TriangleAlert : CircleCheck;
  const showBudgetStatus = Boolean(crossing) || ready;
  let summary: string;
  if (ready) {
    summary = t('overview.forecastRange', {
      days: forecast.horizonDays,
      value: formatUsd(forecast.projectedCostUsd, locale),
      interval: t('forecast.interval.empirical80'),
    });
  } else if (forecast.kind === 'pricing-incomplete') {
    summary = t('overview.forecastPricing', {
      coverage: formatPercent(
        forecast.coverage.conditionPercentage ?? forecast.coverage.percentage,
        locale,
        1
      ),
    });
  } else {
    summary = t('forecast.insufficientDescription', {
      actual: forecast.actualHistoryDays,
      required: forecast.requiredHistoryDays,
      coverage: formatPercent(forecast.coverage.percentage, locale),
    });
  }
  let range = null;
  if (bounds) {
    const { lowerCostUsd, upperCostUsd, predictedCostUsd } = bounds;
    const lower = formatUsd(lowerCostUsd, locale);
    const upper = formatUsd(upperCostUsd, locale);
    const estimate = formatUsd(predictedCostUsd, locale);
    const position =
      upperCostUsd > lowerCostUsd
        ? (predictedCostUsd - lowerCostUsd) / (upperCostUsd - lowerCostUsd)
        : INTERVAL_MIDPOINT;
    range = (
      <div
        className="cost-forecast-interval"
        role="img"
        aria-label={t('overview.forecastBounds', { lower, upper, estimate })}
      >
        <span>{lower}</span>
        <div className="cost-forecast-interval-line" aria-hidden="true">
          <i style={{ left: `${position * PERCENT_BASE}%` }} />
        </div>
        <span>{upper}</span>
      </div>
    );
  }

  return (
    <section className="panel cost-forecast-overview">
      <h2>{t('overview.forecastSummary')}</h2>
      <div className="cost-forecast-summary-body">
        <div className="cost-forecast-summary-copy">
          <p>{summary}</p>
          {showBudgetStatus ? (
            <p className="cost-forecast-budget" data-crossing={Boolean(crossing)}>
              <BudgetIcon size={ICON_SIZE_MEDIUM} aria-hidden="true" />
              {crossing
                ? t('overview.budgetCrossing', {
                    date: crossing.date,
                    limit: formatUsd(crossing.limitUsd, locale),
                  })
                : t('overview.noBudgetCrossing')}
            </p>
          ) : null}
        </div>
        {range}
      </div>
    </section>
  );
};

export default CostForecastSummary;
