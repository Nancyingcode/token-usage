/**
 * @file IPC 通道目录
 * @description 集中定义主进程、preload 与 Renderer 共用的稳定通道名称。
 */
export const USAGE_SCAN_CHANNEL = 'usage:scan';
export const ACCOUNT_TOKEN_ACTIVITY_READ_CHANNEL = 'account-token-activity:read';
export const APP_UPDATE_GET_CHANNEL = 'app-update:get';
export const APP_UPDATE_CHECK_CHANNEL = 'app-update:check';
export const APP_UPDATE_DOWNLOAD_CHANNEL = 'app-update:download';
export const APP_UPDATE_INSTALL_CHANNEL = 'app-update:install';
export const APP_UPDATE_OPEN_RELEASE_CHANNEL = 'app-update:open-release';
export const APP_UPDATE_UPDATED_CHANNEL = 'app-update:updated';
export const PRICING_GET_CHANNEL = 'pricing:get';
export const PRICING_REFRESH_CHANNEL = 'pricing:refresh';
export const PRICING_SET_AUTO_CHANNEL = 'pricing:set-auto';
export const PRICING_UPDATED_CHANNEL = 'pricing:updated';
export const USAGE_GET_INITIAL_CHANNEL = 'usage:get-initial';
export const USAGE_START_UPDATES_CHANNEL = 'usage:start-updates';
export const USAGE_UPDATED_CHANNEL = 'usage:updated';
export const COMPRESSED_DATA_GET_STATUS_CHANNEL = 'compressed-data:get-status';
export const COMPRESSED_DATA_REFRESH_CHANNEL = 'compressed-data:refresh';
export const COMPRESSED_DATA_UPDATED_CHANNEL = 'compressed-data:updated';
export const USAGE_DATA_PATH_GET_CHANNEL = 'usage-data-path:get';
export const USAGE_DATA_PATH_SELECT_CHANNEL = 'usage-data-path:select';
export const USAGE_DATA_PATH_UPDATE_CHANNEL = 'usage-data-path:update';
export const USAGE_DATA_PATH_RESET_CHANNEL = 'usage-data-path:reset';
export const BUDGET_GET_SNAPSHOT_CHANNEL = 'budget:get-snapshot';
export const BUDGET_SAVE_POLICY_CHANNEL = 'budget:save-policy';
export const BUDGET_DELETE_POLICY_CHANNEL = 'budget:delete-policy';
export const BUDGET_UPDATE_THRESHOLDS_CHANNEL = 'budget:update-thresholds';
export const BUDGET_SAVE_PRICING_CHANNEL = 'budget:save-pricing';
export const BUDGET_RESET_PRICING_CHANNEL = 'budget:reset-pricing';
export const BUDGET_SAVE_UNKNOWN_MODEL_PRICING_CHANNEL = 'budget:save-unknown-model-pricing';
export const BUDGET_DELETE_UNKNOWN_MODEL_PRICING_CHANNEL = 'budget:delete-unknown-model-pricing';
export const BUDGET_UPDATED_CHANNEL = 'budget:updated';
export const BUDGET_NAVIGATE_CHANNEL = 'budget:navigate';
export const COST_OPTIMIZATION_GET_SNAPSHOT_CHANNEL = 'cost-optimization:get-snapshot';
export const COST_OPTIMIZATION_GET_SESSION_DIAGNOSIS_CHANNEL =
  'cost-optimization:get-session-diagnosis';
export const COST_OPTIMIZATION_UPDATE_SETTINGS_CHANNEL = 'cost-optimization:update-settings';
export const COST_OPTIMIZATION_UPDATED_CHANNEL = 'cost-optimization:updated';
export const OPEN_EXTERNAL_CHANNEL = 'app:open-external';
export const LOCALE_GET_CHANNEL = 'locale:get';
export const LOCALE_SET_CHANNEL = 'locale:set';
export const LOCALE_UPDATED_CHANNEL = 'locale:updated';
export const THEME_GET_CHANNEL = 'theme:get';
export const THEME_SET_CHANNEL = 'theme:set';
export const THEME_UPDATED_CHANNEL = 'theme:updated';
export const WINDOW_MINIMIZE_CHANNEL = 'window:minimize';
export const WINDOW_TOGGLE_MAXIMIZE_CHANNEL = 'window:toggle-maximize';
export const WINDOW_CLOSE_CHANNEL = 'window:close';
export const WINDOW_GET_STATE_CHANNEL = 'window:get-state';
export const WINDOW_STATE_CHANGED_CHANNEL = 'window:state-changed';
