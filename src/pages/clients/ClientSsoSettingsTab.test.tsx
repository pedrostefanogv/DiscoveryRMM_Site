import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { toastMock, clientSsoApiMock } = vi.hoisted(() => ({
  toastMock: {
    success: vi.fn(),
    error: vi.fn(),
  },
  clientSsoApiMock: {
    listProviders: vi.fn(),
    createProvider: vi.fn(),
    updateProvider: vi.fn(),
    deleteProvider: vi.fn(),
    testDiscovery: vi.fn(),
    downloadSamlMetadata: vi.fn(),
    getPortalSettings: vi.fn(),
    updatePortalSettings: vi.fn(),
    listPortalUsers: vi.fn(),
    setPortalUserStatus: vi.fn(),
    revokePortalUserSessions: vi.fn(),
  },
}));

vi.mock("react-hot-toast", () => ({
  default: toastMock,
}));

vi.mock("@/api", () => ({
  clientSsoApi: clientSsoApiMock,
}));

import { ClientSsoSettingsTab } from "./ClientSsoSettingsTab";

function createQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function renderTab(canEdit = true) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <ClientSsoSettingsTab clientId="client-1" clientName="Acme Corp" canEdit={canEdit} />
    </QueryClientProvider>,
  );
}

const baseSettings = {
  clientId: "client-1",
  clientName: "Acme Corp",
  portalSlug: "acme",
  portalCustomDomain: null,
  portalCustomDomainVerified: false,
  clientPortalEnabled: null,
  agentUserAuthMode: null,
  adAgentAssertionEnabled: null,
  adAllowedDomains: null,
  requireStrongSsoForApprovals: null,
  agentSilentSsoEnabled: null,
  effectiveClientPortalEnabled: true,
  effectiveAgentUserAuthMode: "encouraged" as const,
  effectiveAdAgentAssertionEnabled: false,
  effectiveAdAllowedDomains: [],
  effectiveRequireStrongSsoForApprovals: true,
  effectiveAgentSilentSsoEnabled: true,
  allowedModes: ["PathSlug"],
  baseUrl: "https://portal.discovery.local",
  wildcardSuffix: "",
  canonicalApiBaseUrl: "https://api.discovery.local",
};

const emptyConfig = {
  authority: null,
  clientId: null,
  hasClientSecret: false,
  clientSecretMasked: null,
  authorizationEndpoint: null,
  tokenEndpoint: null,
  userInfoEndpoint: null,
  jwksUri: null,
  endSessionEndpoint: null,
  scopes: ["openid", "profile", "email"],
  tenantId: null,
  samlEntityId: null,
  samlSsoUrl: null,
  samlSloUrl: null,
  samlBinding: null,
  samlSigningCertificatesPem: [],
  signAuthnRequests: false,
  hasSpSigningPrivateKey: false,
  emailClaim: null,
  nameClaim: null,
  subjectClaim: null,
  departmentClaim: null,
};

const baseProviders = [
  {
    id: "prov-oidc-1",
    clientId: "client-1",
    providerType: "oidc" as const,
    displayName: "Microsoft Entra ID",
    isEnabled: true,
    isDefault: true,
    allowIdpInitiatedSaml: false,
    jitProvisioningEnabled: true,
    allowedEmailDomains: ["acme.com"],
    autoLinkByVerifiedEmail: false,
    issuer: "https://login.microsoftonline.com/tenant/v2.0",
    metadataUrl: "https://login.microsoftonline.com/tenant/v2.0/.well-known/openid-configuration",
    certificateThumbprints: [],
    configuration: {
      ...emptyConfig,
      authority: "https://login.microsoftonline.com/tenant/v2.0",
      clientId: "entra-client-id",
      hasClientSecret: true,
      clientSecretMasked: "********",
      scopes: ["openid", "profile", "email"],
    },
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  },
  {
    id: "prov-saml-1",
    clientId: "client-1",
    providerType: "saml2" as const,
    displayName: "Okta SAML",
    isEnabled: true,
    isDefault: false,
    allowIdpInitiatedSaml: false,
    jitProvisioningEnabled: true,
    allowedEmailDomains: ["acme.com"],
    autoLinkByVerifiedEmail: false,
    issuer: "http://www.okta.com/exk123",
    metadataUrl: "https://acme.okta.com/app/exk123/sso/saml/metadata",
    certificateThumbprints: ["aa11bb22"],
    configuration: {
      ...emptyConfig,
      samlEntityId: "http://www.okta.com/exk123",
      samlSsoUrl: "https://acme.okta.com/app/exk123/sso/saml",
      samlBinding: "HTTP-Redirect",
      samlSigningCertificatesPem: ["-----BEGIN CERTIFICATE-----\nCERT\n-----END CERTIFICATE-----"],
    },
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  },
];

