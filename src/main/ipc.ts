/**
 * @file 主进程 IPC 注册
 * @description 在类型化通道上连接 Renderer 与主进程运行时，集中注册处理器并应用外部链接策略。
 */
import { ipcMain, shell, type BrowserWindow } from 'electron';
import { createOperationHandler } from './ipcOperationHandler';
import type { AppOperationGate } from './appOperationGate';
import type {
  BudgetPolicyInput,
  BudgetThresholds,
  ModelPricingOverrideInput,
  UnknownModelPricingInput,
} from '../shared/budgetTypes';
import type {
  CostOptimizationIpcResponse,
  CostOptimizationQuery,
  CostOptimizationSettings,
  SessionDiagnosisRequest,
} from '../shared/costOptimizationTypes';
import {
  BUDGET_DELETE_POLICY_CHANNEL,
  BUDGET_DELETE_UNKNOWN_MODEL_PRICING_CHANNEL,
  BUDGET_GET_SNAPSHOT_CHANNEL,
  BUDGET_NAVIGATE_CHANNEL,
  BUDGET_RESET_PRICING_CHANNEL,
  BUDGET_SAVE_POLICY_CHANNEL,
  BUDGET_SAVE_PRICING_CHANNEL,
  BUDGET_SAVE_UNKNOWN_MODEL_PRICING_CHANNEL,
  BUDGET_UPDATED_CHANNEL,
  BUDGET_UPDATE_THRESHOLDS_CHANNEL,
  COST_OPTIMIZATION_GET_SNAPSHOT_CHANNEL,
  COST_OPTIMIZATION_GET_SESSION_DIAGNOSIS_CHANNEL,
  COST_OPTIMIZATION_UPDATED_CHANNEL,
  COST_OPTIMIZATION_UPDATE_SETTINGS_CHANNEL,
  LOCALE_GET_CHANNEL,
  LOCALE_SET_CHANNEL,
  LOCALE_UPDATED_CHANNEL,
  OPEN_EXTERNAL_CHANNEL,
  THEME_GET_CHANNEL,
  THEME_SET_CHANNEL,
  THEME_UPDATED_CHANNEL,
  USAGE_GET_INITIAL_CHANNEL,
  USAGE_DATA_PATH_GET_CHANNEL,
  USAGE_DATA_PATH_RESET_CHANNEL,
  USAGE_DATA_PATH_SELECT_CHANNEL,
  USAGE_DATA_PATH_UPDATE_CHANNEL,
  USAGE_SCAN_CHANNEL,
  USAGE_START_UPDATES_CHANNEL,
  USAGE_UPDATED_CHANNEL,
} from '../shared/ipcChannels';
import type { UsageDataPathIpcResponse } from '../shared/usageDataPathTypes';
import type { ApplicationRuntime } from './applicationRuntime';
import type { BudgetRuntime } from './budgetRuntime';
import {
  CostOptimizationRuntimeValidationError,
  type CostOptimizationRuntime,
} from './costOptimizationRuntime';
import { isAllowedExternalUrl } from './externalUrlPolicy';
import type { LocaleService } from './localeService';
import type { ThemeService } from './themeService';
import type { UsageRuntime } from './usageRuntime';
import type { UsageScanResult } from '../shared/usageTypes';
import { UsageDataPathServiceError, type UsageDataPathService } from './usageDataPathService';

export interface UsageIpcDependencies {
  operationGate?: AppOperationGate;
  applicationRuntime: ApplicationRuntime;
  usageRuntime: UsageRuntime;
  budgetRuntime: BudgetRuntime;
  costRuntime: Pick<
    CostOptimizationRuntime,
    'getSnapshot' | 'getSessionDiagnosis' | 'updateSettings' | 'subscribe'
  >;
  localeService: LocaleService;
  themeService: ThemeService;
  usageDataPathService: UsageDataPathService;
  selectUsageDataDirectory: (defaultPath: string) => Promise<string | null>;
  getWindow: () => BrowserWindow | null;
}

