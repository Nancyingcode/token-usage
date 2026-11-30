/**
 * @file 成本优化工作台
 * @description 提供独立成本分析入口、项目筛选、告警降级和分析设置抽屉。
 */
import React, { useMemo, useState } from 'react';
import { AlertCircle, CalendarDays, Settings2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  CostOptimizationSettings,
  CostOptimizationSnapshot,
  CostOptimizationTab,
  SessionDiagnosisSummary,
} from '../../shared/costOptimizationTypes';
import { getLatestModelSeriesIds } from '../../shared/latestModelSeries';
import { getInitialUsageDateRange } from '../../shared/usageMath';
import type { UsageDateRange, UsagePeriod } from '../../shared/usageTypes';
import { ICON_SIZE_LARGE, ICON_SIZE_SMALL } from '../constants/ui';
import { useResultEntrance } from '../hooks/useResultEntrance';
import { resolveRendererLocale } from '../i18n';
import { createCalendarDateRangeFormatter } from '../utils/formatters';
import type { SessionDiagnosisDetailModel } from '../utils/sessionDiagnosisDetailState';
import AccessibleTabs, { getTabId, getTabPanelId } from './AccessibleTabs';
import CostAnomalies from './CostAnomalies';
import CostForecast from './CostForecast';
import CostOptimizationOverview from './CostOptimizationOverview';
import CostOptimizationSettingsDrawer from './CostOptimizationSettingsDrawer';
import LoadingSkeleton from './LoadingSkeleton';
import ModelCostComparison from './ModelCostComparison';
import SavingsRecommendations from './SavingsRecommendations';
import SelectMenu from './SelectMenu';
import SessionDiagnosticsView from './SessionDiagnosticsView';
import StatusBanner from './StatusBanner';
import ToastNotice from './ToastNotice';
import '../styles/cost-optimization.css';

export type CostOptimizationContentModel =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; snapshot: CostOptimizationSnapshot };

interface CostOptimizationViewProps {
  model: CostOptimizationContentModel;
  period: UsagePeriod;
  dateRange?: UsageDateRange;
  projectOptions: string[];
  projectOptionsLoading?: boolean;
  projectPath: string | null | undefined;
  activeTab: CostOptimizationTab;
  diagnosisId: string | null;
  diagnosisDetailModel: SessionDiagnosisDetailModel;
  onActiveTabChange: (tab: CostOptimizationTab) => void;
  onDiagnosisOpen: (summary: SessionDiagnosisSummary) => void;
  onDiagnosisClose: () => void;
  onProjectPathChange: (projectPath: string | undefined) => void;
  onUpdateSettings: (settings: CostOptimizationSettings) => Promise<unknown>;
}

interface SettingsEditor {
  queryScope: string;
  snapshot: CostOptimizationSnapshot;
}

const COST_OPTIMIZATION_TABS = [
  { key: 'overview', labelKey: 'tabs.overview' },
  { key: 'comparison', labelKey: 'tabs.comparison' },
  { key: 'anomalies', labelKey: 'tabs.anomalies' },
  { key: 'forecast', labelKey: 'tabs.forecast' },
  { key: 'savings', labelKey: 'tabs.savings' },
  { key: 'diagnostics', labelKey: 'tabs.diagnostics' },
] as const satisfies ReadonlyArray<{
  key: CostOptimizationTab;
  labelKey: string;
}>;

const renderCostOptimizationTab = (
  tab: CostOptimizationTab,
  snapshot: CostOptimizationSnapshot,
  diagnosisId: string | null,
  diagnosisDetailModel: SessionDiagnosisDetailModel,
  onDiagnosisOpen: (summary: SessionDiagnosisSummary) => void,
  onDiagnosisClose: () => void
): React.ReactNode => {
  switch (tab) {
    case 'overview':
      return <CostOptimizationOverview snapshot={snapshot} />;
    case 'comparison':
      return (
        <ModelCostComparison rows={snapshot.modelRows} scenarios={snapshot.substitutionScenarios} />
      );
    case 'anomalies':
      return <CostAnomalies anomalies={snapshot.anomalies} />;
    case 'forecast':
      return (
        <CostForecast
          forecast={snapshot.forecast}
          budgets={snapshot.budgets}
          query={snapshot.query}
        />
      );
    case 'savings':
      return (
        <SavingsRecommendations
          recommendations={snapshot.recommendations}
          conservativeSavingsUsd={snapshot.conservativeSavingsUsd}
        />
      );
    case 'diagnostics':
      return (
        <SessionDiagnosticsView
          summaries={snapshot.diagnostics}
          diagnosisId={diagnosisId}
          diagnosisDetailModel={diagnosisDetailModel}
          onDiagnosisOpen={onDiagnosisOpen}
          onDiagnosisClose={onDiagnosisClose}
        />
      );
  }
};

const CostOptimizationWarnings: React.FC<{ snapshot: CostOptimizationSnapshot }> = ({
  snapshot,
}) => {
  const { t } = useTranslation('costOptimization');
  const [dismissedWarnings, setDismissedWarnings] = useState<string[]>([]);
  const visibleWarnings = snapshot.warnings.filter(
    (warning) => !dismissedWarnings.includes(warning)
  );

  return (
    <>
      {snapshot.dataState === 'stale' ? (
        <StatusBanner
          tone="warning"
          title={t('page.staleDefault')}
          description={t('page.stale', {
            reason: snapshot.staleReason ?? t('page.staleDefault'),
          })}
        />
      ) : null}
      {visibleWarnings.map((warning) => (
        <StatusBanner
          key={warning}
          tone="warning"
          title={t('page.analysisWarning')}
          description={warning}
          actionLabel={t('page.dismissWarning')}
          onAction={() => setDismissedWarnings((current) => [...current, warning])}
        />
      ))}
    </>
  );
};

