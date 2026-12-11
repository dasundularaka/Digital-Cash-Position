import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import {
  HighContrastBorderStrength,
  HighContrastFocusRing,
  HighContrastVariant,
  ThemeMode,
  ThemePreferences,
} from '../types';

export const THEME_STORAGE_KEY = 'ot_theme_preferences_v1';

export type ResolvedTheme = 'light' | 'dark' | 'hc-dark' | 'hc-light' | 'hc-amber';

export const DEFAULT_THEME_PREFERENCES: ThemePreferences = {
  mode: 'light',
  highContrastVariant: 'hc-dark',
  highContrastAccent: '#FFD60A',
  borderStrength: 'strong',
  focusRingStyle: 'thick',
  reduceTransparency: true,
  underlineLinks: false,
  updatedAt: '',
};

export const HIGH_CONTRAST_ACCENTS: Array<{
  hex: string;
  label: string;
  recommendedFor: HighContrastVariant | 'all';
}> = [
  { hex: '#FFD60A', label: 'High-Vis Gold', recommendedFor: 'hc-dark' },
  { hex: '#38BDF8', label: 'Electric Cyan', recommendedFor: 'hc-dark' },
  { hex: '#FFFFFF', label: 'Pure White', recommendedFor: 'hc-dark' },
  { hex: '#4ADE80', label: 'Signal Green', recommendedFor: 'hc-dark' },
  { hex: '#0033CC', label: 'Cobalt Ink', recommendedFor: 'hc-light' },
  { hex: '#000000', label: 'Jet Black', recommendedFor: 'hc-light' },
  { hex: '#FFE066', label: 'Warm Amber', recommendedFor: 'hc-amber' },
];

const VALID_MODES: ThemeMode[] = ['system', 'light', 'dark', 'high-contrast'];
const VALID_HC_VARIANTS: HighContrastVariant[] = ['hc-dark', 'hc-light', 'hc-amber'];
const VALID_BORDERS: HighContrastBorderStrength[] = ['standard', 'strong'];
const VALID_FOCUS: HighContrastFocusRing[] = ['standard', 'thick'];

function sanitizeAccentHex(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed) || /^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return fallback;
}

