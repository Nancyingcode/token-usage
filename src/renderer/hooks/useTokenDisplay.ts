/**
 * @file Token 显示偏好上下文
 * @description 独立渲染的视图默认展示完整读数，应用内由顶层提供当前偏好。
 */
import { createContext, useContext } from 'react';
import { DEFAULT_TOKEN_DISPLAY_UNIT, type TokenDisplayUnit } from '../utils/tokenDisplayPreference';

interface TokenDisplaySettings {
  unit: TokenDisplayUnit;
  setUnit: (unit: TokenDisplayUnit) => void;
}

export const TokenDisplayContext = createContext<TokenDisplaySettings>({
  unit: DEFAULT_TOKEN_DISPLAY_UNIT,
  setUnit: () => undefined,
});

export const useTokenDisplay = (): TokenDisplaySettings => useContext(TokenDisplayContext);
