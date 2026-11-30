import { useCallback, useMemo, useState, type PropsWithChildren } from 'react';
import { TokenDisplayContext } from '../hooks/useTokenDisplay';
import {
  loadTokenDisplayUnit,
  saveTokenDisplayUnit,
  type TokenDisplayUnit,
} from '../utils/tokenDisplayPreference';

export const TokenDisplayProvider = ({ children }: PropsWithChildren) => {
  const [currentUnit, setCurrentUnit] = useState(loadTokenDisplayUnit);
  const setUnit = useCallback((next: TokenDisplayUnit) => {
    setCurrentUnit(next);
    saveTokenDisplayUnit(next);
  }, []);
  const preference = useMemo(() => ({ unit: currentUnit, setUnit }), [currentUnit, setUnit]);
  return <TokenDisplayContext.Provider value={preference}>{children}</TokenDisplayContext.Provider>;
};
