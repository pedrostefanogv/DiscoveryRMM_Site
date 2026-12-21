import type { PortalClientUser } from "@/portal/api/portalAuth";

export const PORTAL_STORAGE_KEY = "discovery.portal.auth.session.v1";

export type PortalAuthStage = "anonymous" | "authenticated" | "refreshing" | "logout";

export interface PortalSessionState {
  stage: PortalAuthStage;
  accessToken: string | null;
  refreshToken: string | null;
  expiresAt: number | null;
  clientUser: PortalClientUser | null;
}

export const emptyPortalAuthSession: PortalSessionState = {
  stage: "anonymous",
  accessToken: null,
  refreshToken: null,
  expiresAt: null,
  clientUser: null,
};

function resolveSessionStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function resolveLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadPortalAuthSession(): PortalSessionState {
  if (typeof window === "undefined") {
    return emptyPortalAuthSession;
  }

  try {
    const storage = resolveSessionStorage();
    const raw = storage?.getItem(PORTAL_STORAGE_KEY) ?? null;
    if (!raw) {
      return emptyPortalAuthSession;
    }

    const parsed = JSON.parse(raw) as Partial<PortalSessionState>;
    const hasTokens = Boolean(parsed.accessToken || parsed.refreshToken);
    return {
      ...emptyPortalAuthSession,
      ...parsed,
      stage: hasTokens && parsed.stage === "authenticated" ? "authenticated" : "anonymous",
      accessToken: hasTokens ? (parsed.accessToken ?? null) : null,
      refreshToken: hasTokens ? (parsed.refreshToken ?? null) : null,
      expiresAt: hasTokens && typeof parsed.expiresAt === "number" ? parsed.expiresAt : null,
      clientUser: hasTokens ? (parsed.clientUser ?? null) : null,
    };
  } catch {
    return emptyPortalAuthSession;
  }
}

export function savePortalAuthSession(state: PortalSessionState): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    const storage = resolveSessionStorage();
    if (!storage) return;

    const shouldPersist = Boolean(state.accessToken || state.refreshToken);
    if (!shouldPersist) {
      storage.removeItem(PORTAL_STORAGE_KEY);
      return;
    }

    storage.setItem(PORTAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Fallback in-memory only when storage is restricted.
  }
}

export function clearPortalAuthSession(): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    resolveSessionStorage()?.removeItem(PORTAL_STORAGE_KEY);
    resolveLocalStorage()?.removeItem(PORTAL_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
}
