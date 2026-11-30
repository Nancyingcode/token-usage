/**
 * @file 性能分析视图
 * @description
 * 展示近期用量趋势、缓存效率、会话峰值和成本等性能指标。
 */
import React, { useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ModelPricingEntry, UnknownModelPricing } from '../../shared/budgetTypes';
import type { UsageDateRange, UsageSummary } from '../../shared/usageTypes';
import { ICON_SIZE_SMALL } from '../constants/ui';
import { resolveRendererLocale } from '../i18n';
import { buildCacheEfficiency } from '../utils/cacheEfficiency';
import { buildCostEfficiency } from '../utils/costEfficiency';
import { buildErrorRateDetail } from '../utils/errorRateDetail';
import { createCalendarDateRangeFormatter } from '../utils/formatters';
import { buildHourlyActivity } from '../utils/hourlyActivity';
import AccessibleTabs, { getTabId, getTabPanelId } from './AccessibleTabs';
import CacheEfficiencyCard from './CacheEfficiencyCard';
import CostEfficiencyCard from './CostEfficiencyCard';
import ErrorRateCard from './ErrorRateCard';
import HourlyActivityChart from './HourlyActivityChart';
import PerformanceSummary from './PerformanceSummary';
import '../styles/performance.css';

interface PerformanceViewProps {
  summary: UsageSummary;
  dateRange?: UsageDateRange;
  pricing: ModelPricingEntry[];
  unknownModelPricing?: UnknownModelPricing;
}

type PerformanceDetailKey = 'cache' | 'cost' | 'activity' | 'reliability';

const PERFORMANCE_DETAIL_GROUP_ID = 'performance-detail';

const PerformanceView: React.FC<PerformanceViewProps> = ({
  summary,
  dateRange,
  pricing,
  unknownModelPricing,
}) => {
  const { t, i18n } = useTranslation('analytics');
  const { t: tCommon } = useTranslation('common');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const formatRange = useMemo(() => createCalendarDateRangeFormatter(locale, 'compact'), [locale]);
  const [activeDetail, setActiveDetail] = useState<PerformanceDetailKey>('cache');
  const cacheEfficiency = useMemo(() => buildCacheEfficiency(summary), [summary]);
  const costEfficiency = useMemo(
    () => buildCostEfficiency(summary, pricing, unknownModelPricing),
    [pricing, summary, unknownModelPricing]
  );
  const hourlyActivity = useMemo(() => buildHourlyActivity(summary.sessions), [summary.sessions]);
  const errorRateDetail = useMemo(() => buildErrorRateDetail(summary), [summary]);
  const detailTabs = [
    { value: 'cache' as const, label: t('performance.detailTabs.cache') },
    { value: 'cost' as const, label: t('performance.detailTabs.cost') },
    { value: 'activity' as const, label: t('performance.detailTabs.activity') },
    { value: 'reliability' as const, label: t('performance.detailTabs.reliability') },
  ];

  const renderActiveDetail = (): React.ReactNode => {
    switch (activeDetail) {
      case 'cache':
        return <CacheEfficiencyCard efficiency={cacheEfficiency} />;
      case 'cost':
        return <CostEfficiencyCard efficiency={costEfficiency} />;
      case 'activity':
        return (
          <article className="panel perf-card performance-activity-detail">
            <h3>{t('performance.peakHours')}</h3>
            <HourlyActivityChart activity={hourlyActivity} />
          </article>
        );
      case 'reliability':
        return <ErrorRateCard detail={errorRateDetail} />;
    }
  };

  return (
    <section className="aligned-workspace performance-workspace">
      <header className="aligned-heading">
        <h1>{t('performance.title')}</h1>
        <span className="aligned-period">
          <CalendarDays size={ICON_SIZE_SMALL} aria-hidden="true" />
          {dateRange ? formatRange(dateRange) : tCommon('toolbar.total')}
        </span>
      </header>
      <PerformanceSummary
        cacheEfficiency={cacheEfficiency}
        costEfficiency={costEfficiency}
        hourlyActivity={hourlyActivity}
        errorRateDetail={errorRateDetail}
      />
      <section className="performance-detail panel" aria-label={t('performance.detailLabel')}>
        <AccessibleTabs
          groupId={PERFORMANCE_DETAIL_GROUP_ID}
          label={t('performance.detailTabsLabel')}
          value={activeDetail}
          tabs={detailTabs}
          onChange={setActiveDetail}
        />
        <div
          id={getTabPanelId(PERFORMANCE_DETAIL_GROUP_ID, activeDetail)}
          className="performance-detail-panel"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby={getTabId(PERFORMANCE_DETAIL_GROUP_ID, activeDetail)}
        >
          {renderActiveDetail()}
        </div>
      </section>
    </section>
  );
};

export default PerformanceView;
