/**
 * @file Token 读数偏好
 * @description 按本地窗口的显示设置恢复单位，存储故障时仍允许本次选择生效。
 */
export const TOKEN_DISPLAY_UNITS = ['full', 'chinese', 'international'] as const;
export type TokenDisplayUnit = (typeof TOKEN_DISPLAY_UNITS)[number];

const STORAGE_KEY = 'codex-token-usage.token-display-unit';
export const DEFAULT_TOKEN_DISPLAY_UNIT: TokenDisplayUnit = 'full';

export const loadTokenDisplayUnit = (): TokenDisplayUnit => {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return TOKEN_DISPLAY_UNITS.find((unit) => unit === stored) ?? DEFAULT_TOKEN_DISPLAY_UNIT;
  } catch {
    return DEFAULT_TOKEN_DISPLAY_UNIT;
  }
};

export const saveTokenDisplayUnit = (unit: TokenDisplayUnit): void => {
  try {
    window.localStorage.setItem(STORAGE_KEY, unit);
  } catch {
    // 存储不可用时，窗口仍以当前内存中的偏好展示用量。
  }
};
