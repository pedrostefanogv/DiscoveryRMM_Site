import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  Badge,
  Button,
  Card,
  ErrorDisplay,
  Icon,
  Input,
  Loading,
  PageHeader,
} from "@/components/ui";
import { MarkdownViewer } from "@/components/ui/MarkdownViewer";
import { portalKnowledgeApi } from "@/portal/api/portalKnowledge";
import { formatDate } from "@/utils/format";

export default function PortalKnowledgePage() {
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(null);
  const [selectedSubPageId, setSelectedSubPageId] = useState<string | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, boolean>>({});

  const listQuery = useQuery({
    queryKey: ["portal", "knowledge", "list", searchQuery],
    queryFn: () => portalKnowledgeApi.list({ q: searchQuery || undefined, limit: 30 }),
  });

  const articleQuery = useQuery({
    queryKey: ["portal", "knowledge", "article", selectedArticleId],
    queryFn: () => portalKnowledgeApi.getById(selectedArticleId!),
    enabled: Boolean(selectedArticleId),
  });

  const deflectionMutation = useMutation({
    mutationFn: ({ articleId, resolved }: { articleId: string; resolved: boolean }) =>
      portalKnowledgeApi.recordDeflection(articleId, resolved, searchQuery || undefined),
    onSuccess: (res) => {
      setFeedbackSent((prev) => ({ ...prev, [res.articleId]: res.resolved }));
      toast.success(
        res.resolved
          ? "Ótimo! Ficamos felizes que o artigo resolveu sua dúvida."
          : "Obrigado pelo feedback! Você pode abrir um chamado se ainda precisar de ajuda.",
      );
    },
    onError: () => toast.error("Não foi possível registrar seu feedback."),
  });

  const activeArticle = articleQuery.data;
  const activeSubPage = useMemo(
    () => activeArticle?.pages.find((p) => p.id === selectedSubPageId) ?? null,
    [activeArticle, selectedSubPageId],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Base de Conhecimento"
        description="Consulte tutoriais, soluções rápidas e procedimentos antes de abrir um chamado."
      >
        <Button size="sm" onClick={() => navigate("/portal/tickets/new")}>
          <Icon name="add" className="h-4 w-4" /> Abrir Chamado
        </Button>
      </PageHeader>

      <Card>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            setSearchQuery(searchInput.trim());
            setSelectedArticleId(null);
            setSelectedSubPageId(null);
          }}
        >
          <div className="flex-1">
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Pesquisar por problema, sistema ou palavra-chave (ex.: VPN, impressora, senha)..."
              aria-label="Pesquisar na base de conhecimento"
            />
          </div>
          <Button type="submit">
            <Icon name="search" className="h-4 w-4" /> Buscar
          </Button>
          {searchQuery && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setSearchInput("");
                setSearchQuery("");
              }}
            >
              Limpar
            </Button>
          )}
        </form>
      </Card>

      {selectedArticleId ? (
        <div className="space-y-4">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setSelectedArticleId(null);
              setSelectedSubPageId(null);
            }}
          >
            <Icon name="arrow_back" className="h-4 w-4" /> Voltar para a lista de artigos
          </Button>

          {articleQuery.isLoading ? (
            <Loading message="Carregando artigo..." />
          ) : articleQuery.isError || !activeArticle ? (
            <ErrorDisplay
              message="Não foi possível carregar este artigo."
              onRetry={() => void articleQuery.refetch()}
            />
          ) : (
            <div className="grid gap-6 lg:grid-cols-4">
              {activeArticle.pages.length > 0 && (
                <Card className="h-fit lg:col-span-1">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
                    Páginas do artigo
                  </p>
                  <ul className="space-y-1 text-sm">
                    <li>
                      <button
                        type="button"
                        onClick={() => setSelectedSubPageId(null)}
                        className={`w-full rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                          !selectedSubPageId
                            ? "bg-primary/15 font-medium text-primary"
                            : "text-muted-foreground hover:bg-surface-light hover:text-foreground"
                        }`}
                      >
                        {activeArticle.title}
                      </button>
                    </li>
                    {activeArticle.pages.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedSubPageId(p.id)}
                          className={`w-full rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                            selectedSubPageId === p.id
                              ? "bg-primary/15 font-medium text-primary"
                              : "text-muted-foreground hover:bg-surface-light hover:text-foreground"
                          }`}
                        >
                          {p.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              <Card className={activeArticle.pages.length > 0 ? "lg:col-span-3" : "lg:col-span-4"}>
                <div className="mb-4 border-b border-border pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {activeArticle.category && (
                      <Badge color="slate">{activeArticle.category}</Badge>
                    )}
                    <span className="text-xs text-muted">
                      Atualizado em {formatDate(activeArticle.updatedAt)}
                    </span>
                  </div>
                  <h2 className="mt-2 text-xl font-bold text-foreground">
                    {activeSubPage ? activeSubPage.title : activeArticle.title}
                  </h2>
                </div>

                <MarkdownViewer
                  source={activeSubPage ? activeSubPage.content : activeArticle.content}
                />

                <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                  <span className="text-sm font-medium text-foreground">
                    Este artigo resolveu seu problema?
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant={feedbackSent[activeArticle.id] === true ? "primary" : "secondary"}
                      loading={deflectionMutation.isPending}
                      onClick={() =>
                        deflectionMutation.mutate({ articleId: activeArticle.id, resolved: true })
                      }
                    >
                      <Icon name="check" className="h-4 w-4" /> Sim, resolveu!
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        deflectionMutation.mutate({ articleId: activeArticle.id, resolved: false });
                        navigate("/portal/tickets/new");
                      }}
                    >
                      Ainda preciso de ajuda (Abrir chamado)
                    </Button>
                  </div>
                </div>
              </Card>
            </div>
          )}
        </div>
      ) : listQuery.isLoading ? (
        <Loading message="Carregando artigos..." />
      ) : listQuery.isError ? (
        <ErrorDisplay
          message="Não foi possível carregar a base de conhecimento."
          onRetry={() => void listQuery.refetch()}
        />
      ) : (listQuery.data?.length ?? 0) === 0 ? (
        <Card>
          <div className="py-8 text-center">
            <Icon name="menu_book" className="mx-auto h-8 w-8 text-muted" />
            <p className="mt-2 text-sm font-medium text-foreground">
              {searchQuery
                ? `Nenhum artigo encontrado para "${searchQuery}".`
                : "Nenhum artigo publicado disponível no momento."}
            </p>
            <Button
              size="sm"
              className="mt-4"
              onClick={() => navigate("/portal/tickets/new")}
            >
              Abrir um chamado de suporte
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {listQuery.data!.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSelectedArticleId(item.id);
                setSelectedSubPageId(null);
              }}
              className="text-left"
            >
              <Card className="h-full transition-colors hover:border-primary/60">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-base font-semibold text-foreground">{item.title}</h3>
                  {item.category && <Badge color="slate">{item.category}</Badge>}
                </div>
                <p className="mt-2 line-clamp-3 text-xs text-muted">{item.excerpt}</p>
                <div className="mt-3 flex items-center justify-between text-[11px] text-muted">
                  <span>Atualizado em {formatDate(item.updatedAt)}</span>
                  <span className="font-medium text-primary">Ler artigo →</span>
                </div>
              </Card>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
