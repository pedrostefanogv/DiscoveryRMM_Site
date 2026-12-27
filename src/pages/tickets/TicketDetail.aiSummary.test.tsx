import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { TicketExecutiveSummaryDto } from "@/api";
import type { TicketCapabilities } from "@/api/tickets";

const TICKET_ID = "ticket-1";

function makeTicket() {
  return {
    id: TICKET_ID,
    title: "Chamado de teste IA",
    description: "Usuario sem acesso ao ERP apos troca de senha.",
    priority: "High" as const,
    category: "Acesso",
    status: "Open",
    workflowStateId: null,
    assignedToUserId: null,
    siteId: "site-1",
    clientId: "client-1",
    agentId: null,
    createdAt: "2026-12-20T10:00:00.000Z",
    updatedAt: "2026-12-20T11:00:00.000Z",
    closedAt: null,
    rating: null,
    ratingFeedback: null,
    ratedAt: null,
    ratedBy: null,
  };
}

const COMMENTS = [
  {
    id: "c-1",
    ticketId: TICKET_ID,
    author: "solicitante",
    content: "Nao consigo entrar no sistema.",
    isInternal: false,
    createdAt: "2026-12-20T10:05:00.000Z",
  },
  {
    id: "c-2",
    ticketId: TICKET_ID,
    author: "tecnico",
    content: "Validando credenciais no diretorio.",
    isInternal: true,
    createdAt: "2026-12-20T10:15:00.000Z",
  },
];

function makeSummary(overrides: Partial<TicketExecutiveSummaryDto> = {}): TicketExecutiveSummaryDto {
  return {
    ticketId: TICKET_ID,
    summary: "- **Situação atual:** Acesso bloqueado no ERP.\n- **Pendências / Próximo passo:** Validar desbloqueio.",
    summaryKind: "ongoing",
    status: "ready",
    isStale: false,
    newCommentsSinceSummary: 0,
    includesInternalNotes: true,
    autoEnabled: true,
    ragReady: false,
    generatedAtUtc: new Date(Date.now() - 5 * 60_000).toISOString(),
    nextScheduledAtUtc: null,
    modelVersion: "gpt-4o-mini",
    tokensUsed: 180,
    ...overrides,
  };
}

const DEFAULT_CAPABILITIES: TicketCapabilities = {
  canView: true,
  canTreat: true,
  canEdit: true,
  canAssign: true,
  canMerge: false,
  canDelete: false,
  canExecuteRunbook: false,
  canSeeInternalNotes: true,
  canClose: true,
  closableStateIds: [],
  isRequester: false,
  isDepartmentTeamMember: true,
  shadowMode: false,
  reason: null,
  code: null,
};

let currentCapabilities: {
  capabilities: TicketCapabilities;
  isLoading: boolean;
  isResolved: boolean;
  refetch: () => void;
} = {
  capabilities: { ...DEFAULT_CAPABILITIES },
  isLoading: false,
  isResolved: true,
  refetch: () => undefined,
};

const apiGetMock = vi.fn();
const apiPostMock = vi.fn();
const clipboardWriteTextMock = vi.fn();

const TICKET_QUERY = { data: makeTicket(), isLoading: false, isError: false, isFetching: false, refetch: () => undefined };
const COMMENTS_QUERY = {
  data: { items: COMMENTS, hasMore: false },
  isLoading: false,
  isError: false,
  isFetching: false,
  refetch: () => undefined,
};

vi.mock("@/api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/client")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      get: (...args: unknown[]) => apiGetMock(...args),
      post: (...args: unknown[]) => apiPostMock(...args),
      put: vi.fn().mockResolvedValue({}),
      patch: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
  };
});

vi.mock("@/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api")>();
  return {
    ...actual,
    ticketsApi: {
      ...actual.ticketsApi,
      get: () => Promise.resolve(makeTicket()),
    },
    departmentsApi: {
      ...actual.departmentsApi,
      list: () => Promise.resolve([]),
    },
    iamApi: {
      ...actual.iamApi,
      listUsers: () => Promise.resolve([]),
    },
  };
});