const HANDLED_CHANNELS = [
  USAGE_GET_INITIAL_CHANNEL,
  USAGE_START_UPDATES_CHANNEL,
  USAGE_SCAN_CHANNEL,
  USAGE_DATA_PATH_GET_CHANNEL,
  USAGE_DATA_PATH_SELECT_CHANNEL,
  USAGE_DATA_PATH_UPDATE_CHANNEL,
  USAGE_DATA_PATH_RESET_CHANNEL,
  BUDGET_GET_SNAPSHOT_CHANNEL,
  BUDGET_SAVE_POLICY_CHANNEL,
  BUDGET_DELETE_POLICY_CHANNEL,
  BUDGET_UPDATE_THRESHOLDS_CHANNEL,
  BUDGET_SAVE_PRICING_CHANNEL,
  BUDGET_RESET_PRICING_CHANNEL,
  BUDGET_SAVE_UNKNOWN_MODEL_PRICING_CHANNEL,
  BUDGET_DELETE_UNKNOWN_MODEL_PRICING_CHANNEL,
  COST_OPTIMIZATION_GET_SNAPSHOT_CHANNEL,
  COST_OPTIMIZATION_GET_SESSION_DIAGNOSIS_CHANNEL,
  COST_OPTIMIZATION_UPDATE_SETTINGS_CHANNEL,
  LOCALE_GET_CHANNEL,
  LOCALE_SET_CHANNEL,
  THEME_GET_CHANNEL,
  THEME_SET_CHANNEL,
  OPEN_EXTERNAL_CHANNEL,
] as const;

const sendToRenderer = (
  getWindow: UsageIpcDependencies['getWindow'],
  channel: string,
  payload: unknown
): void => {
  const window = getWindow();

  if (window && !window.isDestroyed()) {
    window.webContents.send(channel, payload);
  }
};

const runCostOptimizationOperation = async <Result>(
  waitForReady: () => Promise<void>,
  operation: () => Result | Promise<Result>
): Promise<CostOptimizationIpcResponse<Result>> => {
  try {
    await waitForReady();
    return {
      ok: true,
      value: await operation(),
    };
  } catch (error) {
    if (error instanceof CostOptimizationRuntimeValidationError) {
      return {
        ok: false,
        error: {
          kind: 'validation',
          message: 'Cost optimization input is invalid.',
          issues: error.issues,
        },
      };
    }

    return {
      ok: false,
      error: {
        kind: 'unexpected',
        message: 'Cost optimization operation failed.',
        issues: [],
      },
    };
  }
};

const runUsageDataPathOperation = async <Result>(
  operation: () => Result | Promise<Result>
): Promise<UsageDataPathIpcResponse<Result>> => {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error instanceof UsageDataPathServiceError ? error.code : 'unexpected',
      },
    };
  }
};

