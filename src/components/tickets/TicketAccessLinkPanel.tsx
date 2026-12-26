import { useEffect, useState } from "react";
import { Button, Card, CardHeader } from "@/components/ui";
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
    <Card>
      <CardHeader
        title="Link de Acompanhamento (E-mail)"
        subtitle="Gere ou revogue o link seguro para o solicitante evoluir este chamado."
      />
      <div className="space-y-3 p-4 pt-0 text-xs">
        <Button type="button" variant="secondary" disabled={busy} onClick={handleGenerate}>
          {busy ? "Gerando..." : "Gerar e copiar link seguro"}
        </Button>

        {generatedUrl && (
          <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-2 break-all text-emerald-600 dark:text-emerald-400">
            Link copiado: {generatedUrl}
          </div>
        )}
        {error && <div className="text-red-500">{error}</div>}

        {activeLinks.length > 0 && (
          <div className="space-y-1.5">
            {activeLinks.map((l) => (
              <div key={l.id} className="flex items-center justify-between rounded border border-border px-2 py-1.5">
                <div>
                  <div className="font-medium">{l.recipientEmail}</div>
                  <div className="text-muted">
                    Expira em {new Date(l.expiresAtUtc).toLocaleDateString("pt-BR")} · {l.accessCount} acesso(s)
                    {l.requireOtp ? " · OTP" : ""}
                  </div>
                </div>
                <button
                  type="button"
                  className="text-red-500 hover:underline"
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
    </Card>
  );
}