export function normalizeThemePreferences(
  raw?: Partial<ThemePreferences> | null
): ThemePreferences {
  const mode = VALID_MODES.includes(raw?.mode as ThemeMode)
    ? (raw?.mode as ThemeMode)
    : DEFAULT_THEME_PREFERENCES.mode;

  const highContrastVariant = VALID_HC_VARIANTS.includes(
    raw?.highContrastVariant as HighContrastVariant
  )
    ? (raw?.highContrastVariant as HighContrastVariant)
    : DEFAULT_THEME_PREFERENCES.highContrastVariant;

  const defaultAccent =
    highContrastVariant === 'hc-light'
      ? '#0033CC'
      : highContrastVariant === 'hc-amber'
      ? '#FFE066'
      : '#FFD60A';

  return {
    mode,
    highContrastVariant,
    highContrastAccent: sanitizeAccentHex(raw?.highContrastAccent, defaultAccent),
    borderStrength: VALID_BORDERS.includes(raw?.borderStrength as HighContrastBorderStrength)
      ? (raw?.borderStrength as HighContrastBorderStrength)
      : DEFAULT_THEME_PREFERENCES.borderStrength,
    focusRingStyle: VALID_FOCUS.includes(raw?.focusRingStyle as HighContrastFocusRing)
      ? (raw?.focusRingStyle as HighContrastFocusRing)
      : DEFAULT_THEME_PREFERENCES.focusRingStyle,
    reduceTransparency:
      raw?.reduceTransparency !== undefined
        ? Boolean(raw.reduceTransparency)
        : DEFAULT_THEME_PREFERENCES.reduceTransparency,
    underlineLinks:
      raw?.underlineLinks !== undefined
        ? Boolean(raw.underlineLinks)
        : DEFAULT_THEME_PREFERENCES.underlineLinks,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

export function readStoredThemePreferences(): ThemePreferences {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (raw) {
        return normalizeThemePreferences(JSON.parse(raw) as Partial<ThemePreferences>);
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_THEME_PREFERENCES;
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveTheme(prefs: ThemePreferences, systemPrefersDark: boolean): ResolvedTheme {
  if (prefs.mode === 'high-contrast') {
    return prefs.highContrastVariant;
  }
  if (prefs.mode === 'dark') return 'dark';
  if (prefs.mode === 'light') return 'light';
  return systemPrefersDark ? 'dark' : 'light';
}

function getContrastForegroundForHex(hex: string): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? '#000000' : '#FFFFFF';
}

export function applyThemePreferencesToDocument(
  prefs: ThemePreferences,
  systemPrefersDark: boolean
): ResolvedTheme {
  const resolved = resolveTheme(prefs, systemPrefersDark);
  if (typeof document === 'undefined') return resolved;

  const root = document.documentElement;
  const isDarkSurface = resolved === 'dark' || resolved === 'hc-dark' || resolved === 'hc-amber';
  const isHc = resolved === 'hc-dark' || resolved === 'hc-light' || resolved === 'hc-amber';

  root.classList.toggle('dark', isDarkSurface);
  root.classList.toggle('hc', isHc);
  root.classList.toggle('hc-dark', resolved === 'hc-dark');
  root.classList.toggle('hc-light', resolved === 'hc-light');
  root.classList.toggle('hc-amber', resolved === 'hc-amber');
  root.classList.toggle('hc-strong-borders', isHc && prefs.borderStrength === 'strong');
  root.classList.toggle('hc-thick-focus', isHc && prefs.focusRingStyle === 'thick');
  root.classList.toggle('hc-solid', isHc && prefs.reduceTransparency);
  root.classList.toggle('hc-underline', isHc && prefs.underlineLinks);

  root.setAttribute('data-theme', resolved);
  root.setAttribute('data-theme-mode', prefs.mode);
  root.style.colorScheme = isDarkSurface ? 'dark' : 'light';

  if (isHc) {
    root.style.setProperty('--hc-accent', prefs.highContrastAccent);
    root.style.setProperty('--hc-accent-fg', getContrastForegroundForHex(prefs.highContrastAccent));
    root.style.setProperty('--hc-focus-color', prefs.highContrastAccent);
    root.style.setProperty(
      '--hc-focus-width',
      prefs.focusRingStyle === 'thick' ? '3px' : '2px'
    );
    root.style.setProperty(
      '--hc-border-width',
      prefs.borderStrength === 'strong' ? '2px' : '1px'
    );
  } else {
    root.style.removeProperty('--hc-accent');
    root.style.removeProperty('--hc-accent-fg');
    root.style.removeProperty('--hc-focus-color');
    root.style.removeProperty('--hc-focus-width');
    root.style.removeProperty('--hc-border-width');
  }

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    const metaColor =
      resolved === 'hc-dark' || resolved === 'hc-amber'
        ? '#000000'
        : resolved === 'hc-light'
        ? '#FFFFFF'
        : resolved === 'dark'
        ? '#0b0f16'
        : '#1e293b';
    themeColorMeta.setAttribute('content', metaColor);
  }

  return resolved;
}

interface ThemeContextValue {
  preferences: ThemePreferences;
  systemPrefersDark: boolean;
  resolvedTheme: ResolvedTheme;
  isDark: boolean;
  isHighContrast: boolean;
  isHighContrastLight: boolean;
  updateThemePreferences: (
    next: Partial<ThemePreferences> | ((prev: ThemePreferences) => ThemePreferences)
  ) => void;
  resetThemePreferences: () => void;
  bindUserSyncTarget: (uid: string | null, remotePref?: ThemePreferences | null) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [preferences, setPreferences] = useState<ThemePreferences>(() =>
    readStoredThemePreferences()
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    getSystemPrefersDark()
  );

  const syncedUidRef = useRef<string | null>(null);
  const lastRemoteAppliedUidRef = useRef<string | null>(null);

  // Listen to OS/browser system theme changes in real time
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      setSystemPrefersDark(e.matches);
    };
    setSystemPrefersDark(media.matches);
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', handleChange);
      return () => media.removeEventListener('change', handleChange);
    }
    media.addListener(handleChange);
    return () => media.removeListener(handleChange);
  }, []);

  const resolvedTheme = useMemo(
    () => applyThemePreferencesToDocument(preferences, systemPrefersDark),
    [preferences, systemPrefersDark]
  );

  const persistLocalAndRemote = useCallback((nextPrefs: ThemePreferences) => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(nextPrefs));
      }
    } catch {
      // ignore storage errors
    }

    const uid = syncedUidRef.current;
    if (uid) {
      updateDoc(doc(db, 'users', uid), {
        themePreference: nextPrefs,
        updatedAt: new Date().toISOString(),
      }).catch(() => {
        // Silent fallback when offline or unauthenticated
      });
    }
  }, []);

  const updateThemePreferences = useCallback(
    (next: Partial<ThemePreferences> | ((prev: ThemePreferences) => ThemePreferences)) => {
      setPreferences((prev) => {
        const draft = typeof next === 'function' ? next(prev) : { ...prev, ...next };
        const normalized = normalizeThemePreferences({
          ...draft,
          updatedAt: new Date().toISOString(),
        });
        persistLocalAndRemote(normalized);
        return normalized;
      });
    },
    [persistLocalAndRemote]
  );

  const resetThemePreferences = useCallback(() => {
    const resetVal: ThemePreferences = {
      ...DEFAULT_THEME_PREFERENCES,
      updatedAt: new Date().toISOString(),
    };
    setPreferences(resetVal);
    persistLocalAndRemote(resetVal);
  }, [persistLocalAndRemote]);

  const bindUserSyncTarget = useCallback(
    (uid: string | null, remotePref?: ThemePreferences | null) => {
      syncedUidRef.current = uid;
      if (!uid) {
        lastRemoteAppliedUidRef.current = null;
        return;
      }

      if (remotePref && lastRemoteAppliedUidRef.current !== uid) {
        lastRemoteAppliedUidRef.current = uid;
        const normalizedRemote = normalizeThemePreferences(remotePref);
        setPreferences((localCurrent) => {
          const localTime = localCurrent.updatedAt ? Date.parse(localCurrent.updatedAt) : 0;
          const remoteTime = normalizedRemote.updatedAt
            ? Date.parse(normalizedRemote.updatedAt)
            : 0;
          if (!localTime || remoteTime > localTime) {
            try {
              if (typeof window !== 'undefined' && window.localStorage) {
                window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(normalizedRemote));
              }
            } catch {
              // ignore
            }
            return normalizedRemote;
          }
          return localCurrent;
        });
      } else if (!remotePref && lastRemoteAppliedUidRef.current !== uid) {
        lastRemoteAppliedUidRef.current = uid;
      }
    },
    []
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      preferences,
      systemPrefersDark,
      resolvedTheme,
      isDark:
        resolvedTheme === 'dark' || resolvedTheme === 'hc-dark' || resolvedTheme === 'hc-amber',
      isHighContrast:
        resolvedTheme === 'hc-dark' ||
        resolvedTheme === 'hc-light' ||
        resolvedTheme === 'hc-amber',
      isHighContrastLight: resolvedTheme === 'hc-light',
      updateThemePreferences,
      resetThemePreferences,
      bindUserSyncTarget,
    }),
    [
      preferences,
      systemPrefersDark,
      resolvedTheme,
      updateThemePreferences,
      resetThemePreferences,
      bindUserSyncTarget,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