const baseUsers = [
  {
    id: "cu-1",
    clientId: "client-1",
    defaultSiteId: null,
    portalRole: "member" as const,
    email: "maria@acme.com",
    fullName: "Maria Silva",
    departmentName: "TI",
    phone: null,
    jobTitle: null,
    adSid: "S-1-5-21-1001",
    adUpn: "maria@corp.local",
    isActive: true,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    lastLoginAt: "2026-12-20T10:00:00Z",
  },
];

describe("ClientSsoSettingsTab — provedores OIDC/SAML, discovery, AD guard e ClientUsers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clientSsoApiMock.getPortalSettings.mockResolvedValue(baseSettings);
    clientSsoApiMock.listProviders.mockResolvedValue(baseProviders);
    clientSsoApiMock.listPortalUsers.mockResolvedValue({
      items: baseUsers,
      totalCount: 1,
      page: 1,
      pageSize: 25,
    });
    clientSsoApiMock.createProvider.mockImplementation(async (_cid, payload) => ({
      ...baseProviders[0],
      id: "prov-new",
      ...payload,
      configuration: {
        ...emptyConfig,
        ...(payload.configuration ?? {}),
      },
    }));
    clientSsoApiMock.updatePortalSettings.mockResolvedValue(baseSettings);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renderiza provedores OIDC & SAML, URLs canônicas derivadas, valida e salva novo provedor OIDC e SAML 2.0", async () => {
    renderTab();

    await waitFor(() => {
      expect(screen.getByText("Microsoft Entra ID")).toBeTruthy();
    });
    expect(screen.getByText("Okta SAML")).toBeTruthy();
    expect(
      screen.getByText("https://api.discovery.local/api/v1/portal-auth/oidc/callback"),
    ).toBeTruthy();
    expect(
      screen.getByText("https://api.discovery.local/api/v1/portal-auth/saml/acs"),
    ).toBeTruthy();

    // Abre modal para OIDC
    fireEvent.click(screen.getByRole("button", { name: /Adicionar Provedor/i }));
    const dialog = screen.getByRole("dialog", { name: "Adicionar Provedor SSO" });

    // Validação: DisplayName vazio bloqueia criação
    fireEvent.click(within(dialog).getByRole("button", { name: "Criar Provedor" }));
    expect(toastMock.error).toHaveBeenCalledWith("Informe o nome de exibição do provedor.");
    expect(clientSsoApiMock.createProvider).not.toHaveBeenCalled();

    // Validação: OIDC Client ID vazio bloqueia criação
    fireEvent.change(within(dialog).getByLabelText("Nome de Exibição *"), {
      target: { value: "Keycloak Corp" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Criar Provedor" }));
    expect(toastMock.error).toHaveBeenCalledWith("Informe o Client ID OIDC.");
    expect(clientSsoApiMock.createProvider).not.toHaveBeenCalled();

    // Preenche e salva OIDC válido usando configuration aninhado (M1 DTO)
    fireEvent.change(within(dialog).getByLabelText("Client ID *"), {
      target: { value: "kc-portal-client" },
    });
    fireEvent.change(within(dialog).getByLabelText("Client Secret"), {
      target: { value: "super-secret-value" },
    });
    fireEvent.change(within(dialog).getByLabelText("Issuer / Entity ID"), {
      target: { value: "https://sso.acme.com/realms/corp" },
    });
    fireEvent.change(
      within(dialog).getByLabelText("Domínios de e-mail permitidos (separados por vírgula)"),
      { target: { value: "acme.com, filial.com" } },
    );

    fireEvent.click(within(dialog).getByRole("button", { name: "Criar Provedor" }));

    await waitFor(() => {
      expect(clientSsoApiMock.createProvider).toHaveBeenCalledWith(
        "client-1",
        expect.objectContaining({
          providerType: "oidc",
          displayName: "Keycloak Corp",
          allowedEmailDomains: ["acme.com", "filial.com"],
          configuration: expect.objectContaining({
            authority: "https://sso.acme.com/realms/corp",
            clientId: "kc-portal-client",
            clientSecret: "super-secret-value",
            scopes: ["openid", "profile", "email"],
          }),
        }),
      );
    });

    // Abre novamente para SAML 2.0
    fireEvent.click(screen.getByRole("button", { name: /Adicionar Provedor/i }));
    const samlDialog = screen.getByRole("dialog", { name: "Adicionar Provedor SSO" });
    fireEvent.change(within(samlDialog).getByLabelText("Tipo de Provedor"), {
      target: { value: "saml2" },
    });
    fireEvent.change(within(samlDialog).getByLabelText("Nome de Exibição *"), {
      target: { value: "ADFS SAML" },
    });
    fireEvent.change(within(samlDialog).getByLabelText("IdP Entity ID"), {
      target: { value: "https://adfs.acme.com/adfs/services/trust" },
    });
    fireEvent.change(within(samlDialog).getByLabelText("SSO URL (SingleSignOnService)"), {
      target: { value: "https://adfs.acme.com/adfs/ls/" },
    });
    fireEvent.change(within(samlDialog).getByLabelText(/Certificado X\.509 PEM/i), {
      target: { value: "-----BEGIN CERTIFICATE-----\nMIIB...\n-----END CERTIFICATE-----" },
    });

    fireEvent.click(within(samlDialog).getByRole("button", { name: "Criar Provedor" }));

    await waitFor(() => {
      expect(clientSsoApiMock.createProvider).toHaveBeenCalledWith(
        "client-1",
        expect.objectContaining({
          providerType: "saml2",
          displayName: "ADFS SAML",
          configuration: expect.objectContaining({
            samlEntityId: "https://adfs.acme.com/adfs/services/trust",
            samlSsoUrl: "https://adfs.acme.com/adfs/ls/",
            samlBinding: "HTTP-Redirect",
            samlSigningCertificatesPem: [
              "-----BEGIN CERTIFICATE-----\nMIIB...\n-----END CERTIFICATE-----",
            ],
          }),
        }),
      );
    });
  });

  it("executa Testar Descoberta e baixa Metadata SP XML", async () => {
    clientSsoApiMock.testDiscovery.mockResolvedValue({
      success: true,
      providerType: "oidc",
      testedUrl: "https://login.microsoftonline.com/tenant/v2.0/.well-known/openid-configuration",
      authorizationEndpoint: "https://login.microsoftonline.com/tenant/oauth2/v2.0/authorize",
      certificateThumbprints: [],
      warnings: ["Certificado próximo do vencimento"],
    });
    clientSsoApiMock.downloadSamlMetadata.mockResolvedValue({
      xml: "<EntityDescriptor entityID=\"https://api.discovery.local/api/v1/portal-auth/saml/metadata/prov-saml-1\" />",
      fileName: "sp-metadata-prov-sam.xml",
    });

    const createObjectUrlSpy = vi.fn(() => "blob:sp-metadata");
    const revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectUrlSpy,
    });
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    renderTab();

    await waitFor(() => {
      expect(screen.getByText("Microsoft Entra ID")).toBeTruthy();
    });

    const testButtons = screen.getAllByRole("button", { name: /Testar Descoberta/i });
    fireEvent.click(testButtons[0]);

    await waitFor(() => {
      expect(clientSsoApiMock.testDiscovery).toHaveBeenCalledWith("client-1", "prov-oidc-1");
    });
    expect(screen.getByText("Descoberta validada com sucesso")).toBeTruthy();
    expect(
      screen.getByText(/https:\/\/login\.microsoftonline\.com\/tenant\/oauth2\/v2\.0\/authorize/),
    ).toBeTruthy();
    expect(screen.getByText(/Certificado próximo do vencimento/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Metadata SP XML/i }));

    await waitFor(() => {
      expect(clientSsoApiMock.downloadSamlMetadata).toHaveBeenCalledWith("client-1", "prov-saml-1");
    });
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:sp-metadata");
  });

  it("exibe aviso de segurança de ad_agent_assertion_enabled e bloqueia lista vazia ou wildcard *", async () => {
    renderTab();

    await waitFor(() => {
      expect(screen.getByText("Modo AD Asserido pelo Agente (Opt-in)")).toBeTruthy();
    });

    const adToggle = screen.getByRole("checkbox", {
      name: /Modo AD Asserido pelo Agente \(Opt-in\)/i,
    });
    fireEvent.click(adToggle);

    expect(screen.getByLabelText("Domínios AD Permitidos *")).toBeTruthy();
    expect(
      screen.getByText(/Wildcard \(\*\) é proibido; contas WORKGROUP e de máquina são bloqueadas\./i),
    ).toBeTruthy();

    // Tenta salvar sem domínios AD
    fireEvent.click(screen.getByRole("button", { name: /Salvar configurações/i }));
    expect(toastMock.error).toHaveBeenCalledWith(
      "Informe ao menos um domínio AD permitido antes de ativar a asserção AD.",
    );
    expect(clientSsoApiMock.updatePortalSettings).not.toHaveBeenCalled();

    // Tenta salvar com wildcard *
    fireEvent.change(screen.getByLabelText("Domínios AD Permitidos *"), {
      target: { value: "corp.local, *" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Salvar configurações/i }));
    expect(toastMock.error).toHaveBeenCalledWith(
      "Wildcard (*) não é permitido na lista de domínios AD.",
    );
    expect(clientSsoApiMock.updatePortalSettings).not.toHaveBeenCalled();

    // Salva com domínios explícitos válidos
    fireEvent.change(screen.getByLabelText("Domínios AD Permitidos *"), {
      target: { value: "corp.local, CORP" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Salvar configurações/i }));

    await waitFor(() => {
      expect(clientSsoApiMock.updatePortalSettings).toHaveBeenCalledWith(
        "client-1",
        expect.objectContaining({
          adAgentAssertionEnabled: true,
          adAllowedDomains: ["corp.local", "corp"],
        }),
      );
    });
  });

  it("permite desativar ClientUser e revogar sessões ativas na tabela Usuários do Portal", async () => {
    clientSsoApiMock.setPortalUserStatus.mockResolvedValue({
      id: "cu-1",
      clientId: "client-1",
      isActive: false,
      revokedSessions: 2,
    });
    clientSsoApiMock.revokePortalUserSessions.mockResolvedValue({
      clientUserId: "cu-1",
      revokedSessions: 2,
    });

    renderTab();

    await waitFor(() => {
      expect(screen.getByText("Maria Silva")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Desativar" }));
    await waitFor(() => {
      expect(clientSsoApiMock.setPortalUserStatus).toHaveBeenCalledWith("client-1", "cu-1", false);
    });
    expect(toastMock.success).toHaveBeenCalledWith("Usuário desativado e sessões revogadas.");

    fireEvent.click(screen.getByRole("button", { name: "Revogar sessões" }));
    await waitFor(() => {
      expect(clientSsoApiMock.revokePortalUserSessions).toHaveBeenCalledWith("client-1", "cu-1");
    });
    expect(toastMock.success).toHaveBeenCalledWith("Sessões ativas do usuário revogadas.");
  });

  it("oculta Testar Descoberta e ações de edição quando canEdit é false", async () => {
    renderTab(false);

    await waitFor(() => {
      expect(screen.getByText("Microsoft Entra ID")).toBeTruthy();
    });

    expect(screen.queryByRole("button", { name: /Testar Descoberta/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Adicionar Provedor/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Editar/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Excluir/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Salvar configurações/i })).toBeNull();
    // Metadata SP XML é leitura (View), portanto continua disponível
    expect(screen.getByRole("button", { name: /Metadata SP XML/i })).toBeTruthy();
  });
});
