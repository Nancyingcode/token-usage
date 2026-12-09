/**
 * @file 概览的账号 Token 快照
 * @description 在概览读取资料页快照，离开窗口后清除快照以重新核对当前登录。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AccountTokenActivity } from '../../shared/accountTokenActivityTypes';

export const useAccountTokenActivity = (enabled: boolean) => {
  const [activity, setActivity] = useState<AccountTokenActivity | null>(null);
  const revisionRef = useRef(0);

  const clear = useCallback((): void => {
    revisionRef.current += 1;
    setActivity(null);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    const current = ++revisionRef.current;
    const next = await window.codexUsage.readAccountTokenActivity?.().catch(() => null);
    if (revisionRef.current === current) setActivity(next ?? null);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;

    void refresh();
    const handleFocus = (): void => void refresh();
    // Codex 可在另一个窗口换账号。恢复焦点时重新读取，期间不显示上一次的快照。
    window.addEventListener('blur', clear);
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('blur', clear);
      window.removeEventListener('focus', handleFocus);
      clear();
    };
  }, [enabled, clear, refresh]);

  return { activity, refresh, clear };
};
