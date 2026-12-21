import { useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ErrorDisplay,
  Icon,
  Loading,
  Modal,
  PageHeader,
  TextArea,
} from "@/components/ui";
import { TicketStateBadge } from "@/components/tickets/TicketStateBadge";
import { RequesterIdentityBadge } from "@/components/tickets/RequesterIdentityBadge";
import { portalTicketsApi } from "@/portal/api/portalTickets";
import { usePortalAuth } from "@/portal/auth/PortalAuthContext";
import { usePortalTicketRealtime } from "@/portal/hooks/usePortalTicketRealtime";
import { getTicketPriorityMeta } from "@/utils/labels";
import { formatBytes, formatDate, formatDateTime } from "@/utils/format";
import { triggerBlobDownload } from "@/utils/chatAttachment";
import type { TicketAttachment } from "@/api/types";

export default function PortalTicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { clientUser } = usePortalAuth();

  const [commentText, setCommentText] = useState("");
  const [reopenModalOpen, setReopenModalOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [ratingValue, setRatingValue] = useState(0);
  const [ratingFeedback, setRatingFeedback] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [activeTab, setActiveTab] = useState<"comments" | "attachments" | "chat">("comments");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const ticketQuery = useQuery({
    queryKey: ["portal", "ticket", id],
    queryFn: () => portalTicketsApi.getTicket(id!),
    enabled: Boolean(id),
  });

  const statesQuery = useQuery({
    queryKey: ["portal", "workflow-states"],
    queryFn: () => portalTicketsApi.getWorkflowStates(),
  });

  const commentsQuery = useQuery({
    queryKey: ["portal", "ticket-comments", id],
    queryFn: () => portalTicketsApi.listComments(id!, { limit: 100 }),
    enabled: Boolean(id),
  });

  const attachmentsQuery = useQuery({
    queryKey: ["portal", "ticket-attachments", id],
    queryFn: () => portalTicketsApi.listAttachments(id!),
    enabled: Boolean(id),
  });

  const chatSessionQuery = useQuery({
    queryKey: ["portal", "ticket-chat-session", id],
    queryFn: () => portalTicketsApi.getOrCreateTicketChatSession(id!),
    enabled: Boolean(id) && activeTab === "chat",
  });

  const chatSessionId = chatSessionQuery.data?.id ?? null;
  const { natsConnected } = usePortalTicketRealtime(id, clientUser, chatSessionId, Boolean(id));

  const chatMessagesQuery = useQuery({
    queryKey: ["portal", "ticket-chat-messages", chatSessionId],
    queryFn: () => portalTicketsApi.listChatMessages(chatSessionId!),
    enabled: Boolean(chatSessionId) && activeTab === "chat",
    refetchInterval: activeTab === "chat" && !natsConnected ? 5_000 : false,
  });

  const addCommentMutation = useMutation({
    mutationFn: (content: string) => portalTicketsApi.addComment(id!, content),
    onSuccess: () => {
      setCommentText("");
      void queryClient.invalidateQueries({ queryKey: ["portal", "ticket-comments", id] });
      toast.success("Comentário adicionado");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar comentário");
    },
  });

  const reopenMutation = useMutation({
    mutationFn: (reason: string) => portalTicketsApi.reopenTicket(id!, reason.trim() || null),
    onSuccess: () => {
      setReopenModalOpen(false);
      setReopenReason("");
      void queryClient.invalidateQueries({ queryKey: ["portal", "ticket", id] });
      void queryClient.invalidateQueries({ queryKey: ["portal", "tickets"] });
      toast.success("Chamado reaberto");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao reabrir chamado");
    },
  });

  const rateMutation = useMutation({
    mutationFn: ({ rating, feedback }: { rating: number; feedback: string }) =>
      portalTicketsApi.rateTicket(id!, rating, feedback.trim() || null),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["portal", "ticket", id] });
      toast.success("Avaliação registrada. Obrigado!");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao registrar avaliação");
    },
  });

  const uploadAttachmentMutation = useMutation({
    mutationFn: async (file: File) => {
      const contentType = file.type || "application/octet-stream";
      const prepared = await portalTicketsApi.prepareAttachmentUpload(id!, {
        fileName: file.name,
        contentType,
        sizeBytes: file.size,
      });
      const putRes = await fetch(prepared.uploadUrl, {
        method: prepared.httpMethod || "PUT",
        headers: { "Content-Type": contentType },
        body: file,
      });
      if (!putRes.ok) {
        throw new Error(`Falha no envio do arquivo (HTTP ${putRes.status})`);
      }
      return portalTicketsApi.completeAttachmentUpload(id!, {
        attachmentId: prepared.attachmentId,
        objectKey: prepared.objectKey,
        fileName: file.name,
        contentType,
        sizeBytes: file.size,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["portal", "ticket-attachments", id] });
      toast.success("Anexo enviado");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar anexo");
    },
  });

  const sendChatMutation = useMutation({
    mutationFn: (body: string) =>
      portalTicketsApi.sendChatMessage(chatSessionId!, { body }),
    onSuccess: () => {
      setChatInput("");
      void queryClient.invalidateQueries({
        queryKey: ["portal", "ticket-chat-messages", chatSessionId],
      });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Não foi possível enviar mensagem.");
    },
  });

  const stateMap = useMemo(
    () => new Map((statesQuery.data ?? []).map((s) => [s.id, s])),
    [statesQuery.data],
  );

  if (ticketQuery.isLoading) {
    return <Loading message="Carregando detalhes do chamado..." />;
  }

  if (ticketQuery.isError || !ticketQuery.data) {
    return (
      <ErrorDisplay
        message="Chamado não encontrado ou indisponível."
        onRetry={() => void ticketQuery.refetch()}
      />
    );
  }

  const ticket = ticketQuery.data;
  const prio = getTicketPriorityMeta(ticket.priority);
  const state = ticket.workflowStateId ? stateMap.get(ticket.workflowStateId) : undefined;
  const stateName = ticket.workflowStateName ?? state?.name ?? null;
  const stateColor = ticket.workflowStateColor ?? state?.color ?? null;
  const publicComments = (commentsQuery.data?.items ?? []).filter((c) => !c.isInternal);
  const attachmentItems: TicketAttachment[] = Array.isArray(attachmentsQuery.data)
    ? attachmentsQuery.data
    : attachmentsQuery.data?.items ?? [];

  const handleDownloadAttachment = async (attachment: TicketAttachment) => {
    try {
      const { blob, fileName } = await portalTicketsApi.downloadAttachment(
        ticket.id,
        attachment.id,
      );
      triggerBlobDownload(blob, fileName || attachment.fileName);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível baixar o anexo.");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={ticket.title}
        description={`#${ticket.id.slice(0, 8)} · Aberto em ${formatDate(ticket.createdAt)}`}
        onBack={() => navigate("/portal/tickets")}
        backLabel="Voltar para meus chamados"
      >
        <Badge color={prio.color}>{prio.label}</Badge>
        {stateName && <TicketStateBadge name={stateName} color={stateColor} />}
        <Badge color={ticket.closedAt ? "slate" : "success"}>
          {ticket.closedAt ? "Encerrado" : "Aberto"}
        </Badge>
        <RequesterIdentityBadge
          requesterClientUserId={ticket.requesterClientUserId}
          requesterAuthMethod={ticket.requesterAuthMethod}
        />
        {ticket.agentId && (
          <Badge color="slate">
            <Icon name="devices" className="mr-1 h-3 w-3" />
            Via Agente
          </Badge>
        )}
        {ticket.closedAt && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setReopenModalOpen(true)}
          >
            <Icon name="restart_alt" className="h-4 w-4" />
            Reabrir
          </Button>
        )}
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Solicitação" subtitle={`Solicitado por ${clientUser?.fullName || clientUser?.email || "Você"}`} />
            <p className="whitespace-pre-wrap break-words text-sm text-foreground">
              {ticket.description}
            </p>
          </Card>

          <Card padding={false}>
            <div className="flex border-b border-border px-4 pt-2">
              {(
                [
                  { id: "comments", label: `Comentários (${publicComments.length})`, icon: "chat" },
                  { id: "attachments", label: `Anexos (${attachmentItems.length})`, icon: "attach_file" },
                  { id: "chat", label: "Chat de Suporte", icon: "forum" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                    activeTab === t.id
                      ? "border-primary text-primary"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon name={t.icon} className="h-4 w-4" />
                  <span>{t.label}</span>
                </button>
              ))}
            </div>

            <div className="p-4 sm:p-5">
              {activeTab === "comments" && (
                <div className="space-y-4">
                  {commentsQuery.isLoading ? (
                    <Loading message="Carregando comentários..." />
                  ) : publicComments.length === 0 ? (
                    <p className="py-4 text-center text-sm text-muted">
                      Nenhum comentário registrado até o momento.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {publicComments.map((c) => {
                        const isOwn =
                          Boolean(clientUser?.id) && c.authorClientUserId === clientUser?.id;
                        return (
                          <div
                            key={c.id}
                            className={`flex flex-col ${isOwn ? "items-end" : "items-start"}`}
                          >
                            <div
                              className={`max-w-[90%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap break-words ${
                                isOwn
                                  ? "rounded-br-md bg-primary text-white"
                                  : "rounded-bl-md border border-border bg-surface-light text-foreground"
                              }`}
                            >
                              {c.content}
                            </div>
                            <span className="mt-1 text-xs text-muted">
                              {c.author} · {formatDateTime(c.createdAt)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="space-y-3 border-t border-border pt-4">
                    <TextArea
                      placeholder="Escreva uma resposta para o atendimento..."
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      rows={3}
                    />
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        disabled={!commentText.trim()}
                        loading={addCommentMutation.isPending}
                        onClick={() => addCommentMutation.mutate(commentText.trim())}
                      >
                        <Icon name="send" className="h-4 w-4" />
                        Enviar comentário
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "attachments" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-muted">
                      Envie capturas ou arquivos relacionados ao chamado.
                    </p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      hidden
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          uploadAttachmentMutation.mutate(file);
                        }
                        e.target.value = "";
                      }}
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={uploadAttachmentMutation.isPending}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Icon name="upload" className="h-4 w-4" />
                      Enviar anexo
                    </Button>
                  </div>

                  {attachmentsQuery.isLoading ? (
                    <Loading message="Carregando anexos..." />
                  ) : attachmentItems.length === 0 ? (
                    <p className="py-4 text-center text-sm text-muted">
                      Nenhum anexo neste chamado.
                    </p>
                  ) : (
                    <ul className="divide-y divide-border rounded-xl border border-border">
                      {attachmentItems.map((att) => (
                        <li
                          key={att.id}
                          className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">
                              {att.fileName}
                            </p>
                            <p className="text-xs text-muted">
                              {formatBytes(att.sizeBytes)} · {formatDateTime(att.createdAt)}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleDownloadAttachment(att)}
                          >
                            <Icon name="download" className="h-4 w-4" />
                            Baixar
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {activeTab === "chat" && (
                <div className="space-y-4">
                  {chatSessionQuery.isLoading || chatMessagesQuery.isLoading ? (
                    <Loading message="Conectando ao chat..." />
                  ) : chatSessionQuery.isError ? (
                    <p className="text-sm text-danger">
                      Não foi possível iniciar a sessão de chat deste chamado.
                    </p>
                  ) : (
                    <>
                      <div className="max-h-80 space-y-2.5 overflow-y-auto rounded-xl border border-border bg-surface-light/40 p-3">
                        {(chatMessagesQuery.data ?? []).length === 0 ? (
                          <p className="py-6 text-center text-xs text-muted">
                            Nenhuma mensagem no chat ainda. Envie uma mensagem abaixo.
                          </p>
                        ) : (
                          (chatMessagesQuery.data ?? []).map((msg) => {
                            const isEndUser =
                              String(msg.authorKind).toLowerCase() === "enduser";
                            return (
                              <div
                                key={msg.id || String(msg.sequenceNumber)}
                                className={`flex flex-col ${isEndUser ? "items-end" : "items-start"}`}
                              >
                                <div
                                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${
                                    isEndUser
                                      ? "rounded-br-md bg-primary text-white"
                                      : "rounded-bl-md border border-border bg-surface text-foreground"
                                  }`}
                                >
                                  {msg.body}
                                </div>
                                <span className="mt-0.5 text-[11px] text-muted">
                                  {msg.authorName || (isEndUser ? "Você" : "Suporte")} ·{" "}
                                  {formatDateTime(msg.createdAt)}
                                </span>
                              </div>
                            );
                          })
                        )}
                      </div>

                      <div className="flex gap-2">
                        <TextArea
                          rows={2}
                          placeholder="Digite uma mensagem..."
                          value={chatInput}
                          onChange={(e) => setChatInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey && chatInput.trim()) {
                              e.preventDefault();
                              sendChatMutation.mutate(chatInput.trim());
                            }
                          }}
                        />
                        <Button
                          size="sm"
                          disabled={!chatInput.trim() || !chatSessionId}
                          loading={sendChatMutation.isPending}
                          onClick={() => sendChatMutation.mutate(chatInput.trim())}
                        >
                          <Icon name="send" className="h-4 w-4" />
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Resumo" />
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-muted">Categoria</dt>
                <dd className="text-foreground">{ticket.category ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-muted">Criado em</dt>
                <dd className="text-foreground">{formatDateTime(ticket.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-muted">Última atualização</dt>
                <dd className="text-foreground">{formatDateTime(ticket.updatedAt)}</dd>
              </div>
              {ticket.closedAt && (
                <div>
                  <dt className="text-muted">Encerrado em</dt>
                  <dd className="text-foreground">{formatDateTime(ticket.closedAt)}</dd>
                </div>
              )}
            </dl>
          </Card>

          {ticket.closedAt && (
            <Card>
              <CardHeader
                title="Avaliação do atendimento"
                subtitle={
                  ticket.rating
                    ? "Obrigado pela sua avaliação"
                    : "Conte como foi o atendimento"
                }
              />
              {ticket.rating ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Icon
                        key={star}
                        name="star"
                        className={`h-5 w-5 ${
                          star <= (ticket.rating ?? 0)
                            ? "text-amber-500"
                            : "text-muted"
                        }`}
                      />
                    ))}
                  </div>
                  {ticket.ratingFeedback && (
                    <p className="text-sm text-foreground">{ticket.ratingFeedback}</p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-1" role="radiogroup" aria-label="Nota">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        aria-label={`${star} estrela(s)`}
                        onClick={() => setRatingValue(star)}
                        className="p-0.5"
                      >
                        <Icon
                          name="star"
                          className={`h-5 w-5 ${
                            star <= ratingValue ? "text-amber-500" : "text-muted"
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                  <TextArea
                    placeholder="Comentário opcional..."
                    value={ratingFeedback}
                    onChange={(e) => setRatingFeedback(e.target.value)}
                  />
                  <Button
                    size="sm"
                    disabled={ratingValue < 1}
                    loading={rateMutation.isPending}
                    onClick={() =>
                      rateMutation.mutate({
                        rating: ratingValue,
                        feedback: ratingFeedback,
                      })
                    }
                  >
                    Enviar avaliação
                  </Button>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>

      <Modal
        open={reopenModalOpen}
        onClose={() => setReopenModalOpen(false)}
        title="Reabrir chamado"
      >
        <div className="space-y-4">
          <TextArea
            label="Motivo da reabertura (opcional)"
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
            placeholder="Descreva por que precisa reabrir este chamado..."
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setReopenModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              loading={reopenMutation.isPending}
              onClick={() => reopenMutation.mutate(reopenReason)}
            >
              Confirmar reabertura
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
