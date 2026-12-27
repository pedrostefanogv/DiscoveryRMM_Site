import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  Button,
  Card,
  ErrorDisplay,
  Icon,
  Input,
  Loading,
  Modal,
  PageHeader,
  Select,
  TextArea,
} from "@/components/ui";
import { MarkdownViewer } from "@/components/ui/MarkdownViewer";
import { TicketSchemaFieldInput } from "@/components/tickets/TicketSchemaFieldInput";
import { portalTicketsApi } from "@/portal/api/portalTickets";
import { portalKnowledgeApi } from "@/portal/api/portalKnowledge";
import type { TicketPriority } from "@/api/types";
import { TICKET_PRIORITY_META } from "@/utils/labels";
import { buildTicketCustomFieldValidation } from "@/utils/ticketCustomFields";
import { parseTemplateQuestions, questionToSchemaField } from "@/utils/templateQuestions";
import { templateDefaultsToDrafts } from "@/utils/ticketTemplateDefaults";

const PRIORITY_OPTIONS = (["Low", "Medium", "High", "Critical"] as TicketPriority[]).map(
  (priority) => ({
    value: priority,
    label: TICKET_PRIORITY_META[priority].label,
  }),
);

export default function PortalNewTicketPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const optionsQuery = useQuery({
    queryKey: ["portal", "ticket-options"],
    queryFn: () => portalTicketsApi.getTicketOptions(),
  });

  const [siteId, setSiteId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TicketPriority>("Medium");
  const [category, setCategory] = useState("");
  const [customFieldDrafts, setCustomFieldDrafts] = useState<Record<string, string>>({});
  const [questionDrafts, setQuestionDrafts] = useState<Record<string, string>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [debouncedKbQuery, setDebouncedKbQuery] = useState("");
  const [previewArticleId, setPreviewArticleId] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = title.trim();
    if (trimmed.length < 4) {
      setDebouncedKbQuery("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedKbQuery(trimmed), 450);
    return () => window.clearTimeout(timer);
  }, [title]);

  const deflectionQuery = useQuery({
    queryKey: ["portal", "knowledge", "deflection", debouncedKbQuery],
    queryFn: () => portalKnowledgeApi.list({ q: debouncedKbQuery, limit: 3 }),
    enabled: debouncedKbQuery.length >= 4,
    staleTime: 60_000,
  });

  const previewArticleQuery = useQuery({
    queryKey: ["portal", "knowledge", "preview", previewArticleId],
    queryFn: () => portalKnowledgeApi.getById(previewArticleId!),
    enabled: Boolean(previewArticleId),
  });

  const deflectionFeedbackMutation = useMutation({
    mutationFn: (articleId: string) =>
      portalKnowledgeApi.recordDeflection(articleId, true, debouncedKbQuery || undefined),
    onSuccess: () => {
      toast.success("Ótimo! Problema resolvido sem precisar abrir chamado.");
      setPreviewArticleId(null);
      navigate("/portal/tickets", { replace: true });
    },
  });

  const templatesQuery = useQuery({
    queryKey: ["portal", "ticket-templates", departmentId || "all"],
    queryFn: () =>
      portalTicketsApi.listTemplates({
        departmentId: departmentId || undefined,
      }),
  });

  const schemaQuery = useQuery({
    queryKey: ["portal", "department-form-schema", departmentId],
    queryFn: () => portalTicketsApi.getDepartmentFormSchema(departmentId),
    enabled: Boolean(departmentId),
  });

  const schemaFields = useMemo(
    () =>
      (schemaQuery.data ?? [])
        .filter((f) => f.isActive)
        .sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
    [schemaQuery.data],
  );

  const selectedTemplate = useMemo(
    () => (templatesQuery.data ?? []).find((t) => t.id === templateId) ?? null,
    [templatesQuery.data, templateId],
  );

  const questionFields = useMemo(() => {
    if (!selectedTemplate) return [];
    return parseTemplateQuestions(selectedTemplate.questionsJson).map(questionToSchemaField);
  }, [selectedTemplate]);

  const customFieldValidation = useMemo(
    () => buildTicketCustomFieldValidation(schemaFields, customFieldDrafts),
    [schemaFields, customFieldDrafts],
  );

  const templateAnswerValidation = useMemo(
    () => buildTicketCustomFieldValidation(questionFields, questionDrafts),
    [questionFields, questionDrafts],
  );

  const pendingTemplateDefaultsRef = useRef<string | null>(null);
  useEffect(() => {
    const pending = pendingTemplateDefaultsRef.current;
    if (!pending || schemaFields.length === 0) return;
    pendingTemplateDefaultsRef.current = null;
    const drafts = templateDefaultsToDrafts(pending, schemaFields);
    if (Object.keys(drafts).length > 0) {
      setCustomFieldDrafts((prev) => ({ ...drafts, ...prev }));
    }
  }, [schemaFields]);

  useEffect(() => {
    const departments = optionsQuery.data?.departments ?? [];
    if (!departmentId && departments.length === 1) {
      setDepartmentId(departments[0].id);
    }
  }, [optionsQuery.data, departmentId]);

  const createMutation = useMutation({
    mutationFn: portalTicketsApi.createTicket,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["portal", "tickets"] });
      toast.success("Chamado aberto com sucesso!");
      navigate(`/portal/tickets/${created.id}`, { replace: true });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Não foi possível abrir o chamado.");
    },
  });

  const handleSelectTemplate = (nextTemplateId: string) => {
    setTemplateId(nextTemplateId);
    setQuestionDrafts({});
    if (!nextTemplateId) return;

    const tpl = (templatesQuery.data ?? []).find((t) => t.id === nextTemplateId);
    if (!tpl) return;

    if (tpl.title) setTitle(tpl.title);
    if (tpl.description) setDescription(tpl.description);
    if (tpl.priority) setPriority(tpl.priority);
    if (tpl.category) setCategory(tpl.category);

    if (tpl.departmentId && tpl.departmentId !== departmentId) {
      setDepartmentId(tpl.departmentId);
      pendingTemplateDefaultsRef.current = tpl.customFieldDefaultsJson ?? null;
      return;
    }

    if (tpl.customFieldDefaultsJson) {
      const drafts = templateDefaultsToDrafts(tpl.customFieldDefaultsJson, schemaFields);
      if (Object.keys(drafts).length > 0) {
        setCustomFieldDrafts((prev) => ({ ...drafts, ...prev }));
      }
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);

    const hasTitleError = title.trim().length < 3;
    const hasDescError = description.trim().length < 3;
    const hasCustomError = Object.keys(customFieldValidation.errorsByField).length > 0;
    const hasQuestionError = Object.keys(templateAnswerValidation.errorsByField).length > 0;

    if (hasTitleError || hasDescError || hasCustomError || hasQuestionError) {
      toast.error("Verifique os campos obrigatórios antes de enviar.");
      return;
    }

    createMutation.mutate({
      title: title.trim(),
      description: description.trim(),
      priority,
      category: category.trim() || null,
      siteId: siteId || null,
      departmentId: departmentId || null,
      templateId: templateId || null,
      customFieldValues: customFieldValidation.values,
      templateAnswers: templateAnswerValidation.values,
    });
  };

  if (optionsQuery.isLoading) {
    return <Loading message="Carregando formulário de abertura..." />;
  }

  if (optionsQuery.isError) {
    return (
      <ErrorDisplay
        message="Não foi possível carregar as opções de abertura de chamado."
        onRetry={() => void optionsQuery.refetch()}
      />
    );
  }

  const sites = optionsQuery.data?.sites ?? [];
  const departments = optionsQuery.data?.departments ?? [];
  const templates = templatesQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Novo Chamado"
        description="Descreva sua solicitação para nossa equipe de suporte."
        onBack={() => navigate("/portal/tickets")}
        backLabel="Voltar para meus chamados"
      />

      <Card>
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            {sites.length > 0 && (
              <Select
                label="Unidade / Site"
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
                options={[
                  { value: "", label: "Padrão / Não informado" },
                  ...sites.map((s) => ({ value: s.id, label: s.name })),
                ]}
              />
            )}

            <Select
              label="Departamento"
              value={departmentId}
              onChange={(e) => {
                setDepartmentId(e.target.value);
                setCustomFieldDrafts({});
              }}
              options={[
                { value: "", label: "Selecione..." },
                ...departments.map((d) => ({ value: d.id, label: d.name })),
              ]}
            />

            {templates.length > 0 && (
              <Select
                label="Modelo (opcional)"
                value={templateId}
                onChange={(e) => handleSelectTemplate(e.target.value)}
                options={[
                  { value: "", label: "Nenhum — abertura livre" },
                  ...templates.map((t) => ({ value: t.id, label: t.title || t.name })),
                ]}
              />
            )}

            <Select
              label="Prioridade"
              value={priority}
              onChange={(e) => setPriority(e.target.value as TicketPriority)}
              options={PRIORITY_OPTIONS}
            />
          </div>

          <Input
            label="Título *"
            placeholder="Resumo do problema ou solicitação"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            error={
              submitAttempted && title.trim().length < 3
                ? "Informe um título com pelo menos 3 caracteres."
                : undefined
            }
          />

          {(deflectionQuery.data?.length ?? 0) > 0 && (
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                <Icon name="menu_book" className="h-4 w-4" />
                <span>Estes artigos podem resolver seu problema agora:</span>
              </div>
              <ul className="space-y-1.5">
                {deflectionQuery.data!.map((art) => (
                  <li
                    key={art.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{art.title}</p>
                      <p className="truncate text-[11px] text-muted">{art.excerpt}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => setPreviewArticleId(art.id)}
                    >
                      Ler solução
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Modal
            open={Boolean(previewArticleId)}
            onClose={() => setPreviewArticleId(null)}
            title={previewArticleQuery.data?.title ?? "Artigo da Base de Conhecimento"}
            maxWidth="max-w-3xl"
          >
            {previewArticleQuery.isLoading ? (
              <Loading message="Carregando solução..." />
            ) : previewArticleQuery.data ? (
              <div className="space-y-4">
                <MarkdownViewer source={previewArticleQuery.data.content} />
                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setPreviewArticleId(null)}
                  >
                    Continuar abrindo chamado
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    loading={deflectionFeedbackMutation.isPending}
                    onClick={() => deflectionFeedbackMutation.mutate(previewArticleQuery.data!.id)}
                  >
                    <Icon name="check" className="h-4 w-4" /> Isso resolveu meu problema!
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted">Artigo indisponível.</p>
            )}
          </Modal>

          <TextArea
            label="Descrição *"
            rows={5}
            placeholder="Detalhe o que aconteceu, mensagens de erro ou passos para reproduzir..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={
              submitAttempted && description.trim().length < 3
                ? "Informe uma descrição com pelo menos 3 caracteres."
                : undefined
            }
          />

          <Input
            label="Categoria (opcional)"
            placeholder="Ex: Acesso, Rede, Software"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />

          {schemaFields.length > 0 && (
            <div className="space-y-3 rounded-xl border border-border bg-surface-light p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                Campos adicionais do departamento
              </p>
              {schemaFields.map((field) => (
                <TicketSchemaFieldInput
                  key={field.definitionId}
                  field={field}
                  value={customFieldDrafts[field.definitionId] ?? ""}
                  error={
                    submitAttempted
                      ? customFieldValidation.errorsByField[field.definitionId]
                      : undefined
                  }
                  onChange={(value) =>
                    setCustomFieldDrafts((prev) => ({
                      ...prev,
                      [field.definitionId]: value,
                    }))
                  }
                />
              ))}
            </div>
          )}

          {questionFields.length > 0 && (
            <div className="space-y-3 rounded-xl border border-dashed border-primary/40 bg-surface-light p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                Questionário do modelo
              </p>
              {questionFields.map((field) => (
                <TicketSchemaFieldInput
                  key={field.definitionId}
                  field={field}
                  value={questionDrafts[field.definitionId] ?? ""}
                  error={
                    submitAttempted
                      ? templateAnswerValidation.errorsByField[field.definitionId]
                      : undefined
                  }
                  onChange={(value) =>
                    setQuestionDrafts((prev) => ({
                      ...prev,
                      [field.definitionId]: value,
                    }))
                  }
                />
              ))}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => navigate("/portal/tickets")}
            >
              Cancelar
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              <Icon name="send" className="h-4 w-4" />
              Enviar Chamado
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
