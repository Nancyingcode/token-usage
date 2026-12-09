/**
 * @file Renderer application orchestration
 * @description Coordinates scan state, budget state, navigation, period selection, and view data.
 */
import React, { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { formatLocalDateKey } from '../shared/calendarDate';
import type { CostOptimizationTab, SessionDiagnosisSummary } from '../shared/costOptimizationTypes';
import {
  filterUsageSummary,
  filterUsageSummaryByDateRange,
  getInitialUsageDateRange,
} from '../shared/usageMath';
import type { UsageDateRange, UsagePeriod, UsageScanResult } from '../shared/usageTypes';
import type {
  UsageDataPathSettings,
  UsageDataPathUpdateResult,
} from '../shared/usageDataPathTypes';
import AppContent from './components/AppContent';
import CompressedDataPanel from './components/CompressedDataPanel';
import { LAZY_APP_CONTENT_VIEWS } from './components/lazyAppContentViews';
import type { BudgetTab } from './components/BudgetsView';
import Sidebar, { type ViewKey } from './components/Sidebar';
import TitleBar from './components/TitleBar';
import { TokenDisplayProvider } from './components/TokenDisplayProvider';
import { useAccountTokenActivity } from './hooks/useAccountTokenActivity';
import { useBudgetSnapshot } from './hooks/useBudgetSnapshot';
import { useCompressedData } from './hooks/useCompressedData';
import { useCostOptimizationSnapshot } from './hooks/useCostOptimizationSnapshot';
import { useSessionDiagnosisDetail } from './hooks/useSessionDiagnosisDetail';
import { useTheme } from './hooks/useTheme';
import { resolveAppContentModel } from './utils/appContentModel';
import {
  loadUsagePeriodPreference,
  saveUsagePeriodPreference,
} from './utils/usagePeriodPreference';

export interface AppNavigationState {
  activeView: ViewKey;
  selectedProjectPath: string | null;
  activeBudgetTab: BudgetTab;
  activeCostOptimizationTab: CostOptimizationTab;
  diagnosisId: string | null;
}

export type AppNavigationAction =
  | { type: 'select-view'; view: ViewKey }
  | { type: 'select-project'; projectPath: string }
  | { type: 'clear-project' }
  | { type: 'select-budget-tab'; tab: BudgetTab }
  | { type: 'open-budget-policy' }
  | { type: 'select-cost-tab'; tab: CostOptimizationTab }
  | { type: 'open-diagnosis'; diagnosisId: string }
  | { type: 'close-diagnosis' };

export const INITIAL_APP_NAVIGATION_STATE: AppNavigationState = {
  activeView: 'overview',
  selectedProjectPath: null,
  activeBudgetTab: 'overview',
  activeCostOptimizationTab: 'overview',
  diagnosisId: null,
};

interface ViewTransitionStates {
  usage: string;
  budget: string;
}

export const getViewTransitionKey = (activeView: ViewKey, states: ViewTransitionStates): string => {
  switch (activeView) {
    case 'budgets':
      return `${activeView}:${states.budget}`;
    case 'costOptimization':
      return activeView;
    default:
      return `${activeView}:${states.usage}`;
  }
};

export const needsCostOptimization = (activeView: ViewKey): boolean =>
  activeView === 'costOptimization' || activeView === 'sessions';

export const needsUsageDataPath = (activeView: ViewKey): boolean => activeView === 'wrapped';

export const reduceAppNavigationState = (
  state: AppNavigationState,
  action: AppNavigationAction
): AppNavigationState => {
  switch (action.type) {
    case 'select-view':
      return {
        ...state,
        activeView: action.view,
        selectedProjectPath: action.view === 'sessions' ? null : state.selectedProjectPath,
      };
    case 'select-project':
      return {
        ...state,
        activeView: 'sessions',
        selectedProjectPath: action.projectPath,
      };
    case 'clear-project':
      return {
        ...state,
        selectedProjectPath: null,
      };
    case 'select-budget-tab':
      return {
        ...state,
        activeBudgetTab: action.tab,
      };
    case 'open-budget-policy':
      return {
        ...state,
        activeView: 'budgets',
        activeBudgetTab: 'policies',
      };
    case 'select-cost-tab':
      return {
        ...state,
        activeCostOptimizationTab: action.tab,
      };
    case 'open-diagnosis':
      return {
        ...state,
        activeView: 'costOptimization',
        selectedProjectPath: null,
        activeCostOptimizationTab: 'diagnostics',
        diagnosisId: action.diagnosisId,
      };
    case 'close-diagnosis':
      return {
        ...state,
        diagnosisId: null,
      };
  }
};

const AppShell: React.FC = () => {
  const [navigation, dispatchNavigation] = useReducer(
    reduceAppNavigationState,
    INITIAL_APP_NAVIGATION_STATE
  );
  const {
    activeView,
    selectedProjectPath,
    activeBudgetTab,
    activeCostOptimizationTab,
    diagnosisId,
  } = navigation;
  const [period, setPeriod] = useState<UsagePeriod>(loadUsagePeriodPreference);
  const [overviewDateRange, setOverviewDateRange] = useState<UsageDateRange>();
  const [result, setResult] = useState<UsageScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [dataPathSettings, setDataPathSettings] = useState<UsageDataPathSettings | null>(null);
  const [focusedPolicyId, setFocusedPolicyId] = useState<string | null>(null);
  const budgetState = useBudgetSnapshot();
  const compressedData = useCompressedData();
  const themeState = useTheme();
  const isOverview = activeView === 'overview';
  const activeOverviewRange = isOverview ? overviewDateRange : undefined;
  const {
    activity: accountActivity,
    refresh: refreshAccountActivity,
    clear: clearAccountActivity,
  } = useAccountTokenActivity(isOverview);
  const costOptimizationEnabled = needsCostOptimization(activeView);
  const costOptimizationState = useCostOptimizationSnapshot(period, costOptimizationEnabled);
  const setCostOptimizationProjectPath = costOptimizationState.setProjectPath;
  const diagnosisDetailModel = useSessionDiagnosisDetail(
    costOptimizationState.query,
    diagnosisId,
    costOptimizationState.snapshot ?? undefined
  );

  const refresh = useCallback(async (): Promise<void> => {
    if (isOverview) {
      clearAccountActivity();
      void refreshAccountActivity();
    }
    setLoading(true);
    setError(null);
    try {
      setResult(await window.codexUsage.scan());
    } catch (scanError) {
      setError(scanError instanceof Error ? scanError.message : String(scanError));
    }
    setLoading(false);
  }, [isOverview, clearAccountActivity, refreshAccountActivity]);
  const clearFocusedPolicy = useCallback(() => setFocusedPolicyId(null), []);
  const applyDataPathUpdate = useCallback((update: UsageDataPathUpdateResult): void => {
    setDataPathSettings(update.settings);
    setResult(update.result);
    setError(null);
    setLoading(false);
  }, []);
  const handleDataPathUpdate = useCallback(
    async (sessionsDir: string): Promise<void> => {
      applyDataPathUpdate(await window.codexUsage.dataPath.update(sessionsDir));
    },
    [applyDataPathUpdate]
  );
  const handleDataPathSelect = useCallback(
    async (): Promise<string | null> => window.codexUsage.dataPath.select(),
    []
  );
  const handleDataPathReset = useCallback(async (): Promise<void> => {
    applyDataPathUpdate(await window.codexUsage.dataPath.reset());
  }, [applyDataPathUpdate]);
  const handlePeriodChange = useCallback(
    (nextPeriod: UsagePeriod): void => {
      if (isOverview) {
        setOverviewDateRange(undefined);
      }
      setPeriod(nextPeriod);
      saveUsagePeriodPreference(nextPeriod);
    },
    [isOverview]
  );
  const getInitialOverviewDateRange = (now: Date): UsageDateRange =>
    getInitialUsageDateRange(period, result?.summary.byDay ?? [], now);
  const handleViewChange = useCallback((view: ViewKey): void => {
    dispatchNavigation({ type: 'select-view', view });
  }, []);
  const handleProjectSelect = useCallback((projectPath: string): void => {
    dispatchNavigation({ type: 'select-project', projectPath });
  }, []);
  const clearProjectFilter = useCallback((): void => {
    dispatchNavigation({ type: 'clear-project' });
  }, []);
  const handleBudgetTabChange = useCallback((tab: BudgetTab): void => {
    dispatchNavigation({ type: 'select-budget-tab', tab });
  }, []);
  const handleCostOptimizationTabChange = useCallback((tab: CostOptimizationTab): void => {
    dispatchNavigation({ type: 'select-cost-tab', tab });
  }, []);
  const handleDiagnosisOpen = useCallback(
    (summary: SessionDiagnosisSummary): void => {
      if (activeView === 'sessions') {
        setCostOptimizationProjectPath(summary.projectPath || undefined);
      }
      dispatchNavigation({ type: 'open-diagnosis', diagnosisId: summary.diagnosisId });
    },
    [activeView, setCostOptimizationProjectPath]
  );
  const handleDiagnosisClose = useCallback((): void => {
    dispatchNavigation({ type: 'close-diagnosis' });
  }, []);

  useEffect(() => {
    let active = true;
    let receivedUpdate = false;
    const needsInitialUsage = (): boolean => active && !receivedUpdate;
    const unsubscribe = window.codexUsage.onUsageUpdated((snapshotJson) => {
      if (!active) return;
      const nextResult = JSON.parse(snapshotJson) as UsageScanResult;
      receivedUpdate = true;
      setResult(nextResult);
      setError(null);
      setLoading(false);
    });

    // 等挂载副作用重放结束再发起 IPC；期间收到的用量广播已包含完整快照。
    queueMicrotask(() => {
      if (!needsInitialUsage()) return;
      void window.codexUsage.startUsageUpdates().catch((scanError: unknown) => {
        if (!needsInitialUsage()) return;
        setError(scanError instanceof Error ? scanError.message : String(scanError));
        setLoading(false);
      });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!needsUsageDataPath(activeView) || dataPathSettings) {
      return;
    }

    void window.codexUsage.dataPath
      .get()
      .then(setDataPathSettings)
      .catch(() => undefined);
  }, [activeView, dataPathSettings]);

  useEffect(
    () =>
      window.codexUsage.budgets.onNavigate((policyId) => {
        dispatchNavigation({ type: 'open-budget-policy' });
        setFocusedPolicyId(policyId);
      }),
    []
  );

  const { filteredSummary, overviewDateFilter, periodDateRange } = useMemo(() => {
    const now = new Date();
    if (!activeOverviewRange) {
      return {
        filteredSummary: result ? filterUsageSummary(result.summary, period, now) : null,
        overviewDateFilter: undefined,
        periodDateRange: period === 'total' ? undefined : getInitialUsageDateRange(period, [], now),
      };
    }

    return {
      filteredSummary: result
        ? filterUsageSummaryByDateRange(result.summary, activeOverviewRange, now)
        : null,
      overviewDateFilter: { range: activeOverviewRange, today: formatLocalDateKey(now) },
      periodDateRange: undefined,
    };
  }, [period, result, activeOverviewRange]);
  const costProjectOptions = useMemo(
    () => result?.summary.byProject.map(({ projectPath }) => projectPath) ?? [],
    [result]
  );
  const warningCount = result?.warnings.length ?? 0;
  const budgetAlertCount =
    (budgetState.snapshot?.summary.warningCount ?? 0) +
    (budgetState.snapshot?.summary.overCount ?? 0);
  const budgetModel = budgetState.loading
    ? { kind: 'loading' as const }
    : budgetState.error
      ? { kind: 'error' as const, message: budgetState.error }
      : budgetState.snapshot
        ? { kind: 'ready' as const, snapshot: budgetState.snapshot }
        : { kind: 'loading' as const };
  const costOptimizationModel = costOptimizationState.loading
    ? { kind: 'loading' as const }
    : costOptimizationState.error
      ? { kind: 'error' as const, message: costOptimizationState.error }
      : costOptimizationState.snapshot
        ? { kind: 'ready' as const, snapshot: costOptimizationState.snapshot }
        : { kind: 'loading' as const };
  const globalDiagnostics = costOptimizationState.globalSnapshot?.diagnostics ?? [];
  const contentModel = resolveAppContentModel({
    error,
    loading,
    result,
    filteredSummary,
    period,
    overviewDateFilter,
  });
  const viewTransitionKey = getViewTransitionKey(activeView, {
    usage: contentModel.kind,
    budget: budgetModel.kind,
  });

  return (
    <div className="app-frame">
      <Sidebar
        activeView={activeView}
        onChange={handleViewChange}
        warningCount={warningCount}
        budgetAlertCount={budgetAlertCount}
      />
      <TitleBar
        activeView={activeView}
        loading={loading}
        error={error}
        scannedAt={result?.scannedAt}
        onRefresh={refresh}
        period={period}
        onPeriodChange={handlePeriodChange}
        overviewDateRange={{
          appliedRange: activeOverviewRange,
          getInitialRange: getInitialOverviewDateRange,
          onApply: setOverviewDateRange,
        }}
      />
      <main className={`main-panel main-panel--${activeView}`}>
        <CompressedDataPanel
          status={compressedData.status}
          pending={compressedData.pending}
          error={compressedData.error}
          scannedAt={result?.scannedAt}
          onRefresh={compressedData.refresh}
        />
        <div key={viewTransitionKey} className="view-transition">
          <AppContent
            activeView={activeView}
            period={period}
            model={contentModel}
            accountActivity={accountActivity}
            onRefresh={refresh}
            budgetModel={budgetModel}
            budgetActions={budgetState.actions}
            budgetTab={activeBudgetTab}
            onBudgetTabChange={handleBudgetTabChange}
            focusedPolicyId={focusedPolicyId}
            onFocusedPolicyConsumed={clearFocusedPolicy}
            onProjectSelect={handleProjectSelect}
            selectedProjectPath={selectedProjectPath}
            periodDateRange={periodDateRange}
            overviewDateFilter={overviewDateFilter}
            onClearProjectFilter={clearProjectFilter}
            costOptimizationModel={costOptimizationModel}
            costProjectOptions={costProjectOptions}
            costProjectOptionsLoading={loading}
            costProjectPath={costOptimizationState.projectPath}
            costOptimizationTab={activeCostOptimizationTab}
            diagnosisId={diagnosisId}
            diagnosisDetailModel={diagnosisDetailModel}
            globalDiagnostics={globalDiagnostics}
            onCostOptimizationTabChange={handleCostOptimizationTabChange}
            onDiagnosisOpen={handleDiagnosisOpen}
            onDiagnosisClose={handleDiagnosisClose}
            onCostProjectPathChange={costOptimizationState.setProjectPath}
            onCostSettingsUpdate={costOptimizationState.updateSettings}
            dataPathSettings={dataPathSettings ?? undefined}
            onSelectDataPath={handleDataPathSelect}
            onUpdateDataPath={handleDataPathUpdate}
            onResetDataPath={handleDataPathReset}
            themeSnapshot={themeState.snapshot}
            themePending={themeState.pending}
            themeFeedback={themeState.feedback}
            onThemeChange={themeState.setPreference}
            views={LAZY_APP_CONTENT_VIEWS}
          />
        </div>
      </main>
    </div>
  );
};

const App: React.FC = () => (
  <TokenDisplayProvider>
    <AppShell />
  </TokenDisplayProvider>
);

export default App;
