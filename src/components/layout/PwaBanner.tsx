import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Button, Icon } from '@/components/ui';
import { usePwaStatus } from '@/hooks/usePwaStatus';

/**
 * Faixa contextual de PWA e conectividade:
 * - Avisa quando o dispositivo está offline e revalida queries ao reconectar.
 * - Oferece instalação discreta no mobile quando o navegador disponibiliza `beforeinstallprompt`.
 */
export function PwaBanner() {
  const { isOnline, canInstall, installApp, dismissInstall } = usePwaStatus();
  const queryClient = useQueryClient();
  const wasOfflineRef = useRef(!isOnline);

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }

    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      void queryClient.invalidateQueries();
      toast.success('Conexão restabelecida. Dados atualizados.');
    }
  }, [isOnline, queryClient]);

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center justify-center gap-2 border-b border-warning/30 bg-warning/15 px-4 py-2 text-xs font-medium text-warning"
      >
        <Icon name="wifi_off" className="h-4 w-4 shrink-0" />
        <span>Sem conexão com a internet. Os dados serão sincronizados ao reconectar.</span>
      </div>
    );
  }

  if (!canInstall) return null;

  return (
    <div className="flex items-center justify-between gap-2 border-b border-primary/20 bg-primary/10 px-4 py-2 text-xs text-foreground sm:hidden">
      <div className="flex min-w-0 items-center gap-2">
        <Icon name="download" className="h-4 w-4 shrink-0 text-primary" />
        <span className="truncate font-medium">Instalar Discovery RMM como aplicativo</span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button size="sm" onClick={() => void installApp()}>
          Instalar
        </Button>
        <button
          type="button"
          onClick={dismissInstall}
          aria-label="Dispensar instalação"
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
        >
          <Icon name="close" className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
