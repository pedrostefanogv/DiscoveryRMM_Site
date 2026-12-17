import { useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '@/components/ui';

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

export function PwaUpdatePrompt() {
  const checkIntervalRef = useRef<number | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const hadControllerRef = useRef<boolean>(
    typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller),
  );
  const [controllerUpdated, setControllerUpdated] = useState(false);

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    immediate: true,
    onRegisteredSW(_, registration) {
      if (!registration) return;
      registrationRef.current = registration;

      if (checkIntervalRef.current !== null) {
        window.clearInterval(checkIntervalRef.current);
      }
      checkIntervalRef.current = window.setInterval(() => {
        void registration.update();
      }, CHECK_INTERVAL_MS);
    },
  });

  useEffect(() => {
    const checkForUpdates = () => {
      if (registrationRef.current) {
        void registrationRef.current.update();
      } else {
        void updateServiceWorker(false);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates();
      }
    };

    const onOnline = () => {
      checkForUpdates();
    };

    const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
    const onControllerChange = () => {
      if (hadControllerRef.current) {
        setControllerUpdated(true);
      } else {
        hadControllerRef.current = true;
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    sw?.addEventListener?.('controllerchange', onControllerChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      sw?.removeEventListener?.('controllerchange', onControllerChange);
      if (checkIntervalRef.current !== null) {
        window.clearInterval(checkIntervalRef.current);
      }
    };
  }, [updateServiceWorker]);

  if (!needRefresh && !controllerUpdated) return null;

  return (
    <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-1/2 z-[1000] w-[min(92vw,720px)] -translate-x-1/2 rounded-xl border border-sky-500/35 bg-surface/95 p-4 shadow-2xl backdrop-blur lg:bottom-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="text-sm font-semibold text-foreground">
            Nova versão da interface disponível
          </p>
          <p className="text-xs text-muted-foreground">
            Recomendado recarregar agora para aplicar o novo build e limpar recursos em cache.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            onClick={() => {
              if (needRefresh) {
                void updateServiceWorker(true);
              } else {
                window.location.reload();
              }
            }}
            className="bg-sky-600 hover:bg-sky-700"
          >
            Recarregar agora
          </Button>
          <Button
            variant="secondary"
            onClick={() => window.location.reload()}
          >
            Reload forcado
          </Button>
        </div>
      </div>
    </div>
  );
}
