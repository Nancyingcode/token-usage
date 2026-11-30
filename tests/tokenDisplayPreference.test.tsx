// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TokenDisplayProvider } from '../src/renderer/components/TokenDisplayProvider';
import { useTokenDisplay } from '../src/renderer/hooks/useTokenDisplay';

const STORAGE_KEY = 'codex-token-usage.token-display-unit';

const Reader = () => {
  const { unit, setUnit } = useTokenDisplay();
  return <button onClick={() => setUnit('chinese')}>{unit}</button>;
};

const mount = () =>
  render(
    <TokenDisplayProvider>
      <Reader />
    </TokenDisplayProvider>
  );

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('application token display preference', () => {
  it.each([null, '', 'legacy'])('defaults to full for %s', (stored) => {
    if (stored !== null) window.localStorage.setItem(STORAGE_KEY, stored);
    mount();
    expect(screen.getByRole('button').textContent).toBe('full');
  });

  it('restores the selected unit on the first render after restarting', () => {
    window.localStorage.setItem(STORAGE_KEY, 'international');
    const view = mount();
    fireEvent.click(screen.getByRole('button', { name: 'international' }));
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('chinese');
    view.unmount();
    mount();
    expect(screen.getByRole('button').textContent).toBe('chinese');
  });

  it('keeps the current selection usable when local storage is unavailable', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'full' }));
    expect(screen.getByRole('button').textContent).toBe('chinese');
  });
});
