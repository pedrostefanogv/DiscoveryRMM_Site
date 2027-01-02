import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import toast from "react-hot-toast";
import {
  ConfigurationFieldEditor,
  RemoteAccessConsentSection,
  AiIntegrationCard,
  MaintenanceWindowCard,
  BackgroundProcessingCard,
  ConfigHealthCard,
  LockedFieldsEditor,
  chipActive,
  chipCustom,
  parseBackgroundProcessingSettings,
  selectedIcon,
  selectedSurface,
  statusSurface,
  statusText,
  tintedIcon,
  unselectedIcon,
  unselectedSurface,
} from "@/components/configuration";
import { Icon, Button, Card, CardHeader, ErrorDisplay, Input, Loading, Modal, PageHeader } from "@/components/ui";
import {
  useExportServerConfig,
  useImportServerConfig,
  usePatchServerNatsConfig,
  usePatchServerConfig,
  useResetServerConfig,
  useServerConfig,
  useServerMetadata,
  useTestNatsServer,
  useTestObjectStorage,
  useTicketAttachmentSettings,
  useUpdateTicketAttachmentSettings,
} from "../../hooks/useConfigurationApi";
import {
  beginObjectStorageCorsProbe,
  cleanupObjectStorageCorsProbe,
  parseEmailSettings,
  type ObjectStorageDraftPayload,
} from "@/services/configurationApi";
import { EmailSettingsCard } from "@/components/configuration/EmailSettingsCard";
import {
  AssetQrPublicModeSelector,
  type HierarchicalAssetQrPublicMode,
} from "@/components/configuration/AssetQrPublicModeSelector";
import { AssetAutoTagPolicyCard } from "@/components/configuration/AssetAutoTagPolicyCard";
import type {
  AssetOnSourceDeletePolicy,
  AssetQrPublicMode,
  AssetTagFormat,
} from "@/api/assets";
import {
  buildServerDraft,
  formatFieldValue,
  isBooleanToggleField,
  isConfigFlagOn,
  getAgentHomeTabOptions,
  getDependentsToDisable,
  getFeatureDependencyIssue,
  parseFieldValue,
  serverEditableFields,
  toPatchPayloadValue,
  validateFieldValue,
} from "@/utils/configurationEditors";
import SensorsSettingsEditor, {
  SENSORS_SETTINGS_FIELD_KEY,
} from "@/components/settings/SensorsSettingsEditor";
import { parseAIIntegrationSettings } from "@/services/configurationApi";
import { ApiError } from "@/api";
import type { ConfigurationValue, TicketAttachmentSettings } from "@/api";
import type { EditableField } from "@/utils/configurationEditors";
import type { RemoteConsentFieldState } from "@/components/configuration";

interface FormValues {
  values: Record<string, string>;
}

/**
 * Campos do grupo "policy" que NÃO pertencem ao card da loja de aplicativos:
 * têm card próprio (janela de manutenção) e seção própria no índice.
 *
 * A política de tools MCP do chat deixou de ser configurada aqui: a única
 * fonte de verdade é a tela de governança /settings/mcp-tools (habilitar/
 * desabilitar por tool e por escopo, com rate limit/timeout/lock). O card
 * "Tools MCP" desta página virou apenas um atalho para lá.
 */
const SERVER_SEPARATE_POLICY_KEYS = new Set([
  "maintenanceWindowJson",
  "assetQrPublicMode",
  "assetAutoTagAgents",
  "assetAutoTagNetworkDevices",
  "assetTagFormat",
  "assetTagPrefixAgents",
  "assetTagPrefixNetwork",
  "assetOnSourceDeletePolicy",
]);

/**
 * Campos de acesso remoto que ganharam TELA PRÓPRIA e por isso saem da seção
 * genérica "Acesso remoto".
 *
 * A política do proxy é editada em Configurações → Destinos do Proxy, com
 * validação de CIDR/porta e controles de herança. Expor o mesmo campo aqui como
 * JSON cru criaria duas fontes de verdade — e uma vírgula errada derruba o proxy
 * para bloqueio total (fail-closed) sem o operador entender o motivo.
 *
 * Em escopo de MÓDULO de propósito: é usado tanto no contador de pendências
 * (useMemo, no topo do componente) quanto na renderização da seção. Declarar
 * dentro do componente o colocaria em temporal dead zone para o useMemo.
 */
const REMOTE_ACCESS_SEPARATE_KEYS = new Set([
  "remoteProxyPolicyJson",
  "remoteProxyGlobalEntriesEnabled",
  "remoteAccessWebRtcPolicyJson",
  "remoteAccessWebRtcEnabled",
]);

type SectionKey =
  | "features"
  | "policy"
  | "maintenance"
  | "mcp"
  | "remoteAccess"
  | "agent"
  | "storage"
  | "nats"
  | "attachments"
  | "email"
  | "advanced";

const SERVER_SECTION_ENTRIES: { key: SectionKey; label: string; keywords: string }[] = [
  { key: "features", label: "Funcionalidades", keywords: "modulos sensores descoberta p2p cloud chat ia suporte zero touch" },
  { key: "policy", label: "Loja de apps", keywords: "app store politica aplicativos" },
  { key: "maintenance", label: "Manutenção", keywords: "janela patches reboot horario fuso ativos cmdb qr qrcode etiqueta patrimonio" },
  { key: "mcp", label: "Tools MCP", keywords: "ia ferramentas mcp chat allowlist" },
  { key: "remoteAccess", label: "Acesso remoto", keywords: "autorizacao consentimento banner desktop timeout" },
  { key: "agent", label: "Agente", keywords: "heartbeat inventario offline aba inicial" },
  { key: "storage", label: "Object storage", keywords: "s3 minio bucket endpoint cors credenciais" },
  { key: "nats", label: "NATS", keywords: "realtime wss jwt broker host" },
  { key: "attachments", label: "Anexos", keywords: "upload mime tamanho mb gb ttl" },
  { key: "email", label: "E-mail (SMTP)", keywords: "smtp email envio autoconfig spf dkim dmarc teste" },
  { key: "advanced", label: "Avançado", keywords: "ia background processing locks bloqueados auto update" },
];

const featureIcons: Record<string, React.ReactNode> = {
  recoveryEnabled: <Icon name="storage" className="h-4 w-4" />,
  discoveryEnabled: <Icon name="wifi" className="h-4 w-4" />,
  p2PFilesEnabled: <Icon name="layers" className="h-4 w-4" />,
  tpmRecoveryEnabled: <Icon name="lock" className="h-4 w-4" />,
  cloudBootstrapEnabled: <Icon name="cloud" className="h-4 w-4" />,
  chatAIEnabled: <Icon name="smart_toy" className="h-4 w-4" />,
  supportEnabled: <Icon name="monitoring" className="h-4 w-4" />,
  supportCallsEnabled: <Icon name="videocam" className="h-4 w-4" />,
  supportCallsEmergencyDisabled: <Icon name="warning" className="h-4 w-4" />,
  knowledgeBaseEnabled: <Icon name="verified_user" className="h-4 w-4" />,
  zeroTouchEnabled: <Icon name="handshake" className="h-4 w-4" />,
};