vi.mock("@/services/configurationApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/configurationApi")>();
  return {
    ...actual,
    getTicketAttachmentSettings: () => Promise.resolve({ enabled: false }),
    getSiteTicketAttachmentSettings: () => Promise.resolve({ enabled: false }),
    getClientTicketAttachmentSettings: () => Promise.resolve({ enabled: false }),
  };
});

vi.mock("@/auth/AuthContext", () => ({
  useAuth: () => ({ session: { accessToken: "header.eyJzdWIiOiJ1c2VyLTEifQ.sig" } }),
}));

vi.mock("@/theme/ThemeContext", () => ({
  useTheme: () => ({ mode: "dark" }),
}));

vi.mock("@/hooks/useTicketCapabilities", () => ({
  useTicketCapabilities: () => currentCapabilities,
  useMyDepartments: () => ({ data: [] }),
}));

vi.mock("@/hooks/useTickets", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useTickets")>();
  return {
    ...actual,
    useTicket: () => TICKET_QUERY,
    useTicketComments: () => COMMENTS_QUERY,
    useAddComment: () => ({ mutate: vi.fn(), isPending: false }),
    useSlaDetails: () => ({ data: null, isLoading: false, isError: false }),
    useTicketAttachments: () => ({ data: [], isLoading: false, isError: false }),
    useAllTicketAttachments: () => ({ data: [], isLoading: false, isError: false }),
    useTicketRemoteSessions: () => ({ data: [], isLoading: false, isError: false }),
    useTicketApprovals: () => ({ data: { pendingCount: 0, items: [] }, isLoading: false }),
    useTicketPresence: () => [],
  };
});

import TicketDetail from "./TicketDetail";

function createWrapper(initialEntry = `/tickets/${TICKET_ID}`) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/tickets/:id" element={children} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
  };
}

function setCapabilities(overrides: Partial<TicketCapabilities>, isLoading = false) {
  currentCapabilities = {
    capabilities: { ...DEFAULT_CAPABILITIES, ...overrides },
    isLoading,
    isResolved: !isLoading,
    refetch: () => undefined,
  };
}

function stubApiGet(summary: TicketExecutiveSummaryDto) {
  apiGetMock.mockImplementation((path: string) => {
    if (path === `/api/v1/tickets/${TICKET_ID}/ai/summary`) {
      return Promise.resolve(summary);
    }
    if (path.includes("/workflow")) return Promise.resolve([]);
    if (path.includes("/macros")) return Promise.resolve([]);
    if (path.includes("/agents")) return Promise.resolve([]);
    if (path.includes("/departments")) return Promise.resolve([]);
    if (path.includes("/sla")) return Promise.resolve(null);
    if (path.includes("/approvals")) return Promise.resolve({ pendingCount: 0, items: [] });
    return Promise.resolve([]);
  });
}

function stubApiPost(handlers?: {
  summarize?: TicketExecutiveSummaryDto;
  suggestReply?: { suggestedReply: string; tokensUsed: number; model: string };
}) {
  apiPostMock.mockImplementation((path: string) => {
    if (path.startsWith(`/api/v1/tickets/${TICKET_ID}/ai/summarize`)) {
      return Promise.resolve(handlers?.summarize ?? makeSummary());
    }
    if (path === `/api/v1/tickets/${TICKET_ID}/ai/suggest-reply`) {
      return Promise.resolve(
        handlers?.suggestReply ?? {
          suggestedReply: "Resposta sugerida padrao.",
          tokensUsed: 95,
          model: "gpt-4o-mini",
        },
      );
    }
    return Promise.resolve({});
  });
}

function getMainTablist(): HTMLElement {
  const el = document.getElementById("ticket-detail-tabs-tablist");
  if (!el) throw new Error("Main tablist #ticket-detail-tabs-tablist not found");
  return el;
}

function hookViolations(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls
    .map((call: unknown[]) => call.map((value: unknown) => String(value)).join(" "))
    .filter(
      (message: string) =>
        message.includes("Rendered more hooks") ||
        message.includes("Rendered fewer hooks") ||
        message.includes("change in the order of Hooks"),
    );
}

beforeAll(() => {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: clipboardWriteTextMock },
  });
});

