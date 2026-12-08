import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { getPublicBranding } from '@/services/configurationApi';
import { darken, normalizeHex } from './color';

export interface BrandingConfig {
  applicationName: string;
  logoUrl: string | null;
  logoLightUrl: string | null;
  logoDarkUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  sidebarColor: string | null;
  headerColor: string | null;
  companyName: string | null;
  companyWebsite: string | null;
  supportEmail: string | null;
  loginSubtitle: string | null;
  loginFooterText: string | null;
  showLoginFeatureCards: boolean;
}

export type ThemeMode = 'light' | 'dark';

// Paleta alinhada ao ícone do produto: base indigo + destaque magenta/pink.
export const defaultBranding: BrandingConfig = {
  applicationName: 'Discovery RMM',
  logoUrl: null,
  logoLightUrl: null,
  logoDarkUrl: null,
  faviconUrl: null,
  primaryColor: '#6366f1', // indigo-500
  secondaryColor: '#ec4899', // pink-500
  sidebarColor: null,
  headerColor: null,
  companyName: null,
  companyWebsite: null,
  supportEmail: null,
  loginSubtitle: null,
  loginFooterText: null,
  showLoginFeatureCards: true,
};

interface ThemeContextValue {
  mode: ThemeMode;
  toggleMode: () => void;
  setMode: (mode: ThemeMode) => void;
  branding: BrandingConfig;
  updateBranding: (patch: Partial<BrandingConfig>) => void;
  resetBranding: () => void;
}

export const BRANDING_STORAGE_KEY = 'discovery-rmm-branding';
export const THEME_MODE_STORAGE_KEY = 'discovery-rmm-theme-mode';

export const BRANDING_MAX_LENGTHS = {
  applicationName: 80,
  assetUrl: 500,
  companyName: 120,
  companyWebsite: 255,
  supportEmail: 254,
  loginSubtitle: 160,
  loginFooterText: 200,
} as const;

const INTERNAL_BRANDING_ASSET_PATH_REGEX =
  /^\/api\/v1\/public\/branding\/assets\/(logo-light|logo-dark|favicon)(\?v=[a-zA-Z0-9_-]{1,64})?$/;
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const UNSAFE_URL_CHARS_REGEX = /[\s"'<>\\]/;

export function hasControlChars(value: string): boolean {
  return CONTROL_CHAR_REGEX.test(value);
}

export function sanitizeExternalHttpUrl(
  raw: unknown,
  maxLength: number = BRANDING_MAX_LENGTHS.companyWebsite,
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLength) return null;
  if (CONTROL_CHAR_REGEX.test(trimmed) || UNSAFE_URL_CHARS_REGEX.test(trimmed)) return null;
  if (trimmed.startsWith('//')) return null;

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== 'https:' && protocol !== 'http:') return null;
    if (!parsed.hostname) return null;
    return trimmed;
  } catch {
    return null;
  }
}

export function sanitizeBrandingAssetUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > BRANDING_MAX_LENGTHS.assetUrl) return null;
  if (CONTROL_CHAR_REGEX.test(trimmed) || UNSAFE_URL_CHARS_REGEX.test(trimmed)) return null;
  if (INTERNAL_BRANDING_ASSET_PATH_REGEX.test(trimmed)) {
    return trimmed;
  }
  return sanitizeExternalHttpUrl(trimmed, BRANDING_MAX_LENGTHS.assetUrl);
}

export function isValidBrandingEmail(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > BRANDING_MAX_LENGTHS.supportEmail) return false;
  if (CONTROL_CHAR_REGEX.test(trimmed) || /\s/.test(trimmed)) return false;

  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0 || atIndex === trimmed.length - 1) return false;
  if (trimmed.indexOf('@', atIndex + 1) !== -1) return false;

  const domain = trimmed.slice(atIndex + 1);
  return (
    domain.includes('.') &&
    !domain.startsWith('.') &&
    !domain.endsWith('.') &&
    !domain.includes('..')
  );
}

