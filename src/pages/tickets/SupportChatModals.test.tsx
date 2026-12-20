import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupportChatCandidate, SupportChatParticipant } from "@/api/support-chat";
import { TransferChatModal } from "./SupportChatModals";
import { SupportChatInviteModal } from "./SupportChatInviteModal";

const listCollaboratorCandidates = vi.hoisted(() => vi.fn());
vi.mock("@/api/support-chat", () => ({
  supportChatApi: { listCollaboratorCandidates },
}));

const CANDIDATES: SupportChatCandidate[] = [
  { id: "owner-1", displayName: "Ana Responsável", email: "ana@exemplo.test", username: "ana" },
  { id: "carlos-1", displayName: "Carlos Apoio", email: "carlos@exemplo.test", username: "carlos" },
  { id: "bia-1", displayName: "Bia Convidada", email: "bia@exemplo.test", username: "bia" },
  { id: "dora-1", displayName: "Dora Antiga", email: "dora@exemplo.test", username: "dora" },
  { id: "felipe-1", displayName: "Felipe N3", email: "felipe@exemplo.test", username: "felipe" },
  { id: "gabi-1", displayName: "Gabi Plantão", email: "gabi@exemplo.test", username: "gabi" },
];

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function candidatesFor(query: string | undefined): SupportChatCandidate[] {
  const needle = normalize(query ?? "");
  if (!needle) return CANDIDATES;
  return CANDIDATES.filter((candidate) =>
    normalize(`${candidate.displayName} ${candidate.username} ${candidate.email}`).includes(needle),
  );
}

function participant(overrides: Partial<SupportChatParticipant> = {}): SupportChatParticipant {
  return {
    id: "participant-1",
    sessionId: "session-1",
    ticketId: "ticket-1",
    agentId: "agent-1",
    userId: "carlos-1",
    displayName: "Carlos Apoio",
    role: "Collaborator",
    status: "Active",
    invitedByUserId: "owner-1",
    invitedByName: "Ana Responsável",
    createdAt: "2026-12-19T12:00:00Z",
    acceptedAt: "2026-12-19T12:01:00Z",
    expiresAt: null,
    ...overrides,
  };
}

const TEAM: SupportChatParticipant[] = [
  participant({ id: "owner-p", userId: "owner-1", displayName: "Ana Responsável", role: "Owner" }),
  participant(),
  participant({ id: "bia-p", userId: "bia-1", displayName: "Bia Convidada", status: "Invited" }),
  participant({
    id: "dora-p",
    userId: "dora-1",
    displayName: "Dora Antiga",
    status: "Removed",
  }),
];

function withQueryClient(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>;
}

beforeEach(() => {
  listCollaboratorCandidates.mockReset();
  listCollaboratorCandidates.mockImplementation(
    async (_sessionId: string, query?: string) => candidatesFor(query),
  );
});