beforeEach(() => {
  sessionStorage.clear();
  apiGetMock.mockReset();
  apiPostMock.mockReset();
  clipboardWriteTextMock.mockReset().mockResolvedValue(undefined);
  setCapabilities({}, false);
  stubApiGet(makeSummary());
  stubApiPost();
});

describe("TicketDetail Aba IA e Resumo Executivo", () => {
  const consoleError = vi.spyOn(console, "error");

  afterEach(() => {
    consoleError.mockClear();
  });

  it("abre na aba IA na 1a posicao quando canTreat = true e auto-exibe o Resumo Executivo com aviso de notas internas", async () => {
    render(<TicketDetail />, { wrapper: createWrapper() });

    const tablist = getMainTablist();
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs[0].textContent).toContain("IA");
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[1].textContent).toContain("Comentários");

    await waitFor(() => {
      expect(apiGetMock).toHaveBeenCalledWith(`/api/v1/tickets/${TICKET_ID}/ai/summary`);
    });

    expect(
      await screen.findByText(/Acesso bloqueado no ERP\./i, {}, { timeout: 5000 }),
    ).toBeTruthy();
    const copyBtn = screen.getByRole("button", { name: /Copiar/i });
    const notice = screen.getByText("Contém notas internas — uso interno");
    expect(notice.parentElement).toBe(copyBtn.parentElement);
    expect(screen.getByText(/Atualizado há \d+ min/)).toBeTruthy();
  });

  it("oculta o aviso de notas internas quando includesInternalNotes = false", async () => {
    stubApiGet(makeSummary({ includesInternalNotes: false }));

    render(<TicketDetail />, { wrapper: createWrapper() });

    expect(
      await screen.findByText(/Acesso bloqueado no ERP\./i, {}, { timeout: 5000 }),
    ).toBeTruthy();
    expect(screen.queryByText("Contém notas internas — uso interno")).toBeNull();
  });

  it.each([
    {
      label: "closure RAG",
      patch: { summaryKind: "closure", ragReady: true },
      expectedBadge: "Resumo de fechamento (RAG)",
    },
    {
      label: "desatualizado com novos comentarios",
      patch: { isStale: true, newCommentsSinceSummary: 3 },
      expectedBadge: "Desatualizado — 3 novo(s) comentário(s)",
    },
    {
      label: "atualizacao agendada",
      patch: { status: "pending", nextScheduledAtUtc: "2026-12-27T15:00:00.000Z" },
      expectedBadge: "Atualização agendada",
    },
    {
      label: "bloqueado por prompt injection",
      patch: { status: "blocked_injection", summary: null, ragReady: false },
      expectedBadge: "Bloqueado por prompt injection",
    },
  ])("exibe badge correto para estado $label", async ({ patch, expectedBadge }) => {
    stubApiGet(makeSummary(patch));

    render(<TicketDetail />, { wrapper: createWrapper() });

    expect(await screen.findByText(expectedBadge, {}, { timeout: 5000 })).toBeTruthy();
    if (patch.status === "blocked_injection") {
      expect(screen.getByText("Geração bloqueada por segurança")).toBeTruthy();
    }
  });

  it("nao exibe badge RAG quando summaryKind e closure mas ragReady e false", async () => {
    stubApiGet(
      makeSummary({
        summary: null,
        summaryKind: "closure",
        status: "none",
        ragReady: false,
      }),
    );

    render(<TicketDetail />, { wrapper: createWrapper() });

    expect(
      await screen.findByText(/Ainda não há resumo executivo gerado/i, {}, { timeout: 5000 }),
    ).toBeTruthy();
    expect(screen.queryByText("Resumo de fechamento (RAG)")).toBeNull();
  });

  it("preserva resumo anterior com aviso quando status e failed e existe resumo salvo", async () => {
    stubApiGet(
      makeSummary({
        status: "failed",
        summary: "- **Situação atual:** Resumo anterior preservado.",
      }),
    );

    render(<TicketDetail />, { wrapper: createWrapper() });

    expect(
      await screen.findByText(/Resumo anterior preservado\./i, {}, { timeout: 5000 }),
    ).toBeTruthy();
    expect(
      screen.getByText(/última tentativa automática de atualização falhou/i),
    ).toBeTruthy();
  });

  it("suporta Regerar (force: true), Copiar e Salvar como nota interna", async () => {
    const regenerated = makeSummary({
      summary: "- **Situação atual:** Resumo regerado com sucesso.",
      tokensUsed: 245,
    });
    stubApiPost({ summarize: regenerated });

    render(<TicketDetail />, { wrapper: createWrapper() });
    expect(
      await screen.findByText(/Acesso bloqueado no ERP\./i, {}, { timeout: 5000 }),
    ).toBeTruthy();

    // Copiar
    fireEvent.click(screen.getByRole("button", { name: /Copiar/i }));
    await waitFor(() => {
      expect(clipboardWriteTextMock).toHaveBeenCalledWith(
        expect.stringContaining("Acesso bloqueado no ERP."),
      );
    });

    // Regerar -> force=true
    const regerarButtons = screen.getAllByRole("button", { name: /Regerar/i });
    fireEvent.click(regerarButtons[0]);
    await waitFor(() => {
      expect(apiPostMock).toHaveBeenCalledWith(
        `/api/v1/tickets/${TICKET_ID}/ai/summarize?force=true`,
        {},
      );
    });
    expect(
      await screen.findByText(/Resumo regerado com sucesso\./i, {}, { timeout: 5000 }),
    ).toBeTruthy();

    // Salvar como nota interna -> muda para Comentarios, preenche rascunho e marca Nota interna
    fireEvent.click(screen.getByRole("button", { name: /Salvar como nota interna/i }));

    await waitFor(() => {
      const tablist = getMainTablist();
      expect(within(tablist).getByRole("tab", { name: /Comentários/i }).getAttribute("aria-selected")).toBe("true");
    });
    const composer = screen.getByPlaceholderText(/Escreva uma nota interna/i) as HTMLTextAreaElement;
    expect(composer.value).toContain("Resumo regerado com sucesso.");
    const internalCheckbox = screen.getByLabelText(/Nota interna/i) as HTMLInputElement;
    expect(internalCheckbox.checked).toBe(true);
  });

  it("Responder nos Comentarios (N) alterna para Comentarios sem voltar para IA", async () => {
    render(<TicketDetail />, { wrapper: createWrapper() });
    expect(
      await screen.findByText(/Acesso bloqueado no ERP\./i, {}, { timeout: 5000 }),
    ).toBeTruthy();

    const responderBtn = screen.getByRole("button", {
      name: new RegExp(`Responder nos Comentários \\(${COMMENTS.length}\\)`, "i"),
    });
    fireEvent.click(responderBtn);

    await waitFor(() => {
      const tablist = getMainTablist();
      expect(within(tablist).getByRole("tab", { name: /Comentários/i }).getAttribute("aria-selected")).toBe("true");
      expect(within(tablist).getByRole("tab", { name: /^IA$/i }).getAttribute("aria-selected")).toBe("false");
    });
    expect(screen.getByPlaceholderText(/Escreva um comentário/i)).toBeTruthy();
  });

  it("abre em Comentarios sem aba IA quando canTreat = false", async () => {
    setCapabilities({ canTreat: false, isDepartmentTeamMember: false });

    render(<TicketDetail />, { wrapper: createWrapper() });

    await waitFor(() => {
      const tablist = getMainTablist();
      expect(within(tablist).queryByRole("tab", { name: /^IA$/i })).toBeNull();
      expect(within(tablist).getByRole("tab", { name: /Comentários/i }).getAttribute("aria-selected")).toBe("true");
    });
    expect(apiGetMock).not.toHaveBeenCalledWith(`/api/v1/tickets/${TICKET_ID}/ai/summary`);
  });

  it.each([
    `/tickets/${TICKET_ID}?tab=comments`,
    `/tickets/${TICKET_ID}#comment-c-1`,
  ])("abre diretamente em Comentarios para %s mesmo com canTreat = true", async (entry) => {
    render(<TicketDetail />, { wrapper: createWrapper(entry) });

    await waitFor(() => {
      const tablist = getMainTablist();
      expect(within(tablist).getByRole("tab", { name: /^IA$/i }).getAttribute("aria-selected")).toBe("false");
      expect(within(tablist).getByRole("tab", { name: /Comentários/i }).getAttribute("aria-selected")).toBe("true");
    });
    expect(screen.getByPlaceholderText(/Escreva um comentário/i)).toBeTruthy();
  });

  it("nao exibe card Resposta sugerida nem mencao a 'proxima resposta' na aba IA", async () => {
    render(<TicketDetail />, { wrapper: createWrapper() });
    expect(
      await screen.findByText(/Acesso bloqueado no ERP\./i, {}, { timeout: 5000 }),
    ).toBeTruthy();

    expect(screen.queryByText(/Resposta sugerida/i)).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(/próxima resposta/i);
  });

  it("composer da aba Comentarios exibe botao 'Gerar resposta sugerida' que chama suggestReply", async () => {
    stubApiPost({
      suggestReply: {
        suggestedReply: "Ola, seu acesso ao ERP foi restabelecido.",
        tokensUsed: 95,
        model: "gpt-4o-mini",
      },
    });

    render(<TicketDetail />, { wrapper: createWrapper(`/tickets/${TICKET_ID}?tab=comments`) });

    const suggestBtn = await screen.findByRole("button", { name: /Gerar resposta sugerida/i });
    fireEvent.click(suggestBtn);

    await waitFor(() => {
      expect(apiPostMock).toHaveBeenCalledWith(
        `/api/v1/tickets/${TICKET_ID}/ai/suggest-reply`,
        {},
      );
    });

    const composer = screen.getByPlaceholderText(/Escreva um comentário/i) as HTMLTextAreaElement;
    await waitFor(() => {
      expect(composer.value).toBe("Ola, seu acesso ao ERP foi restabelecido.");
    });
  });

  it("nao dispara React #310 quando useTicketCapabilities transita de isLoading = true para resolvido", async () => {
    consoleError.mockReset();
    setCapabilities({ canTreat: false }, true);

    const Wrapper = createWrapper();
    const { rerender } = render(<TicketDetail />, { wrapper: Wrapper });

    // Enquanto carrega capabilities sem ?tab nem #comment-, exibe Loading
    expect(document.getElementById("ticket-detail-tabs-tablist")).toBeNull();

    setCapabilities({ canTreat: true }, false);
    rerender(<TicketDetail />);

    await waitFor(() => {
      const tablist = getMainTablist();
      expect(within(tablist).getByRole("tab", { name: /^IA$/i }).getAttribute("aria-selected")).toBe("true");
    });

    expect(
      await screen.findByText(/Acesso bloqueado no ERP\./i, {}, { timeout: 5000 }),
    ).toBeTruthy();
    expect(hookViolations(consoleError)).toEqual([]);
  });

  it("permite alternar abas (IA -> Comentarios -> Timeline -> IA) com canTreat = true sem perder a selecao", async () => {
    render(<TicketDetail />, { wrapper: createWrapper() });

    const tablist = getMainTablist();
    expect(within(tablist).getByRole("tab", { name: /^IA$/i }).getAttribute("aria-selected")).toBe("true");

    fireEvent.click(within(tablist).getByRole("tab", { name: /Comentários/i }));
    await waitFor(() => {
      expect(within(tablist).getByRole("tab", { name: /Comentários/i }).getAttribute("aria-selected")).toBe("true");
    });

    fireEvent.click(within(tablist).getByRole("tab", { name: /Timeline/i }));
    await waitFor(() => {
      expect(within(tablist).getByRole("tab", { name: /Timeline/i }).getAttribute("aria-selected")).toBe("true");
    });

    fireEvent.click(within(tablist).getByRole("tab", { name: /^IA$/i }));
    await waitFor(() => {
      expect(within(tablist).getByRole("tab", { name: /^IA$/i }).getAttribute("aria-selected")).toBe("true");
    });
  });

  it("permite alternar abas (Comentarios -> Timeline -> Comentarios) com canTreat = false", async () => {
    setCapabilities({ canTreat: false, isDepartmentTeamMember: false });
    render(<TicketDetail />, { wrapper: createWrapper() });

    const tablist = getMainTablist();
    expect(within(tablist).getByRole("tab", { name: /Comentários/i }).getAttribute("aria-selected")).toBe("true");

    fireEvent.click(within(tablist).getByRole("tab", { name: /Timeline/i }));
    await waitFor(() => {
      expect(within(tablist).getByRole("tab", { name: /Timeline/i }).getAttribute("aria-selected")).toBe("true");
    });

    fireEvent.click(within(tablist).getByRole("tab", { name: /Comentários/i }));
    await waitFor(() => {
      expect(within(tablist).getByRole("tab", { name: /Comentários/i }).getAttribute("aria-selected")).toBe("true");
    });
  });

  it("redireciona ?tab=ai para Comentarios sem chamar /ai/summary quando canTreat = false (inclusive apos capabilitiesLoading)", async () => {
    setCapabilities({ canTreat: false, isDepartmentTeamMember: false }, true);
    const Wrapper = createWrapper(`/tickets/${TICKET_ID}?tab=ai`);
    const { rerender } = render(<TicketDetail />, { wrapper: Wrapper });

    // Enquanto carrega capabilities, nao monta TicketAiPanel nem chama /ai/summary
    expect(apiGetMock).not.toHaveBeenCalledWith(`/api/v1/tickets/${TICKET_ID}/ai/summary`);

    setCapabilities({ canTreat: false, isDepartmentTeamMember: false }, false);
    rerender(<TicketDetail />);

    await waitFor(() => {
      const tablist = getMainTablist();
      expect(within(tablist).queryByRole("tab", { name: /^IA$/i })).toBeNull();
      expect(within(tablist).getByRole("tab", { name: /Comentários/i }).getAttribute("aria-selected")).toBe("true");
    });
    expect(apiGetMock).not.toHaveBeenCalledWith(`/api/v1/tickets/${TICKET_ID}/ai/summary`);
  });

  it("prioriza #comment-123 sobre ?tab=ai na abertura e permite navegar para IA em seguida", async () => {
    render(<TicketDetail />, { wrapper: createWrapper(`/tickets/${TICKET_ID}?tab=ai#comment-123`) });

    const tablist = getMainTablist();
    expect(within(tablist).getByRole("tab", { name: /Comentários/i }).getAttribute("aria-selected")).toBe("true");
    expect(within(tablist).getByRole("tab", { name: /^IA$/i }).getAttribute("aria-selected")).toBe("false");

    fireEvent.click(within(tablist).getByRole("tab", { name: /^IA$/i }));
    await waitFor(() => {
      expect(within(tablist).getByRole("tab", { name: /^IA$/i }).getAttribute("aria-selected")).toBe("true");
    });
  });

  it("ignora ?tab=bogus e usa a aba padrao conforme canTreat", async () => {
    const { unmount } = render(<TicketDetail />, {
      wrapper: createWrapper(`/tickets/${TICKET_ID}?tab=bogus`),
    });

    await waitFor(() => {
      const tablist = getMainTablist();
      expect(within(tablist).getByRole("tab", { name: /^IA$/i }).getAttribute("aria-selected")).toBe("true");
    });
    unmount();

    setCapabilities({ canTreat: false, isDepartmentTeamMember: false });
    render(<TicketDetail />, { wrapper: createWrapper(`/tickets/${TICKET_ID}?tab=bogus`) });

    await waitFor(() => {
      const tablist = getMainTablist();
      expect(within(tablist).getByRole("tab", { name: /Comentários/i }).getAttribute("aria-selected")).toBe("true");
    });
  });

  it("exibe corretamente os estados failed, none, processing e isStale sem novos comentarios", async () => {
    // 1) failed
    stubApiGet(makeSummary({ status: "failed", summary: null }));
    const { unmount: unmountFailed } = render(<TicketDetail />, { wrapper: createWrapper() });
    expect(await screen.findByText("Falha ao gerar o resumo executivo.")).toBeTruthy();
    unmountFailed();

    // 2) none (summary = null)
    stubApiGet(makeSummary({ status: "none", summary: null, autoEnabled: true }));
    const { unmount: unmountNone } = render(<TicketDetail />, { wrapper: createWrapper() });
    expect(await screen.findByRole("button", { name: /Gerar resumo/i })).toBeTruthy();
    unmountNone();

    // 3) processing
    stubApiGet(makeSummary({ status: "processing", summary: null, autoEnabled: true }));
    const { unmount: unmountProcessing } = render(<TicketDetail />, { wrapper: createWrapper() });
    expect(await screen.findByText("Atualização agendada")).toBeTruthy();
    expect(screen.getByText(/agendado para geração automática/i)).toBeTruthy();
    unmountProcessing();

    // 4) isStale com newCommentsSinceSummary = 0
    stubApiGet(makeSummary({ isStale: true, newCommentsSinceSummary: 0 }));
    render(<TicketDetail />, { wrapper: createWrapper() });
    expect(await screen.findByText("Desatualizado")).toBeTruthy();
  });

  it("nao reaplica rascunho de 'Salvar como nota interna' nem remarca Nota interna ao alternar abas", async () => {
    render(<TicketDetail />, { wrapper: createWrapper() });
    expect(
      await screen.findByText(/Acesso bloqueado no ERP\./i, {}, { timeout: 5000 }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Salvar como nota interna/i }));

    await waitFor(() => {
      const tablist = getMainTablist();
      expect(within(tablist).getByRole("tab", { name: /Comentários/i }).getAttribute("aria-selected")).toBe("true");
    });

    const composer = screen.getByPlaceholderText(/Escreva uma nota interna/i) as HTMLTextAreaElement;
    expect(composer.value).toContain("Acesso bloqueado no ERP.");
    const internalCheckbox = screen.getByLabelText(/Nota interna/i) as HTMLInputElement;
    expect(internalCheckbox.checked).toBe(true);

    // Edita o rascunho e desmarca Nota interna
    fireEvent.change(composer, { target: { value: "Rascunho editado pelo tecnico" } });
    fireEvent.click(internalCheckbox);
    expect(internalCheckbox.checked).toBe(false);

    // Sai para Timeline e volta para Comentarios: o seed ja consumido nao deve sobrescrever
    const tablist = getMainTablist();
    fireEvent.click(within(tablist).getByRole("tab", { name: /Timeline/i }));
    await waitFor(() => {
      expect(within(tablist).getByRole("tab", { name: /Timeline/i }).getAttribute("aria-selected")).toBe("true");
    });

    fireEvent.click(within(tablist).getByRole("tab", { name: /Comentários/i }));
    await waitFor(() => {
      expect(within(tablist).getByRole("tab", { name: /Comentários/i }).getAttribute("aria-selected")).toBe("true");
    });

    const restoredComposer = screen.getByPlaceholderText(/Escreva um comentário/i) as HTMLTextAreaElement;
    expect(restoredComposer.value).toBe("Rascunho editado pelo tecnico");
    const restoredCheckbox = screen.getByLabelText(/Nota interna/i) as HTMLInputElement;
    expect(restoredCheckbox.checked).toBe(false);
  });

  it("exibe loading para ?tab=bogus enquanto capabilitiesLoading = true e abre na aba IA quando canTreat = true resolve", async () => {
    consoleError.mockReset();
    setCapabilities({ canTreat: false }, true);

    const Wrapper = createWrapper(`/tickets/${TICKET_ID}?tab=bogus`);
    const { rerender } = render(<TicketDetail />, { wrapper: Wrapper });

    // Nao deve exibir Comentarios (nem a barra de abas) enquanto capabilities carrega
    expect(document.getElementById("ticket-detail-tabs-tablist")).toBeNull();
    expect(screen.queryByPlaceholderText(/Escreva um comentário/i)).toBeNull();

    setCapabilities({ canTreat: true }, false);
    rerender(<TicketDetail />);

    await waitFor(() => {
      const tablist = getMainTablist();
      expect(within(tablist).getByRole("tab", { name: /^IA$/i }).getAttribute("aria-selected")).toBe("true");
    });

    expect(
      await screen.findByText(/Acesso bloqueado no ERP\./i, {}, { timeout: 5000 }),
    ).toBeTruthy();
    expect(hookViolations(consoleError)).toEqual([]);
  });
});