function sanitizeTextField(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength || CONTROL_CHAR_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function normalizeBranding(
  raw: Record<string, unknown> | null | undefined,
  base: BrandingConfig = defaultBranding,
): BrandingConfig {
  if (!raw || typeof raw !== 'object') {
    return base;
  }

  const appNameCandidate =
    sanitizeTextField(raw.applicationName, BRANDING_MAX_LENGTHS.applicationName) ??
    sanitizeTextField(raw.appName, BRANDING_MAX_LENGTHS.applicationName) ??
    base.applicationName;

  const primaryCandidate =
    normalizeHex(typeof raw.primaryColor === 'string' ? raw.primaryColor : null) ??
    base.primaryColor;

  const secondaryRaw =
    'secondaryColor' in raw
      ? raw.secondaryColor
      : 'accentColor' in raw
        ? raw.accentColor
        : undefined;
  const secondaryCandidate =
    normalizeHex(typeof secondaryRaw === 'string' ? secondaryRaw : null) ??
    base.secondaryColor;

  const hexOrNull = (val: unknown): string | null =>
    normalizeHex(typeof val === 'string' ? val : null);

  return {
    applicationName: appNameCandidate,
    logoUrl: 'logoUrl' in raw ? sanitizeBrandingAssetUrl(raw.logoUrl) : sanitizeBrandingAssetUrl(base.logoUrl),
    logoLightUrl: 'logoLightUrl' in raw ? sanitizeBrandingAssetUrl(raw.logoLightUrl) : sanitizeBrandingAssetUrl(base.logoLightUrl),
    logoDarkUrl: 'logoDarkUrl' in raw ? sanitizeBrandingAssetUrl(raw.logoDarkUrl) : sanitizeBrandingAssetUrl(base.logoDarkUrl),
    faviconUrl: 'faviconUrl' in raw ? sanitizeBrandingAssetUrl(raw.faviconUrl) : sanitizeBrandingAssetUrl(base.faviconUrl),
    primaryColor: primaryCandidate,
    secondaryColor: secondaryCandidate,
    sidebarColor: 'sidebarColor' in raw ? hexOrNull(raw.sidebarColor) : base.sidebarColor,
    headerColor: 'headerColor' in raw ? hexOrNull(raw.headerColor) : base.headerColor,
    companyName:
      'companyName' in raw
        ? sanitizeTextField(raw.companyName, BRANDING_MAX_LENGTHS.companyName)
        : base.companyName,
    companyWebsite:
      'companyWebsite' in raw
        ? sanitizeExternalHttpUrl(raw.companyWebsite, BRANDING_MAX_LENGTHS.companyWebsite)
        : sanitizeExternalHttpUrl(base.companyWebsite, BRANDING_MAX_LENGTHS.companyWebsite),
    supportEmail:
      'supportEmail' in raw
        ? (isValidBrandingEmail(raw.supportEmail) ? String(raw.supportEmail).trim() : null)
        : base.supportEmail,
    loginSubtitle:
      'loginSubtitle' in raw
        ? sanitizeTextField(raw.loginSubtitle, BRANDING_MAX_LENGTHS.loginSubtitle)
        : base.loginSubtitle,
    loginFooterText:
      'loginFooterText' in raw
        ? sanitizeTextField(raw.loginFooterText, BRANDING_MAX_LENGTHS.loginFooterText)
        : base.loginFooterText,
    showLoginFeatureCards:
      typeof raw.showLoginFeatureCards === 'boolean'
        ? raw.showLoginFeatureCards
        : base.showLoginFeatureCards,
  };
}

export function resolveBrandingLogo(
  branding: Partial<Pick<BrandingConfig, 'logoUrl' | 'logoLightUrl' | 'logoDarkUrl'>> | null | undefined,
  mode: ThemeMode = 'dark',
): string | null {
  if (!branding) return null;
  if (mode === 'dark') {
    return branding.logoDarkUrl || branding.logoUrl || null;
  }
  return branding.logoLightUrl || branding.logoUrl || null;
}

export function readStoredBranding(): BrandingConfig {
  try {
    const raw = localStorage.getItem(BRANDING_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return normalizeBranding(parsed as Record<string, unknown>, defaultBranding);
      }
    }
  } catch { /* ignore */ }
  return defaultBranding;
}

function saveBranding(b: BrandingConfig) {
  try {
    localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(b));
  } catch { /* ignore */ }
}

function applyCSSVars(b: BrandingConfig, mode: ThemeMode) {
  const root = document.documentElement;
  const primaryHex = normalizeHex(b.primaryColor) ?? defaultBranding.primaryColor;
  const secondaryHex = normalizeHex(b.secondaryColor) ?? defaultBranding.secondaryColor;

  // A cor de branding é a referência. No tema claro aplicamos uma variação mais
  // escura (contraste sobre fundos claros); no escuro usamos a cor como escolhida.
  root.style.setProperty(
    '--color-primary',
    mode === 'dark' ? primaryHex : darken(primaryHex, 0.18),
  );
  root.style.setProperty(
    '--color-accent',
    mode === 'dark' ? secondaryHex : darken(secondaryHex, 0.18),
  );

  if (mode === 'dark') {
    const sidebarHex = normalizeHex(b.sidebarColor);
    const headerHex = normalizeHex(b.headerColor);
    if (sidebarHex) {
      root.style.setProperty('--color-sidebar', sidebarHex);
    } else {
      root.style.removeProperty('--color-sidebar');
    }
    if (headerHex) {
      root.style.setProperty('--color-header', headerHex);
    } else {
      root.style.removeProperty('--color-header');
    }
  } else {
    root.style.removeProperty('--color-sidebar');
    root.style.removeProperty('--color-header');
  }
}

