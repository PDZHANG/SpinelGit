import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

/** Prefer the native window lifecycle; DOM events remain a browser / IPC fallback. */
export function watchWindowFocus(onChange: (focused: boolean) => void) {
  let disposed = false;
  let native = false;
  let unlisten: (() => void) | undefined;
  const onFocus = (event: FocusEvent) => {
    if (!native && event.target === event.currentTarget) onChange(event.type === 'focus');
  };
  window.addEventListener('focus', onFocus);
  window.addEventListener('blur', onFocus);
  if (isTauri()) {
    void getCurrentWindow()
      .onFocusChanged(({ payload }) => {
        if (!disposed) onChange(payload);
      })
      .then((stop) => {
        if (disposed) stop();
        else {
          native = true;
          unlisten = stop;
        }
      })
      .catch(() => {
        /* Keep DOM focus handling if native registration fails. */
      });
  }
  return () => {
    disposed = true;
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('blur', onFocus);
    unlisten?.();
  };
}