export default function ServerConfigurationPage() {
  const navigate = useNavigate();
  const serverQuery = useServerConfig();
  // Metadados do servidor: origem/locks + catálogo de abas do agent (agentHomeTab).
  const serverMetadataQuery = useServerMetadata();
  const agentHomeTabOptions = useMemo(
    () => getAgentHomeTabOptions(serverMetadataQuery.data?.agentHomeTabOptions),
    [serverMetadataQuery.data],
  );
  const patchMutation = usePatchServerConfig();
  const patchNatsMutation = usePatchServerNatsConfig();
  const resetMutation = useResetServerConfig();
  const exportMutation = useExportServerConfig();
  const importMutation = useImportServerConfig();
  const testNatsMutation = useTestNatsServer();
  const testStorageMutation = useTestObjectStorage();

  const [confirmReset, setConfirmReset] = useState(false);
  // Menu "Mais ações" do cabeçalho (exportar/importar/restaurar).
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [confirmSave, setConfirmSave] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importPreview, setImportPreview] = useState<{ applied: string[]; unknown: string[] } | null>(null);
  const [pendingKeys, setPendingKeys] = useState<Set<string>>(new Set());
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [savingNats, setSavingNats] = useState(false);
  const [savingStorage, setSavingStorage] = useState(false);
  const [sectionFilter, setSectionFilter] = useState("");
  const [onlyPendingSections, setOnlyPendingSections] = useState(false);
  const [activeSection, setActiveSection] = useState<SectionKey>("features");
  const [collapsedSections, setCollapsedSections] = useState<Record<SectionKey, boolean>>({
    features: false,
    policy: false,
    maintenance: false,
    mcp: false,
    remoteAccess: false,
    agent: false,
    storage: true,
    nats: false,
    attachments: true,
    email: false,
    advanced: true,
  });
  const [natsTestResult, setNatsTestResult] = useState<{
    ok: boolean;
    errors: string[];
    latencyMs?: number;
    host: string;
  } | null>(null);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    configurationValid: boolean;
    bucketReachable: boolean;
    errors: string[];
    latencyMs: number;
    draftTested?: boolean;
  } | null>(null);
  const [corsProbeLoading, setCorsProbeLoading] = useState(false);
  const [corsProbeResult, setCorsProbeResult] = useState<{
    ok: boolean;
    etagExposed: boolean;
    message: string;
  } | null>(null);
  const [storagePresetHint, setStoragePresetHint] = useState<string | null>(null);

  const {
    setValue,
    getValues,
    watch,
    formState: { errors },
    trigger,
  } = useForm<FormValues>({
    defaultValues: { values: {} },
    mode: "onBlur",
  });

  const formValues = watch();

  const markPending = (key: string) => {
    setPendingKeys((current) => {
      if (current.has(key)) return current;
      const next = new Set(current);
      next.add(key);
      return next;
    });
  };

  const clearPending = (keys: string[] | Set<string>) => {
    const list = keys instanceof Set ? [...keys] : keys;
    setPendingKeys((current) => {
      const next = new Set(current);
      let changed = false;
      for (const key of list) changed = next.delete(key) || changed;
      return changed ? next : current;
    });
  };

  /**
   * Valor de um campo no corpo do PATCH.
   *
   * As propriedades *Json do servidor são `string` e o backend chama
   * JsonElement.GetString(): um objeto até passa (vira GetRawText), mas um
   * BOOLEANO derruba a requisição com 400. Serializar aqui, no ponto de
   * MONTAGEM do payload, corrige a origem sem mudar parseFieldValue (que
   * continua devolvendo o valor já parseado para o formulário).
   */
  const buildPatchValue = (field: EditableField, rawValue: string): ConfigurationValue =>
    toPatchPayloadValue(field.kind, parseFieldValue(field.kind, rawValue, field.key));

  // Ref evita que o reseed por refetch (ex.: após salvar) sobrescreva edições pendentes.
  const pendingKeysRef = useRef(pendingKeys);
  useEffect(() => {
    pendingKeysRef.current = pendingKeys;
  }, [pendingKeys]);

  useEffect(() => {
    if (!serverQuery.data) return;
    const draft = buildServerDraft(serverQuery.data, serverEditableFields);
    for (const field of serverEditableFields) {
      if (pendingKeysRef.current.has(field.key)) continue;
      setValue(`values.${field.key}` as never, draft[field.key] as never);
    }
  }, [serverQuery.data, setValue]);

  /**
   * Salva apenas os campos alterados (PATCH). Antes, o botão "Salvar tudo" fazia PUT
   * da entidade inteira e apagava campos fora da tela (anexos, IA, storage, retenção).
   */
  const saveChanges = async () => {
    if (pendingKeys.size === 0) {
      toast("Nenhuma alteração pendente.");
      return;
    }

    const payload: Record<string, ConfigurationValue> = {};
    for (const field of serverEditableFields) {
      if (!pendingKeys.has(field.key)) continue;
      let value = String(getValues(`values.${field.key}` as never) ?? "");
      if (field.kind === "boolean" && value === "") value = "false";
      const validation = validateFieldValue(field.kind, value, field.key);
      if (validation !== true) {
        toast.error(`${field.label}: ${validation}`);
        return;
      }
      payload[field.key] = buildPatchValue(field, value);
    }

    try {
      await patchMutation.mutateAsync(payload);
      clearPending(pendingKeys);
      toast.success("Alterações salvas.");
    } catch (error) {
      toast.error(readApiError(error));
    }
  };

  const discardChanges = () => {
    if (!serverQuery.data) return;
    const draft = buildServerDraft(serverQuery.data, serverEditableFields);
    for (const field of serverEditableFields) {
      setValue(`values.${field.key}` as never, draft[field.key] as never, {
        shouldDirty: false,
        shouldTouch: false,
      });
    }
    setPendingKeys(new Set());
    toast("Alterações descartadas.");
  };

  const pendingChanges = useMemo(
    () =>
      serverEditableFields
        .filter((field) => pendingKeys.has(field.key))
        .map((field) => ({
          fieldKey: field.key,
          label: field.label,
          before: describePendingValue(field.key, formatFieldValue(serverQuery.data?.[field.key], field.key)),
          after: describePendingValue(
            field.key,
            formatFieldValue(getValues(`values.${field.key}` as never) as never, field.key),
          ),
        })),
    [pendingKeys, serverQuery.data, formValues, getValues],
  );

  const handleExport = async () => {
    try {
      const data = await exportMutation.mutateAsync();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `server-config-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Configuração exportada (sem segredos).");
    } catch (error) {
      toast.error(readApiError(error));
    }
  };

  const parseImportSettings = (): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(importText) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
      const record = parsed as Record<string, unknown>;
      const settings = record.settings;
      if (settings && typeof settings === "object" && !Array.isArray(settings)) {
        return settings as Record<string, unknown>;
      }
      return record;
    } catch {
      return null;
    }
  };

  const handleValidateImport = async () => {
    const settings = parseImportSettings();
    if (!settings) {
      toast.error("JSON inválido.");
      return;
    }
    try {
      const result = await importMutation.mutateAsync({ settings, dryRun: true });
      setImportPreview({ applied: result.appliedFields, unknown: result.unknownFields });
    } catch (error) {
      toast.error(readApiError(error));
    }
  };

  const handleImport = async () => {
    const settings = parseImportSettings();
    if (!settings) {
      toast.error("JSON inválido.");
      return;
    }
    try {
      const result = await importMutation.mutateAsync({ settings, dryRun: false });
      setImportOpen(false);
      setImportPreview(null);
      setImportText("");
      setPendingKeys(new Set());
      toast.success(`Configuração importada (${result.appliedFields.length} campo(s)).`);
    } catch (error) {
      toast.error(readApiError(error));
    }
  };

  const savePartial = async (fieldKey: string) => {
    const field = serverEditableFields.find((item) => item.key === fieldKey);
    if (!field) return;
    const isValid = await trigger(`values.${field.key}` as never);
    if (!isValid) return;
    const value = getValues(`values.${field.key}` as never) ?? "";
    try {
      await patchMutation.mutateAsync({
        [field.key]: buildPatchValue(field, String(value)),
      });
      clearPending([field.key]);
      toast.success(`"${field.label}" atualizado.`);
    } catch (error) {
      toast.error(readApiError(error));
    }
  };

  // Campos de object storage realmente renderizados na seção. attachmentTicketTotalQuotaBytes
  // é coluna long legada (não renderizada) e quebra o PATCH se enviada, então fica fora.
  const storageSaveWhitelist = new Set([
    "objectStorageEndpoint",
    "objectStorageBucketName",
    "objectStorageRegion",
    "objectStorageAccessKey",
    "objectStorageSecretKey",
    "objectStorageUrlTtlHours",
    "objectStorageUsePathStyle",
    "objectStorageSslVerify",
  ]);

  const saveStorageFields = async () => {
    setSavingStorage(true);
    const storageFields = serverEditableFields.filter(
      (f) => f.group === "storage" && storageSaveWhitelist.has(f.key),
    );
    const payload: Record<string, ConfigurationValue> = {};
    for (const field of storageFields) {
      let value = String(getValues(`values.${field.key}` as never) ?? "");
      if (field.kind === "boolean" && value === "") value = "false";
      payload[field.key] = buildPatchValue(field, value);
    }
    try {
      await patchMutation.mutateAsync(payload);
      clearPending(storageFields.map((field) => field.key));
      toast.success("Configurações de armazenamento salvas.");
      setTestResult(null);
    } catch (error) {
      toast.error(readApiError(error));
    } finally {
      setSavingStorage(false);
    }
  };

  const saveNatsFields = async () => {
    setSavingNats(true);
    const natsFields = serverEditableFields.filter((f) => f.group === "nats");
    const payload: Record<string, ConfigurationValue> = {};
    for (const field of natsFields) {
      const value = String(getValues(`values.${field.key}` as never) ?? "");
      const validation = validateFieldValue(field.kind, value, field.key);
      if (validation !== true) {
        toast.error(`${field.label}: ${validation}`);
        setSavingNats(false);
        return;
      }
      payload[field.key] = buildPatchValue(field, value);
    }
    try {
      await patchNatsMutation.mutateAsync(payload);
      clearPending(natsFields.map((field) => field.key));
      toast.success("Configuração NATS salva.");
      setNatsTestResult(null);
    } catch (error) {
      toast.error(readApiError(error));
    } finally {
      setSavingNats(false);
    }
  };

  const hasStoragePendingChanges = Array.from(storageSaveWhitelist).some((k) => pendingKeys.has(k));

  const buildStorageDraft = (): ObjectStorageDraftPayload => {
    const readStr = (key: string) => String(getValues(`values.${key}` as never) ?? "").trim();
    const readBool = (key: string) => isConfigFlagOn(readStr(key));
    const ttl = Number(readStr("objectStorageUrlTtlHours"));
    const secret = readStr("objectStorageSecretKey");
    return {
      endpoint: readStr("objectStorageEndpoint"),
      bucketName: readStr("objectStorageBucketName"),
      region: readStr("objectStorageRegion"),
      accessKey: readStr("objectStorageAccessKey"),
      ...(secret ? { secretKey: secret } : {}),
      ...(Number.isFinite(ttl) && ttl > 0 ? { urlTtlHours: ttl } : {}),
      usePathStyle: readBool("objectStorageUsePathStyle"),
      sslVerify: readBool("objectStorageSslVerify"),
    };
  };

  const testConnection = async () => {
    setTestResult(null);
    const useDraft = hasStoragePendingChanges;
    try {
      const result = useDraft
        ? await testStorageMutation.mutateAsync(buildStorageDraft())
        : await testStorageMutation.mutateAsync(undefined);
      setTestResult({ ...result, draftTested: useDraft });
    } catch (error) {
      setTestResult({
        success: false,
        configurationValid: false,
        bucketReachable: false,
        errors: [readApiError(error)],
        latencyMs: 0,
        draftTested: useDraft,
      });
    }
  };

  type StoragePresetId = "r2" | "aws" | "minio" | "custom";
  const applyStoragePreset = (preset: StoragePresetId) => {
    const setField = (key: string, val: string) => {
      setValue(`values.${key}` as never, val as never, { shouldDirty: true, shouldTouch: true });
      markPending(key);
    };
    setTestResult(null);
    setCorsProbeResult(null);

    if (preset === "r2") {
      setField("objectStorageUsePathStyle", "true");
      setField("objectStorageRegion", "auto");
      setStoragePresetHint("Cloudflare R2: use o endpoint S3 da conta (<account>.r2.cloudflarestorage.com) e região 'auto'.");
    } else if (preset === "aws") {
      setField("objectStorageUsePathStyle", "false");
      if (!String(getValues("values.objectStorageRegion" as never) ?? "").trim()) {
        setField("objectStorageRegion", "us-east-1");
      }
      setStoragePresetHint("AWS S3: informe o endpoint regional (ex.: https://s3.us-east-1.amazonaws.com) e a região correspondente.");
    } else if (preset === "minio") {
      setField("objectStorageUsePathStyle", "true");
      setField("objectStorageRegion", "us-east-1");
      setStoragePresetHint("MinIO / S3 compatível: Path-style habilitado; informe a URL pública acessível por navegadores e agentes.");
    } else {
      setStoragePresetHint("Provedor S3 customizado (Wasabi, Oracle OCI, Backblaze, etc.): ajuste Endpoint, Região e Path-style conforme o provedor.");
    }
  };

  const copyCorsPolicy = async () => {
    try {
      await navigator.clipboard.writeText(corsPolicyExample);
      toast.success("Política CORS copiada.");
    } catch {
      toast.error("Não foi possível copiar a política CORS.");
    }
  };

  const runCorsProbe = async () => {
    if (hasStoragePendingChanges) {
      toast.error("Salve as alterações de storage antes de testar o upload direto (CORS).");
      return;
    }
    setCorsProbeLoading(true);
    setCorsProbeResult(null);
    let createdKey: string | null = null;
    try {
      const probe = await beginObjectStorageCorsProbe();
      createdKey = probe.objectKey;
      const response = await fetch(probe.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "text/plain" },
        body: "discovery-cors-probe",
      });
      if (!response.ok) {
        setCorsProbeResult({
          ok: false,
          etagExposed: false,
          message: `O bucket recusou o PUT direto do navegador (HTTP ${response.status}). Verifique AllowedOrigins (${corsOriginLabel}) e AllowedMethods (PUT).`,
        });
        return;
      }
      const etag = response.headers.get("etag") ?? response.headers.get("ETag");
      if (!etag) {
        setCorsProbeResult({
          ok: false,
          etagExposed: false,
          message: "Upload direto funcionou, mas o header ETag NÃO está exposto ao navegador. Adicione \"ETag\" em ExposeHeaders na regra de CORS para uploads multipart.",
        });
        return;
      }
      setCorsProbeResult({
        ok: true,
        etagExposed: true,
        message: `CORS validado com sucesso! PUT direto aceito e header ETag exposto (${etag}).`,
      });
    } catch (error) {
      setCorsProbeResult({
        ok: false,
        etagExposed: false,
        message: `Bloqueio de CORS ou erro de rede no navegador ao acessar o bucket diretamente: ${readApiError(error)}`,
      });
    } finally {
      if (createdKey) {
        void cleanupObjectStorageCorsProbe(createdKey).catch(() => {});
      }
      setCorsProbeLoading(false);
    }
  };

  /**
   * Campos escalares de e-mail do servidor (colunas próprias, fora do JSONB).
   * O card grava o blob emailSettingsJson + estes escalares no mesmo PATCH.
   */
  // O tipo ServerConfiguration ainda não declara as colunas de e-mail (chegam
  // com a migration M309 / M5); ler por um acessor largo evita tipar o payload
  // do PATCH como `never` e mantém o fallback seguro enquanto a API não sobe.
  const serverRaw = (serverQuery.data ?? {}) as unknown as Record<string, unknown>;
  const emailScalars = {
    enabled: typeof serverRaw.emailEnabled === "boolean" ? serverRaw.emailEnabled : false,
    testModeEnabled:
      typeof serverRaw.emailTestModeEnabled === "boolean" ? serverRaw.emailTestModeEnabled : true,
    testRecipients:
      typeof serverRaw.emailTestRecipients === "string" ? serverRaw.emailTestRecipients : "",
    defaultFromAddress:
      typeof serverRaw.emailDefaultFromAddress === "string"
        ? serverRaw.emailDefaultFromAddress
        : "",
    rateLimitPerMinute:
      typeof serverRaw.emailRateLimitPerMinute === "number" ? serverRaw.emailRateLimitPerMinute : 30,
    allowInsecureTransport:
      typeof serverRaw.emailAllowInsecureTransport === "boolean"
        ? serverRaw.emailAllowInsecureTransport
        : false,
  };

  const saveEmailSettings = async (payload: {
    emailSettingsJson: string;
    scalars?: Record<string, unknown>;
    secrets?: { password?: string };
  }) => {
    const partial = (payload.scalars ?? {}) as Record<string, unknown>;
    const pick = <T,>(key: string, fallback: T): T =>
      (partial[key] !== undefined ? partial[key] : fallback) as T;

    const patchBody: Record<string, unknown> = {
      emailSettingsJson: payload.emailSettingsJson,
      EmailEnabled: pick("enabled", emailScalars.enabled),
      EmailTestModeEnabled: pick("testModeEnabled", emailScalars.testModeEnabled),
      EmailTestRecipients: pick("testRecipients", emailScalars.testRecipients),
      EmailDefaultFromAddress: pick("defaultFromAddress", emailScalars.defaultFromAddress),
      EmailRateLimitPerMinute: pick("rateLimitPerMinute", emailScalars.rateLimitPerMinute),
      EmailAllowInsecureTransport: pick(
        "allowInsecureTransport",
        emailScalars.allowInsecureTransport,
      ),
    };
    if (payload.secrets?.password) {
      patchBody.EmailPasswordEncrypted = payload.secrets.password;
    }

    await patchMutation.mutateAsync(patchBody as never);
    clearPending(["emailSettingsJson"]);
    serverQuery.refetch();
  };

  const testNatsConnection = async () => {
    setNatsTestResult(null);
    const externalHost = String(getValues("values.natsServerHostExternal" as never) ?? "").trim();
    const internalHost = String(getValues("values.natsServerHostInternal" as never) ?? "").trim();
    const host = externalHost || internalHost;

    if (!host) {
      toast.error("Informe um host externo ou interno para testar.");
      return;
    }

    const validation = validateFieldValue("string", host, "natsServerHostExternal");
    if (validation !== true) {
      toast.error(String(validation));
      return;
    }

    try {
      const result = await testNatsMutation.mutateAsync({ url: host });
      setNatsTestResult({
        ok: !!result?.ok,
        errors: result?.errors ?? [],
        latencyMs: result?.latencyMs,
        host,
      });
    } catch (error) {
      setNatsTestResult({
        ok: false,
        errors: [readApiError(error)],
        host,
      });
    }
  };

  const resetServer = async () => {
    setConfirmReset(false);
    setResetConfirmText("");
    try {
      await resetMutation.mutateAsync();
      toast.success("Configuração do servidor restaurada para os padrões.");
    } catch (error) {
      toast.error(readApiError(error));
    }
  };

  useEffect(() => {
    if (!actionsMenuOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActionsMenuOpen(false);
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [actionsMenuOpen]);

  const toggleSection = (section: SectionKey) => {
    setCollapsedSections((current) => ({
      ...current,
      [section]: !current[section],
    }));
  };

  // Campos por seção — usado para sinalizar pendências onde elas estão.
  const sectionFieldKeys = useMemo<Record<SectionKey, string[]>>(
    () => ({
      features: serverEditableFields.filter((f) => f.group === "features").map((f) => f.key),
      policy: serverEditableFields
        .filter((f) => f.group === "policy" && !SERVER_SEPARATE_POLICY_KEYS.has(f.key))
        .map((f) => f.key),
      maintenance: ["maintenanceWindowJson"],
      mcp: [] as string[],
      // Mesmo filtro da renderização: incluir aqui os campos de tela própria
      // marcaria a seção como pendente por algo que ela não exibe.
      remoteAccess: serverEditableFields
        .filter(
          (f) =>
            f.group === "remoteAccess" &&
            !REMOTE_ACCESS_SEPARATE_KEYS.has(f.key),
        )
        .map((f) => f.key),
      agent: serverEditableFields.filter((f) => f.group === "agent").map((f) => f.key),
      storage: serverEditableFields.filter((f) => f.group === "storage").map((f) => f.key),
      nats: serverEditableFields.filter((f) => f.group === "nats").map((f) => f.key),
      attachments: [] as string[],
      // O card de e-mail grava o blob + escalares por conta própria; a seção não
      // participa do contador de pendências dos campos genéricos.
      email: [] as string[],
      advanced: serverEditableFields
        .filter((f) => f.group !== "features" && f.group !== "policy" && f.group !== "remoteAccess" && f.group !== "agent" && f.group !== "storage" && f.group !== "nats")
        .map((f) => f.key),
    }),
    [],
  );

  const pendingCountBySection = useMemo(() => {
    const counts: Record<SectionKey, number> = {
      features: 0, policy: 0, maintenance: 0, mcp: 0, remoteAccess: 0, agent: 0, storage: 0, nats: 0, attachments: 0, email: 0, advanced: 0,
    };
    for (const section of Object.keys(sectionFieldKeys) as SectionKey[]) {
      counts[section] = sectionFieldKeys[section].filter((key) => pendingKeys.has(key)).length;
    }
    return counts;
  }, [pendingKeys, sectionFieldKeys]);

  const normalizedSectionTerm = sectionFilter.trim().toLowerCase();
  const effectiveOnlyPending = onlyPendingSections && pendingKeys.size > 0;

  const visibleSectionEntries = useMemo(
    () =>
      SERVER_SECTION_ENTRIES.filter((entry) => {
        if (effectiveOnlyPending && pendingCountBySection[entry.key] === 0) return false;
        if (!normalizedSectionTerm) return true;
        return (
          entry.label.toLowerCase().includes(normalizedSectionTerm) ||
          entry.keywords.includes(normalizedSectionTerm)
        );
      }),
    [effectiveOnlyPending, normalizedSectionTerm, pendingCountBySection],
  );

  const isSectionVisible = (section: SectionKey) =>
    visibleSectionEntries.some((entry) => entry.key === section);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const elements = visibleSectionEntries
      .map((entry) => document.getElementById(`server-config-${entry.key}`))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          const id = visible[0].target.id.replace("server-config-", "") as SectionKey;
          setActiveSection(id);
        }
      },
      { rootMargin: "-140px 0px -60% 0px", threshold: 0.05 },
    );

    for (const el of elements) observer.observe(el);
    return () => observer.disconnect();
  }, [visibleSectionEntries]);

  const scrollToSection = (section: SectionKey) => {
    setActiveSection(section);
    if (collapsedSections[section]) toggleSection(section);
    document
      .getElementById(`server-config-${section}`)
      ?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };

  const allCollapsed = Object.values(collapsedSections).every(Boolean);
  const toggleAllSections = () => {
    const next = !allCollapsed;
    setCollapsedSections({
      features: next, policy: next, maintenance: next, mcp: next,
      remoteAccess: next, agent: next, storage: next, nats: next,
      attachments: next, email: next, advanced: next,
    });
  };

  const renderSectionAction = (section: SectionKey) => {
    const collapsed = collapsedSections[section];
    const pending = pendingCountBySection[section];
    return (
      <div className="flex items-center gap-2">
        {pending > 0 && (
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${statusSurface.warning}`}
            title={`${pending} alteração(ões) pendente(s) nesta seção`}
          >
            {pending} pendente{pending > 1 ? "s" : ""}
          </span>
        )}
        <button
          type="button"
          onClick={() => toggleSection(section)}
          aria-expanded={!collapsed}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-light px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
        >
          {collapsed ? "Expandir" : "Recolher"}
          {collapsed ? <Icon name="expand_more" className="h-3.5 w-3.5" aria-hidden="true" /> : <Icon name="expand_less" className="h-3.5 w-3.5" aria-hidden="true" />}
        </button>
      </div>
    );
  };

  if (serverQuery.isLoading) {
    return <Loading message="Carregando configuração do servidor..." />;
  }

  if (serverQuery.isError) {
    return <ErrorDisplay message={readApiError(serverQuery.error)} onRetry={serverQuery.refetch} />;
  }

  // O grupo "features" MISTURA toggles (kind boolean) com blob JSON
  // (SensorsSettingsJson, kind json). Roteirizar o render pelo GROUP fazia o
  // campo JSON virar switch e o PATCH mandava `true` para uma propriedade
  // string — 400 do backend em JsonElement.GetString(). Por isso a divisão por
  // KIND: os booleanos continuam como switch cards; os JSON ganham editor
  // tipado e o contador de "módulos ativos" só considera toggles.
  const featureFields = serverEditableFields.filter((f) => f.group === "features");
  const featureToggleFields = featureFields.filter((field) => isBooleanToggleField(field));
  const featureJsonFields = featureFields.filter((field) => field.kind === "json");
  // Campos numéricos do grupo "features" (ex.: teto global de tools MCP por
  // minuto). Ficam FORA do contador de "módulos ativos", que só considera
  // toggles booleanos, mas precisam de editor próprio: sem isto o campo existe
  // no catálogo e não aparece na tela.
  const featureNumberFields = featureFields.filter((field) => field.kind === "number");
  const policyFields = serverEditableFields.filter(
    (f) => f.group === "policy" && !SERVER_SEPARATE_POLICY_KEYS.has(f.key),
  );
  const remoteAccessFields = serverEditableFields.filter(
    (f) => f.group === "remoteAccess" && !REMOTE_ACCESS_SEPARATE_KEYS.has(f.key),
  );
  const agentFields = serverEditableFields.filter((f) => f.group === "agent");
  const natsFields = serverEditableFields.filter((f) => f.group === "nats");
  const hiddenAdvancedFieldKeys = new Set(["brandingSettingsJson"]);
  const advancedFields = serverEditableFields.filter(
    (f) => f.group === "advanced" && !hiddenAdvancedFieldKeys.has(f.key),
  );
  const storageTextFields = serverEditableFields.filter(
    (f) => f.group === "storage" && (f.kind === "string" || f.kind === "number"),
  );
  const storageToggleFields = serverEditableFields.filter(
    (f) => f.group === "storage" && f.kind === "boolean",
  );
  // Só toggles booleanos entram na contagem: o campo JSON não é um "módulo".
  const enabledFeatureCount = featureToggleFields.filter((field) =>
    isConfigFlagOn(formValues.values?.[field.key]),
  ).length;
  const natsEnabled = isConfigFlagOn(formValues.values?.natsEnabled);
  // Endpoint de loopback NUNCA serve para as URLs pré-assinadas: o cliente
  // (agent/navegador) tentaria o SEU próprio localhost. Avisa no lugar onde o
  // admin configura, em vez de deixar o anexo falhar depois.
  const storageEndpointRaw = String(formValues.values?.objectStorageEndpoint ?? "").trim().toLowerCase();
  const storageEndpointIsLoopback =
    /(^|:\/\/)(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:|\/|$)/.test(storageEndpointRaw);
  // Origem que o navegador usa nos PUTs pré-assinados (mensagem de CORS da seção).
  const corsOriginLabel =
    typeof window !== "undefined" ? window.location.origin : "https://<seu-console>";
  const corsPolicyExample =
    `[{"AllowedOrigins":["${corsOriginLabel}"],"AllowedMethods":["PUT","GET","HEAD"],` +
    `"AllowedHeaders":["*"],"ExposeHeaders":["ETag"],"MaxAgeSeconds":3600}]`;
  const storageConfigured =
    String(formValues.values?.objectStorageEndpoint ?? "").trim().length > 0 &&
    String(formValues.values?.objectStorageBucketName ?? "").trim().length > 0;

  // ── Autorização de acesso remoto (seção dedicada) ─────────────────
  // Calculado a cada render (sem useMemo): o watch() do react-hook-form devolve a
  // referência viva de _formValues, então memoizar por identidade congelaria os campos.
  const remoteConsentState: Record<string, RemoteConsentFieldState> = {};
  for (const field of remoteAccessFields) {
    remoteConsentState[field.key] = {
      value: String(formValues.values?.[field.key] ?? ""),
      // Servidor é a base da herança: não existe "herdar" neste escopo.
      inherited: false,
      origin: "Server",
      locked: false,
      dirty: pendingKeys.has(field.key),
    };
  }

  const saveRemoteConsentFields = async () => {
    const payload: Record<string, ConfigurationValue> = {};
    for (const field of remoteAccessFields) {
      if (!pendingKeys.has(field.key)) continue;
      const value = String(getValues(`values.${field.key}` as never) ?? "");
      const validation = validateFieldValue(field.kind, value, field.key);
      if (validation !== true) {
        toast.error(field.label + ": " + validation);
        return;
      }
      payload[field.key] = buildPatchValue(field, value);
    }

    if (Object.keys(payload).length === 0) return;

    try {
      await patchMutation.mutateAsync(payload);
      clearPending(remoteAccessFields.map((field) => field.key));
      toast.success("Autorização de acesso remoto salva.");
    } catch (error) {
      toast.error(readApiError(error));
    }
  };

  const discardRemoteConsentFields = () => {
    const draft = buildServerDraft(serverQuery.data, remoteAccessFields);
    for (const field of remoteAccessFields) {
      setValue(`values.${field.key}` as never, draft[field.key] as never, {
        shouldDirty: false,
        shouldTouch: false,
      });
    }
    clearPending(remoteAccessFields.map((field) => field.key));
  };

  const renderStorageFieldEditor = (field: EditableField) => {
    const value = formValues.values?.[field.key] ?? "";
    const error = errors.values?.[field.key]?.message;
    return (
      <ConfigurationFieldEditor
        key={field.key}
        fieldLabel={field.label}
        fieldKey={field.key}
        showFieldKey={false}
        fieldKind={field.kind}
        value={String(value)}
        error={typeof error === "string" ? error : undefined}
        inherited={false}
        effectiveValue={serverQuery.data?.[field.key]}
        origin="Server"
        disableInheritance
        description={field.description}
        unit={field.unit}
        hideSaveButton
        variant="plain"
        secret={field.key === "objectStorageSecretKey"}
        secretConfigured={Boolean(serverQuery.data?.objectStorageSecretKeyConfigured)}
        onValueChange={(next) => {
          markPending(field.key);
          setValue(`values.${field.key}` as never, next as never, {
            shouldDirty: true,
            shouldTouch: true,
            shouldValidate: true,
          });
        }}
        onToggleInherit={() => undefined}
        onSavePatch={() => undefined}
        saving={false}
      />
    );
  };

  // Campos de texto do storage renderizados na variante compacta ("plain"),
  // agrupados por assunto nos painéis abaixo.
  const renderStorageTextField = (key: string) => {
    const field = storageTextFields.find((item) => item.key === key);
    return field ? renderStorageFieldEditor(field) : null;
  };

  const renderNatsFieldEditor = (field: EditableField) => {
    const value = formValues.values?.[field.key] ?? "";
    const error = errors.values?.[field.key]?.message;
    return (
      <ConfigurationFieldEditor
        key={field.key}
        fieldLabel={field.label}
        fieldKey={field.key}
        showFieldKey={false}
        fieldKind={field.kind}
        value={String(value)}
        error={typeof error === "string" ? error : undefined}
        inherited={false}
        effectiveValue={serverQuery.data?.[field.key]}
        origin="Server"
        disableInheritance
        description={field.description}
        hideSaveButton
        onValueChange={(next) => {
          markPending(field.key);
          setValue(`values.${field.key}` as never, next as never, {
            shouldDirty: true,
            shouldTouch: true,
            shouldValidate: true,
          });
        }}
        onToggleInherit={() => undefined}
        onSavePatch={() => undefined}
        saving={false}
      />
    );
  };

  const renderFieldEditor = (field: EditableField) => {
    const value = formValues.values?.[field.key] ?? "";
    const error = errors.values?.[field.key]?.message;

    return (
      <ConfigurationFieldEditor
        key={field.key}
        fieldLabel={field.label}
        fieldKey={field.key}
        showFieldKey={false}
        fieldKind={field.kind}
        value={String(value)}
        error={typeof error === "string" ? error : undefined}
        inherited={false}
        effectiveValue={serverQuery.data?.[field.key]}
        origin="Server"
        disableInheritance
        description={field.description}
        unit={field.unit}
        options={
          field.key === "agentHomeTab" ? agentHomeTabOptions : field.options
        }
        onValueChange={(next) => {
          markPending(field.key);
          setValue(`values.${field.key}` as never, next as never, {
            shouldDirty: true,
            shouldTouch: true,
            shouldValidate: true,
          });
        }}
        onToggleInherit={() => undefined}
        onSavePatch={async () => {
          setValue(`values.${field.key}` as never, String(value) as never, {
            shouldValidate: true,
          });
          const result = validateFieldValue(field.kind, String(value), field.key);
          if (result !== true) {
            toast.error(result);
            return;
          }
          await savePartial(field.key);
        }}
        saving={patchMutation.isPending}
      />
    );
  };

  const collectFeatureValues = (): Record<string, string> => {
    const values: Record<string, string> = {};
    for (const featureField of serverEditableFields) {
      values[featureField.key] = String(
        formValues.values?.[featureField.key] ?? "false",
      );
    }
    return values;
  };

  const renderBooleanToggleCard = (field: EditableField) => {
    const rawValue = formValues.values?.[field.key];
    const isEnabled = isConfigFlagOn(rawValue);
    const isToggling = togglingKey === field.key;
    const dependencyIssue = isEnabled
      ? getFeatureDependencyIssue(field.key, collectFeatureValues())
      : null;

    const toggle = async () => {
      if (isToggling) return;
      const next = isEnabled ? "false" : "true";
      const currentValues = collectFeatureValues();

      // Não permite ativar uma funcionalidade cuja dependência está desligada:
      // o agent ignoraria a combinação (ex.: P2P sem caminho de descoberta).
      if (next === "true") {
        const issue = getFeatureDependencyIssue(field.key, currentValues);
        if (issue) {
          toast.error(issue);
          return;
        }
      }

      // Desativar uma dependência desliga junto as funcionalidades que ficariam
      // sem caminho de descoberta (ex.: Descoberta de Rede → P2P e Zero-Touch).
      const dependents =
        next === "false" ? getDependentsToDisable(field.key, currentValues) : [];

      setValue(`values.${field.key}` as never, next as never, {
        shouldDirty: true,
        shouldTouch: true,
      });
      markPending(field.key);
      for (const dependent of dependents) {
        setValue(`values.${dependent}` as never, "false" as never, {
          shouldDirty: true,
          shouldTouch: true,
        });
        markPending(dependent);
      }
      setTogglingKey(field.key);
      try {
        const payload: Record<string, ConfigurationValue> = {
          // field.kind (e não o literal "boolean"): renderBooleanToggleCard só é
          // chamado para campos booleanos, mas usar o literal escondia o bug de
          // roteamento por GROUP — um campo JSON desenhado como switch enviava
          // `true` para uma propriedade string e o PATCH voltava 400.
          [field.key]: parseFieldValue(field.kind, next, field.key),
        };
        for (const dependent of dependents) {
          payload[dependent] = false;
        }

        await patchMutation.mutateAsync(payload);
        clearPending([field.key, ...dependents]);

        const dependentsSuffix =
          dependents.length > 0
            ? ` ${dependents
                .map(
                  (key) =>
                    serverEditableFields.find((item) => item.key === key)?.label ??
                    key,
                )
                .join(", ")} também desativado.`
            : "";
        toast.success(
          `"${field.label}" ${next === "true" ? "ativado" : "desativado"}.${dependentsSuffix}`,
        );
      } catch (error) {
        toast.error(readApiError(error));
        setValue(`values.${field.key}` as never, String(isEnabled) as never);
        for (const dependent of dependents) {
          setValue(`values.${dependent}` as never, "true" as never);
        }
        clearPending([field.key, ...dependents]);
      } finally {
        setTogglingKey(null);
      }
    };

    return (
      <button
        key={field.key}
        type="button"
        role="switch"
        aria-checked={isEnabled}
        onClick={toggle}
        disabled={isToggling}
        className={`group relative flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-all ${
          isEnabled ? `${selectedSurface} hover:border-sky-500/50` : unselectedSurface
        }`}
      >
        <div
          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
            isEnabled ? selectedIcon : unselectedIcon
          }`}
        >
          {featureIcons[field.key] ?? <Icon name="bolt" className="h-4 w-4" />}
        </div>

        <div className="min-w-0 flex-1">
          <p className={`text-sm font-medium ${isEnabled ? "text-foreground" : "text-muted"}`}>
            {field.label}
          </p>
          {field.description && (
            <p className="mt-0.5 text-xs text-muted">{field.description}</p>
          )}
          {dependencyIssue && (
            <p className="mt-1 flex items-start gap-1 text-xs text-amber-700 dark:text-amber-300">
              <Icon name="warning" className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{dependencyIssue}</span>
            </p>
          )}
        </div>

        {isToggling ? (
          <div className="mt-0.5 h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-sky-500/30 border-t-sky-600 dark:border-t-sky-400" />
        ) : (
          <div
            className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${
              isEnabled ? "bg-sky-500" : "bg-surface-hover"
            }`}
          >
            <span
              className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                isEnabled ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </div>
        )}
      </button>
    );
  };

  return (
    <>
      <div className="space-y-6">
        {/* Cabeçalho padrão do app + ações primárias; secundárias no menu. */}
        <PageHeader
          title="Configuração do Servidor"
          description="Valores base herdados por clientes e sites. Somente o que for alterado é enviado ao salvar."
          breadcrumb={<Link to="/settings" className="transition-colors hover:text-foreground">Configurações</Link>}
        >
          <span
            className={`rounded-full border px-3 py-1 text-xs ${
              pendingKeys.size > 0 ? statusSurface.warning : statusSurface.neutral
            }`}
            aria-live="polite"
          >
            {pendingKeys.size > 0
              ? `${pendingKeys.size} alteração(ões) pendente(s)`
              : "Sem alterações pendentes"}
          </span>

          <Button
            size="sm"
            variant="ghost"
            onClick={discardChanges}
            disabled={pendingKeys.size === 0}
            title="Descarta as alterações não salvas"
          >
            Descartar
          </Button>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => setConfirmSave(true)}
            disabled={pendingKeys.size === 0}
          >
            <Icon name="save" className="h-3.5 w-3.5" aria-hidden="true" />
            Salvar alterações
          </Button>

          {/* Ações secundárias/destrutivas agrupadas para reduzir ruído */}
          <div className="relative">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setActionsMenuOpen((open) => !open)}
              aria-expanded={actionsMenuOpen}
              aria-haspopup="menu"
              aria-label="Mais ações"
              title="Mais ações"
            >
              <Icon name="more_vert" className="h-4 w-4" aria-hidden="true" />
            </Button>
            {actionsMenuOpen && (
              <>
                <button
                  type="button"
                  className="fixed inset-0 z-40 cursor-default"
                  aria-label="Fechar menu de ações"
                  onClick={() => setActionsMenuOpen(false)}
                />
                <div
                  role="menu"
                  className="absolute right-0 top-full z-50 mt-1 w-52 overflow-hidden rounded-xl border border-border bg-surface py-1 text-sm shadow-xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-foreground transition-colors hover:bg-surface-hover"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      void handleExport();
                    }}
                  >
                    <Icon name="download" className="h-4 w-4" aria-hidden="true" /> Exportar
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-foreground transition-colors hover:bg-surface-hover"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      setImportPreview(null);
                      setImportOpen(true);
                    }}
                  >
                    <Icon name="upload" className="h-4 w-4" aria-hidden="true" /> Importar
                  </button>
                  <div className="my-1 border-t border-border" />
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-danger transition-colors hover:bg-danger/10"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      setResetConfirmText("");
                      setConfirmReset(true);
                    }}
                  >
                    <Icon name="restart_alt" className="h-4 w-4" aria-hidden="true" /> Restaurar padrões
                  </button>
                </div>
              </>
            )}
          </div>
        </PageHeader>

        {/* Índice sticky das seções: navegação em linha única + filtro rápido */}
        <div className="sticky top-16 z-10 space-y-2 rounded-2xl border border-border bg-background/95 p-2.5 shadow-sm backdrop-blur">
          <div className="flex flex-nowrap items-center gap-1 overflow-x-auto border-b border-border/70 pb-1">
            {SERVER_SECTION_ENTRIES.map((entry) => {
              const isCurrent = activeSection === entry.key;
              const isMatched = isSectionVisible(entry.key);
              const pending = pendingCountBySection[entry.key];
              return (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => scrollToSection(entry.key)}
                  aria-current={isCurrent ? "location" : undefined}
                  className={`relative flex-none inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    isCurrent
                      ? "text-foreground after:absolute after:inset-x-1.5 after:-bottom-1 after:border-b-2 after:border-primary"
                      : isMatched
                        ? "text-muted hover:bg-surface-light hover:text-foreground"
                        : "text-muted/40 hover:bg-surface-light hover:text-muted"
                  }`}
                >
                  <span>{entry.label}</span>
                  {pending > 0 && (
                    <span
                      className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500/20 px-1 text-[10px] font-semibold tabular-nums text-amber-600 dark:text-amber-300"
                      aria-hidden="true"
                    >
                      {pending}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
              <Icon
                name="search"
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
              />
              <input
                type="text"
                value={sectionFilter}
                onChange={(event) => setSectionFilter(event.target.value)}
                aria-label="Filtrar seções do servidor"
                placeholder="Filtrar seção (ex.: NATS, S3, IA, Anexos)…"
                className="w-full rounded-lg border border-border bg-surface-light py-1.5 pl-8 pr-7 text-xs text-foreground placeholder-muted outline-none transition-colors focus:border-primary/50 focus:ring-1 focus:ring-primary/30"
              />
              {sectionFilter && (
                <button
                  type="button"
                  onClick={() => setSectionFilter("")}
                  aria-label="Limpar filtro de seção"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-foreground"
                >
                  <Icon name="close" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {pendingKeys.size > 0 && (
              <button
                type="button"
                aria-pressed={effectiveOnlyPending}
                onClick={() => setOnlyPendingSections((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                  effectiveOnlyPending
                    ? "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    : "border-border bg-surface-light text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon name="filter_alt" className="h-3.5 w-3.5" />
                Só pendências ({pendingKeys.size})
              </button>
            )}

            <button
              type="button"
              onClick={toggleAllSections}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-border bg-surface-light px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
            >
              <Icon name={allCollapsed ? "expand_more" : "expand_less"} className="h-3.5 w-3.5" />
              {allCollapsed ? "Expandir tudo" : "Recolher tudo"}
            </button>
          </div>
        </div>

        {/* Resumo interativo do servidor: clicar salta para a respectiva seção */}
        <Card>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <button
              type="button"
              onClick={() => scrollToSection("features")}
              className="glass-card glass-card-interactive group rounded-xl border border-border bg-surface-light p-3.5 text-left transition-colors hover:border-primary/40"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-wide text-muted">Módulos ativos</p>
                <Icon name="arrow_forward" className="h-3.5 w-3.5 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
              </div>
              <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                {enabledFeatureCount}/{featureToggleFields.length}
              </p>
              <p className="text-xs text-muted">Funcionalidades globais habilitadas</p>
            </button>

            <button
              type="button"
              onClick={() => scrollToSection("nats")}
              className="glass-card glass-card-interactive group rounded-xl border border-border bg-surface-light p-3.5 text-left transition-colors hover:border-primary/40"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-wide text-muted">NATS</p>
                <Icon name="arrow_forward" className="h-3.5 w-3.5 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
              </div>
              <p className={`mt-1 text-lg font-semibold ${natsEnabled ? statusText.success : statusText.warning}`}>
                {natsEnabled ? "Habilitado" : "Desabilitado"}
              </p>
              <p className="text-xs text-muted">Canal de realtime e comunicação</p>
            </button>

            <button
              type="button"
              onClick={() => scrollToSection("storage")}
              className="glass-card glass-card-interactive group rounded-xl border border-border bg-surface-light p-3.5 text-left transition-colors hover:border-primary/40"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-wide text-muted">Object Storage</p>
                <Icon name="arrow_forward" className="h-3.5 w-3.5 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
              </div>
              <p className={`mt-1 text-lg font-semibold ${storageConfigured ? statusText.success : statusText.warning}`}>
                {storageConfigured ? "Configurado" : "Pendente"}
              </p>
              <p className="text-xs text-muted">Endpoint + bucket para anexos</p>
            </button>

            <Link
              to="/settings/scope"
              className="glass-card glass-card-interactive group rounded-xl border border-border bg-surface-light p-3.5 text-left transition-colors hover:border-primary/40"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-wide text-muted">Versão da configuração</p>
                <Icon name="layers" className="h-3.5 w-3.5 text-muted group-hover:text-primary" />
              </div>
              <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                {serverQuery.data?.version ?? "-"}
              </p>
              <p className="text-xs text-muted">Ver sobrescritas Cliente / Site →</p>
            </Link>
          </div>
        </Card>

        {visibleSectionEntries.length === 0 && (
          <Card>
            <div className="flex flex-col items-center justify-center gap-2 py-6 text-center">
              <p className="text-sm font-semibold text-foreground">
                Nenhuma seção corresponde ao filtro atual
              </p>
              <p className="text-xs text-muted">
                Limpe o termo de busca ou o filtro de pendências para exibir todas as seções.
              </p>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setSectionFilter("");
                  setOnlyPendingSections(false);
                }}
              >
                Limpar filtros
              </Button>
            </div>
          </Card>
        )}

        <ConfigHealthCard config={serverQuery.data} />

        {/* Funcionalidades */}
        <Card id="server-config-features" className={`scroll-mt-36 ${isSectionVisible("features") ? "" : "hidden"}`}>
          <CardHeader
            title="Funcionalidades do Sistema"
            subtitle="Ative ou desative módulos globalmente. Clique no card para alternar."
            action={renderSectionAction("features")}
          />
          {!collapsedSections.features && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {featureToggleFields.map((field) => renderBooleanToggleCard(field))}
              </div>
              {featureJsonFields.length > 0 && (
                <div className="mt-3 space-y-3">
                  {featureJsonFields.map((field) =>
                    field.key === SENSORS_SETTINGS_FIELD_KEY ? (
                      <SensorsSettingsEditor
                        key={field.key}
                        value={String(formValues.values?.[field.key] ?? "")}
                        onChange={(nextJson) => {
                          // Mesmo caminho de save das outras seções: marca o
                          // campo como pendente e o saveChanges monta o PATCH.
                          markPending(field.key);
                          setValue(`values.${field.key}` as never, nextJson as never, {
                            shouldDirty: true,
                            shouldTouch: true,
                            shouldValidate: true,
                          });
                        }}
                      />
                    ) : (
                      renderFieldEditor(field)
                    ),
                  )}
                </div>
              )}
              {featureNumberFields.length > 0 && (
                <div className="mt-3 space-y-3">
                  {featureNumberFields.map((field) => renderFieldEditor(field))}
                </div>
              )}
            </>
          )}
        </Card>

        {/* Política de loja */}
        <Card id="server-config-policy" className={`scroll-mt-36 ${isSectionVisible("policy") ? "" : "hidden"}`}>
          <CardHeader
            title="Política da Loja de Aplicativos"
            subtitle="Define quais aplicativos podem ser instalados pelos agentes."
            action={renderSectionAction("policy")}
          />
          {!collapsedSections.policy && (
            <div className="flex items-start gap-3">
              <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tintedIcon.violet}`}>
                <Icon name="storefront" className="h-4 w-4" />
              </div>
              <div className="flex-1 space-y-3">
                {policyFields.map((field) => renderFieldEditor(field))}
              </div>
            </div>
          )}
        </Card>

        {/* Janela de manutenção (reboot/patches) */}
        <Card id="server-config-maintenance" className={`scroll-mt-36 ${isSectionVisible("maintenance") ? "" : "hidden"}`}>
          <CardHeader
            title="Janela de Manutenção (Reboot/Patches)"
            subtitle={
              <>
                Horário em que patches e reboots podem executar, no fuso escolhido (padrão UTC). Fora da janela o agent adia o comando
                (deferred_to_window). Clientes e sites podem ter janela própria. A política de patches
                (escopos, auto-aprovação e reboot) fica em{" "}
                <Link to="/patches/policy" className="font-medium text-primary hover:underline">
                  Patches → Política
                </Link>
                .
              </>
            }
            action={renderSectionAction("maintenance")}
          />
          {!collapsedSections.maintenance && (
            <div className="flex items-start gap-3">
              <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tintedIcon.violet}`}>
                <Icon name="schedule" className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <MaintenanceWindowCard
                  value={String(serverQuery.data?.maintenanceWindowJson ?? "")}
                  onSave={async (json) => {
                    try {
                      await patchMutation.mutateAsync({ maintenanceWindowJson: json });
                      clearPending(["maintenanceWindowJson"]);
                      toast.success("Janela de manutenção salva.");
                      serverQuery.refetch();
                    } catch (error) {
                      toast.error(readApiError(error));
                      throw error;
                    }
                  }}
                />
              </div>
            </div>
          )}
        </Card>

        <div id="server-config-asset-qr" className={`scroll-mt-36 ${isSectionVisible("maintenance") ? "" : "hidden"}`}>
          <AssetQrPublicModeSelector
            scope="server"
            value={
              (String(serverQuery.data?.assetQrPublicMode ?? "AuthenticatedOnly") === "PublicMinimalTicket"
                ? "PublicMinimalTicket"
                : "AuthenticatedOnly") as HierarchicalAssetQrPublicMode
            }
            onChange={async (next) => {
              const mode: AssetQrPublicMode =
                next === "PublicMinimalTicket" ? "PublicMinimalTicket" : "AuthenticatedOnly";
              try {
                await patchMutation.mutateAsync({ assetQrPublicMode: mode });
                clearPending(["assetQrPublicMode"]);
                toast.success("Modo público de QR Code de ativos salvo.");
                serverQuery.refetch();
              } catch (error) {
                toast.error(readApiError(error));
              }
            }}
          />
        </div>

        <div id="server-config-asset-auto-tag" className={`scroll-mt-36 ${isSectionVisible("maintenance") ? "" : "hidden"}`}>
          <AssetAutoTagPolicyCard
            scope="server"
            values={{
              assetAutoTagAgents: Boolean(serverQuery.data?.assetAutoTagAgents),
              assetAutoTagNetworkDevices: Boolean(serverQuery.data?.assetAutoTagNetworkDevices),
              assetTagFormat:
                (String(serverQuery.data?.assetTagFormat ?? "Sequential") === "RandomCode"
                  ? "RandomCode"
                  : "Sequential") as AssetTagFormat,
              assetTagPrefixAgents: String(serverQuery.data?.assetTagPrefixAgents ?? "AGT"),
              assetTagPrefixNetwork: String(serverQuery.data?.assetTagPrefixNetwork ?? "NET"),
              assetOnSourceDeletePolicy: (["Ask", "Retire", "KeepActive", "DeleteAsset"].includes(
                String(serverQuery.data?.assetOnSourceDeletePolicy ?? "Ask"),
              )
                ? String(serverQuery.data?.assetOnSourceDeletePolicy)
                : "Ask") as AssetOnSourceDeletePolicy,
            }}
            onPatch={async (patch) => {
              try {
                await patchMutation.mutateAsync(patch);
                clearPending(Object.keys(patch));
                toast.success("Política de etiquetas automáticas salva.");
                serverQuery.refetch();
              } catch (error) {
                toast.error(readApiError(error));
              }
            }}
          />
        </div>

        <Card id="server-config-mcp" className={`scroll-mt-36 ${isSectionVisible("mcp") ? "" : "hidden"}`}>
          <CardHeader
            title="Tools MCP (Ferramentas de IA)"
            subtitle="A política das ferramentas de IA (MCP) é gerenciada em uma única tela: habilitar/desabilitar por tool e por escopo (Global → Cliente → Site → Agente), com rate limit, timeout e bloqueio de herança."
            action={renderSectionAction("mcp")}
          />
          {!collapsedSections.mcp && (
            <div className="flex items-start gap-3">
              <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tintedIcon.sky}`}>
                <Icon name="verified_user" className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-muted-foreground">
                  Ferramentas executadas no servidor e na máquina do cliente podem ser desabilitadas,
                  limitadas e bloqueadas por escopo. A allowlist enviada ao agent é derivada
                  automaticamente dessas políticas — não existe mais lista manual nesta tela.
                </p>
                <div className="mt-2">
                  <Button size="sm" variant="secondary" onClick={() => navigate("/settings/mcp-tools")}>
                    Abrir Ferramentas de IA (MCP)
                  </Button>
                </div>
              </div>
            </div>
          )}
        </Card>

        {/* Autorização de acesso remoto (desktop) */}
        <Card id="server-config-remoteAccess" className={`scroll-mt-36 ${isSectionVisible("remoteAccess") ? "" : "hidden"}`}>
          <CardHeader
            title="Autorização de Acesso Remoto"
            subtitle="Somente sessões de área de trabalho. Terminal, arquivos, proxy e processos não pedem autorização."
            action={renderSectionAction("remoteAccess")}
          />
          {!collapsedSections.remoteAccess && (
            <div className="flex items-start gap-3">
              <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tintedIcon.emerald}`}>
                <Icon name="verified_user" className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <RemoteAccessConsentSection
                  scope="server"
                  state={remoteConsentState}
                  showInheritance={false}
                  showReset={false}
                  saving={patchMutation.isPending}
                  onChange={(fieldKey, value) => {
                    markPending(fieldKey);
                    setValue(`values.${fieldKey}` as never, value as never, {
                      shouldDirty: true,
                      shouldTouch: true,
                      shouldValidate: true,
                    });
                  }}
                  onToggleInherit={() => undefined}
                  onResetField={() => undefined}
                  onSave={() => void saveRemoteConsentFields()}
                  onDiscard={discardRemoteConsentFields}
                />
              </div>
            </div>
          )}
        </Card>

        {/* Agente */}
        <Card id="server-config-agent" className={`scroll-mt-36 ${isSectionVisible("agent") ? "" : "hidden"}`}>
          <CardHeader
            title="Intervalos e Comportamento do Agente"
            subtitle="Frequência de heartbeat, detecção de offline e coleta de inventário."
            action={renderSectionAction("agent")}
          />
          {!collapsedSections.agent && (
            <div className="flex items-start gap-3">
              <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tintedIcon.emerald}`}>
                <Icon name="schedule" className="h-4 w-4" />
              </div>
              <div className="grid flex-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {agentFields.map((field) => (
                  <div key={field.key}>{renderFieldEditor(field)}</div>
                ))}
              </div>
            </div>
          )}
        </Card>

        {/* Object Storage */}
        <Card id="server-config-storage" className={`scroll-mt-36 ${isSectionVisible("storage") ? "" : "hidden"}`}>
          <CardHeader
            title="Armazenamento de Objetos (S3 / MinIO)"
            subtitle="Configuração do backend S3-compatível usado para arquivos de tickets e outros uploads."
            action={renderSectionAction("storage")}
          />
          {!collapsedSections.storage && (
            <div className="space-y-5">
              {/* Presets rápidos de provedor S3 */}
              <div className="rounded-lg border border-border bg-surface-light p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                    Preset rápido de provedor
                  </p>
                  <Link
                    to="/settings/database-maintenance"
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <Icon name="cleaning_services" className="h-3.5 w-3.5" />
                    Inventário e limpeza do bucket
                  </Link>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[
                    { id: "r2" as const, label: "Cloudflare R2" },
                    { id: "aws" as const, label: "AWS S3" },
                    { id: "minio" as const, label: "MinIO" },
                    { id: "custom" as const, label: "Outro S3" },
                  ].map((preset) => (
                    <Button
                      key={preset.id}
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => applyStoragePreset(preset.id)}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
                {storagePresetHint && (
                  <p className="mt-2 text-[11px] text-muted">{storagePresetHint}</p>
                )}
              </div>

              {storageEndpointIsLoopback && (
                <div className="rounded-lg border border-danger/40 bg-danger/10 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-danger">Endpoint inválido (loopback)</p>
                  <p className="mt-1 text-[11px] text-muted">
                    Não use <strong>localhost/127.0.0.1</strong> aqui: agentes e navegadores não alcançam o loopback do
                    servidor e o anexo falha. Informe o <strong>endpoint HTTPS público</strong> do seu provedor S3 externo
                    (AWS S3, Cloudflare R2, OCI Object Storage ou MinIO externo).
                  </p>
                </div>
              )}
              <div className="space-y-4">
                {/* Conexão — endereço do backend e bucket */}
                <div className="rounded-lg border border-border bg-surface-light p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted">Conexão</p>
                  <p className="mt-1 text-[11px] text-muted">
                    Endereço do servidor S3-compatível, bucket e região onde os arquivos ficam.
                  </p>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="sm:col-span-2">{renderStorageTextField("objectStorageEndpoint")}</div>
                    {renderStorageTextField("objectStorageBucketName")}
                    {renderStorageTextField("objectStorageRegion")}
                  </div>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  {/* Credenciais de acesso */}
                  <div className="rounded-lg border border-border bg-surface-light p-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted">Credenciais</p>
                    <p className="mt-1 text-[11px] text-muted">
                      Chaves de acesso ao bucket. A Secret Key não é retornada pela API — preencha apenas para trocá-la.
                    </p>
                    <div className="mt-3 grid gap-4 sm:grid-cols-2">
                      {renderStorageTextField("objectStorageAccessKey")}
                      {renderStorageTextField("objectStorageSecretKey")}
                    </div>
                  </div>

                  {/* Validade das URLs geradas pelo servidor */}
                  <div className="rounded-lg border border-border bg-surface-light p-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted">URLs assinadas</p>
                    <p className="mt-1 text-[11px] text-muted">
                      Validade dos links temporários gerados pelo servidor para download dos arquivos.
                    </p>
                    <div className="mt-3">{renderStorageTextField("objectStorageUrlTtlHours")}</div>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-border bg-surface-light p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                      CORS do bucket (uploads diretos)
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" size="sm" variant="ghost" onClick={copyCorsPolicy}>
                        <Icon name="content_copy" className="h-3.5 w-3.5" />
                        Copiar JSON
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={runCorsProbe}
                        loading={corsProbeLoading}
                        disabled={savingStorage}
                        title="Executa um PUT direto do navegador no bucket usando a configuração salva"
                      >
                        <Icon name="fact_check" className="h-3.5 w-3.5" />
                        Testar Upload Direto (CORS)
                      </Button>
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] text-muted">
                    Pacotes e anexos grandes vão do <strong>navegador direto para o bucket</strong> (PUT pré-assinado). O bucket precisa de uma regra
                    de CORS com a origem <code>{corsOriginLabel}</code>, métodos <code>PUT</code>, <code>GET</code> e <code>HEAD</code>,
                    headers <code>content-type</code> (ou <code>*</code>) e <code>ETag</code> em <em>ExposeHeaders</em> — sem o ETag exposto o
                    multipart não fecha. Exemplo (Cloudflare R2):
                    <code className="mt-1 block whitespace-pre-wrap break-all">{corsPolicyExample}</code>
                  </p>
                  {corsProbeResult && (
                    <div
                      className={`mt-3 flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
                        corsProbeResult.ok ? statusSurface.success : statusSurface.danger
                      }`}
                    >
                      <Icon
                        name={corsProbeResult.ok ? "check_circle" : "warning"}
                        className="mt-0.5 h-4 w-4 shrink-0"
                      />
                      <span>{corsProbeResult.message}</span>
                    </div>
                  )}
                </div>

              {storageToggleFields.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {storageToggleFields.map((field) => renderBooleanToggleCard(field))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
                <Button size="sm" onClick={saveStorageFields} loading={savingStorage}>
                  <Icon name="save" className="h-3.5 w-3.5" />
                  Salvar
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={testConnection}
                  loading={testStorageMutation.isPending}
                  disabled={savingStorage}
                >
                  <Icon name="cloud" className="h-3.5 w-3.5" />
                  Testar Conexão
                </Button>
              </div>

              {testResult && (
                <div
                  className={`flex items-start gap-3 rounded-lg border p-3 text-sm ${
                    testResult.success ? statusSurface.success : statusSurface.danger
                  }`}
                >
                  {testResult.success ? (
                    <>
                      <Icon name="check_circle" className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <span>Conexão OK — {testResult.latencyMs}ms</span>
                        {testResult.draftTested && (
                          <p className="mt-0.5 text-xs opacity-90">
                            Testado com os valores preenchidos na tela — clique em <strong>Salvar</strong> para aplicar.
                          </p>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <Icon name="cancel" className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-medium">
                          {!testResult.configurationValid
                            ? "Configuração inválida"
                            : !testResult.bucketReachable
                              ? "Bucket inacessível"
                              : "Falha na conexão"}
                        </p>
                        <p className="mt-1 text-xs">
                          Configuração válida: {testResult.configurationValid ? "sim" : "não"} · Bucket acessível: {testResult.bucketReachable ? "sim" : "não"}
                        </p>
                        <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs">
                          {testResult.errors.map((e, i) => (
                            <li key={i}>{e}</li>
                          ))}
                        </ul>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>

        {/* NATS */}
        <Card id="server-config-nats" className={`scroll-mt-36 ${isSectionVisible("nats") ? "" : "hidden"}`}>
          <CardHeader
            title="Servidor NATS"
            subtitle="Configuração exclusiva do servidor. Informe apenas host/IP; porta 4222 é fixa."
            action={renderSectionAction("nats")}
          />
          {!collapsedSections.nats && (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                {natsFields.map((field) => renderNatsFieldEditor(field))}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
                <Button size="sm" onClick={saveNatsFields} loading={savingNats}>
                  <Icon name="save" className="h-3.5 w-3.5" />
                  Salvar
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={testNatsConnection}
                  loading={testNatsMutation.isPending}
                  disabled={savingNats}
                >
                  <Icon name="wifi" className="h-3.5 w-3.5" />
                  Testar Conexão
                </Button>
              </div>

              {natsTestResult && (
                <div
                  className={`flex items-start gap-3 rounded-lg border p-3 text-sm ${
                    natsTestResult.ok ? statusSurface.success : statusSurface.danger
                  }`}
                >
                  {natsTestResult.ok ? (
                    <>
                      <Icon name="check_circle" className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p>
                          Conexão OK{typeof natsTestResult.latencyMs === "number" ? ` — ${natsTestResult.latencyMs}ms` : ""}
                        </p>
                        <p className="mt-1 text-xs">Host testado: {natsTestResult.host}</p>
                      </div>
                    </>
                  ) : (
                    <>
                      <Icon name="cancel" className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-medium">Falha na conexão</p>
                        <p className="mt-1 text-xs">Host testado: {natsTestResult.host}</p>
                        {natsTestResult.errors.length > 0 && (
                          <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs">
                            {natsTestResult.errors.map((e, i) => (
                              <li key={i}>{e}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className={`rounded-lg border p-4 text-sm ${statusSurface.warning}`}>
                <p className="font-medium">Geração de Account Key fora do escopo atual da API</p>
                <p className="mt-1 text-xs opacity-80">
                  O OpenAPI publicado não expõe endpoint de geração de account seed/xKey. Esta tela segue apenas os endpoints documentados para configuração e teste de conectividade.
                </p>
              </div>
            </div>
          )}
        </Card>

        {/* Anexos de Tickets */}
        <div id="server-config-attachments" className={`scroll-mt-36 ${isSectionVisible("attachments") ? "" : "hidden"}`}>
        <TicketAttachmentSettingsCard
          collapsed={collapsedSections.attachments}
          onToggleCollapse={() => toggleSection("attachments")}
        />
        </div>

        {/* E-mail (SMTP) */}
        <div id="server-config-email" className={`scroll-mt-36 ${isSectionVisible("email") ? "" : "hidden"}`}>
          {!collapsedSections.email && (
            <EmailSettingsCard
              mode="server"
              origin="Server"
              settings={parseEmailSettings(
                typeof serverRaw.emailSettingsJson === "string" ? serverRaw.emailSettingsJson : null,
              )}
              scalars={emailScalars}
              passwordConfigured={Boolean(serverRaw.emailPasswordConfigured)}
              usernameConfigured={Boolean(serverRaw.emailUsernameConfigured)}
              saving={patchMutation.isPending}
              onSave={async (payload) => {
                await saveEmailSettings(payload);
              }}
            />
          )}
        </div>

        {/* Configurações avançadas */}
        <Card id="server-config-advanced" className={`scroll-mt-36 ${isSectionVisible("advanced") ? "" : "hidden"}`}>
          <CardHeader
            title="Configurações Avançadas"
            subtitle="IA, auto-update e governança de herança. Branding permanece em /settings/branding."
            action={renderSectionAction("advanced")}
          />
          {!collapsedSections.advanced && (
            <div className="space-y-6">
              <div className={`rounded-lg border p-3 text-xs ${statusSurface.info}`}>
                Apenas o campo de branding foi separado para a tela dedicada. IA e auto-update continuam editáveis aqui.
              </div>

              {advancedFields.length === 0 && (
                <div className="rounded-lg border border-border bg-surface-light p-3 text-sm text-muted-foreground">
                  Nenhum campo adicional de governança disponível neste momento.
                </div>
              )}

              {advancedFields.map((field) => {
                // Processamento em segundo plano usa card dedicado
                if (field.key === "backgroundProcessingSettingsJson") {
                  return (
                    <div key={field.key} className="flex items-start gap-3">
                      <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tintedIcon.emerald}`}>
                        <Icon name="monitoring" className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <BackgroundProcessingCard
                          mode="global"
                          settings={parseBackgroundProcessingSettings(
                            serverQuery.data?.backgroundProcessingSettingsJson,
                          )}
                          onSave={async (json) => {
                            await patchMutation.mutateAsync({ backgroundProcessingSettingsJson: json });
                            clearPending(["backgroundProcessingSettingsJson"]);
                            toast.success("Processamento em segundo plano salvo.");
                            serverQuery.refetch();
                          }}
                          saving={patchMutation.isPending}
                        />
                      </div>
                    </div>
                  );
                }

                // Campos bloqueados usam editor com checkboxes + prévia de impacto
                if (field.key === "lockedFieldsJson") {
                  return (
                    <div key={field.key} className="flex items-start gap-3">
                      <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tintedIcon.red}`}>
                        <Icon name="lock" className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <LockedFieldsEditor
                          value={String(formValues.values?.[field.key] ?? "[]")}
                          fields={serverEditableFields.filter((candidate) => candidate.key !== field.key)}
                          disabled={patchMutation.isPending}
                          onChange={(next) => {
                            markPending(field.key);
                            setValue(`values.${field.key}` as never, next as never, {
                              shouldDirty: true,
                              shouldValidate: true,
                            });
                          }}
                        />
                      </div>
                    </div>
                  );
                }

                // IA usa componente dedicado
                if (field.key === "aiIntegrationSettingsJson") {
                  return (
                    <div key={field.key} className="flex items-start gap-3">
                      <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tintedIcon.purple}`}>
                        <Icon name="smart_toy" className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <AiIntegrationCard
                          aiSettings={parseAIIntegrationSettings(serverQuery.data?.aiIntegrationSettingsJson)}
                          onSave={async (json) => {
                            await patchMutation.mutateAsync({ aiIntegrationSettingsJson: json });
                            clearPending(["aiIntegrationSettingsJson"]);
                            toast.success("Configuração de IA salva.");
                            serverQuery.refetch();
                          }}
                          saving={patchMutation.isPending}
                        />
                      </div>
                    </div>
                  );
                }
                const icons: Record<string, React.ReactNode> = {
                  aiIntegrationSettingsJson: <Icon name="smart_toy" className="h-4 w-4" />,
                  lockedFieldsJson: <Icon name="lock" className="h-4 w-4" />,
                };
                const colors: Record<string, string> = {
                  aiIntegrationSettingsJson: tintedIcon.purple,
                  lockedFieldsJson: tintedIcon.red,
                };
                return (
                  <div key={field.key} className="flex items-start gap-3">
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        colors[field.key] ?? "bg-surface-light text-muted"
                      }`}
                    >
                      {icons[field.key] ?? <Icon name="layers" className="h-4 w-4" />}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      {field.description && (
                        <p className="text-xs text-muted">{field.description}</p>
                      )}
                      {renderFieldEditor(field)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Modal de confirmação de reset */}
      <Modal
        open={confirmReset}
        onClose={() => {
          setResetConfirmText("");
          setConfirmReset(false);
        }}
        title="Restaurar configurações padrão?"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-red-500/20 bg-red-500/10 p-3">
            <Icon name="warning" className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
            <p className="text-sm text-red-700 dark:text-red-300">
              Esta ação irá apagar todas as configurações personalizadas do servidor e restaurar
              os valores padrão do sistema. A operação não pode ser desfeita.
            </p>
          </div>
          <Input
            label='Digite "RESET" para confirmar'
            value={resetConfirmText}
            onChange={(event) => setResetConfirmText(event.target.value)}
            placeholder="RESET"
            autoComplete="off"
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setResetConfirmText("");
                setConfirmReset(false);
              }}
            >
              Cancelar
            </Button>
            <Button
              variant="danger"
              onClick={resetServer}
              loading={resetMutation.isPending}
              disabled={resetConfirmText.trim().toUpperCase() !== "RESET"}
            >
              <Icon name="restart_alt" className="h-3.5 w-3.5" />
              Confirmar reset
            </Button>
          </div>
        </div>
      </Modal>

        {/* Barra fixa: mantém salvar/descartar visíveis mesmo rolando a página */}
        {pendingKeys.size > 0 && (
          <div className="sticky bottom-3 z-30 flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-surface/95 px-4 py-2.5 shadow-lg backdrop-blur">
            <span className="text-sm text-foreground">
              <strong className="tabular-nums">{pendingKeys.size}</strong> alteração(ões) não salva(s)
            </span>
            <button
              type="button"
              onClick={() => setConfirmSave(true)}
              className="text-xs text-primary underline-offset-2 hover:underline"
            >
              revisar alterações
            </button>
            <div className="ml-auto flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={discardChanges}>
                Descartar
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setConfirmSave(true)}>
                <Icon name="save" className="h-3.5 w-3.5" aria-hidden="true" />
                Salvar alterações
              </Button>
            </div>
          </div>
        )}

      {/* Modal de confirmação de alterações pendentes (diff antes → depois) */}
      <Modal
        open={confirmSave}
        onClose={() => setConfirmSave(false)}
        title="Confirmar alterações"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <p className="text-sm text-muted">
            {pendingChanges.length} campo(s) serão alterados no servidor e herdados por clientes e sites.
          </p>
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {pendingChanges.map((change) => (
              <div key={change.fieldKey} className="rounded-lg border border-border bg-surface-light p-3 text-xs">
                <p className="font-medium text-foreground">
                  {change.label} <span className="font-mono text-muted">{change.fieldKey}</span>
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <div>
                    <p className="text-muted">Antes</p>
                    <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-background/40 p-2 font-mono text-[11px] text-muted-foreground">
                      {truncateValue(change.before)}
                    </pre>
                  </div>
                  <div>
                    <p className="text-muted">Depois</p>
                    <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-emerald-500/20 bg-emerald-500/5 p-2 font-mono text-[11px] text-foreground">
                      {truncateValue(change.after)}
                    </pre>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmSave(false)}>
              Cancelar
            </Button>
            <Button
              onClick={async () => {
                setConfirmSave(false);
                await saveChanges();
              }}
              loading={patchMutation.isPending}
            >
              <Icon name="save" className="h-3.5 w-3.5" />
              Confirmar e salvar
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal de importação */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Importar configuração"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Cole o JSON exportado de outro ambiente. Segredos não são importados nem sobrescritos.
          </p>
          <textarea
            value={importText}
            onChange={(event) => {
              setImportText(event.target.value);
              setImportPreview(null);
            }}
            rows={10}
            aria-label="JSON de configuração para importar"
            placeholder='{ "settings": { "discoveryEnabled": true } }'
            className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 font-mono text-xs text-foreground outline-none focus:border-primary/50"
          />
          <div aria-live="polite">
            {importPreview && (
              <div className={`rounded-lg border p-3 text-xs ${statusSurface.info}`}>
                <p className="font-medium">{importPreview.applied.length} campo(s) serão aplicados.</p>
                {importPreview.unknown.length > 0 && (
                  <p className={`mt-1 ${statusText.warning}`}>
                    Campos desconhecidos (bloquearão a importação): {importPreview.unknown.join(", ")}
                  </p>
                )}
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setImportOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="secondary"
              onClick={handleValidateImport}
              loading={importMutation.isPending}
              disabled={!importText.trim()}
            >
              Validar
            </Button>
            <Button
              onClick={handleImport}
              loading={importMutation.isPending}
              disabled={!importText.trim()}
            >
              <Icon name="upload" className="h-3.5 w-3.5" />
              Importar
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

function truncateValue(value: string, max = 600): string {
  if (!value) return "—";
  if (value.length <= max) return value;
  return `${value.slice(0, max)}… (${value.length} caracteres)`;
}

/** Nunca exibir segredos no diff de confirmação. */
function describePendingValue(fieldKey: string, value: string): string {
  if (fieldKey === "objectStorageSecretKey") {
    return value ? "•••••••• (novo valor)" : "—";
  }
  return value;
}

function readApiError(error: unknown): string {
  if (error instanceof ApiError) {
    return `${error.status}: ${error.message}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Erro inesperado";
}

