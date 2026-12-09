/**
 * @file Electron 应用启动入口
 * @description
 * 初始化主窗口、用量扫描、预算运行时、通知和 IPC，并协调应用生命周期。
 */
import {
  app,
  autoUpdater as nativeAutoUpdater,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  Notification,
  shell,
  type OpenDialogOptions,
} from 'electron';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACCOUNT_TOKEN_ACTIVITY_READ_CHANNEL } from '../shared/ipcChannels';
import { createAccountTokenActivityReader } from './accountTokenActivity';
import { createOperationHandler } from './ipcOperationHandler';
import { createAppUpdateService, type AppUpdateService } from './appUpdateService';
import { createAppUpdateEngine } from './appUpdateEngine';
import { registerAppUpdateIpc } from './appUpdateIpc';
import { createAppOperationGate } from './appOperationGate';
import { createAppUpdatePreparation } from './appUpdatePreparation';
import { createAppUpdateQuitGuard } from './appUpdateQuitGuard';
import { configureStableUserDataPath } from './appPaths';
import { createApplicationRuntime, type ApplicationRuntime } from './applicationRuntime';
import { createBudgetRuntime, type BudgetRuntime } from './budgetRuntime';
import { createBudgetStore } from './budgetStore';
import { getDefaultCodexSessionsDir, getSessionIndexPathForSessionsDir } from './codexPaths';
import { registerCompressedDataIpc } from './compressedDataIpc';
import { createCompressedSessionStore } from './compressedSessionStore';
import {
  createLocalOriginalHasher,
  createThreadedOriginalHasher,
  THREADED_HISTORY_MIN_BYTES,
} from './originalHasher';
import originalHashWorkerSource from './originalHashWorker.mjs?raw';
import { createCompressedUsageService } from './compressedUsageService';
import { createCostOptimizationCacheStore } from './costOptimizationCacheStore';
import { createCostOptimizationConfigStore } from './costOptimizationConfigStore';
import { createCostOptimizationRuntime } from './costOptimizationRuntime';
import { DEFAULT_MODEL_PRICING } from './defaultModelPricing';
import { createPricingStore } from './pricingStore';
import { createPricingSyncService } from './pricingSyncService';
import { registerPricingIpc } from './pricingIpc';
import type { SupportedLocale } from '../shared/i18n/locale';
import { createMainI18n } from './i18n';
import registerUsageIpc from './ipc';
import { createLocaleService } from './localeService';
import { createLocaleStore } from './localeStore';
import {
  createNativeThemeSystemSource,
  createThemeService,
  type ThemeService,
} from './themeService';
import { createThemeStore } from './themeStore';
import { getApplicationMenuPolicy } from './menuPolicy';
import {
  createElectronNotificationAdapter,
  createNotificationService,
} from './notificationService';
import { createUsageScanner } from './usageScanner';
import { createUsageScanCacheStore } from './usageScanCacheStore';
import { createUsageRuntime } from './usageRuntime';
import { createUsageDataPathService } from './usageDataPathService';
import { createUsageDataPathStore } from './usageDataPathStore';
import { createMainWindowOptions } from './windowConfig';
import { registerWindowControlIpc, registerWindowStateEvents } from './windowControls';

const CURRENT_DIRECTORY = fileURLToPath(new URL('.', import.meta.url));
// 发布者在签名构建时注入；本地未配置的构建不能下载或执行在线安装包。
declare const __APP_UPDATE_PUBLISHER__: string;
const APP_RELEASE_PAGE = 'https://github.com/Nancyingcode/token-usage/releases';
const BUDGET_CONFIG_FILENAME = 'budget-config.json';
const COST_OPTIMIZATION_CONFIG_FILENAME = 'cost-optimization-config.json';
const COST_OPTIMIZATION_CACHE_FILENAME = 'cost-optimization-cache.json';
const LOCALE_PREFERENCES_FILENAME = 'locale-preferences.json';
const THEME_PREFERENCES_FILENAME = 'theme-preferences.json';
const USAGE_DATA_PATH_FILENAME = 'usage-data-path.json';
const USAGE_SCAN_CACHE_FILENAME = 'usage-scan-cache.json';
const IMPORTED_SESSIONS_DIRECTORY = 'imported-sessions';

