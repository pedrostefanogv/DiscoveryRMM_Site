import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  ErrorDisplay,
  Icon,
  Input,
  Loading,
  Modal,
  Select,
  TextArea,
} from "@/components/ui";
import { clientSsoApi } from "@/api";
import type {
  AgentUserAuthMode,
  ClientIdentityProviderDto,
  ClientIdentityProviderType,
  ClientUserDto,
  TestSsoDiscoveryResult,
  UpsertClientIdentityProviderRequest,
} from "@/api/types";
import { formatDateTime } from "@/utils/format";

interface ClientSsoSettingsTabProps {
  clientId: string;
  clientName: string;
  canEdit: boolean;
}

const AUTH_MODE_OPTIONS: { value: AgentUserAuthMode; label: string }[] = [
  { value: "optional", label: "Opcional (não exige login no Agent)" },
  { value: "encouraged", label: "Incentivado (exibe banner de login)" },
  { value: "required", label: "Obrigatório (exige autenticação do usuário)" },
];

function parseDomainList(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function parseScopeList(raw: string): string[] {
  const scopes = raw
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  return scopes.length > 0 ? scopes : ["openid", "profile", "email"];
}

function extractPemCertificates(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const matches = trimmed.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  if (matches && matches.length > 0) {
    return matches.map((block) => block.trim());
  }
  return [trimmed];
}

interface ProviderFormState {
  providerType: ClientIdentityProviderType;
  displayName: string;
  isEnabled: boolean;
  isDefault: boolean;
  allowIdpInitiatedSaml: boolean;
  jitProvisioningEnabled: boolean;
  autoLinkByVerifiedEmail: boolean;
  allowedEmailDomainsText: string;
  issuer: string;
  metadataUrl: string;
  oidcClientId: string;
  oidcClientSecret: string;
  oidcScopes: string;
  oidcAuthorizationEndpoint: string;
  oidcTokenEndpoint: string;
  oidcJwksUri: string;
  samlIdpEntityId: string;
  samlSsoUrl: string;
  samlBinding: "HTTP-Redirect" | "HTTP-POST";
  samlCertificatePem: string;
}

function createEmptyProviderForm(): ProviderFormState {
  return {
    providerType: "oidc",
    displayName: "",
    isEnabled: true,
    isDefault: false,
    allowIdpInitiatedSaml: false,
    jitProvisioningEnabled: true,
    autoLinkByVerifiedEmail: false,
    allowedEmailDomainsText: "",
    issuer: "",
    metadataUrl: "",
    oidcClientId: "",
    oidcClientSecret: "",
    oidcScopes: "openid profile email",
    oidcAuthorizationEndpoint: "",
    oidcTokenEndpoint: "",
    oidcJwksUri: "",
    samlIdpEntityId: "",
    samlSsoUrl: "",
    samlBinding: "HTTP-Redirect",
    samlCertificatePem: "",
  };
}

function providerToForm(provider: ClientIdentityProviderDto): ProviderFormState {
  const cfg = provider.configuration;
  return {
    providerType: provider.providerType,
    displayName: provider.displayName,
    isEnabled: provider.isEnabled,
    isDefault: provider.isDefault,
    allowIdpInitiatedSaml: provider.allowIdpInitiatedSaml,
    jitProvisioningEnabled: provider.jitProvisioningEnabled,
    autoLinkByVerifiedEmail: provider.autoLinkByVerifiedEmail,
    allowedEmailDomainsText: (provider.allowedEmailDomains ?? []).join(", "),
    issuer: provider.issuer ?? "",
    metadataUrl: provider.metadataUrl ?? "",
    oidcClientId: cfg?.clientId ?? "",
    oidcClientSecret: "",
    oidcScopes: (cfg?.scopes?.length ? cfg.scopes : ["openid", "profile", "email"]).join(" "),
    oidcAuthorizationEndpoint: cfg?.authorizationEndpoint ?? "",
    oidcTokenEndpoint: cfg?.tokenEndpoint ?? "",
    oidcJwksUri: cfg?.jwksUri ?? "",
    samlIdpEntityId: cfg?.samlEntityId ?? "",
    samlSsoUrl: cfg?.samlSsoUrl ?? "",
    samlBinding: cfg?.samlBinding === "HTTP-POST" ? "HTTP-POST" : "HTTP-Redirect",
    samlCertificatePem: (cfg?.samlSigningCertificatesPem ?? []).join("\n\n"),
  };
}

export function ClientSsoSettingsTab({
  clientId,
  clientName,
  canEdit,
}: ClientSsoSettingsTabProps) {
  const queryClient = useQueryClient();

  const settingsQuery = useQuery({
    queryKey: ["client-sso", clientId, "settings"],
    queryFn: () => clientSsoApi.getPortalSettings(clientId),
    enabled: Boolean(clientId),
  });

  const providersQuery = useQuery({
    queryKey: ["client-sso", clientId, "providers"],
    queryFn: () => clientSsoApi.listProviders(clientId),
    enabled: Boolean(clientId),
  });

  const [userSearch, setUserSearch] = useState("");
  const [userPage, setUserPage] = useState(1);
  const USER_PAGE_SIZE = 25;
  const usersQuery = useQuery({
    queryKey: ["client-sso", clientId, "users", userSearch.trim(), userPage],
    queryFn: () =>
      clientSsoApi.listPortalUsers(clientId, {
        search: userSearch.trim() || undefined,
        page: userPage,
        pageSize: USER_PAGE_SIZE,
      }),
    enabled: Boolean(clientId),
  });

  // ── Form state for portal settings ───────────────────────────────────────
  const [portalSlug, setPortalSlug] = useState("");
  const [portalCustomDomain, setPortalCustomDomain] = useState("");
  const [clientPortalEnabled, setClientPortalEnabled] = useState(false);
  const [agentUserAuthMode, setAgentUserAuthMode] = useState<AgentUserAuthMode>("optional");
  const [agentSilentSsoEnabled, setAgentSilentSsoEnabled] = useState(true);
  const [requireStrongSsoForApprovals, setRequireStrongSsoForApprovals] = useState(true);
  const [adAgentAssertionEnabled, setAdAgentAssertionEnabled] = useState(false);
  const [adAllowedDomainsText, setAdAllowedDomainsText] = useState("");

  useEffect(() => {
    const s = settingsQuery.data;
    if (!s) return;
    setPortalSlug(s.portalSlug ?? "");
    setPortalCustomDomain(s.portalCustomDomain ?? "");
    setClientPortalEnabled(s.clientPortalEnabled ?? s.effectiveClientPortalEnabled);
    setAgentUserAuthMode(s.agentUserAuthMode ?? s.effectiveAgentUserAuthMode ?? "optional");
    setAgentSilentSsoEnabled(s.agentSilentSsoEnabled ?? s.effectiveAgentSilentSsoEnabled ?? true);
    setRequireStrongSsoForApprovals(
      s.requireStrongSsoForApprovals ?? s.effectiveRequireStrongSsoForApprovals ?? true,
    );
    setAdAgentAssertionEnabled(
      s.adAgentAssertionEnabled ?? s.effectiveAdAgentAssertionEnabled ?? false,
    );
    setAdAllowedDomainsText((s.adAllowedDomains ?? s.effectiveAdAllowedDomains ?? []).join(", "));
  }, [settingsQuery.data]);

  const saveSettingsMutation = useMutation({
    mutationFn: () =>
      clientSsoApi.updatePortalSettings(clientId, {
        portalSlug: portalSlug.trim().toLowerCase() || null,
        portalCustomDomain: portalCustomDomain.trim().toLowerCase() || null,
        clientPortalEnabled,
        agentUserAuthMode,
        agentSilentSsoEnabled,
        requireStrongSsoForApprovals,
        adAgentAssertionEnabled,
        adAllowedDomains: parseDomainList(adAllowedDomainsText),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["client-sso", clientId, "settings"] });
      toast.success("Configurações de Portal e SSO salvas.");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar configurações.");
    },
  });

  const handleSaveSettings = (e: FormEvent) => {
    e.preventDefault();
    const slug = portalSlug.trim().toLowerCase();
    if (slug && !/^[a-z0-9-]+$/.test(slug)) {
      toast.error("O slug do portal deve conter apenas letras minúsculas, números e hífens.");
      return;
    }

    const adDomains = parseDomainList(adAllowedDomainsText);
    if (adAgentAssertionEnabled) {
      if (adDomains.length === 0) {
        toast.error("Informe ao menos um domínio AD permitido antes de ativar a asserção AD.");
        return;
      }
      if (adDomains.some((d) => d === "*" || d.includes("*"))) {
        toast.error("Wildcard (*) não é permitido na lista de domínios AD.");
        return;
      }
    }

    saveSettingsMutation.mutate();
  };

  // ── Provider modal & actions ─────────────────────────────────────────────
  const [providerModalOpen, setProviderModalOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<ClientIdentityProviderDto | null>(null);
  const [providerForm, setProviderForm] = useState<ProviderFormState>(createEmptyProviderForm);
  const [deleteTarget, setDeleteTarget] = useState<ClientIdentityProviderDto | null>(null);
  const [discoveryResults, setDiscoveryResults] = useState<Record<string, TestSsoDiscoveryResult>>(
    {},
  );
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);

  const openCreateProvider = () => {
    setEditingProvider(null);
    setProviderForm(createEmptyProviderForm());
    setProviderModalOpen(true);
  };

  const openEditProvider = (provider: ClientIdentityProviderDto) => {
    setEditingProvider(provider);
    setProviderForm(providerToForm(provider));
    setProviderModalOpen(true);
  };

  const upsertProviderMutation = useMutation({
    mutationFn: (payload: UpsertClientIdentityProviderRequest) =>
      editingProvider
        ? clientSsoApi.updateProvider(clientId, editingProvider.id, payload)
        : clientSsoApi.createProvider(clientId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["client-sso", clientId, "providers"] });
      setProviderModalOpen(false);
      setEditingProvider(null);
      toast.success(editingProvider ? "Provedor atualizado." : "Provedor adicionado.");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar provedor SSO.");
    },
  });

  const deleteProviderMutation = useMutation({
    mutationFn: (providerId: string) => clientSsoApi.deleteProvider(clientId, providerId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["client-sso", clientId, "providers"] });
      setDeleteTarget(null);
      toast.success("Provedor removido.");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Não foi possível remover o provedor.");
    },
  });

  const handleSaveProvider = (e: FormEvent) => {
    e.preventDefault();
    if (!providerForm.displayName.trim()) {
      toast.error("Informe o nome de exibição do provedor.");
      return;
    }

    if (providerForm.providerType === "oidc" && !providerForm.oidcClientId.trim()) {
      toast.error("Informe o Client ID OIDC.");
      return;
    }

    const payload: UpsertClientIdentityProviderRequest = {
      providerType: providerForm.providerType,
      displayName: providerForm.displayName.trim(),
      isEnabled: providerForm.isEnabled,
      isDefault: providerForm.isDefault,
      allowIdpInitiatedSaml:
        providerForm.providerType === "saml2" ? providerForm.allowIdpInitiatedSaml : false,
      jitProvisioningEnabled: providerForm.jitProvisioningEnabled,
      autoLinkByVerifiedEmail: providerForm.autoLinkByVerifiedEmail,
      allowedEmailDomains: parseDomainList(providerForm.allowedEmailDomainsText),
      issuer: providerForm.issuer.trim() || null,
      metadataUrl: providerForm.metadataUrl.trim() || null,
      configuration:
        providerForm.providerType === "oidc"
          ? {
              authority: providerForm.issuer.trim() || null,
              clientId: providerForm.oidcClientId.trim(),
              ...(providerForm.oidcClientSecret.trim()
                ? { clientSecret: providerForm.oidcClientSecret.trim() }
                : {}),
              scopes: parseScopeList(providerForm.oidcScopes),
              authorizationEndpoint: providerForm.oidcAuthorizationEndpoint.trim() || null,
              tokenEndpoint: providerForm.oidcTokenEndpoint.trim() || null,
              jwksUri: providerForm.oidcJwksUri.trim() || null,
            }
          : {
              samlEntityId: providerForm.samlIdpEntityId.trim() || null,
              samlSsoUrl: providerForm.samlSsoUrl.trim() || null,
              samlBinding: providerForm.samlBinding,
              samlSigningCertificatesPem: extractPemCertificates(providerForm.samlCertificatePem),
            },
    };

    upsertProviderMutation.mutate(payload);
  };

  const handleTestDiscovery = async (providerId: string) => {
    setTestingProviderId(providerId);
    try {
      const result = await clientSsoApi.testDiscovery(clientId, providerId);
      setDiscoveryResults((prev) => ({ ...prev, [providerId]: result }));
      if (result.success) {
        toast.success("Descoberta / metadata validada com sucesso.");
      } else {
        toast.error(result.error || "Falha ao validar discovery/metadata.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao testar descoberta.");
    } finally {
      setTestingProviderId(null);
    }
  };

  const handleDownloadMetadata = async (providerId: string) => {
    try {
      const { xml, fileName } = await clientSsoApi.downloadSamlMetadata(clientId, providerId);
      const blob = new Blob([xml], { type: "application/samlmetadata+xml" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao baixar metadata SAML.");
    }
  };

  // ── Portal users actions ─────────────────────────────────────────────────
  const toggleUserStatusMutation = useMutation({
    mutationFn: ({ userId, isActive }: { userId: string; isActive: boolean }) =>
      clientSsoApi.setPortalUserStatus(clientId, userId, isActive),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["client-sso", clientId, "users"] });
      toast.success(
        updated.isActive ? "Usuário do portal ativado." : "Usuário desativado e sessões revogadas.",
      );
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao alterar status do usuário.");
    },
  });

  const revokeSessionsMutation = useMutation({
    mutationFn: (userId: string) => clientSsoApi.revokePortalUserSessions(clientId, userId),
    onSuccess: () => {
      toast.success("Sessões ativas do usuário revogadas.");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao revogar sessões.");
    },
  });

  const portalUsersList = useMemo<ClientUserDto[]>(() => {
    return usersQuery.data?.items ?? [];
  }, [usersQuery.data]);
  const portalUsersTotal = usersQuery.data?.totalCount ?? portalUsersList.length;
  const portalUsersTotalPages = Math.max(1, Math.ceil(portalUsersTotal / USER_PAGE_SIZE));

  const portalPreviewUrl = useMemo(() => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const cleanSlug = portalSlug.trim().toLowerCase();
    return cleanSlug ? `${origin}/portal/${cleanSlug}/login` : `${origin}/portal/login`;
  }, [portalSlug]);

  if (settingsQuery.isLoading || providersQuery.isLoading) {
    return <Loading message="Carregando configurações de SSO & Portal..." />;
  }

  if (settingsQuery.isError && providersQuery.isError) {
    return (
      <ErrorDisplay
        message="Não foi possível carregar as configurações de SSO & Portal."
        onRetry={() => {
          void settingsQuery.refetch();
          void providersQuery.refetch();
        }}
      />
    );
  }

  const providers = providersQuery.data ?? [];
  const settings = settingsQuery.data;
  const canonicalApiBase = settings?.canonicalApiBaseUrl?.trim().replace(/\/+$/, "") || "";
  const canonicalOidcCallbackUrl = canonicalApiBase
    ? `${canonicalApiBase}/api/v1/portal-auth/oidc/callback`
    : null;
  const canonicalSamlAcsUrl = canonicalApiBase
    ? `${canonicalApiBase}/api/v1/portal-auth/saml/acs`
    : null;

  return (
    <div className="space-y-6">
      {/* Seção 1: Configurações do Portal & Política do Agent */}
      <Card>
        <CardHeader
          title="Portal do Cliente & Política de Identidade"
          subtitle={`Configure o acesso web e a autenticação de usuário final nos agentes de ${clientName}.`}
        />
        <form onSubmit={handleSaveSettings} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Slug do Portal"
              value={portalSlug}
              disabled={!canEdit}
              placeholder="ex: acme-corp"
              onChange={(e) => setPortalSlug(e.target.value)}
              hint={`URL de login: ${portalPreviewUrl}`}
            />
            <div className="space-y-1">
              <Input
                label="Domínio Customizado (opcional)"
                value={portalCustomDomain}
                disabled={!canEdit}
                placeholder="ex: suporte.acme.com.br"
                onChange={(e) => setPortalCustomDomain(e.target.value)}
              />
              {portalCustomDomain.trim() && (
                <div className="flex items-center gap-2 pt-0.5">
                  <Badge color={settings?.portalCustomDomainVerified ? "success" : "warning"}>
                    {settings?.portalCustomDomainVerified
                      ? "Domínio verificado"
                      : "Aguardando verificação DNS"}
                  </Badge>
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Modo de Autenticação no Agent Windows"
              value={agentUserAuthMode}
              disabled={!canEdit}
              options={AUTH_MODE_OPTIONS}
              onChange={(e) => setAgentUserAuthMode(e.target.value as AgentUserAuthMode)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-start gap-2.5 rounded-xl border border-border bg-surface-light p-3 text-sm">
              <input
                type="checkbox"
                checked={clientPortalEnabled}
                disabled={!canEdit}
                onChange={(e) => setClientPortalEnabled(e.target.checked)}
                className="mt-0.5 rounded border-border"
              />
              <div>
                <span className="font-medium text-foreground">Habilitar Portal Web do Cliente</span>
                <p className="text-xs text-muted">
                  Permite que usuários finais acessem chamados e aprovações via SSO no navegador.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 rounded-xl border border-border bg-surface-light p-3 text-sm">
              <input
                type="checkbox"
                checked={agentSilentSsoEnabled}
                disabled={!canEdit}
                onChange={(e) => setAgentSilentSsoEnabled(e.target.checked)}
                className="mt-0.5 rounded border-border"
              />
              <div>
                <span className="font-medium text-foreground">SSO Silencioso no Agent (PRT)</span>
                <p className="text-xs text-muted">
                  Tenta autenticação transparente em máquinas Entra ID / Hybrid AD antes do login interativo.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 rounded-xl border border-border bg-surface-light p-3 text-sm">
              <input
                type="checkbox"
                checked={requireStrongSsoForApprovals}
                disabled={!canEdit}
                onChange={(e) => setRequireStrongSsoForApprovals(e.target.checked)}
                className="mt-0.5 rounded border-border"
              />
              <div>
                <span className="font-medium text-foreground">
                  Exigir SSO forte para Aprovações
                </span>
                <p className="text-xs text-muted">
                  Bloqueia decisões de aprovação vindas de sessões apenas AD asseridas pelo Agent.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 rounded-xl border border-border bg-surface-light p-3 text-sm">
              <input
                type="checkbox"
                checked={adAgentAssertionEnabled}
                disabled={!canEdit}
                onChange={(e) => setAdAgentAssertionEnabled(e.target.checked)}
                className="mt-0.5 rounded border-border"
              />
              <div>
                <span className="font-medium text-foreground">
                  Modo AD Asserido pelo Agente (Opt-in)
                </span>
                <p className="text-xs text-muted">
                  Fallback para AD local sem IdP federado; válido apenas dentro do Agent.
                </p>
              </div>
            </label>
          </div>

          {adAgentAssertionEnabled && (
            <div className="space-y-2 rounded-xl border border-warning/40 bg-warning/5 p-3.5">
              <Input
                label="Domínios AD Permitidos *"
                value={adAllowedDomainsText}
                disabled={!canEdit}
                placeholder="ex: corp.local, CORP"
                onChange={(e) => setAdAllowedDomainsText(e.target.value)}
                hint="Separe múltiplos domínios por vírgula. Wildcard (*) é proibido; contas WORKGROUP e de máquina são bloqueadas."
              />
            </div>
          )}

          {(canonicalOidcCallbackUrl || canonicalSamlAcsUrl) && (
            <div className="space-y-2 rounded-xl border border-border bg-surface-light/60 p-3.5 text-xs">
              <p className="font-semibold text-foreground">
                URLs Canônicas para Registro no IdP
              </p>
              {canonicalOidcCallbackUrl && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-muted">OIDC Redirect URI:</span>
                  <code className="rounded bg-surface px-2 py-0.5 text-foreground">
                    {canonicalOidcCallbackUrl}
                  </code>
                </div>
              )}
              {canonicalSamlAcsUrl && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-muted">SAML 2.0 ACS URL:</span>
                  <code className="rounded bg-surface px-2 py-0.5 text-foreground">
                    {canonicalSamlAcsUrl}
                  </code>
                </div>
              )}
            </div>
          )}

          {canEdit && (
            <div className="flex justify-end">
              <Button type="submit" loading={saveSettingsMutation.isPending}>
                <Icon name="save" className="h-4 w-4" />
                Salvar configurações
              </Button>
            </div>
          )}
        </form>
      </Card>

      {/* Seção 2: Provedores de Identidade (OIDC / SAML 2.0) */}
      <Card>
        <CardHeader
          title="Provedores de Identidade (SSO)"
          subtitle="Conecte provedores OIDC (Entra ID, Google, Okta, Keycloak) ou SAML 2.0."
          action={
            canEdit ? (
              <Button size="sm" onClick={openCreateProvider}>
                <Icon name="add" className="h-4 w-4" />
                Adicionar Provedor
              </Button>
            ) : undefined
          }
        />

        {providers.length === 0 ? (
          <EmptyState
            icon="verified_user"
            title="Nenhum provedor SSO configurado"
            description="Adicione um provedor OIDC ou SAML 2.0 para habilitar o login corporativo."
            action={
              canEdit
                ? { label: "Adicionar Provedor", onClick: openCreateProvider }
                : undefined
            }
            className="py-10"
          />
        ) : (
          <div className="space-y-3">
            {providers.map((provider) => {
              const discovery = discoveryResults[provider.id];
              return (
                <div
                  key={provider.id}
                  className="space-y-3 rounded-xl border border-border bg-surface-light/40 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">
                          {provider.displayName}
                        </span>
                        <Badge color="primary">
                          {provider.providerType === "saml2" ? "SAML 2.0" : "OIDC"}
                        </Badge>
                        <Badge color={provider.isEnabled ? "success" : "slate"}>
                          {provider.isEnabled ? "Ativo" : "Inativo"}
                        </Badge>
                        {provider.isDefault && <Badge color="accent">Padrão</Badge>}
                      </div>
                      {provider.issuer && (
                        <p className="truncate text-xs text-muted">
                          Issuer: {provider.issuer}
                        </p>
                      )}
                      {provider.allowedEmailDomains.length > 0 && (
                        <p className="text-xs text-muted">
                          Domínios: {provider.allowedEmailDomains.join(", ")}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {provider.providerType === "saml2" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void handleDownloadMetadata(provider.id)}
                        >
                          <Icon name="download" className="h-3.5 w-3.5" />
                          Metadata SP XML
                        </Button>
                      )}
                      {canEdit && (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={testingProviderId === provider.id}
                            onClick={() => void handleTestDiscovery(provider.id)}
                          >
                            <Icon name="refresh" className="h-3.5 w-3.5" />
                            Testar Descoberta
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => openEditProvider(provider)}
                          >
                            <Icon name="edit" className="h-3.5 w-3.5" />
                            Editar
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => setDeleteTarget(provider)}
                          >
                            <Icon name="delete" className="h-3.5 w-3.5" />
                            Excluir
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {discovery && (
                    <div
                      className={`rounded-lg border p-3 text-xs ${
                        discovery.success
                          ? "border-success/30 bg-success/5 text-foreground"
                          : "border-danger/30 bg-danger/5 text-danger"
                      }`}
                    >
                      {discovery.success ? (
                        <div className="space-y-1">
                          <p className="font-semibold text-success">
                            Descoberta validada com sucesso
                          </p>
                          {discovery.authorizationEndpoint && (
                            <p className="truncate">
                              Authorization: {discovery.authorizationEndpoint}
                            </p>
                          )}
                          {discovery.samlSsoUrl && (
                            <p className="truncate">SAML SSO URL: {discovery.samlSsoUrl}</p>
                          )}
                          {discovery.warnings && discovery.warnings.length > 0 && (
                            <p className="text-warning">
                              Avisos: {discovery.warnings.join("; ")}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p>{discovery.error || "Falha na validação da descoberta."}</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Seção 3: Usuários do Portal (ClientUsers) */}
      <Card>
        <CardHeader
          title="Usuários do Portal"
          subtitle="Usuários finais provisionados via SSO ou identidade AD para este cliente."
        />

        <div className="mb-4 max-w-sm">
          <Input
            placeholder="Buscar por nome ou e-mail..."
            value={userSearch}
            onChange={(e) => {
              setUserSearch(e.target.value);
              setUserPage(1);
            }}
          />
        </div>

        {usersQuery.isLoading ? (
          <Loading message="Carregando usuários do portal..." />
        ) : portalUsersList.length === 0 ? (
          <EmptyState
            icon="group"
            title="Nenhum usuário do portal registrado"
            description="Usuários aparecem aqui após o primeiro login via SSO ou provisionamento."
            className="py-8"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase text-muted">
                  <th className="py-2 pr-4">Usuário</th>
                  <th className="py-2 pr-4">Papel</th>
                  <th className="py-2 pr-4">Último acesso</th>
                  <th className="py-2 pr-4">Status</th>
                  {canEdit && <th className="py-2 text-right">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {portalUsersList.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 pr-4">
                      <p className="font-medium text-foreground">{u.fullName}</p>
                      <p className="text-xs text-muted">{u.email}</p>
                      {u.adUpn && (
                        <p className="text-[11px] text-muted">AD: {u.adUpn}</p>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      <Badge color="slate">{u.portalRole}</Badge>
                    </td>
                    <td className="py-3 pr-4 text-xs text-muted">
                      {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "Nunca"}
                    </td>
                    <td className="py-3 pr-4">
                      <Badge color={u.isActive ? "success" : "danger"}>
                        {u.isActive ? "Ativo" : "Inativo"}
                      </Badge>
                    </td>
                    {canEdit && (
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={toggleUserStatusMutation.isPending}
                            onClick={() =>
                              toggleUserStatusMutation.mutate({
                                userId: u.id,
                                isActive: !u.isActive,
                              })
                            }
                          >
                            {u.isActive ? "Desativar" : "Ativar"}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={revokeSessionsMutation.isPending}
                            onClick={() => revokeSessionsMutation.mutate(u.id)}
                          >
                            Revogar sessões
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {portalUsersTotalPages > 1 && (
              <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-muted">
                <span>
                  Página {userPage} de {portalUsersTotalPages} ({portalUsersTotal} usuários)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={userPage <= 1 || usersQuery.isFetching}
                    onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                  >
                    Anterior
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={userPage >= portalUsersTotalPages || usersQuery.isFetching}
                    onClick={() => setUserPage((p) => Math.min(portalUsersTotalPages, p + 1))}
                  >
                    Próxima
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Modal Criar / Editar Provedor SSO */}
      <Modal
        open={providerModalOpen}
        onClose={() => setProviderModalOpen(false)}
        title={editingProvider ? "Editar Provedor SSO" : "Adicionar Provedor SSO"}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveProvider} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Tipo de Provedor"
              value={providerForm.providerType}
              disabled={Boolean(editingProvider)}
              options={[
                { value: "oidc", label: "OpenID Connect (OIDC)" },
                { value: "saml2", label: "SAML 2.0" },
              ]}
              onChange={(e) =>
                setProviderForm((prev) => ({
                  ...prev,
                  providerType: e.target.value as ClientIdentityProviderType,
                }))
              }
            />
            <Input
              label="Nome de Exibição *"
              placeholder="ex: Microsoft Entra ID"
              value={providerForm.displayName}
              onChange={(e) =>
                setProviderForm((prev) => ({ ...prev, displayName: e.target.value }))
              }
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Issuer / Entity ID"
              placeholder="https://login.microsoftonline.com/<tenant>/v2.0"
              value={providerForm.issuer}
              onChange={(e) =>
                setProviderForm((prev) => ({ ...prev, issuer: e.target.value }))
              }
            />
            <Input
              label="Metadata / Discovery URL"
              placeholder="https://.../.well-known/openid-configuration"
              value={providerForm.metadataUrl}
              onChange={(e) =>
                setProviderForm((prev) => ({ ...prev, metadataUrl: e.target.value }))
              }
            />
          </div>

          <Input
            label="Domínios de e-mail permitidos (separados por vírgula)"
            placeholder="ex: empresa.com.br, filial.com.br"
            value={providerForm.allowedEmailDomainsText}
            onChange={(e) =>
              setProviderForm((prev) => ({
                ...prev,
                allowedEmailDomainsText: e.target.value,
              }))
            }
          />

          {providerForm.providerType === "oidc" ? (
            <div className="space-y-4 rounded-xl border border-border bg-surface-light/40 p-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Client ID *"
                  value={providerForm.oidcClientId}
                  onChange={(e) =>
                    setProviderForm((prev) => ({
                      ...prev,
                      oidcClientId: e.target.value,
                    }))
                  }
                />
                <Input
                  label={editingProvider ? "Client Secret (manter vazio p/ preservar)" : "Client Secret"}
                  type="password"
                  value={providerForm.oidcClientSecret}
                  onChange={(e) =>
                    setProviderForm((prev) => ({
                      ...prev,
                      oidcClientSecret: e.target.value,
                    }))
                  }
                />
              </div>
              <Input
                label="Scopes"
                value={providerForm.oidcScopes}
                onChange={(e) =>
                  setProviderForm((prev) => ({ ...prev, oidcScopes: e.target.value }))
                }
              />
              <div className="grid gap-4 sm:grid-cols-3">
                <Input
                  label="Authorization Endpoint"
                  value={providerForm.oidcAuthorizationEndpoint}
                  onChange={(e) =>
                    setProviderForm((prev) => ({
                      ...prev,
                      oidcAuthorizationEndpoint: e.target.value,
                    }))
                  }
                />
                <Input
                  label="Token Endpoint"
                  value={providerForm.oidcTokenEndpoint}
                  onChange={(e) =>
                    setProviderForm((prev) => ({
                      ...prev,
                      oidcTokenEndpoint: e.target.value,
                    }))
                  }
                />
                <Input
                  label="JWKS URI"
                  value={providerForm.oidcJwksUri}
                  onChange={(e) =>
                    setProviderForm((prev) => ({
                      ...prev,
                      oidcJwksUri: e.target.value,
                    }))
                  }
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4 rounded-xl border border-border bg-surface-light/40 p-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="IdP Entity ID"
                  value={providerForm.samlIdpEntityId}
                  onChange={(e) =>
                    setProviderForm((prev) => ({
                      ...prev,
                      samlIdpEntityId: e.target.value,
                    }))
                  }
                />
                <Input
                  label="SSO URL (SingleSignOnService)"
                  value={providerForm.samlSsoUrl}
                  onChange={(e) =>
                    setProviderForm((prev) => ({ ...prev, samlSsoUrl: e.target.value }))
                  }
                />
              </div>
              <Select
                label="Binding SAML"
                value={providerForm.samlBinding}
                options={[
                  { value: "HTTP-Redirect", label: "HTTP-Redirect (Padrão)" },
                  { value: "HTTP-POST", label: "HTTP-POST" },
                ]}
                onChange={(e) =>
                  setProviderForm((prev) => ({
                    ...prev,
                    samlBinding: e.target.value as "HTTP-Redirect" | "HTTP-POST",
                  }))
                }
              />
              <TextArea
                label="Certificado X.509 PEM"
                rows={4}
                placeholder="-----BEGIN CERTIFICATE-----"
                value={providerForm.samlCertificatePem}
                onChange={(e) =>
                  setProviderForm((prev) => ({
                    ...prev,
                    samlCertificatePem: e.target.value,
                  }))
                }
              />
              <label className="flex items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={providerForm.allowIdpInitiatedSaml}
                  onChange={(e) =>
                    setProviderForm((prev) => ({
                      ...prev,
                      allowIdpInitiatedSaml: e.target.checked,
                    }))
                  }
                />
                Permitir IdP-Initiated SAML (desativado por padrão por segurança)
              </label>
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={providerForm.isEnabled}
                onChange={(e) =>
                  setProviderForm((prev) => ({ ...prev, isEnabled: e.target.checked }))
                }
              />
              Provedor habilitado
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={providerForm.isDefault}
                onChange={(e) =>
                  setProviderForm((prev) => ({ ...prev, isDefault: e.target.checked }))
                }
              />
              Provedor padrão
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={providerForm.jitProvisioningEnabled}
                onChange={(e) =>
                  setProviderForm((prev) => ({
                    ...prev,
                    jitProvisioningEnabled: e.target.checked,
                  }))
                }
              />
              Provisionamento JIT automático
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={providerForm.autoLinkByVerifiedEmail}
                onChange={(e) =>
                  setProviderForm((prev) => ({
                    ...prev,
                    autoLinkByVerifiedEmail: e.target.checked,
                  }))
                }
              />
              Auto-vincular por e-mail verificado
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setProviderModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" loading={upsertProviderMutation.isPending}>
              {editingProvider ? "Salvar alterações" : "Criar Provedor"}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Excluir provedor SSO"
        message={
          <>
            Deseja excluir o provedor{" "}
            <span className="font-semibold text-foreground">
              {deleteTarget?.displayName}
            </span>
            ? Usuários vinculados a este provedor não poderão mais utilizá-lo.
          </>
        }
        confirmLabel="Excluir"
        tone="danger"
        isLoading={deleteProviderMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) {
            deleteProviderMutation.mutate(deleteTarget.id);
          }
        }}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