const CostOptimizationView: React.FC<CostOptimizationViewProps> = ({
  model,
  period,
  dateRange,
  projectOptions,
  projectOptionsLoading = false,
  projectPath,
  activeTab,
  diagnosisId,
  diagnosisDetailModel,
  onActiveTabChange,
  onDiagnosisOpen,
  onDiagnosisClose,
  onProjectPathChange,
  onUpdateSettings,
}) => {
  const { t } = useTranslation('costOptimization');
  const { t: tCommon, i18n } = useTranslation('common');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const formatRange = useMemo(() => createCalendarDateRangeFormatter(locale, 'compact'), [locale]);
  const [settingsEditor, setSettingsEditor] = useState<SettingsEditor | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const queryScope = JSON.stringify([period, projectPath ?? null]);
  const { resultsRef } = useResultEntrance<HTMLDivElement>(
    queryScope,
    model.kind === 'error' ? 'skipped' : model.kind
  );
  const readySnapshot = model.kind === 'ready' ? model.snapshot : null;
  // A stale analysis can cross midnight before refresh succeeds. Its date label follows the indexed results.
  const effectiveRange =
    readySnapshot && readySnapshot.query.period !== 'total'
      ? getInitialUsageDateRange(
          readySnapshot.query.period,
          [],
          new Date(readySnapshot.generatedAt)
        )
      : dateRange;
  const visiblePeriod = readySnapshot?.query.period ?? period;
  const periodLabel =
    visiblePeriod !== 'total' && effectiveRange
      ? formatRange(effectiveRange)
      : tCommon(`toolbar.${visiblePeriod}`);
  if (settingsEditor && settingsEditor.queryScope !== queryScope) {
    setSettingsEditor(null);
  }
  // Saving can refetch the current query before the editor has finished closing.
  const settingsSnapshot =
    settingsEditor?.queryScope === queryScope ? (readySnapshot ?? settingsEditor.snapshot) : null;
  const tabs = COST_OPTIMIZATION_TABS.map((tab) => ({
    value: tab.key,
    label: t(tab.labelKey),
  }));
  const projectSelectOptions = useMemo(
    () =>
      projectOptionsLoading && projectOptions.length === 0
        ? []
        : [
            { value: '', label: t('page.allProjects') },
            ...projectOptions.map((projectOption) => ({
              value: projectOption,
              label: projectOption,
            })),
          ],
    [projectOptions, projectOptionsLoading, t]
  );
  const openSettings = (): void => {
    if (readySnapshot) {
      setSettingsEditor({ queryScope, snapshot: readySnapshot });
    }
  };
  const closeSettings = React.useCallback((): void => setSettingsEditor(null), []);
  const dismissToast = React.useCallback((): void => setToastMessage(null), []);
  const handleSettingsSaved = React.useCallback(
    (): void => setToastMessage(t('toast.settingsSaved')),
    [t]
  );
  const headingActions = (
    <div className="cost-optimization-toolbar">
      <SelectMenu
        value={projectPath ?? ''}
        options={projectSelectOptions}
        ariaLabel={t('page.project')}
        loading={projectOptionsLoading}
        fallbackLabel={t('page.allProjects')}
        loadingLabel={tCommon('state.loadingOptions')}
        emptyLabel={tCommon('state.noOptions')}
        onChange={(nextProjectPath) => onProjectPathChange(nextProjectPath || undefined)}
      />
      <button
        type="button"
        className="secondary-button"
        onClick={openSettings}
        disabled={!readySnapshot}
      >
        <Settings2 size={ICON_SIZE_SMALL} aria-hidden="true" />
        {t('page.analysisSettings')}
      </button>
    </div>
  );

  return (
    <section className="aligned-workspace cost-optimization-workspace">
      <header className="aligned-heading cost-page-heading">
        <h1>{t('page.title')}</h1>
        <span className="aligned-period">
          <CalendarDays size={ICON_SIZE_SMALL} aria-hidden="true" />
          {periodLabel}
        </span>
        {headingActions}
      </header>

      {model.kind === 'loading' ? <LoadingSkeleton label={t('state.loadingTitle')} /> : null}

      {model.kind === 'error' ? (
        <section className="state-panel" role="alert">
          <AlertCircle size={ICON_SIZE_LARGE} aria-hidden="true" />
          <div>
            <h2>{t('state.unavailable')}</h2>
            <p>{model.message}</p>
          </div>
        </section>
      ) : null}

      {readySnapshot ? (
        <div key={queryScope} ref={resultsRef} className="cost-optimization-results">
          <CostOptimizationWarnings snapshot={readySnapshot} />
          <AccessibleTabs
            groupId="cost-optimization"
            label={t('tabs.label')}
            value={activeTab}
            tabs={tabs}
            onChange={onActiveTabChange}
          />
          <div
            id={getTabPanelId('cost-optimization', activeTab)}
            role="tabpanel"
            aria-labelledby={getTabId('cost-optimization', activeTab)}
          >
            {renderCostOptimizationTab(
              activeTab,
              readySnapshot,
              diagnosisId,
              diagnosisDetailModel,
              onDiagnosisOpen,
              onDiagnosisClose
            )}
          </div>
        </div>
      ) : null}
      {settingsSnapshot ? (
        <CostOptimizationSettingsDrawer
          settings={settingsSnapshot.settings}
          availableCandidateModelIds={getLatestModelSeriesIds(settingsSnapshot.pricing)}
          onClose={closeSettings}
          onSave={onUpdateSettings}
          onSaved={handleSettingsSaved}
        />
      ) : null}
      {toastMessage ? <ToastNotice message={toastMessage} onDismiss={dismissToast} /> : null}
    </section>
  );
};

export default CostOptimizationView;
