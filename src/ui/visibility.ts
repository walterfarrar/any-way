export function isHomeScreen(win: Window): boolean {
  const nav = win.navigator as Navigator & { standalone?: boolean };
  return win.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}

export function watchGameVisibility(win: Window, resume: () => void, pause: () => void) {
  const doc = win.document;
  // A visible home-screen app can lack window focus until the next tap.
  const requireFocus = !isHomeScreen(win);
  const sync = () => {
    if (doc.hidden || (requireFocus && !doc.hasFocus())) pause();
    else resume();
  };
  doc.addEventListener("visibilitychange", sync);
  win.addEventListener("pagehide", pause);
  win.addEventListener("pageshow", sync);
  if (requireFocus) {
    win.addEventListener("blur", pause);
    win.addEventListener("focus", sync);
  }
  sync();
  return () => {
    doc.removeEventListener("visibilitychange", sync);
    win.removeEventListener("pagehide", pause);
    win.removeEventListener("pageshow", sync);
    if (requireFocus) {
      win.removeEventListener("blur", pause);
      win.removeEventListener("focus", sync);
    }
  };
}
