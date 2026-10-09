// Per-viewer theme preference (a convenience, so localStorage is fine).
export type ThemePref = 'system' | 'dark' | 'light';

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem('theme');
    return v === 'dark' || v === 'light' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function applyTheme(pref: ThemePref = getThemePref()) {
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export function setThemePref(pref: ThemePref) {
  try {
    localStorage.setItem('theme', pref);
  } catch {
    /* private mode: preference just won't persist */
  }
  applyTheme(pref);
}