const registerUsageIpc = ({
  operationGate,
  applicationRuntime,
  usageRuntime,
  budgetRuntime,
  costRuntime,
  localeService,
  themeService,
  usageDataPathService,
  selectUsageDataDirectory,
  getWindow,
}: UsageIpcDependencies): (() => void) => {
  const registerHandler = createOperationHandler(operationGate);
  // 每次页面激活都替换发送目标，旧读取完成时不能向重载后的文档补发快照。
  let deliverUsage: ((result: UsageScanResult) => void) | undefined;
  registerHandler(USAGE_START_UPDATES_CHANNEL, async (event) => {
    const frame = event.senderFrame;
    const window = getWindow();
    if (!frame || !window || window.isDestroyed() || window.webContents.mainFrame !== frame) {
      throw new Error('Usage updates require the current main frame.');
    }
    let lastDelivered: UsageScanResult | undefined;
    const deliver = (result: UsageScanResult): void => {
      if (window.isDestroyed() || frame.isDestroyed() || frame.detached) return;
      if (getWindow()?.webContents.mainFrame !== frame || lastDelivered === result) return;
      // 字符串可穿过 preload 的隔离边界，避免 contextBridge 深拷贝全部用量片段。
      frame.send(USAGE_UPDATED_CHANNEL, JSON.stringify(result));
      lastDelivered = result;
    };
    deliverUsage = deliver;
    const initial = await applicationRuntime.getInitialUsage();
    // 读取期间已发布的最新结果优先；初始读取和实时更新共享同一个完整载荷通道。
    if (deliverUsage === deliver && !lastDelivered) deliver(initial);
  });
  registerHandler(USAGE_GET_INITIAL_CHANNEL, () => applicationRuntime.getInitialUsage());
  registerHandler(USAGE_SCAN_CHANNEL, () => applicationRuntime.refresh());
  registerHandler(USAGE_DATA_PATH_GET_CHANNEL, () => usageDataPathService.getSettings());
  registerHandler(USAGE_DATA_PATH_SELECT_CHANNEL, () =>
    selectUsageDataDirectory(usageDataPathService.getSettings().sessionsDir)
  );
  registerHandler(USAGE_DATA_PATH_UPDATE_CHANNEL, (_event, sessionsDir: unknown) =>
    runUsageDataPathOperation(() => usageDataPathService.update(sessionsDir))
  );
  registerHandler(USAGE_DATA_PATH_RESET_CHANNEL, () =>
    runUsageDataPathOperation(() => usageDataPathService.reset())
  );
  registerHandler(BUDGET_GET_SNAPSHOT_CHANNEL, () => budgetRuntime.getSnapshot());
  registerHandler(BUDGET_SAVE_POLICY_CHANNEL, (_event, input: BudgetPolicyInput) =>
    budgetRuntime.savePolicy(input)
  );
  registerHandler(BUDGET_DELETE_POLICY_CHANNEL, (_event, id: string) =>
    budgetRuntime.deletePolicy(id)
  );
  registerHandler(BUDGET_UPDATE_THRESHOLDS_CHANNEL, (_event, input: BudgetThresholds) =>
    budgetRuntime.updateThresholds(input)
  );
  registerHandler(BUDGET_SAVE_PRICING_CHANNEL, (_event, input: ModelPricingOverrideInput) =>
    budgetRuntime.savePricingOverride(input)
  );
  registerHandler(BUDGET_RESET_PRICING_CHANNEL, (_event, modelId: string) =>
    budgetRuntime.resetPricingOverride(modelId)
  );
  registerHandler(
    BUDGET_SAVE_UNKNOWN_MODEL_PRICING_CHANNEL,
    (_event, input: UnknownModelPricingInput) => budgetRuntime.saveUnknownModelPricing(input)
  );
  registerHandler(BUDGET_DELETE_UNKNOWN_MODEL_PRICING_CHANNEL, () =>
    budgetRuntime.deleteUnknownModelPricing()
  );
  registerHandler(COST_OPTIMIZATION_GET_SNAPSHOT_CHANNEL, (_event, query: CostOptimizationQuery) =>
    runCostOptimizationOperation(applicationRuntime.waitForCostOptimization, () =>
      costRuntime.getSnapshot(query)
    )
  );
  registerHandler(
    COST_OPTIMIZATION_GET_SESSION_DIAGNOSIS_CHANNEL,
    (_event, request: SessionDiagnosisRequest) =>
      runCostOptimizationOperation(applicationRuntime.waitForCostOptimization, () =>
        costRuntime.getSessionDiagnosis(request)
      )
  );
  registerHandler(
    COST_OPTIMIZATION_UPDATE_SETTINGS_CHANNEL,
    (_event, settings: CostOptimizationSettings) =>
      runCostOptimizationOperation(applicationRuntime.waitForCostOptimization, () =>
        costRuntime.updateSettings(settings)
      )
  );
  registerHandler(LOCALE_GET_CHANNEL, () => localeService.getLocale());
  registerHandler(LOCALE_SET_CHANNEL, (_event, locale: unknown) => localeService.setLocale(locale));
  registerHandler(THEME_GET_CHANNEL, () => themeService.getSnapshot());
  registerHandler(THEME_SET_CHANNEL, (_event, preference: unknown) =>
    themeService.setPreference(preference)
  );
  registerHandler(OPEN_EXTERNAL_CHANNEL, async (_event, url: string) => {
    if (typeof url !== 'string' || !isAllowedExternalUrl(url)) {
      throw new TypeError('External URL is not allowed.');
    }

    await shell.openExternal(url);
  });

  const unsubscribeBudget = budgetRuntime.subscribe((snapshot) =>
    sendToRenderer(getWindow, BUDGET_UPDATED_CHANNEL, snapshot)
  );
  const unsubscribeUsage = usageRuntime.subscribe((result) => deliverUsage?.(result));
  const unsubscribeNavigation = budgetRuntime.subscribeNavigation((policyId) =>
    sendToRenderer(getWindow, BUDGET_NAVIGATE_CHANNEL, policyId)
  );
  const unsubscribeCostOptimization = costRuntime.subscribe((snapshot) =>
    sendToRenderer(getWindow, COST_OPTIMIZATION_UPDATED_CHANNEL, snapshot)
  );
  const unsubscribeLocale = localeService.subscribe((locale) =>
    sendToRenderer(getWindow, LOCALE_UPDATED_CHANNEL, locale)
  );
  const unsubscribeTheme = themeService.subscribe((snapshot) =>
    sendToRenderer(getWindow, THEME_UPDATED_CHANNEL, snapshot)
  );

  return () => {
    deliverUsage = undefined;
    unsubscribeBudget();
    unsubscribeUsage();
    unsubscribeNavigation();
    unsubscribeCostOptimization();
    unsubscribeLocale();
    unsubscribeTheme();
    HANDLED_CHANNELS.forEach((channel) => ipcMain.removeHandler(channel));
  };
};

export default registerUsageIpc;