// 随主进程打包固定的模块源码，发行版从 ASAR 启动时也能创建 Node 校验线程。
const ORIGINAL_HASH_WORKER_URL = new URL(
  `data:text/javascript,${encodeURIComponent(originalHashWorkerSource)}`
);
const PRICING_CACHE_FILENAME = 'pricing-cache-v3.json';
const LEGACY_PRICING_CACHE_FILENAME = 'pricing-cache.json';

// 价格同步资源由应用入口拥有，退出时统一释放订阅、IPC、定时器和在途请求。
let disposePricing: (() => void) | undefined;
// 更新服务及 IPC 属于应用进程，退出时统一释放；普通退出不会请求安装。
let appUpdateService: AppUpdateService | undefined;
let unregisterAppUpdateIpc: (() => void) | undefined;
const updateQuitGuard = createAppUpdateQuitGuard(() => appUpdateService?.getSnapshot().phase);

let mainWindow: BrowserWindow | null = null;
let budgetRuntime: BudgetRuntime | undefined;
let applicationRuntime: ApplicationRuntime | undefined;
let applicationThemeService: ThemeService | undefined;
let unregisterIpc: (() => void) | undefined;
let unregisterWindowControls: (() => void) | undefined;

const focusMainWindow = (): void => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  mainWindow.show();
  mainWindow.focus();
};

const selectUsageDataDirectory = async (defaultPath: string): Promise<string | null> => {
  const options: OpenDialogOptions = {
    defaultPath,
    properties: ['openDirectory'],
  };
  const result =
    mainWindow && !mainWindow.isDestroyed()
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);

  return result.canceled ? null : (result.filePaths[0] ?? null);
};

const createWindow = (
  runtime: ApplicationRuntime,
  themeService: ThemeService,
  initialLocale: SupportedLocale
): BrowserWindow => {
  const menuPolicy = getApplicationMenuPolicy(app.isPackaged);
  const window = new BrowserWindow(
    createMainWindowOptions({
      preloadPath: join(CURRENT_DIRECTORY, '../preload/preload.mjs'),
      autoHideMenuBar: menuPolicy.autoHideMenuBar,
      useNativeFrame: menuPolicy.useNativeFrame,
      resolvedTheme: themeService.getSnapshot().resolvedTheme,
      initialLocale,
    })
  );
  const unregisterWindowStateListeners = registerWindowStateEvents(window);
  const startCostAnalysis = (): void => {
    if (window.isDestroyed() && process.platform !== 'darwin') return;
    void runtime.waitForCostOptimization().catch(() => undefined);
  };
  window.on('close', (event) => {
    if (appUpdateService?.getSnapshot().phase === 'preparing') event.preventDefault();
  });

  window.on('focus', () => {
    void runtime.refreshOnFocus().catch(() => undefined);
  });
  window.on('closed', () => {
    unregisterWindowStateListeners();
    // macOS 关闭最后一个窗口后进程继续运行；其他平台在退出时取消尚未开始的分析。
    if (process.platform === 'darwin') startCostAnalysis();
    if (mainWindow === window) {
      mainWindow = null;
    }
  });

  const rendererLoad = process.env.ELECTRON_RENDERER_URL
    ? window.loadURL(process.env.ELECTRON_RENDERER_URL)
    : window.loadFile(join(CURRENT_DIRECTORY, '../renderer/index.html'));
  // 导航失败时 Renderer 无法请求首份用量，仍运行的应用需要继续后台分析。
  void rendererLoad.catch(startCostAnalysis);

  mainWindow = window;
  return window;
};

