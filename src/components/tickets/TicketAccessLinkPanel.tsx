import { useEffect, useState } from "react";
import { Button, Icon } from "@/components/ui";
import {
  createTicketAccessLink,
  listTicketAccessLinks,
  revokeTicketAccessLink,
  type TicketAccessLinkItem,
} from "@/api/ticketEmail";

export function TicketAccessLinkPanel({ ticketId }: { ticketId: string }) {
  const [links, setLinks] = useState<TicketAccessLinkItem[]>([]);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void refresh();
  }, [ticketId]);

  async function refresh() {
    try {
      const items = await listTicketAccessLinks(ticketId);
      setLinks(items);
    } catch {
      // silencioso se usuário não tiver permissão
    }
  }

  async function handleGenerate() {
    setBusy(true);
    setError(null);
    try {
      const created = await createTicketAccessLink(ticketId);
      const fullUrl = created.url.startsWith("http")
        ? created.url
        : `${window.location.origin}${created.url}`;
      setGeneratedUrl(fullUrl);
      await navigator.clipboard?.writeText(fullUrl).catch(() => undefined);
      await refresh();
    } catch {
      setError("Não foi possível gerar link (verifique se o chamado tem solicitante cadastrado com e-mail).");
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(linkId: string) {
    setBusy(true);
    try {
      await revokeTicketAccessLink(ticketId, linkId);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const activeLinks = links.filter((l) => !l.revokedAtUtc && new Date(l.expiresAtUtc) > new Date());

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Icon name="link" className="h-4 w-4" />
          <p className="text-sm font-medium">Link de acompanhamento</p>
        </div>
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void handleGenerate()}>
          {busy ? "Gerando..." : "Gerar e copiar"}
        </Button>
      </div>

      <p className="text-xs text-muted">
        Link seguro para o solicitante visualizar e evoluir o chamado por e-mail.
      </p>

      {generatedUrl && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs break-all text-emerald-600 dark:text-emerald-400">
          Copiado: {generatedUrl}
        </div>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}

      {activeLinks.length > 0 && (
        <div className="space-y-1.5">
          {activeLinks.map((l) => (
            <div
              key={l.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-light/40 px-2.5 py-1.5 text-xs"
            >
              <div className="min-w-0">
                <div className="truncate font-medium text-foreground">{l.recipientEmail}</div>
                <div className="text-muted">
                  Expira em {new Date(l.expiresAtUtc).toLocaleDateString("pt-BR")} · {l.accessCount} acesso(s)
                  {l.requireOtp ? " · OTP" : ""}
                </div>
              </div>
              <button
                type="button"
                className="shrink-0 text-xs font-medium text-danger hover:underline"
                disabled={busy}
                onClick={() => void handleRevoke(l.id)}
              >
                Revogar
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
