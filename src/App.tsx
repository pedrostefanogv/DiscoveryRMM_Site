import { useEffect, useState } from 'react';
import { RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';
import { ApiError } from '@/api';
import { PortalApiError } from '@/portal/api/portalClient';
import { ThemeProvider, useTheme } from '@/theme/ThemeContext';
import { router } from '@/router';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { AuthProvider } from '@/auth/AuthContext';
import { PwaUpdatePrompt } from '@/components/PwaUpdatePrompt';
import { BrowserPushManager } from '@/components/notifications/BrowserPushManager';
import { BrandingRealtimeSync } from '@/components/BrandingRealtimeSync';

const consoleQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,        // 1 min — dados considerados frescos
      gcTime: 10 * 60_000,      // 10 min — cache mantido mesmo sem observers
      // 4xx não são transitórios (404/403/400) — repetir só desperdiça chamadas.
      // Erros de rede/5xx/408/429 podem ser transitórios → até 2 tentativas.
      retry: (failureCount, error) => {
        if (error instanceof ApiError) {
          const retryable = error.status >= 500 || error.status === 408 || error.status === 429;
          return retryable && failureCount < 2;
        }
        return failureCount < 2;
      },
      retryDelay: (attemptIndex) => Math.min(1_000 * 2 ** attemptIndex, 8_000),
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
    // Mutations não são idempotentes (ex.: comandos restart/shutdown a agentes):
    // retry automático pode duplicar a operação quando a rede falha após o
    // servidor já ter processado a requisição.
    mutations: {
      retry: false,
    },
  },
});

const portalQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      retry: (failureCount, error) => {
        if (error instanceof PortalApiError) {
          const retryable = error.status >= 500 || error.status === 408 || error.status === 429;
          return retryable && failureCount < 2;
        }
        return failureCount < 2;
      },
      retryDelay: (attemptIndex) => Math.min(1_000 * 2 ** attemptIndex, 8_000),
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
    mutations: {
      retry: false,
    },
  },
});

function AppToaster() {
  const { mode } = useTheme();
  const isDark = mode === 'dark';

  return (
    <Toaster
      position="top-right"
      toastOptions={{
        duration: 4000,
        style: {
          background: isDark ? '#0f172a' : '#ffffff',
          color: isDark ? '#e2e8f0' : '#0f172a',
          border: isDark
            ? '1px solid rgba(148,163,184,0.25)'
            : '1px solid #e2e8f0',
          borderRadius: '0.75rem',
          boxShadow: isDark
            ? '0 20px 38px rgba(2, 6, 23, 0.55)'
            : '0 10px 25px rgba(0, 0, 0, 0.1)',
        },
        success: {
          iconTheme: {
            primary: '#22c55e',
            secondary: isDark ? '#052e16' : '#f0fdf4',
          },
        },
        error: {
          iconTheme: {
            primary: '#ef4444',
            secondary: isDark ? '#450a0a' : '#fef2f2',
          },
        },
      }}
    />
  );
}

function isPortalPath(pathname: string): boolean {
  return pathname === '/portal' || pathname.startsWith('/portal/');
}

function isDisplayPath(pathname: string): boolean {
  return pathname === '/display' || pathname.startsWith('/display/');
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => router.state.location.pathname);

  useEffect(() => {
    setPathname(router.state.location.pathname);
    return router.subscribe((state) => {
      setPathname(state.location.pathname);
    });
  }, []);

  const isPortal = isPortalPath(pathname);
  const isDisplay = isDisplayPath(pathname);

  if (isDisplay) {
    return (
      <ErrorBoundary>
        <QueryClientProvider client={portalQueryClient}>
          <ThemeProvider>
            <RouterProvider router={router} />
          </ThemeProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    );
  }

  if (isPortal) {
    return (
      <ErrorBoundary>
        <QueryClientProvider client={portalQueryClient}>
          <ThemeProvider>
            <RouterProvider router={router} />
            <AppToaster />
          </ThemeProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <QueryClientProvider client={consoleQueryClient}>
        <ThemeProvider>
          <AuthProvider>
            <RouterProvider router={router} />
            <PwaUpdatePrompt />
            <BrowserPushManager />
            <BrandingRealtimeSync />
            <AppToaster />
          </AuthProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
