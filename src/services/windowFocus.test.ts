import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { watchWindowFocus } from './windowFocus';

const native = vi.hoisted(() => ({ isTauri: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: native.isTauri }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onFocusChanged: native.listen }),
}));
beforeEach(() => {
  vi.resetAllMocks();
  native.isTauri.mockReturnValue(false);
});
afterEach(() => vi.restoreAllMocks());

describe('window focus adapter', () => {
  it('uses window focus in the browser and ignores focus moving between controls', () => {
    const callback = vi.fn();
    const stop = watchWindowFocus(callback);
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    expect(callback).not.toHaveBeenCalled();
    fireEvent.focus(window);
    fireEvent.blur(window);
    expect(callback.mock.calls).toEqual([[true], [false]]);
    stop();
    fireEvent.focus(window);
    expect(callback).toHaveBeenCalledTimes(2);
    input.remove();
  });

  it('prefers native focus and releases its subscription', async () => {
    native.isTauri.mockReturnValue(true);
    const release = vi.fn();
    native.listen.mockResolvedValue(release);
    const callback = vi.fn();
    const stop = watchWindowFocus(callback);
    await Promise.resolve();
    native.listen.mock.calls[0][0]({ payload: true });
    fireEvent.focus(window);
    native.listen.mock.calls[0][0]({ payload: false });
    expect(callback.mock.calls).toEqual([[true], [false]]);
    stop();
    expect(release).toHaveBeenCalledOnce();
    native.listen.mock.calls[0][0]({ payload: true });
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it('releases a native subscription that finishes registering after cleanup', async () => {
    native.isTauri.mockReturnValue(true);
    let register!: (release: () => void) => void;
    native.listen.mockImplementation(
      () =>
        new Promise((resolve) => {
          register = resolve;
        }),
    );
    const callback = vi.fn();
    const stop = watchWindowFocus(callback);
    stop();
    const release = vi.fn();
    register(release);
    await Promise.resolve();
    expect(release).toHaveBeenCalledOnce();
    native.listen.mock.calls[0][0]({ payload: true });
    expect(callback).not.toHaveBeenCalled();
  });

  it('retains DOM fallback when native registration fails', async () => {
    native.isTauri.mockReturnValue(true);
    native.listen.mockRejectedValue(new Error('IPC not available'));
    const callback = vi.fn();
    const stop = watchWindowFocus(callback);
    await Promise.resolve();
    await Promise.resolve();
    fireEvent.focus(window);
    expect(callback).toHaveBeenCalledWith(true);
    stop();
  });
});
