import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Button, Card, CardHeader, Input } from "@/components/ui";

interface LinkMeta {
  shortId: string;
  title: string;
  requireOtp: boolean;
  unlocked: boolean;
  allowComment: boolean;
  allowAttachments: boolean;
  allowReopen: boolean;
  expiresAtUtc: string;
}

interface TimelineComment {
  id: string;
  author: string;
  content: string;
  sourceChannel: string;
  createdAt: string;
}

interface TimelinePayload {
  ticket: {
    id: string;
    shortId: string;
    title: string;
    description: string;
    stateName: string;
    isFinal: boolean;
    createdAt: string;
    updatedAt: string;
    closedAt?: string | null;
    rating?: number | null;
    ratingFeedback?: string | null;
  };
  permissions: {
    allowComment: boolean;
    allowAttachments: boolean;
    allowReopen: boolean;
  };
  comments: TimelineComment[];
}

const API_BASE = "/api/v1/public/tickets";

export default function PublicTicketReviewPage() {
  const { token = "" } = useParams<{ token: string }>();
  const [meta, setMeta] = useState<LinkMeta | null>(null);
  const [timeline, setTimeline] = useState<TimelinePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [otpSent, setOtpSent] = useState(false);
  const [otpEmail, setOtpEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [requestingOtp, setRequestingOtp] = useState(false);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [ratingValue, setRatingValue] = useState<number>(5);
  const [ratingText, setRatingText] = useState("");
  const [ratingSaving, setRatingSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadTimeline = useCallback(async () => {
    const res = await fetch(`${API_BASE}/${encodeURIComponent(token)}/timeline`, {
      credentials: "include",
    });
    if (!res.ok) throw new Error("timeline_failed");
    const data = (await res.json()) as TimelinePayload;
    setTimeline(data);
  }, [token]);

  useEffect(() => {
    let active = true;
    async function init() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`${API_BASE}/${encodeURIComponent(token)}`, {
          credentials: "include",
        });
        if (!res.ok) {
          const errPayload = await res.json().catch(() => null) as { error?: string; message?: string } | null;
          if (res.status === 404) {
            throw new Error(errPayload?.error ?? "Este link de acompanhamento é inválido, expirou ou foi revogado.");
          }
          throw new Error(errPayload?.error ?? errPayload?.message ?? "Não foi possível carregar o chamado no momento.");
        }
        const data = (await res.json()) as LinkMeta;
        if (!active) return;
        setMeta(data);
        if (data.unlocked) {
          await loadTimeline();
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error && err.message
              ? err.message
              : "Este link de acompanhamento é inválido, expirou ou foi revogado.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    if (token) void init();
    return () => {
      active = false;
    };
  }, [token, loadTimeline]);

  async function handleRequestOtp() {
    const trimmed = otpEmail.trim();
    if (!trimmed || !trimmed.includes("@")) {
      setError("Informe um endereço de e-mail válido.");
      return;
    }
    setRequestingOtp(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`${API_BASE}/${encodeURIComponent(token)}/otp/request`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      const payload = (await res.json().catch(() => null)) as { message?: string; error?: string } | null;
      if (res.ok) {
        setOtpSent(true);
        setFeedback(
          payload?.message ??
            "Se o e-mail informado estiver vinculado a este chamado, enviaremos o código de verificação em instantes.",
        );
      } else {
        setError(payload?.error ?? "Não foi possível solicitar o código.");
      }
    } finally {
      setRequestingOtp(false);
    }
  }

  async function handleVerifyOtp() {
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/${encodeURIComponent(token)}/otp/verify`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: otpCode.trim() }),
      });
      if (!res.ok) throw new Error("invalid_otp");
      setMeta((m) => (m ? { ...m, unlocked: true } : m));
      await loadTimeline();
    } catch {
      setError("Código inválido ou expirado.");
    }
  }

  async function handleAddComment() {
    if (!comment.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`${API_BASE}/${encodeURIComponent(token)}/comments`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: comment.trim() }),
      });
      if (!res.ok) throw new Error("comment_failed");
      setComment("");
      setFeedback("Comentário adicionado ao chamado.");
      await loadTimeline();
    } catch {
      setError("Não foi possível enviar o comentário.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUploadFile(file: File | null) {
    if (!file) return;
    setUploading(true);
    setError(null);
    setFeedback(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`${API_BASE}/${encodeURIComponent(token)}/attachments`, {
        method: "POST",
        credentials: "include",
        body: form,
      });
      if (!res.ok) throw new Error("upload_failed");
      setFeedback(`Anexo "${file.name}" enviado com sucesso.`);
      await loadTimeline();
    } catch {
      setError("Não foi possível enviar o anexo. Verifique o tipo e o tamanho permitido.");
    } finally {
      setUploading(false);
    }
  }

  async function handleReopen() {
    setReopening(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`${API_BASE}/${encodeURIComponent(token)}/reopen`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("reopen_failed");
      setFeedback("Chamado reaberto com sucesso.");
      await loadTimeline();
    } catch {
      setError("Não foi possível reabrir o chamado.");
    } finally {
      setReopening(false);
    }
  }

  async function handleRate() {
    setRatingSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`${API_BASE}/${encodeURIComponent(token)}/rate`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating: ratingValue, feedback: ratingText.trim() || null }),
      });
      if (!res.ok) throw new Error("rate_failed");
      setFeedback("Avaliação registrada. Obrigado pelo retorno!");
      await loadTimeline();
    } catch {
      setError("Não foi possível registrar a avaliação.");
    } finally {
      setRatingSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <Card>
          <CardHeader title="Carregando chamado..." />
        </Card>
      </div>
    );
  }

  if (error && !meta) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <Card>
          <CardHeader title="Acesso indisponível" subtitle={error} />
        </Card>
      </div>
    );
  }

  if (meta && meta.requireOtp && !meta.unlocked) {
    return (
      <div className="mx-auto max-w-md p-6">
        <Card>
          <CardHeader
            title={`Chamado #${meta.shortId}`}
            subtitle="Por segurança, informe o e-mail vinculado a este chamado para receber o código de verificação."
          />
          <div className="space-y-4 p-4 pt-0">
            <div className="space-y-2">
              <Input
                type="email"
                placeholder="seu.email@empresa.com.br"
                value={otpEmail}
                onChange={(e) => setOtpEmail(e.target.value)}
              />
              <Button
                type="button"
                variant="secondary"
                disabled={requestingOtp || !otpEmail.trim()}
                onClick={() => void handleRequestOtp()}
              >
                {requestingOtp ? "Enviando..." : otpSent ? "Reenviar código" : "Enviar código por e-mail"}
              </Button>
            </div>
            {otpSent && (
              <div className="space-y-2 border-t border-border pt-3">
                <Input
                  placeholder="Digite o código de 6 dígitos"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                />
                <Button type="button" onClick={() => void handleVerifyOtp()}>
                  Verificar e abrir chamado
                </Button>
              </div>
            )}
            {feedback && <p className="text-xs text-emerald-500">{feedback}</p>}
            {error && <p className="text-xs text-red-500">{error}</p>}
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      {timeline && (
        <>
          <Card>
            <CardHeader
              title={`#${timeline.ticket.shortId} · ${timeline.ticket.title}`}
              subtitle={`Status atual: ${timeline.ticket.stateName}`}
            />
            <div className="p-4 pt-0 text-sm whitespace-pre-wrap">{timeline.ticket.description}</div>
          </Card>

          <Card>
            <CardHeader title="Linha do tempo" />
            <div className="space-y-3 p-4 pt-0">
              {timeline.comments.length === 0 && (
                <p className="text-sm text-muted">Nenhum comentário público ainda.</p>
              )}
              {timeline.comments.map((c) => (
                <div key={c.id} className="rounded-md border border-border p-3 text-sm">
                  <div className="mb-1 flex items-center justify-between text-xs text-muted">
                    <span className="font-semibold text-foreground">{c.author}</span>
                    <span>
                      {c.sourceChannel === "email_inbound"
                        ? "Via e-mail · "
                        : c.sourceChannel === "magic_link"
                          ? "Via link · "
                          : ""}
                      {new Date(c.createdAt).toLocaleString("pt-BR")}
                    </span>
                  </div>
                  <div className="whitespace-pre-wrap">{c.content}</div>
                </div>
              ))}
            </div>
          </Card>

          {timeline.permissions.allowComment && (
            <Card>
              <CardHeader title="Adicionar atualização" />
              <div className="space-y-3 p-4 pt-0">
                <textarea
                  rows={4}
                  className="w-full rounded-md border border-border bg-background p-2 text-sm"
                  placeholder="Escreva seu comentário para a equipe de suporte..."
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="button" disabled={submitting || !comment.trim()} onClick={handleAddComment}>
                    {submitting ? "Enviando..." : "Enviar comentário"}
                  </Button>
                  {timeline.permissions.allowAttachments && (
                    <label className="cursor-pointer rounded-md border border-border px-3 py-1.5 text-xs hover:bg-muted/40">
                      {uploading ? "Enviando anexo..." : "Anexar arquivo"}
                      <input
                        type="file"
                        className="hidden"
                        disabled={uploading}
                        onChange={(e) => {
                          void handleUploadFile(e.target.files?.[0] ?? null);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                  {timeline.ticket.isFinal && timeline.permissions.allowReopen && (
                    <Button type="button" variant="secondary" disabled={reopening} onClick={handleReopen}>
                      {reopening ? "Reabrindo..." : "Reabrir chamado"}
                    </Button>
                  )}
                  {feedback && <span className="text-xs text-emerald-500">{feedback}</span>}
                  {error && <span className="text-xs text-red-500">{error}</span>}
                </div>
              </div>
            </Card>
          )}

          {timeline.ticket.isFinal && (
            <Card>
              <CardHeader
                title="Avaliar atendimento"
                subtitle={
                  timeline.ticket.rating != null
                    ? `Sua avaliação atual: ${timeline.ticket.rating}/5`
                    : "Como você avalia a resolução deste chamado?"
                }
              />
              <div className="space-y-3 p-4 pt-0">
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRatingValue(star)}
                      className={`rounded-md border px-3 py-1 text-sm font-semibold ${
                        ratingValue >= star
                          ? "border-amber-500 bg-amber-500/15 text-amber-500"
                          : "border-border text-muted"
                      }`}
                    >
                      {star} ★
                    </button>
                  ))}
                </div>
                <Input
                  placeholder="Comentário opcional sobre o atendimento"
                  value={ratingText}
                  onChange={(e) => setRatingText(e.target.value)}
                />
                <Button type="button" variant="secondary" disabled={ratingSaving} onClick={handleRate}>
                  {ratingSaving ? "Salvando..." : "Enviar avaliação"}
                </Button>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