function applyDocumentBranding(b: BrandingConfig, mode: ThemeMode) {
  document.title = b.applicationName || defaultBranding.applicationName;

  const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (favicon) {
    favicon.setAttribute('href', sanitizeBrandingAssetUrl(b.faviconUrl) ?? '/icon.ico');
  }

  let manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!manifestLink) {
    manifestLink = document.createElement('link');
    manifestLink.rel = 'manifest';
    document.head.appendChild(manifestLink);
  }
  manifestLink.setAttribute('href', '/api/v1/public/branding/manifest.webmanifest');

  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeMeta) {
    const darkThemeColor =
      normalizeHex(b.headerColor) ??
      normalizeHex(b.sidebarColor) ??
      '#0b1220';
    themeMeta.setAttribute('content', mode === 'dark' ? darkThemeColor : '#f8fafc');
  }
}

function readStoredThemeMode(): ThemeMode | null {
  try {
    const stored = localStorage.getItem(THEME_MODE_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch { /* ignore */ }
  return null;
}

function saveThemeMode(mode: ThemeMode) {
  try {
    localStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
  } catch { /* ignore */ }
}

function loadThemeMode(): ThemeMode {
  const stored = readStoredThemeMode();
  if (stored) return stored;

  // Fallback: respeita preferência do sistema (alinhado ao script inline de index.html)
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch { /* ignore */ }
  }

  return 'dark'; // default: dark quando matchMedia indisponível
}

function applyThemeMode(mode: ThemeMode) {
  document.documentElement.classList.toggle('dark', mode === 'dark');
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [branding, setBranding] = useState(readStoredBranding);
  const [mode, setModeState] = useState<ThemeMode>(loadThemeMode);
  const userModifiedRef = useRef(false);

  // Sincroniza branding público do servidor ao inicializar (sem FOUC graças ao cache local).
  useEffect(() => {
    if (typeof fetch !== 'function') {
      return;
    }

    let active = true;
    getPublicBranding()
      .then((remote) => {
        if (!active || userModifiedRef.current || !remote || typeof remote !== 'object') {
          return;
        }
        setBranding(normalizeBranding(remote as Record<string, unknown>, defaultBranding));
      })
      .catch(() => {
        // Sem conexão ou ambiente de teste sem servidor: mantém cache local / defaults.
      });

    return () => {
      active = false;
    };
  }, []);

  // Persiste branding no localStorage para zero-FOUC no próximo boot
  useEffect(() => {
    saveBranding(branding);
  }, [branding]);

  // Sincroniza branding entre abas abertas no mesmo navegador via evento storage
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== BRANDING_STORAGE_KEY || !event.newValue) {
        return;
      }
      try {
        const parsed = JSON.parse(event.newValue) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setBranding(normalizeBranding(parsed as Record<string, unknown>, defaultBranding));
        }
      } catch { /* ignore */ }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // Aplica modo claro/escuro, variáveis CSS e metadados do documento (title, favicon, theme-color)
  useEffect(() => {
    applyThemeMode(mode);
    applyCSSVars(branding, mode);
    applyDocumentBranding(branding, mode);
  }, [mode, branding]);

  // Escuta mudanças de prefers-color-scheme (se o usuário não escolheu manualmente)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    let mql: MediaQueryList;
    try {
      mql = window.matchMedia('(prefers-color-scheme: dark)');
    } catch {
      return;
    }
    const handleChange = (e: MediaQueryListEvent) => {
      // Só muda automaticamente se não houver preferência explícita válida salva
      if (!readStoredThemeMode()) {
        setModeState(e.matches ? 'dark' : 'light');
      }
    };
    if (mql && typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleChange);
      return () => {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', handleChange);
        }
      };
    } else if (mql && typeof mql.addListener === 'function') {
      mql.addListener(handleChange);
      return () => {
        if (typeof mql.removeListener === 'function') {
          mql.removeListener(handleChange);
        }
      };
    }
  }, []);

  const toggleMode = useCallback(() => {
    setModeState(prev => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      saveThemeMode(next);
      return next;
    });
  }, []);

  const setMode = useCallback((newMode: ThemeMode) => {
    saveThemeMode(newMode);
    setModeState(newMode);
  }, []);

  const updateBranding = useCallback((patch: Partial<BrandingConfig>) => {
    userModifiedRef.current = true;
    setBranding(prev => normalizeBranding(patch as Record<string, unknown>, prev));
  }, []);

  const resetBranding = useCallback(() => {
    userModifiedRef.current = true;
    setBranding(defaultBranding);
  }, []);

  return (
    <ThemeContext.Provider value={{ mode, toggleMode, setMode, branding, updateBranding, resetBranding }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
