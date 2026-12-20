import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserDto } from "@/api/iam";
import type { SupportChatParticipant } from "@/api/support-chat";
import { TransferChatModal } from "./SupportChatModals";
import { SupportChatInviteModal } from "./SupportChatInviteModal";

const listUsers = vi.hoisted(() => vi.fn());
vi.mock("@/api/iam", () => ({ iamApi: { listUsers } }));

function user(overrides: Partial<UserDto> & Pick<UserDto, "id" | "login" | "fullName">): UserDto {
  return {
    email: `${overrides.login}@exemplo.test`,
    isActive: true,
    mfaRequired: false,
    ...overrides,
  };
}

const USERS: UserDto[] = [
  user({ id: "owner-1", login: "ana", fullName: "Ana Responsável" }),
  user({ id: "carlos-1", login: "carlos", fullName: "Carlos Apoio" }),
  user({ id: "bia-1", login: "bia", fullName: "Bia Convidada" }),
  user({ id: "dora-1", login: "dora", fullName: "Dora Antiga" }),
  user({ id: "felipe-1", login: "felipe", fullName: "Felipe N3" }),
  user({ id: "gabi-1", login: "gabi", fullName: "Gabi Plantão" }),
  user({ id: "eva-1", login: "eva", fullName: "Eva Inativa", isActive: false }),
];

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

beforeEach(() => {
  listUsers.mockReset();
  listUsers.mockResolvedValue(USERS);
});

describe("SupportChatInviteModal", () => {
  function renderModal(overrides: Partial<Parameters<typeof SupportChatInviteModal>[0]> = {}) {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <SupportChatInviteModal
        open
        isLoading={false}
        currentUserId="owner-1"
        participants={TEAM}
        onConfirm={onConfirm}
        onClose={onClose}
        {...overrides}
      />,
    );
    return { onConfirm, onClose };
  }

  it("carrega o IAM e oferece apenas usuário ativo fora da equipe/convidados", async () => {
    renderModal();
    const combobox = await screen.findByRole("combobox", { name: "Usuário interno" });
    expect(listUsers).toHaveBeenCalledTimes(1);

    const options = Array.from((combobox as HTMLSelectElement).options).map((option) => option.textContent);
    expect(options.some((text) => text?.includes("Dora Antiga"))).toBe(true);
    expect(options.some((text) => text?.includes("Felipe N3"))).toBe(true);
    expect(options.some((text) => text?.includes("Gabi Plantão"))).toBe(true);
    expect(options.some((text) => text?.includes("Ana Responsável"))).toBe(false);
    expect(options.some((text) => text?.includes("Carlos Apoio"))).toBe(false);
    expect(options.some((text) => text?.includes("Bia Convidada"))).toBe(false);
    expect(options.some((text) => text?.includes("Eva Inativa"))).toBe(false);

    const text = screen.getByRole("dialog", { name: "Convidar apoio interno" }).textContent ?? "";
    expect(text).toContain("visíveis à pessoa atendida");
    expect(text).toContain("não dá acesso à tela remota");
  });

  it("filtra a busca por nome/login/e-mail e envia o usuário selecionado", async () => {
    const { onConfirm } = renderModal();
    const search = screen.getByRole("searchbox", { name: "Buscar usuário" });
    const combo = (await screen.findByRole("combobox", { name: "Usuário interno" })) as HTMLSelectElement;
    expect(combo.value).toBe("dora-1");

    fireEvent.change(search, { target: { value: "FELIPE" } });
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    expect(screen.getByRole("option").textContent).toContain("Felipe N3");
    expect(combo.value).toBe("felipe-1");

    fireEvent.click(screen.getByRole("button", { name: "Convidar" }));
    expect(onConfirm).toHaveBeenCalledWith("felipe-1");
  });

  it("não deixa enviar quando a busca não encontra ninguém", async () => {
    renderModal();
    await screen.findByRole("combobox", { name: "Usuário interno" });
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar usuário" }), {
      target: { value: "ninguém com esse nome" },
    });
    expect(screen.getByText("Nenhum usuário corresponde à busca.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Convidar" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("mostra erro de carregamento e mantém o modal utilizável para fechar", async () => {
    listUsers.mockRejectedValueOnce(new Error("sem permissão"));
    const { onClose } = renderModal();
    expect(await screen.findByText("Não foi possível carregar os usuários internos.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("bloqueia as ações enquanto o convite está sendo enviado", () => {
    // Promise pendente: a carga do IAM não termina durante o teste (evita act fora de escopo).
    listUsers.mockReturnValueOnce(new Promise<UserDto[]>(() => {}));
    renderModal({ isLoading: true });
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
