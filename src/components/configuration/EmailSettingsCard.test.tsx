import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Card de e-mail (SMTP): descoberta automática com passo a passo, senha
 * write-only, aviso de "Sem TLS", herança em Cliente/Site e diagnóstico
 * (testar conexão / enviar teste / verificar domínio / caixa de saída).
 */
/**
 * Os mocks são tipados com a assinatura real do card para que `mock.calls`
 * preserve os argumentos (sem isso o TS infere tupla vazia e o payload do save
 * fica inacessível no assert).
 */
type SavePayload = { emailSettingsJson: string; scalars?: Record<string, unknown>; secrets?: { password?: string } };

const {
  autoconfigServer,
  autoconfigClient,
  autoconfigSite,
  testServerConnection,
  sendTestEmail,
  verifyDomain,
  getServerOutbox,
  onSaveMock,
} = vi.hoisted(() => ({
  autoconfigServer: vi.fn(
    (_email: string): Promise<import("@/api/email").EmailAutoconfigResult> =>
      Promise.reject(new Error("sem mock")),
  ),
  autoconfigClient: vi.fn(
    (_clientId: string, _email: string): Promise<import("@/api/email").EmailAutoconfigResult> =>
      Promise.reject(new Error("sem mock")),
  ),
  autoconfigSite: vi.fn(
    (_siteId: string, _email: string): Promise<import("@/api/email").EmailAutoconfigResult> =>
      Promise.reject(new Error("sem mock")),
  ),
  testServerConnection: vi.fn(
    (_draft?: unknown): Promise<import("@/api/email").EmailConnectionTestResult> =>
      Promise.reject(new Error("sem mock")),
  ),
  sendTestEmail: vi.fn(
    (_to: string, _draft?: unknown): Promise<import("@/api/email").EmailSendResult> =>
      Promise.reject(new Error("sem mock")),
  ),
  verifyDomain: vi.fn(
    (_fromAddress: string): Promise<import("@/api/email").EmailDomainVerification> =>
      Promise.reject(new Error("sem mock")),
  ),
  getServerOutbox: vi.fn(
    (_take?: number): Promise<import("@/api/email").EmailOutboxItem[]> =>
      Promise.reject(new Error("sem mock")),
  ),
  onSaveMock: vi.fn((_payload: SavePayload) => Promise.resolve()),
}));

vi.mock("@/api/email", async () => {
  const actual = await vi.importActual<typeof import("@/api/email")>("@/api/email");
  return {
    ...actual,
    emailApi: {
      autoconfigServer: (email: string) => autoconfigServer(email),
      autoconfigClient: (clientId: string, email: string) => autoconfigClient(clientId, email),
      autoconfigSite: (siteId: string, email: string) => autoconfigSite(siteId, email),
      testServerConnection: (draft?: unknown) => testServerConnection(draft),
      sendTestEmail: (to: string, draft?: unknown) => sendTestEmail(to, draft),
      verifyDomain: (fromAddress: string) => verifyDomain(fromAddress),
      getServerOutbox: (take?: number) => getServerOutbox(take),
    },
  };
});

import { EmailSettingsCard } from "./EmailSettingsCard";

const SUCCESS_STEPS = [
  { name: "DNS MX", success: true, detail: "mx.google.com", elapsedMs: 12 },
  { name: "Thunderbird autoconfig", success: true, detail: "smtp.gmail.com:587", elapsedMs: 40 },
  { name: "Autodiscover", success: false, detail: "sem resposta", elapsedMs: 300 },
];

function savedBlob(): Record<string, unknown> {
  const payload = onSaveMock.mock.calls[0][0];
  return JSON.parse(payload.emailSettingsJson) as Record<string, unknown>;
}