// ── Ticket Attachment Settings Card ────────────────────────────────────────────

const ALLOWED_TYPES_DEFAULT = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];

const DEFAULT_BLOCKED_TYPES = [
  "application/x-msdownload",
  "application/vnd.microsoft.portable-executable",
  "application/x-msi",
  "application/x-dosexec",
  "application/x-msdos-program",
  "application/x-sh",
  "application/x-bat",
  "application/x-csh",
  "text/javascript",
  "application/javascript",
  "text/html",
  "image/svg+xml",
];

// Presets AGRUPADOS por categoria. A lista salva (allowlist ou blocklist) é única
// e vale para conversas e repositório do chamado; o agrupamento é apenas de UI.
const MIME_PRESET_GROUPS: {
  title: string;
  presets: { label: string; value: string }[];
}[] = [
  {
    title: "Imagens",
    presets: [
      { label: "JPEG", value: "image/jpeg" },
      { label: "PNG", value: "image/png" },
      { label: "WebP", value: "image/webp" },
      { label: "GIF", value: "image/gif" },
      { label: "BMP", value: "image/bmp" },
      { label: "TIFF", value: "image/tiff" },
      { label: "SVG", value: "image/svg+xml" },
      { label: "HEIC", value: "image/heic" },
      { label: "AVIF", value: "image/avif" },
      { label: "ICO", value: "image/x-icon" },
    ],
  },
  {
    title: "Vídeos",
    presets: [
      { label: "MP4", value: "video/mp4" },
      { label: "WebM", value: "video/webm" },
      { label: "MOV", value: "video/quicktime" },
      { label: "MKV", value: "video/x-matroska" },
      { label: "AVI", value: "video/x-msvideo" },
      { label: "WMV", value: "video/x-ms-wmv" },
      { label: "3GP", value: "video/3gpp" },
      { label: "OGG Vídeo", value: "video/ogg" },
    ],
  },
  {
    title: "Áudio",
    presets: [
      { label: "MP3", value: "audio/mpeg" },
      { label: "WAV", value: "audio/wav" },
      { label: "OGG", value: "audio/ogg" },
      { label: "M4A / MP4", value: "audio/mp4" },
      { label: "WebM Áudio", value: "audio/webm" },
      { label: "AAC", value: "audio/aac" },
      { label: "FLAC", value: "audio/flac" },
    ],
  },
  {
    title: "Office e documentos",
    presets: [
      { label: "PDF", value: "application/pdf" },
      { label: "Word (DOC)", value: "application/msword" },
      {
        label: "Word (DOCX)",
        value:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      },
      { label: "Excel (XLS)", value: "application/vnd.ms-excel" },
      {
        label: "Excel (XLSX)",
        value:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
      { label: "PowerPoint (PPT)", value: "application/vnd.ms-powerpoint" },
      {
        label: "PowerPoint (PPTX)",
        value:
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      },
      { label: "ODT", value: "application/vnd.oasis.opendocument.text" },
      {
        label: "ODS",
        value: "application/vnd.oasis.opendocument.spreadsheet",
      },
      {
        label: "ODP",
        value: "application/vnd.oasis.opendocument.presentation",
      },
      { label: "RTF", value: "application/rtf" },
      { label: "Texto", value: "text/plain" },
      { label: "CSV", value: "text/csv" },
      { label: "Markdown", value: "text/markdown" },
      { label: "JSON", value: "application/json" },
      { label: "XML", value: "application/xml" },
      { label: "YAML", value: "application/x-yaml" },
      { label: "E-mail (EML)", value: "message/rfc822" },
      { label: "Outlook (MSG)", value: "application/vnd.ms-outlook" },
    ],
  },
  {
    title: "Logs, código e web",
    presets: [
      { label: "HTML", value: "text/html" },
      { label: "CSS", value: "text/css" },
      { label: "JS (application)", value: "application/javascript" },
      { label: "JS (text)", value: "text/javascript" },
      { label: "SQL", value: "application/sql" },
      { label: "Shell (.sh)", value: "application/x-sh" },
      { label: "Batch (.bat)", value: "application/x-bat" },
      { label: "PowerShell (.ps1)", value: "text/x-powershell" },
      { label: "Certificado CRT/CER", value: "application/x-x509-ca-cert" },
      { label: "PKCS#12 (.pfx/.p12)", value: "application/x-pkcs12" },
    ],
  },
  {
    title: "Compactados",
    presets: [
      { label: "ZIP", value: "application/zip" },
      { label: "7-Zip", value: "application/x-7z-compressed" },
      { label: "RAR", value: "application/x-rar-compressed" },
      { label: "TAR", value: "application/x-tar" },
      { label: "GZIP", value: "application/gzip" },
      { label: "BZIP2", value: "application/x-bzip2" },
      { label: "XZ", value: "application/x-xz" },
      { label: "ISO", value: "application/x-iso9660-image" },
    ],
  },
  {
    title: "Executáveis e binários",
    presets: [
      { label: "Binário", value: "application/octet-stream" },
      { label: "Executável Windows", value: "application/x-msdownload" },
      {
        label: "PE (Windows)",
        value: "application/vnd.microsoft.portable-executable",
      },
      { label: "MSI", value: "application/x-msi" },
      { label: "DOS / EXE", value: "application/x-dosexec" },
      { label: "APK (Android)", value: "application/vnd.android.package-archive" },
      { label: "DMG (macOS)", value: "application/x-apple-diskimage" },
      { label: "DEB (Linux)", value: "application/vnd.debian.binary-package" },
      { label: "RPM (Linux)", value: "application/x-rpm" },
    ],
  },
];

/** Todos os valores de preset (achatado) — usado p/ separar chips customizados. */
const MIME_PRESET_VALUES = MIME_PRESET_GROUPS.flatMap((group) =>
  group.presets.map((preset) => preset.value),
);

const MIME_TYPE_REGEX = /^[a-z]+\/[a-z0-9!#$&\-^_.+]+$/i;
const BYTES_PER_MB = 1024 * 1024;
const BYTES_PER_GB = 1024 * 1024 * 1024;
const DEFAULT_MAX_LARGE_FILE_SIZE_BYTES = 2147483648; // 2 GB
const MAX_LARGE_FILE_SIZE_BYTES = 10 * BYTES_PER_GB;
const MIN_LARGE_FILE_SIZE_BYTES = BYTES_PER_GB / 10; // 0,1 GB

interface TicketAttachmentSettingsCardProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export function TicketAttachmentSettingsCard({
  collapsed,
  onToggleCollapse,
}: TicketAttachmentSettingsCardProps) {
  const query = useTicketAttachmentSettings();
  const mutation = useUpdateTicketAttachmentSettings();

  const [form, setForm] = useState<TicketAttachmentSettings>({
    enabled: true,
    filterMode: "allowlist",
    maxFileSizeBytes: 10485760,
    maxLargeFileSizeBytes: DEFAULT_MAX_LARGE_FILE_SIZE_BYTES,
    allowedContentTypes: ALLOWED_TYPES_DEFAULT,
    blockedContentTypes: [],
    presignedUploadUrlTtlMinutes: 15,
  });
  const [customTypeInput, setCustomTypeInput] = useState("");
  const [customTypeError, setCustomTypeError] = useState("");
  const [typesError, setTypesError] = useState("");
  const [loaded, setLoaded] = useState(false);

  const isDenylist = form.filterMode === "denylist";
  const activeTypeList = isDenylist
    ? (form.blockedContentTypes ?? [])
    : form.allowedContentTypes;
  const activeChipStyle = isDenylist
    ? "border-rose-500/50 bg-rose-500/15 text-rose-600 dark:text-rose-300"
    : chipActive;

  const collapseButton = (
    <button
      type="button"
      onClick={onToggleCollapse}
      className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-light px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
    >
      {collapsed ? "Expandir" : "Recolher"}
      {collapsed ? <Icon name="expand_more" className="h-3.5 w-3.5" /> : <Icon name="expand_less" className="h-3.5 w-3.5" />}
    </button>
  );

  useEffect(() => {
    if (query.data && !loaded) {
      // Defensivo: servidores anteriores ao campo novo não o devolvem; o
      // default de 2 GB evita input vazio/NaN.
      setForm({
        ...query.data,
        filterMode: query.data.filterMode ?? "allowlist",
        blockedContentTypes: query.data.blockedContentTypes ?? [],
        maxLargeFileSizeBytes:
          query.data.maxLargeFileSizeBytes ?? DEFAULT_MAX_LARGE_FILE_SIZE_BYTES,
      });
      setLoaded(true);
    }
  }, [query.data, loaded]);

  const setFilterMode = (mode: "allowlist" | "denylist") => {
    setTypesError("");
    setCustomTypeError("");
    setForm((f) => {
      const nextBlocked =
        mode === "denylist" && (f.blockedContentTypes ?? []).length === 0
          ? [...DEFAULT_BLOCKED_TYPES]
          : (f.blockedContentTypes ?? []);
      return {
        ...f,
        filterMode: mode,
        blockedContentTypes: nextBlocked,
      };
    });
  };

  const updateActiveList = (updater: (current: string[]) => string[]) => {
    setTypesError("");
    setForm((f) => {
      if (f.filterMode === "denylist") {
        return {
          ...f,
          blockedContentTypes: updater(f.blockedContentTypes ?? []),
        };
      }
      return {
        ...f,
        allowedContentTypes: updater(f.allowedContentTypes),
      };
    });
  };

  const toggleType = (mime: string) => {
    updateActiveList((current) =>
      current.includes(mime)
        ? current.filter((t) => t !== mime)
        : [...current, mime],
    );
  };

  /** Liga todos os presets de um grupo (sem duplicar). */
  const selectGroup = (values: string[]) => {
    updateActiveList((current) => Array.from(new Set([...current, ...values])));
  };

  /** Desliga todos os presets de um grupo (mantém tipos customizados). */
  const clearGroup = (values: string[]) => {
    updateActiveList((current) =>
      current.filter((type) => !values.includes(type)),
    );
  };

  const addCustomType = () => {
    const val = customTypeInput.trim().toLowerCase();
    if (!val) return;
    if (!MIME_TYPE_REGEX.test(val)) {
      setCustomTypeError("Formato inválido. Use o padrão tipo/subtipo (ex.: image/svg+xml).");
      return;
    }
    if (activeTypeList.includes(val)) {
      setCustomTypeError("Este tipo já está na lista.");
      return;
    }
    setCustomTypeError("");
    setTypesError("");
    updateActiveList((current) => [...current, val]);
    setCustomTypeInput("");
  };

  const set = <K extends keyof TicketAttachmentSettings>(
    key: K,
    value: TicketAttachmentSettings[K],
  ) => setForm((f) => ({ ...f, [key]: value }));

  const handleSave = async () => {
    let hasError = false;

    if (!isDenylist && form.allowedContentTypes.length === 0) {
      setTypesError("Selecione ao menos um tipo de conteúdo permitido.");
      hasError = true;
    } else {
      setTypesError("");
    }

    const maxBytes = Number(form.maxFileSizeBytes);
    if (isNaN(maxBytes) || maxBytes < BYTES_PER_MB || maxBytes > 1073741824) {
      toast.error("Tamanho máximo (conversas) deve estar entre 1 MB e 1024 MB.");
      hasError = true;
    }

    const maxLargeBytes = Number(form.maxLargeFileSizeBytes);
    if (
      isNaN(maxLargeBytes) ||
      maxLargeBytes < MIN_LARGE_FILE_SIZE_BYTES ||
      maxLargeBytes > MAX_LARGE_FILE_SIZE_BYTES
    ) {
      toast.error(
        "Tamanho máximo de anexos grandes deve estar entre 0,1 GB e 10 GB.",
      );
      hasError = true;
    } else if (maxLargeBytes < maxBytes) {
      toast.error(
        "O limite de anexos grandes do chamado deve ser maior ou igual ao limite das conversas.",
      );
      hasError = true;
    }

    const ttl = Number(form.presignedUploadUrlTtlMinutes);
    if (isNaN(ttl) || ttl < 1 || ttl > 120) {
      toast.error("TTL da URL deve estar entre 1 e 120 minutos.");
      hasError = true;
    }

    if (hasError) return;

    try {
      await mutation.mutateAsync({
        ...form,
        filterMode: form.filterMode ?? "allowlist",
        blockedContentTypes: form.blockedContentTypes ?? [],
        maxFileSizeBytes: maxBytes,
        maxLargeFileSizeBytes: maxLargeBytes,
        presignedUploadUrlTtlMinutes: ttl,
      });
      toast.success("Configurações de anexos salvas.");
    } catch (err) {
      toast.error(readApiError(err));
    }
  };

  if (query.isLoading) {
    return (
      <Card>
        <CardHeader
          title="Anexos de Tickets"
          subtitle="Controla o upload de arquivos via URL pré-assinada (S3). Requer Object Storage configurado."
          action={collapseButton}
        />
        {!collapsed && (
          <div className="py-2 text-sm text-muted">Carregando configurações de anexos…</div>
        )}
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        title="Anexos de Tickets"
        subtitle="Controla o upload de arquivos via URL pré-assinada (S3). Requer Object Storage configurado."
        action={collapseButton}
      />
      {!collapsed && <div className="space-y-5">
        {/* Enable toggle */}
        <button
          type="button"
          onClick={() => set("enabled", !form.enabled)}
          className={`group relative flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-all ${
            form.enabled ? `${selectedSurface} hover:border-sky-500/50` : unselectedSurface
          }`}
        >
          <div
            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
              form.enabled ? selectedIcon : unselectedIcon
            }`}
          >
            <Icon name="layers" className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className={`text-sm font-medium ${form.enabled ? "text-foreground" : "text-muted"}`}>
              Upload de Anexos Habilitado
            </p>
            <p className="mt-0.5 text-xs text-muted">
              Permite que usuários anexem arquivos aos tickets via upload direto ao storage.
            </p>
          </div>
          <div
            className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${
              form.enabled ? "bg-sky-500" : "bg-surface-hover"
            }`}
          >
            <span
              className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                form.enabled ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </div>
        </button>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="max-file-size-mb" className="block text-sm font-medium text-muted-foreground">
              Tamanho máximo por arquivo (MB)
            </label>
            <input
              id="max-file-size-mb"
              type="number"
              min={1}
              max={1024}
              step={1}
              value={Math.max(1, Math.round(form.maxFileSizeBytes / BYTES_PER_MB))}
              onChange={(e) => {
                const mb = Number(e.target.value);
                set("maxFileSizeBytes", Number.isFinite(mb) ? Math.round(mb * BYTES_PER_MB) : 0);
              }}
              className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-primary/50 focus:ring-1 focus:ring-primary/30"
            />
            <p className="text-xs text-muted">
              Conversas, IA e comentários. Valor salvo:{" "}
              {form.maxFileSizeBytes.toLocaleString("pt-BR")} bytes (máx. 1024 MB)
            </p>
          </div>

          <div className="space-y-1">
            <label htmlFor="max-large-file-size-gb" className="block text-sm font-medium text-muted-foreground">
              Anexos grandes do chamado (GB)
            </label>
            <input
              id="max-large-file-size-gb"
              type="number"
              min={0.1}
              max={10}
              step={0.1}
              value={
                Math.round(
                  (form.maxLargeFileSizeBytes / BYTES_PER_GB) * 10,
                ) / 10
              }
              onChange={(e) => {
                const gb = Number(e.target.value);
                set(
                  "maxLargeFileSizeBytes",
                  Number.isFinite(gb) ? Math.round(gb * BYTES_PER_GB) : 0,
                );
              }}
              className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-primary/50 focus:ring-1 focus:ring-primary/30"
            />
            <p className="text-xs text-muted">
              Aba Anexos/repositório do chamado. Valor salvo:{" "}
              {form.maxLargeFileSizeBytes.toLocaleString("pt-BR")} bytes (máx. 10 GB;
              deve ser ≥ limite das conversas)
            </p>
          </div>

          <div className="space-y-1">
            <label htmlFor="presigned-ttl-minutes" className="block text-sm font-medium text-muted-foreground">
              TTL da URL pré-assinada (minutos)
            </label>
            <input
              id="presigned-ttl-minutes"
              type="number"
              min={1}
              max={120}
              value={form.presignedUploadUrlTtlMinutes}
              onChange={(e) => set("presignedUploadUrlTtlMinutes", Number(e.target.value))}
              className="w-full rounded-lg border border-border bg-surface-light px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-primary/50 focus:ring-1 focus:ring-primary/30"
            />
            <p className="text-xs text-muted">Entre 1 e 120 minutos.</p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="space-y-2">
            <span className="block text-sm font-medium text-muted-foreground">
              Modo de filtragem de tipos
            </span>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setFilterMode("allowlist")}
                className={`rounded-xl border p-3 text-left transition-all ${
                  !isDenylist
                    ? `${selectedSurface} hover:border-sky-500/50`
                    : unselectedSurface
                }`}
              >
                <p className={`text-xs font-semibold ${!isDenylist ? "text-foreground" : "text-muted"}`}>
                  Permitir apenas selecionados (Allowlist)
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Somente os formatos marcados abaixo poderão ser anexados.
                </p>
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("denylist")}
                className={`rounded-xl border p-3 text-left transition-all ${
                  isDenylist
                    ? "border-rose-500/40 bg-rose-500/10 hover:border-rose-500/60"
                    : unselectedSurface
                }`}
              >
                <p className={`text-xs font-semibold ${isDenylist ? "text-foreground" : "text-muted"}`}>
                  Permitir tudo, exceto bloqueados (Blocklist)
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Libera qualquer arquivo (vídeos, logs, gravações) e bloqueia apenas os tipos marcados.
                </p>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <label htmlFor="custom-mime-type" className="block text-sm font-medium text-muted-foreground">
                {isDenylist ? "Tipos de conteúdo bloqueados" : "Tipos de conteúdo permitidos"}
              </label>
              <p className="mt-0.5 text-xs text-muted">
                {isDenylist
                  ? "Blocklist única: tudo é permitido em comentários, chats e repositório, exceto os tipos destacados em vermelho (o chat de IA continua restrito a imagens não bloqueadas)."
                  : "Allowlist única: vale para comentários, chat do chamado, chat de suporte e chat de IA/LLM, além do repositório de anexos do chamado. Clique nos tipos para adicionar/remover; os ativos ficam destacados."}
              </p>
            </div>
            {isDenylist && (
              <button
                type="button"
                onClick={() => {
                  setTypesError("");
                  setForm((f) => ({ ...f, blockedContentTypes: [...DEFAULT_BLOCKED_TYPES] }));
                }}
                className="shrink-0 text-xs text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
              >
                Restaurar bloqueios recomendados
              </button>
            )}
          </div>

          {/* Presets agrupados por categoria */}
          <div className="space-y-3">
            {MIME_PRESET_GROUPS.map((group) => {
              const groupValues = group.presets.map((preset) => preset.value);
              const activeCount = groupValues.filter((value) =>
                activeTypeList.includes(value),
              ).length;
              return (
                <div
                  key={group.title}
                  className="rounded-xl border border-border/70 bg-surface-light/40 p-3"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-muted-foreground">
                      {group.title}{" "}
                      <span className="font-normal text-muted">
                        ({activeCount}/{groupValues.length})
                      </span>
                    </p>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        aria-label={`Selecionar todos de ${group.title}`}
                        onClick={() => selectGroup(groupValues)}
                        className="text-xs text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
                      >
                        Selecionar todos
                      </button>
                      <button
                        type="button"
                        aria-label={`Limpar ${group.title}`}
                        onClick={() => clearGroup(groupValues)}
                        className="text-xs text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
                      >
                        Limpar
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {group.presets.map((preset) => {
                      const active = activeTypeList.includes(preset.value);
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          title={preset.value}
                          onClick={() => toggleType(preset.value)}
                          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                            active
                              ? activeChipStyle
                              : "border-border bg-surface-hover text-muted hover:border-border-strong hover:text-muted-foreground"
                          }`}
                        >
                          {active && (
                            <svg
                              className="h-2.5 w-2.5"
                              viewBox="0 0 10 10"
                              fill="currentColor"
                            >
                              <circle cx="5" cy="5" r="5" />
                            </svg>
                          )}
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active custom types (chips com remoção) */}
          {activeTypeList.filter(
            (t) => !MIME_PRESET_VALUES.includes(t),
          ).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {activeTypeList
                .filter((t) => !MIME_PRESET_VALUES.includes(t))
                .map((mime) => (
                  <span
                    key={mime}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                      isDenylist ? activeChipStyle : chipCustom
                    }`}
                  >
                    {mime}
                    <button
                      type="button"
                      aria-label={`Remover ${mime}`}
                      onClick={() => toggleType(mime)}
                      className="ml-0.5 rounded-full p-0.5 hover:bg-violet-500/30"
                    >
                      <svg
                        className="h-3 w-3"
                        viewBox="0 0 12 12"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <line x1="2" y1="2" x2="10" y2="10" />
                        <line x1="10" y1="2" x2="2" y2="10" />
                      </svg>
                    </button>
                  </span>
                ))}
            </div>
          )}

          {/* Resumo de todos os tipos ativos */}
          {activeTypeList.length > 0 && (
            <p className="text-xs text-muted">
              {isDenylist ? "Bloqueados" : "Ativos"} ({activeTypeList.length}):{" "}
              {activeTypeList.join(", ")}
            </p>
          )}
          {isDenylist && activeTypeList.length === 0 && (
            <p className="text-xs text-muted">
              Nenhum tipo bloqueado: todos os formatos são permitidos.
            </p>
          )}

          {/* Input para tipo customizado */}
          <div className="flex gap-2">
            <input
              id="custom-mime-type"
              type="text"
              value={customTypeInput}
              onChange={(e) => {
                setCustomTypeInput(e.target.value);
                setCustomTypeError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustomType();
                }
              }}
              placeholder="Outro MIME type (ex.: image/svg+xml)"
              className={`flex-1 rounded-lg border bg-surface-light px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted focus:ring-1 ${
                customTypeError
                  ? "border-danger/50 focus:border-danger/70 focus:ring-danger/20"
                  : "border-border focus:border-primary/50 focus:ring-primary/30"
              }`}
            />
            <Button size="sm" variant="ghost" onClick={addCustomType} type="button">
              Adicionar
            </Button>
          </div>
          {customTypeError && <p className="text-xs text-danger">{customTypeError}</p>}
          {typesError && <p className="text-xs text-danger">{typesError}</p>}
        </div>

        <div className="flex justify-end">
          <Button size="sm" onClick={handleSave} loading={mutation.isPending}>
            <Icon name="save" className="h-3.5 w-3.5" />
            Salvar Configurações de Anexos
          </Button>
        </div>
      </div>}
    </Card>
  );
}
