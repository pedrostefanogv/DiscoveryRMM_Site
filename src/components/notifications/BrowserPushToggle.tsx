import toast from "react-hot-toast";
import { Icon, Badge, Button } from "@/components/ui";
import { useWebPushState } from "@/hooks/useWebPush";
import {
  disableWebPush,
  enableWebPush,
  getWebPushSnapshot,
  sendTestPush,
} from "@/services/webPush";

/**
 * Controle de notificações do navegador (Web Push) por dispositivo.
 * Sem Service Worker + permissão + inscrição no servidor, o console só avisa
 * o usuário enquanto a página está aberta.
 */
export function BrowserPushToggle() {
  const { status, busy, error, subscriptionCount } = useWebPushState();

  const handleEnable = async () => {
    await enableWebPush();
    const snapshot = getWebPushSnapshot();

    if (snapshot.status === "subscribed") {
      toast.success("Notificações do navegador ativadas.");
      return;
    }
    if (snapshot.status === "denied") {
      toast.error("Permissão de notificação bloqueada no navegador.");
      return;
    }
    if (snapshot.status === "server-disabled") {
      toast.error("Web Push não está habilitado no servidor.");
      return;
    }
    if (snapshot.status === "unsupported") {
      toast.error("Este navegador não suporta notificações do sistema.");
      return;
    }

    toast.error(snapshot.error ?? "Não foi possível ativar as notificações.");
  };

  const handleDisable = async () => {
    await disableWebPush();
    toast.success("Notificações do navegador desativadas.");
  };

  const handleTest = async () => {
    try {
      const result = await sendTestPush();

      if (result.attempted === 0) {
        toast.error("Nenhum dispositivo inscrito para receber o teste.");
        return;
      }
      if (result.delivered === 0) {
        toast.error("O provedor de push recusou o envio do teste.");
        return;
      }

      const label =
        result.delivered === 1 ? "1 dispositivo" : `${result.delivered} dispositivos`;
      toast.success(`Teste enviado para ${label}.`);
    } catch {
      toast.error("Falha ao enviar a notificação de teste.");
    }
  };

  if (status === "unsupported") {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-border bg-surface-light px-3 py-2.5 text-xs text-muted">
        <Icon name="notifications_off" className="mt-0.5 h-4 w-4 shrink-0" />
        <p>Este navegador não suporta notificações do sistema.</p>
      </div>
    );
  }

  if (status === "server-disabled") {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-border bg-surface-light px-3 py-2.5 text-xs text-muted">
        <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
        <p>Notificações do navegador indisponíveis: Web Push não configurado no servidor.</p>
      </div>
    );
  }

  if (status === "denied") {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2.5 text-xs text-foreground">
        <Icon name="block" className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        <p>
          Permissão bloqueada. Libere as notificações deste site nas configurações do navegador.
        </p>
      </div>
    );
  }

  if (status === "loading") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-light px-3 py-2.5 text-xs text-muted">
        <Icon name="progress_activity" className="h-4 w-4 shrink-0 animate-spin" />
        <p>Verificando notificações do navegador...</p>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2.5">
        <p className="min-w-0 flex-1 text-xs text-danger">{error}</p>
        <Button size="sm" variant="ghost" onClick={() => void handleEnable()}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  if (status === "subscribed") {
    const deviceLabel =
      subscriptionCount === 1
        ? "1 dispositivo inscrito"
        : `${subscriptionCount} dispositivos inscritos`;

    return (
      <div className="rounded-xl border border-border bg-surface-light p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
              <Icon name="notifications_active" className="h-4 w-4" />
            </span>
            <p className="truncate text-sm font-medium text-foreground">
              Notificações do navegador
            </p>
          </div>
          <Badge color="success" className="shrink-0">
            Ativo
          </Badge>
        </div>

        <p className="mt-1.5 text-xs leading-relaxed text-muted">
          {deviceLabel} · Avisos mesmo com o console fechado.
        </p>

        <div className="mt-2.5 flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void handleTest()}
            aria-label="Enviar notificação de teste"
            title="Enviar notificação de teste"
            className="flex-1 justify-center sm:flex-none"
          >
            <Icon name="send" className="h-3.5 w-3.5" /> Testar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void handleDisable()}
            aria-label="Desativar notificações do navegador"
            title="Desativar notificações do navegador"
            className="flex-1 justify-center sm:flex-none"
          >
            <Icon name="notifications_off" className="h-3.5 w-3.5" /> Desativar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-light p-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface text-muted">
          <Icon name="notifications_off" className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">
            Notificações do navegador
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted">
            Receba avisos mesmo com a aba ou o navegador fechados.
          </p>
        </div>
      </div>
      <Button
        size="sm"
        disabled={busy}
        onClick={() => void handleEnable()}
        className="shrink-0"
      >
        {busy ? <Icon name="progress_activity" className="h-4 w-4 animate-spin" /> : null}
        Ativar
      </Button>
    </div>
  );
}