describe("EmailSettingsCard", () => {
  beforeEach(() => {
    autoconfigServer.mockReset();
    autoconfigClient.mockReset();
    autoconfigSite.mockReset();
    testServerConnection.mockReset();
    sendTestEmail.mockReset();
    verifyDomain.mockReset();
    getServerOutbox.mockReset();
    onSaveMock.mockClear();
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => cleanup());

  it("mostra o passo a passo da detecção automática e preenche o sugerido", async () => {
    autoconfigServer.mockResolvedValue({
      found: true,
      provider: "Gmail",
      error: null,
      steps: SUCCESS_STEPS,
      suggested: {
        host: "smtp.gmail.com",
        port: 587,
        security: "StartTls",
        username: "operador@empresa.com.br",
      },
    });

    const { container } = render(
      <EmailSettingsCard mode="server" settings={null} onSave={onSaveMock} />,
    );

    fireEvent.change(screen.getByLabelText("Usuário"), {
      target: { value: "operador@empresa.com.br" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Detectar automaticamente/i }));

    await waitFor(() => expect(autoconfigServer).toHaveBeenCalledWith("operador@empresa.com.br"));

    // Passo a passo visível: nome + detalhe de cada etapa.
    await waitFor(() => expect(screen.getByText("DNS MX")).toBeTruthy());
    expect(screen.getByText(/mx.google.com/)).toBeTruthy();
    expect(screen.getByText("Autodiscover")).toBeTruthy();
    expect(screen.getByText(/sem resposta/)).toBeTruthy();
    expect(screen.getByText(/Configuração encontrada \(Gmail\)/)).toBeTruthy();

    // Sugestão preenchida nos campos.
    expect(screen.getByLabelText("Host")).toHaveProperty("value", "smtp.gmail.com");
    expect(screen.getByLabelText("Usuário")).toHaveProperty("value", "operador@empresa.com.br");
    const select = container.querySelector<HTMLSelectElement>("#email-settings-card select");
    expect(select?.value).toBe("StartTls");
  });

  it("envia senha em secrets separado do blob emailSettingsJson ao salvar", async () => {
    render(<EmailSettingsCard mode="server" settings={null} onSave={onSaveMock} />);

    fireEvent.change(screen.getByLabelText("Usuário"), {
      target: { value: "tupa@pstefano.com.br" },
    });
    fireEvent.change(screen.getByLabelText("Senha"), {
      target: { value: "minha-senha-secreta" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Salvar configuração de e-mail/i }));

    await waitFor(() => expect(onSaveMock).toHaveBeenCalledTimes(1));
    const payload = onSaveMock.mock.calls[0][0] as {
      emailSettingsJson: string;
      secrets?: { password?: string };
    };
    expect(payload.secrets?.password).toBe("minha-senha-secreta");
    expect(JSON.parse(payload.emailSettingsJson).password).toBeUndefined();
  });

  it("mostra alerta explícito quando test-send cai em filedrop", async () => {
    sendTestEmail.mockResolvedValue({
      sent: true,
      transport: "filedrop",
      messageId: null,
      error: null,
      retryable: false,
      fallbackReason: "O usuário SMTP foi informado sem a senha.",
    });

    render(<EmailSettingsCard mode="server" settings={null} onSave={onSaveMock} />);

    fireEvent.change(screen.getByLabelText(/Enviar e-mail de teste para/i), {
      target: { value: "destino@empresa.com.br" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Enviar e-mail de teste/i }));

    await waitFor(() =>
      expect(screen.getByText(/Não enviado por SMTP — gravado na caixa de saída/i)).toBeTruthy(),
    );
    expect(screen.getByText(/O usuário SMTP foi informado sem a senha/i)).toBeTruthy();
  });

  it("nunca renderiza a senha recebida e envia string vazia quando inalterada", async () => {
    render(
      <EmailSettingsCard
        mode="server"
        settings={{ host: "smtp.empresa.com", port: 587, password: "segredo-cifrado", username: "u" }}
        onSave={onSaveMock}
      />,
    );

    const password = screen.getByLabelText("Senha") as HTMLInputElement;
    // O segredo não aparece nem no value nem no placeholder.
    expect(password.value).toBe("");
    expect(password.placeholder).toBe("•••••••• (inalterada)");
    expect(document.body.innerHTML).not.toContain("segredo-cifrado");

    fireEvent.click(screen.getByRole("button", { name: /Salvar configuração de e-mail/i }));
    await waitFor(() => expect(onSaveMock).toHaveBeenCalledTimes(1));

    expect(savedBlob().password).toBeUndefined();
    expect(savedBlob().host).toBe("smtp.empresa.com");
  });

  it("envia a senha digitada quando o operador troca a credencial", async () => {
    render(
      <EmailSettingsCard mode="server" settings={{ password: "antiga" }} onSave={onSaveMock} />,
    );

    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "nova-senha" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar configuração de e-mail/i }));

    await waitFor(() => expect(onSaveMock).toHaveBeenCalledTimes(1));
    expect(onSaveMock.mock.calls[0][0].secrets?.password).toBe("nova-senha");
    expect(savedBlob().password).toBeUndefined();
  });

  it("avisa em vermelho no modo Sem TLS e exige confirmação para salvar", async () => {
    render(<EmailSettingsCard mode="server" settings={null} onSave={onSaveMock} />);

    expect(screen.queryByText(/usuário e senha trafegam em texto claro/i)).toBeNull();

    fireEvent.change(screen.getByLabelText("Segurança do transporte"), {
      target: { value: "None" },
    });

    // Aviso vermelho presente (o texto aparece no título e no detalhe).
    expect(screen.getAllByText(/trafegam em texto claro/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/só aceita este modo com/i)).toBeTruthy();

    // Sem confirmação explícita do operador, o salvamento é abortado.
    vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: /Salvar configuração de e-mail/i }));
    expect(onSaveMock).not.toHaveBeenCalled();

    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Confirmo explicitamente/i }));
    fireEvent.click(screen.getByRole("button", { name: /Salvar configuração de e-mail/i }));

    await waitFor(() => expect(onSaveMock).toHaveBeenCalledTimes(1));
    expect(savedBlob().security).toBe("None");
    expect(savedBlob().allowInsecureTransport).toBe(true);
  });

  it("modo cliente grava null nos campos que continuam herdados", async () => {
    render(
      <EmailSettingsCard
        mode="client"
        origin="Client"
        settings={{ host: "smtp.cliente.com" }}
        scalars={{ ...{ enabled: null, testModeEnabled: null, testRecipients: null, defaultFromAddress: null, rateLimitPerMinute: null, allowInsecureTransport: null } }}
        onSave={onSaveMock}
      />,
    );

    expect(screen.getByText("Origem: Client")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Salvar configuração de e-mail/i }));

    await waitFor(() => expect(onSaveMock).toHaveBeenCalledTimes(1));
    const payload = onSaveMock.mock.calls[0][0];
    const scalars = payload.scalars as Record<string, unknown>;
    // Nada foi sobrescrito: tudo volta como null (herda do servidor).
    expect(scalars.enabled).toBeNull();
    expect(scalars.testModeEnabled).toBeNull();
    expect(scalars.testRecipients).toBeNull();
  });

  it("testa a conexão, envia e-mail de teste e verifica o domínio com resultado inline", async () => {
    testServerConnection.mockResolvedValue({
      ok: false,
      transport: null,
      server: null,
      auth: null,
      error: "Falha de autenticação no servidor SMTP.",
    });
    sendTestEmail.mockResolvedValue({
      sent: true,
      transport: "STARTTLS",
      messageId: "<abc@empresa>",
      error: null,
      retryable: false,
    });
    verifyDomain.mockResolvedValue({
      spf: "v=spf1 include:_spf.google.com ~all",
      dkim: null,
      dmarc: "p=quarantine",
      warnings: ["DKIM não publicado para o seletor padrão."],
    });

    render(<EmailSettingsCard mode="server" settings={{ host: "smtp.x", fromAddress: "a@b.com" }} onSave={onSaveMock} />);

    fireEvent.click(screen.getByRole("button", { name: /Testar conexão/i }));
    await waitFor(() => expect(screen.getByText(/Falha de autenticação/)).toBeTruthy());

    fireEvent.change(screen.getByLabelText("Enviar e-mail de teste para"), {
      target: { value: "dest@empresa.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Enviar e-mail de teste/i }));
    await waitFor(() => expect(sendTestEmail).toHaveBeenCalled());
    expect(sendTestEmail.mock.calls[0][0]).toBe("dest@empresa.com");
    await waitFor(() => expect(screen.getByText(/E-mail de teste enviado/)).toBeTruthy());
    expect(screen.getByText(/<abc@empresa>/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Verificar domínio/i }));
    await waitFor(() => expect(verifyDomain).toHaveBeenCalledWith("a@b.com"));
    await waitFor(() => expect(screen.getByText(/DMARC: p=quarantine/)).toBeTruthy());
    expect(screen.getByText(/DKIM não publicado/)).toBeTruthy();
  });

  it("lista a caixa de saída e abre o conteúdo do e-mail gravado", async () => {
    getServerOutbox.mockResolvedValue([
      {
        id: "m1",
        subject: "[TESTE] Alerta de disco",
        to: "ti@empresa.com",
        fromAddress: "suporte@empresa.com",
        createdAt: "2026-11-30T12:00:00Z",
        sizeBytes: 2048,
        body: "From: suporte@empresa.com\nSubject: [TESTE] Alerta de disco",
        isTestMode: true,
      },
    ]);

    render(<EmailSettingsCard mode="server" settings={null} onSave={onSaveMock} />);

    fireEvent.click(screen.getByRole("button", { name: /Carregar caixa de saída/i }));
    await waitFor(() => expect(getServerOutbox).toHaveBeenCalledWith(50));
    await waitFor(() => expect(screen.getByText(/Alerta de disco/)).toBeTruthy());
    expect(screen.getByText(/Para: ti@empresa.com/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Abrir" }));
    expect(screen.getByText(/Subject: \[TESTE\] Alerta de disco/)).toBeTruthy();
  });

  it("modo servidor envia os escalares sem null", async () => {
    render(<EmailSettingsCard mode="server" settings={null} onSave={onSaveMock} />);

    fireEvent.change(screen.getByLabelText(/Destinatários permitidos/), {
      target: { value: "ti@empresa.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Salvar configuração de e-mail/i }));

    await waitFor(() => expect(onSaveMock).toHaveBeenCalledTimes(1));
    const scalars = onSaveMock.mock.calls[0][0].scalars as Record<string, unknown>;
    expect(scalars.testRecipients).toBe("ti@empresa.com");
    expect(scalars.rateLimitPerMinute).toBe(30);
    expect(scalars.testModeEnabled).toBe(true);
  });

  it("reconhece senha salva via prop passwordConfigured mesmo sem campo no JSONB", () => {
    render(
      <EmailSettingsCard
        mode="server"
        settings={{ host: "smtp.empresa.com" }}
        passwordConfigured
        onSave={onSaveMock}
      />,
    );

    const password = screen.getByLabelText("Senha") as HTMLInputElement;
    expect(password.placeholder).toBe("•••••••• (inalterada)");
    expect(screen.getByText("Senha salva")).toBeTruthy();
  });

  it("preserva overrides de escalares já definidos no modo cliente", async () => {
    render(
      <EmailSettingsCard
        mode="client"
        origin="Client"
        settings={{ host: "smtp.cliente.com" }}
        scalars={{
          enabled: true,
          testModeEnabled: false,
          testRecipients: "qa@cliente.com",
          defaultFromAddress: null,
          rateLimitPerMinute: null,
          allowInsecureTransport: null,
        }}
        onSave={onSaveMock}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Salvar configuração de e-mail/i }));
    await waitFor(() => expect(onSaveMock).toHaveBeenCalledTimes(1));

    const scalars = onSaveMock.mock.calls[0][0].scalars as Record<string, unknown>;
    expect(scalars.enabled).toBe(true);
    expect(scalars.testModeEnabled).toBe(false);
    expect(scalars.testRecipients).toBe("qa@cliente.com");
    expect(scalars.rateLimitPerMinute).toBeNull();
  });

  it("omite CardHeader com hideHeader/bare mantendo Origem e oculta destinatários quando Modo de teste está desligado", () => {
    render(
      <EmailSettingsCard
        mode="client"
        origin="Client"
        hideHeader
        bare
        settings={{ host: "smtp.cliente.com" }}
        scalars={{
          enabled: true,
          testModeEnabled: false,
          testRecipients: null,
          defaultFromAddress: null,
          rateLimitPerMinute: null,
          allowInsecureTransport: null,
        }}
        onSave={onSaveMock}
      />,
    );

    expect(screen.queryByRole("heading", { name: /E-mail \(SMTP\)/i })).toBeNull();
    expect(screen.getByText("Origem: Client")).toBeTruthy();
    expect(screen.queryByLabelText(/Destinatários permitidos/)).toBeNull();
  });

  it("no modo cliente, editar Destinatários permitidos persiste o valor e limpar volta a gravar null", async () => {
    render(
      <EmailSettingsCard
        mode="client"
        origin="Client"
        settings={{ host: "smtp.cliente.com" }}
        scalars={{
          enabled: null,
          testModeEnabled: null,
          testRecipients: null,
          defaultFromAddress: null,
          rateLimitPerMinute: null,
          allowInsecureTransport: null,
        }}
        onSave={onSaveMock}
      />,
    );

    const input = screen.getByLabelText(/Destinatários permitidos/);
    fireEvent.change(input, { target: { value: "qa@cliente.com" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar configuração de e-mail/i }));

    await waitFor(() => expect(onSaveMock).toHaveBeenCalledTimes(1));
    expect((onSaveMock.mock.calls[0][0].scalars as Record<string, unknown>).testRecipients).toBe(
      "qa@cliente.com",
    );

    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar configuração de e-mail/i }));

    await waitFor(() => expect(onSaveMock).toHaveBeenCalledTimes(2));
    expect(
      (onSaveMock.mock.calls[1][0].scalars as Record<string, unknown>).testRecipients,
    ).toBeNull();
  });

  it("e-mail inválido no campo de diagnóstico não bloqueia o salvamento da configuração", async () => {
    render(<EmailSettingsCard mode="server" settings={null} onSave={onSaveMock} />);

    fireEvent.change(screen.getByLabelText("Enviar e-mail de teste para"), {
      target: { value: "nao-e-um-email" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Salvar configuração de e-mail/i }));

    await waitFor(() => expect(onSaveMock).toHaveBeenCalledTimes(1));
  });
});
