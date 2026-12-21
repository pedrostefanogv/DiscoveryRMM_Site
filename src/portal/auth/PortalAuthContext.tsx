import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  portalAuthApi,
  type PortalAuthTokensResponse,
  type PortalClientUser,
} from "@/portal/api/portalAuth";
import { PortalApiError, configurePortalApiClient } from "@/portal/api/portalClient";
import {
  clearPortalAuthSession,
  emptyPortalAuthSession,
  loadPortalAuthSession,
  savePortalAuthSession,
  type PortalSessionState,
} from "./portalStorage";
import {
  onPortalCrossTabMessage,
  postPortalCrossTabMessage,
  replyPortalTokensTo,
  type PortalCrossTabMessage,
} from "./portalCrossTabSync";

interface PortalAuthContextValue {
  session: PortalSessionState;
  clientUser: PortalClientUser | null;
  isAuthenticated: boolean;
  isBootstrapping: boolean;
  completeExchange: (code: string) => Promise<PortalClientUser>;
  refreshSession: () => Promise<string | null>;
  logout: () => Promise<void>;
}

const PortalAuthContext = createContext<PortalAuthContextValue | null>(null);

const DEFAULT_PORTAL_EXPIRY_SECONDS = 900; // 15 min

function decodeJwtExpSeconds(token: string): number | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) {
      return Math.max(1, Math.floor(payload.exp - Date.now() / 1000));
    }
  } catch {
    // Token não decodificável no cliente; usa fallback.
  }
  return null;
}

function resolveExpiresInSeconds(
  expiresInSeconds: number | undefined,
  expiresAtIso: string | undefined,
  accessToken: string,
): number {
  if (typeof expiresInSeconds === "number" && Number.isFinite(expiresInSeconds) && expiresInSeconds > 0) {
    return expiresInSeconds;
  }
  if (expiresAtIso) {
    const parsedMs = Date.parse(expiresAtIso);
    if (Number.isFinite(parsedMs)) {
      return Math.max(1, Math.floor((parsedMs - Date.now()) / 1000));
    }
  }
  return decodeJwtExpSeconds(accessToken) ?? DEFAULT_PORTAL_EXPIRY_SECONDS;
}

function applyPortalTokens(response: PortalAuthTokensResponse): PortalSessionState {
  const expiresInSeconds = resolveExpiresInSeconds(
    response.expiresInSeconds,
    response.expiresAt,
    response.accessToken,
  );
  return {
    stage: "authenticated",
    accessToken: response.accessToken,
    refreshToken: response.refreshToken,
    expiresAt: Date.now() + expiresInSeconds * 1000,
    clientUser: response.clientUser,
  };
}