describe("SupportChatInviteModal", () => {
  function renderModal(overrides: Partial<Parameters<typeof SupportChatInviteModal>[0]> = {}) {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      withQueryClient(
        <SupportChatInviteModal
          open
          sessionId="session-1"
          isLoading={false}
          currentUserId="owner-1"
          participants={TEAM}
          onConfirm={onConfirm}
          onClose={onClose}
          {...overrides}
        />,
      ),
    );
    return { onConfirm, onClose };
  }

  it("busca candidatos no endpoint dedicado, com limite 50, e filtra a equipe já vinculada", async () => {
    renderModal();
    const combobox = await screen.findByRole("combobox", { name: "Usuário interno" });
    expect(listCollaboratorCandidates).toHaveBeenCalledWith("session-1", undefined, 50);

    const options = Array.from((combobox as HTMLSelectElement).options).map((option) => option.textContent);
    expect(options.some((text) => text?.includes("Dora Antiga"))).toBe(true);
    expect(options.some((text) => text?.includes("Felipe N3"))).toBe(true);
    expect(options.some((text) => text?.includes("Gabi Plantão"))).toBe(true);
    expect(options.some((text) => text?.includes("Ana Responsável"))).toBe(false);
    expect(options.some((text) => text?.includes("Carlos Apoio"))).toBe(false);
    expect(options.some((text) => text?.includes("Bia Convidada"))).toBe(false);

    const text = screen.getByRole("dialog", { name: "Convidar apoio interno" }).textContent ?? "";
    expect(text).toContain("visíveis à pessoa atendida");
    expect(text).toContain("não dá acesso à tela remota");
  });

  it("pesquisa no servidor com debounce e envia o candidato selecionado", async () => {
    const { onConfirm } = renderModal();
    const search = screen.getByRole("searchbox", { name: "Buscar usuário" });
    const combo = (await screen.findByRole("combobox", { name: "Usuário interno" })) as HTMLSelectElement;
    expect(combo.value).toBe("dora-1");
    expect(listCollaboratorCandidates).toHaveBeenCalledTimes(1);

    fireEvent.change(search, { target: { value: " FELIPE " } });
    // Antes do debounce, não dispara busca nova; o estado acessível avisa.
    expect(listCollaboratorCandidates).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toContain("Buscando candidatos…");

    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1), { timeout: 2000 });
    expect(listCollaboratorCandidates).toHaveBeenLastCalledWith("session-1", "FELIPE", 50);
    const filteredCombo = screen.getByRole("combobox", { name: "Usuário interno" }) as HTMLSelectElement;
    expect(filteredCombo.value).toBe("felipe-1");
    expect(screen.getByRole("option").textContent).toContain("Felipe N3");

    fireEvent.click(screen.getByRole("button", { name: "Convidar" }));
    expect(onConfirm).toHaveBeenCalledWith("felipe-1");
  });

  it("mostra estado vazio acessível e não deixa enviar quando a busca não encontra ninguém", async () => {
    listCollaboratorCandidates.mockImplementation(
      async (_sessionId: string, query?: string) => (query ? [] : CANDIDATES),
    );
    renderModal();
    await screen.findByRole("combobox", { name: "Usuário interno" });
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar usuário" }), {
      target: { value: "ninguém com esse nome" },
    });
    expect(await screen.findByText("Nenhum candidato corresponde à busca.", {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Usuário interno" })).toBeNull();
    expect((screen.getByRole("button", { name: "Convidar" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("mostra erro acessível de carregamento e mantém o modal utilizável para fechar", async () => {
    listCollaboratorCandidates.mockRejectedValueOnce(new Error("sem permissão"));
    const { onClose } = renderModal();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Não foi possível carregar os candidatos a apoio.");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("bloqueia as ações enquanto o convite está sendo enviado", () => {
    // Promise pendente: a carga dos candidatos não termina durante o teste.
    listCollaboratorCandidates.mockReturnValueOnce(new Promise<SupportChatCandidate[]>(() => {}));
    renderModal({ isLoading: true });
    expect(screen.getByRole("status").textContent).toContain("Buscando candidatos…");
    expect((screen.getByRole("button", { name: "Convidando…" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Cancelar" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("TransferChatModal", () => {
  it("lista somente colaborador ATIVO como destino de transferência", () => {
    const onConfirm = vi.fn();
    render(
      <TransferChatModal
        open
        isLoading={false}
        participants={TEAM}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );
    const combo = screen.getByRole("combobox", { name: "Técnico destino" }) as HTMLSelectElement;
    expect(Array.from(combo.options).map((option) => option.textContent)).toEqual(["Carlos Apoio"]);
    expect(combo.value).toBe("carlos-1");
    fireEvent.click(screen.getByRole("button", { name: "Transferir" }));
    expect(onConfirm).toHaveBeenCalledWith("carlos-1");
  });

  it("não lista o Owner, convidado pendente nem usuário removido", () => {
    render(
      <TransferChatModal
        open
        isLoading={false}
        participants={TEAM.filter((p) => p.status !== "Active" || p.role === "Owner")}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText(/Nenhum colaborador ativo disponível/)).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect((screen.getByRole("button", { name: "Transferir" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