const initializeApplication = async (): Promise<void> => {
  const operationGate = createAppOperationGate();
  const userDataPath = configureStableUserDataPath(app);
  const localeStore = createLocaleStore(join(userDataPath, LOCALE_PREFERENCES_FILENAME));
  const themeStore = createThemeStore(join(userDataPath, THEME_PREFERENCES_FILENAME));
  const defaultSessionsDir = getDefaultCodexSessionsDir();
  const usageDataPathStore = createUsageDataPathStore(join(userDataPath, USAGE_DATA_PATH_FILENAME));
  const [initialLocale, initialThemePreference, storedSessionsDir] = await Promise.all([
    localeStore.load(app.getLocale()),
    themeStore.load(),
    usageDataPathStore.load(),
  ]);
  const mainI18n = await createMainI18n(initialLocale);
  const localeService = createLocaleService({
    initialLocale,
    i18n: mainI18n,
    store: localeStore,
  });
  const themeService = createThemeService({
    initialPreference: initialThemePreference,
    store: themeStore,
    systemSource: createNativeThemeSystemSource(nativeTheme),
  });
  const scanner = createUsageScanner({
    cacheStore: createUsageScanCacheStore(join(userDataPath, USAGE_SCAN_CACHE_FILENAME)),
  });
  const initialSessionsDir = storedSessionsDir ?? defaultSessionsDir;
  const compressedUsageService = createCompressedUsageService({
    initialSessionsDir,
    store: createCompressedSessionStore({
      storageDir: join(userDataPath, IMPORTED_SESSIONS_DIRECTORY),
      createOriginalHasher: (bufferBytes, historyBytes) =>
        historyBytes >= THREADED_HISTORY_MIN_BYTES
          ? createThreadedOriginalHasher(ORIGINAL_HASH_WORKER_URL, bufferBytes)
          : createLocalOriginalHasher(bufferBytes),
    }),
    scanCycle: (sessionsDir) =>
      scanner.scanCycle({
        sessionsDir,
        sessionIndexPath: getSessionIndexPathForSessionsDir(sessionsDir),
      }),
  });
  const budgetStore = createBudgetStore(join(userDataPath, BUDGET_CONFIG_FILENAME));
  const costConfigStore = createCostOptimizationConfigStore(
    join(userDataPath, COST_OPTIMIZATION_CONFIG_FILENAME)
  );
  const costCacheStore = createCostOptimizationCacheStore(
    join(userDataPath, COST_OPTIMIZATION_CACHE_FILENAME)
  );
  const notificationService = createNotificationService(
    (policyId) => {
      focusMainWindow();
      budgetRuntime?.navigateToPolicy(policyId);
    },
    createElectronNotificationAdapter(Notification),
    mainI18n
  );
  const usageRuntime = createUsageRuntime({
    scanCycle: compressedUsageService.scanCycle,
    subscribeExternalCycle: compressedUsageService.subscribeCycle,
    onDirectoryChange: compressedUsageService.setDirectory,
    onStop: compressedUsageService.stop,
    drainExternal: compressedUsageService.drain,
    initialSessionsDir,
    now: Date.now,
    setIntervalFn: (callback, delay) => setInterval(callback, delay),
    clearIntervalFn: (intervalId) => clearInterval(intervalId),
  });
  const currentBudgetRuntime = createBudgetRuntime({
    store: budgetStore,
    defaultPricing: DEFAULT_MODEL_PRICING,
    notify: notificationService.notify,
  });
  const pricingService = createPricingSyncService({
    store: createPricingStore(
      join(userDataPath, PRICING_CACHE_FILENAME),
      join(userDataPath, LEGACY_PRICING_CACHE_FILENAME)
    ),
    builtIn: DEFAULT_MODEL_PRICING,
    applyPrices: currentBudgetRuntime.replacePricing,
  });
  await pricingService.initialize();
  const costRuntime = createCostOptimizationRuntime({
    configStore: costConfigStore,
    cacheStore: costCacheStore,
    sessionsDir: initialSessionsDir,
    defaultPricing: currentBudgetRuntime.getSnapshot().pricing,
  });
  const currentApplicationRuntime = createApplicationRuntime({
    usageRuntime,
    budgetRuntime: currentBudgetRuntime,
    costRuntime,
  });
  const usageDataPathService = createUsageDataPathService({
    defaultSessionsDir,
    initialSessionsDir,
    store: usageDataPathStore,
    updateSessionsDir: usageRuntime.updateSessionsDir,
  });
  budgetRuntime = currentBudgetRuntime;
  applicationRuntime = currentApplicationRuntime;
  applicationThemeService = themeService;

  await currentApplicationRuntime.initialize('after-initial-usage');
  const unregisterPricing = registerPricingIpc(pricingService, () => mainWindow, operationGate);
  const unsubscribePricingBudget = currentBudgetRuntime.subscribe((snapshot) => {
    void pricingService.check(snapshot.unpricedModels.length > 0);
  });
  disposePricing = () => {
    unregisterPricing();
    unsubscribePricingBudget();
    pricingService.destroy();
  };
  const unregisterUsageIpc = registerUsageIpc({
    operationGate,
    applicationRuntime: currentApplicationRuntime,
    usageRuntime,
    budgetRuntime: currentBudgetRuntime,
    costRuntime,
    localeService,
    themeService,
    usageDataPathService,
    selectUsageDataDirectory,
    getWindow: () => mainWindow,
  });
  const accountActivity = createAccountTokenActivityReader();
  const registerHandler = createOperationHandler(operationGate);
  registerHandler(ACCOUNT_TOKEN_ACTIVITY_READ_CHANNEL, (event) => {
    const contents = mainWindow?.webContents;
    if (!contents || event.sender !== contents || event.senderFrame !== contents.mainFrame) {
      return null;
    }
    return accountActivity.read();
  });
  const unregisterCompressedDataIpc = registerCompressedDataIpc({
    operationGate,
    getStatus: compressedUsageService.getStatus,
    refresh: compressedUsageService.refresh,
    subscribe: compressedUsageService.subscribe,
    getWindow: () => mainWindow,
  });
  unregisterIpc = () => {
    accountActivity.cancel();
    ipcMain.removeHandler(ACCOUNT_TOKEN_ACTIVITY_READ_CHANNEL);
    unregisterUsageIpc();
    unregisterCompressedDataIpc();
  };
  unregisterWindowControls = registerWindowControlIpc();

  let unavailableReason: 'development' | 'platform' | 'publisher-missing' | undefined;
  if (!app.isPackaged) unavailableReason = 'development';
  else if (process.platform !== 'win32' || process.arch !== 'x64') unavailableReason = 'platform';
  else if (!__APP_UPDATE_PUBLISHER__) unavailableReason = 'publisher-missing';

  const currentAppUpdateService = createAppUpdateService({
    currentVersion: app.getVersion(),
    engine: async () => {
      const { AppNsisUpdater } = await import('./appNsisUpdater');
      return createAppUpdateEngine(
        new AppNsisUpdater({
          provider: 'github',
          owner: 'Nancyingcode',
          repo: 'token-usage',
          private: false,
          protocol: 'https',
        }),
        __APP_UPDATE_PUBLISHER__
      );
    },
    unavailableReason,
    prepareForInstall: createAppUpdatePreparation(
      operationGate,
      pricingService,
      currentApplicationRuntime
    ),
    confirmInstall: async () => {
      const window = mainWindow;
      const version = currentAppUpdateService.getSnapshot().targetVersion;
      if (!window || window.isDestroyed() || !version) return false;
      const result = await dialog.showMessageBox(window, {
        type: 'question',
        title: mainI18n.t('appUpdate:confirmTitle'),
        message: mainI18n.t('appUpdate:confirmMessage', {
          version,
        }),
        detail: mainI18n.t('appUpdate:confirmDetail'),
        buttons: [mainI18n.t('appUpdate:confirmCancel'), mainI18n.t('appUpdate:confirmInstall')],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      return result.response === 1;
    },
  });
  appUpdateService = currentAppUpdateService;
  unregisterAppUpdateIpc = registerAppUpdateIpc(
    currentAppUpdateService,
    () => mainWindow,
    () => shell.openExternal(APP_RELEASE_PAGE)
  );

  const menuPolicy = getApplicationMenuPolicy(app.isPackaged);
  if (menuPolicy.removeApplicationMenu) {
    Menu.setApplicationMenu(null);
  }

  createWindow(currentApplicationRuntime, themeService, initialLocale);
  currentApplicationRuntime.start();
  pricingService.start();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(currentApplicationRuntime, themeService, localeService.getLocale());
    }
  });
};

void app.whenReady().then(initializeApplication);

nativeAutoUpdater.on('before-quit-for-update', updateQuitGuard.markUpdateQuit);
app.on('before-quit', (event) => {
  if (updateQuitGuard.preventQuit()) {
    event.preventDefault();
    return;
  }
  unregisterAppUpdateIpc?.();
  unregisterAppUpdateIpc = undefined;
  appUpdateService?.destroy();
  appUpdateService = undefined;
  nativeAutoUpdater.removeListener('before-quit-for-update', updateQuitGuard.markUpdateQuit);
  disposePricing?.();
  disposePricing = undefined;
  applicationRuntime?.stop();
  applicationThemeService?.destroy();
  applicationThemeService = undefined;
  unregisterIpc?.();
  unregisterIpc = undefined;
  unregisterWindowControls?.();
  unregisterWindowControls = undefined;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