export function PortalAuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<PortalSessionState>(loadPortalAuthSession);
  const [isBootstrapping, setIsBootstrapping] = useState(true);

  const accessTokenRef = useRef(session.accessToken);
  const refreshTokenRef = useRef(session.refreshToken);
  const sessionRef = useRef(session);

  const lastActivityAtRef = useRef(Date.now());
  const lastRefreshAttemptAtRef = useRef(0);
  const refreshRetryCountRef = useRef(0);
  const refreshInFlightRef = useRef<Promise<string | null> | null>(null);
  const MAX_REFRESH_RETRIES = 3;
  const REFRESH_RETRY_BASE_DELAY_MS = 2_000;

  const isCrossTabLogoutRef = useRef(false);
  const isCrossTabTokenRef = useRef(false);
  const pendingTokenRequestersRef = useRef<Set<string>>(new Set());

  const broadcastTokens = useCallback(
    (tokens: {
      accessToken: string;
      refreshToken: string;
      expiresAt: number;
      clientUser: PortalClientUser | null;
    }) => {
      if (!isCrossTabTokenRef.current) {
        postPortalCrossTabMessage({
          type: "TOKEN_REFRESHED",
          ...tokens,
        });

        if (pendingTokenRequestersRef.current.size > 0) {
          for (const requesterId of pendingTokenRequestersRef.current) {
            replyPortalTokensTo(requesterId, tokens);
          }
          pendingTokenRequestersRef.current.clear();
        }
      }
      isCrossTabTokenRef.current = false;
    },
    [],
  );

  const recordActivity = useCallback(() => {
    lastActivityAtRef.current = Date.now();
  }, []);

  useEffect(() => {
    accessTokenRef.current = session.accessToken;
    refreshTokenRef.current = session.refreshToken;
    sessionRef.current = session;
    savePortalAuthSession(session);
    isCrossTabTokenRef.current = false;
  }, [session]);

  const clearSession = useCallback(() => {
    const emptyState = emptyPortalAuthSession;
    accessTokenRef.current = null;
    refreshTokenRef.current = null;
    sessionRef.current = emptyState;
    refreshInFlightRef.current = null;
    clearPortalAuthSession();
    setSession(emptyState);
    queryClient.clear();
    refreshRetryCountRef.current = 0;

    if (!isCrossTabLogoutRef.current) {
      postPortalCrossTabMessage({ type: "LOGOUT" });
    }
    isCrossTabLogoutRef.current = false;
  }, [queryClient]);

  const refreshSession = useCallback((): Promise<string | null> => {
    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }

    const snapshotRefreshToken = refreshTokenRef.current;
    if (!snapshotRefreshToken) {
      return Promise.resolve(null);
    }

    const promise = (async (): Promise<string | null> => {
      for (let attempt = 0; attempt <= MAX_REFRESH_RETRIES; attempt++) {
        if (refreshTokenRef.current !== snapshotRefreshToken) {
          return accessTokenRef.current;
        }

        try {
          const response = await portalAuthApi.refresh(snapshotRefreshToken);
          if (refreshTokenRef.current !== snapshotRefreshToken) {
            return accessTokenRef.current;
          }

          refreshRetryCountRef.current = 0;
          const nextState = applyPortalTokens(response);
          accessTokenRef.current = nextState.accessToken;
          refreshTokenRef.current = nextState.refreshToken;
          sessionRef.current = nextState;
          savePortalAuthSession(nextState);
          setSession(nextState);
          broadcastTokens({
            accessToken: nextState.accessToken!,
            refreshToken: nextState.refreshToken!,
            expiresAt: nextState.expiresAt!,
            clientUser: nextState.clientUser,
          });
          return nextState.accessToken;
        } catch (error: unknown) {
          if (refreshTokenRef.current !== snapshotRefreshToken) {
            return accessTokenRef.current;
          }

          const isApiError =
            error instanceof PortalApiError ||
            (typeof error === "object" && error !== null && "status" in error);

          if (isApiError) {
            const status = (error as { status?: number }).status;
            if (status === 401 || status === 403) {
              clearSession();
              return null;
            }
          }

          refreshRetryCountRef.current = attempt + 1;
          if (attempt < MAX_REFRESH_RETRIES) {
            const delay = REFRESH_RETRY_BASE_DELAY_MS * Math.pow(2, attempt);
            await new Promise((resolve) => setTimeout(resolve, delay));

            if (refreshTokenRef.current !== snapshotRefreshToken) {
              return accessTokenRef.current;
            }

            const currentAccessToken = accessTokenRef.current;
            if (currentAccessToken && (sessionRef.current.expiresAt ?? 0) > Date.now()) {
              return currentAccessToken;
            }
            continue;
          }

          clearSession();
          return null;
        }
      }

      return null;
    })().finally(() => {
      if (refreshInFlightRef.current === promise) {
        refreshInFlightRef.current = null;
      }
    });

    refreshInFlightRef.current = promise;
    return promise;
  }, [broadcastTokens, clearSession]);

  const completeExchange = useCallback(
    async (code: string): Promise<PortalClientUser> => {
      const response = await portalAuthApi.exchange(code);
      const nextState = applyPortalTokens(response);
      accessTokenRef.current = nextState.accessToken;
      refreshTokenRef.current = nextState.refreshToken;
      sessionRef.current = nextState;
      refreshInFlightRef.current = null;
      refreshRetryCountRef.current = 0;
      savePortalAuthSession(nextState);
      setSession(nextState);
      broadcastTokens({
        accessToken: nextState.accessToken!,
        refreshToken: nextState.refreshToken!,
        expiresAt: nextState.expiresAt!,
        clientUser: nextState.clientUser,
      });
      return response.clientUser;
    },
    [broadcastTokens],
  );

  const logout = useCallback(async () => {
    const accessToken = accessTokenRef.current;
    const refreshToken = refreshTokenRef.current;

    setSession((previous) => ({ ...previous, stage: "logout" }));

    try {
      if (accessToken) {
        await portalAuthApi.logout(accessToken, refreshToken);
      }
    } catch {
      // Logout local prossegue mesmo se a revogação remota falhar.
    } finally {
      clearSession();
    }
  }, [clearSession]);

  // Configura exclusivamente o portalClient (NUNCA src/api/client.ts).
  useEffect(() => {
    configurePortalApiClient({
      getAccessToken: () => accessTokenRef.current,
      refreshAccessToken: refreshSession,
      onAuthFailure: clearSession,
    });
  }, [clearSession, refreshSession]);

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      if (!refreshTokenRef.current) {
        setIsBootstrapping(false);
        return;
      }

      await refreshSession();
      if (!cancelled) {
        setIsBootstrapping(false);
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [refreshSession]);

  useEffect(() => {
    return onPortalCrossTabMessage((message: PortalCrossTabMessage) => {
      switch (message.type) {
        case "TOKEN_REFRESHED":
          if (message.accessToken && message.refreshToken) {
            isCrossTabTokenRef.current = true;
            const nextState: PortalSessionState = {
              stage: "authenticated",
              accessToken: message.accessToken,
              refreshToken: message.refreshToken,
              expiresAt: message.expiresAt,
              clientUser: message.clientUser,
            };
            accessTokenRef.current = nextState.accessToken;
            refreshTokenRef.current = nextState.refreshToken;
            sessionRef.current = nextState;
            refreshInFlightRef.current = null;
            savePortalAuthSession(nextState);
            setSession(nextState);
          }
          break;

        case "LOGOUT":
          isCrossTabLogoutRef.current = true;
          clearSession();
          break;

        case "TOKEN_REQUEST":
          if (!message.from) break;
          {
            const requesterId = message.from;
            const remaining = (sessionRef.current.expiresAt ?? 0) - Date.now();
            if (remaining < 3 * 60 * 1000 && refreshTokenRef.current) {
              pendingTokenRequestersRef.current.add(requesterId);
              void refreshSession();
            } else if (
              sessionRef.current.stage === "authenticated" &&
              sessionRef.current.accessToken &&
              sessionRef.current.refreshToken &&
              sessionRef.current.expiresAt
            ) {
              replyPortalTokensTo(requesterId, {
                accessToken: sessionRef.current.accessToken,
                refreshToken: sessionRef.current.refreshToken,
                expiresAt: sessionRef.current.expiresAt,
                clientUser: sessionRef.current.clientUser,
              });
            }
          }
          break;
      }
    });
  }, [clearSession, refreshSession]);

  useEffect(() => {
    if (!session.accessToken || !session.refreshToken || !session.expiresAt) {
      return;
    }

    const REFRESH_THRESHOLD_MS = 3 * 60 * 1000;
    const ACTIVITY_WINDOW_MS = 10 * 60 * 1000;
    const REFRESH_THROTTLE_MS = 30_000;

    lastActivityAtRef.current = Date.now();
    lastRefreshAttemptAtRef.current = 0;

    const activityEvents: (keyof WindowEventMap)[] = [
      "mousedown",
      "keydown",
      "touchstart",
      "scroll",
      "click",
    ];
    activityEvents.forEach((event) =>
      window.addEventListener(event, recordActivity, { passive: true } as AddEventListenerOptions),
    );

    const intervalId = window.setInterval(() => {
      const now = Date.now();
      const expiresAt = sessionRef.current.expiresAt ?? 0;
      const remaining = expiresAt - now;
      const idleFor = now - lastActivityAtRef.current;

      if (remaining <= 0) {
        void refreshSession();
        return;
      }

      if (
        remaining < REFRESH_THRESHOLD_MS &&
        idleFor < ACTIVITY_WINDOW_MS &&
        now - lastRefreshAttemptAtRef.current > REFRESH_THROTTLE_MS
      ) {
        lastRefreshAttemptAtRef.current = now;
        void refreshSession();
      }
    }, 5_000);

    return () => {
      window.clearInterval(intervalId);
      activityEvents.forEach((event) => window.removeEventListener(event, recordActivity));
    };
  }, [recordActivity, refreshSession, session.accessToken, session.expiresAt, session.refreshToken]);

  const value = useMemo<PortalAuthContextValue>(
    () => ({
      session,
      clientUser: session.clientUser,
      isAuthenticated: Boolean(session.accessToken),
      isBootstrapping,
      completeExchange,
      refreshSession,
      logout,
    }),
    [session, isBootstrapping, completeExchange, refreshSession, logout],
  );

  return <PortalAuthContext.Provider value={value}>{children}</PortalAuthContext.Provider>;
}

export function usePortalAuth() {
  const ctx = useContext(PortalAuthContext);
  if (!ctx) {
    throw new Error("usePortalAuth must be used within PortalAuthProvider");
  }
  return ctx;
}
