import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Button, Icon, Input, Loading, Modal, Select, TextArea } from "@/components/ui";
import { AppApprovalScopeType, AutomationScriptType } from "@/api/types";
import { describeSensorsError } from "@/api/sensors";
import type {
  AutoTicketImpact,
  SensorAutoTicketPolicy,
  SensorChannel,
  SensorChannelCatalog,
  SensorChannelUnit,
  SensorComparison,
  SensorDefinition,
  SensorItem,
  SensorSeverity,
  SensorTargetOs,
  SensorType,
  SensorUpsertRequest,
} from "@/api";
import { useSensorChannelCatalog, useSensorDefinitions } from "@/hooks/useSensors";
import { useAutomationScripts } from "@/hooks/useAutomation";
import { useClients } from "@/hooks/useClients";
import { useSites } from "@/hooks/useSites";
import {
  SENSOR_COMPARISON_LABELS,
  SENSOR_COMPARISON_OPTIONS,
  SENSOR_SEVERITY_OPTIONS,
  SENSOR_TARGET_OS_OPTIONS,
  SENSOR_TYPE_GUIDE,
  WINDOWS_ONLY_SENSOR_TYPES,
  sensorGuideExamples,
  sensorThresholdHint,
  SENSOR_THRESHOLD_REQUIRED_TYPES,
  SENSOR_TYPE_LABELS,
  SENSOR_TYPE_OPTIONS,
  SENSOR_UNIT_LABELS,
  SENSOR_UNIT_OPTIONS,
  DEFAULT_SUSTAIN_SAMPLES,
  MAX_SUSTAIN_SAMPLES,
  MIN_SUSTAIN_SAMPLES,
  defaultMonitoredChannel,
  describeSustainSamples,
  emptySensorChannelRow,
  isScriptCompatibleWithOs,
  normalizeAutomationScriptType,
  sensorChannelRowsFromChannels,
  sensorChannelsFromRows,
  mergeSensorOptionsJson,
  sensorOptionsFromJson,
  sensorScopeLabel,
  sensorCatalogChannel,
  sensorMonitoredChannelOptions,
  sensorTypeChannels,
  type SensorChannelRow,
  validateSensorChannelRows,
} from "@/components/agents/sensorUtils";
import {
  validateExitCodeMap,
  validateExtractors,
  type ScriptValidationResult,
} from "@/utils/sensorScriptValidation";

/** Intervalo/limites espelhados de SensorDefaults/SensorDefinitionService no backend. */
const MIN_INTERVAL_SECONDS = 30;
const MAX_INTERVAL_SECONDS = 86_400;
const MIN_TIMEOUT_SECONDS = 5;
const MAX_TIMEOUT_SECONDS = 3_600;
const MIN_FAILS_BEFORE_ALERT = 1;
const MAX_FAILS_BEFORE_ALERT = 100;
const MAX_NAME_LENGTH = 200;
const MAX_INLINE_QUERY_PARAM_LENGTH = 1500;

interface FormValues {
  name: string;
  key: string;
  description: string;
  sensorType: SensorType;
  /** Canal monitorado ("" = ainda não escolhido / tipo sem métrica). */
  monitoredChannel: string;
  scopeType: AppApprovalScopeType;
  clientId: string;
  siteId: string;
  target: string;
  warningThreshold: string;
  criticalThreshold: string;
  thresholdUnit: SensorChannelUnit;
  comparison: SensorComparison;
  intervalSeconds: string;
  timeoutSeconds: string;
  failsBeforeAlert: string;
  /** Histerese: amostras ruins consecutivas antes de agravar (1 = imediato). */
  sustainSamples: string;
  /** Só sensores de Serviço: reiniciar o serviço quando estiver parado. */
  restartIfStopped: boolean;
  /** Só sensores HttpProbe. */
  httpInsecureSkipVerify: boolean;
  httpFollowRedirects: boolean;
  httpExpectedBodyContains: string;
  httpHeadersJson: string;
  minSeverityToAlert: SensorSeverity;
  severityWhenFailing: SensorSeverity;
  isActive: boolean;
  targetOs: SensorTargetOs;
  scriptId: string;
  linuxScriptId: string;
  windowsScriptMode: "catalog" | "inline";
  windowsInlineContent: string;
  windowsInlineShell: string;
  linuxScriptMode: "catalog" | "inline";
  linuxInlineContent: string;
  linuxInlineShell: string;
  extractorsJson: string;
  exitCodeMapJson: string;
  // ── Vínculo com o auto-ticket ──────────────────────────────────────────
  /** Never | OnEscalation (default) | Always. */
  autoTicketPolicy: SensorAutoTicketPolicy;
  /** Duração mínima própria em segundos (vazio = herda a política). */
  autoTicketMinDurationSeconds: string;
  /** Low | Medium | High | Critical — alimenta a escada e o piso de prioridade. */
  autoTicketImpact: AutoTicketImpact;
}

type FormErrors = Partial<
  Record<keyof FormValues | "scope" | "general" | "channels", string>
>;

type SensorModalTab = "general" | "thresholds" | "alerts" | "script";

const TAB_ERROR_FIELDS: Record<SensorModalTab, Array<keyof FormErrors>> = {
  general: [
    "name",
    "key",
    "description",
    "scope",
    "sensorType",
    "target",
    "monitoredChannel",
  ],
  thresholds: [
    "warningThreshold",
    "criticalThreshold",
    "intervalSeconds",
    "timeoutSeconds",
    "failsBeforeAlert",
    "sustainSamples",
    "httpHeadersJson",
  ],
  alerts: [
    "minSeverityToAlert",
    "severityWhenFailing",
    "autoTicketPolicy",
    "autoTicketImpact",
    "autoTicketMinDurationSeconds",
  ],
  script: [
    "scriptId",
    "linuxScriptId",
    "windowsInlineContent",
    "linuxInlineContent",
    "channels",
    "extractorsJson",
    "exitCodeMapJson",
  ],
};

function tabHasError(tab: SensorModalTab, errors: FormErrors): boolean {
  return TAB_ERROR_FIELDS[tab].some((field) => Boolean(errors[field]));
}

function tabForErrors(errors: FormErrors): SensorModalTab | null {
  const order: SensorModalTab[] = ["general", "thresholds", "alerts", "script"];
  return order.find((tab) => tabHasError(tab, errors)) ?? null;
}

function defaultScopeType(
  agentId: string,
  clientId: string | null,
  siteId: string | null,
): AppApprovalScopeType {
  if (agentId) return AppApprovalScopeType.Agent;
  if (siteId) return AppApprovalScopeType.Site;
  if (clientId) return AppApprovalScopeType.Client;
  return AppApprovalScopeType.Global;
}

function emptyValues(
  agentId: string,
  clientId: string | null,
  siteId: string | null,
  isLinuxAgentContext = false,
): FormValues {
  const defaultTargetOs: SensorTargetOs = agentId
    ? isLinuxAgentContext
      ? "Linux"
      : "Windows"
    : "All";
  return {
    name: "",
    key: "",
    description: "",
    sensorType: "DiskSpace",
    monitoredChannel: "",
    scopeType: defaultScopeType(agentId, clientId, siteId),
    clientId: clientId ?? "",
    siteId: siteId ?? "",
    target: "",
    warningThreshold: "",
    criticalThreshold: "",
    thresholdUnit: "Percent",
    comparison: "LowerIsWorse",
    intervalSeconds: "0",
    timeoutSeconds: "10",
    failsBeforeAlert: "2",
    sustainSamples: String(DEFAULT_SUSTAIN_SAMPLES),
    restartIfStopped: false,
    httpInsecureSkipVerify: false,
    httpFollowRedirects: true,
    httpExpectedBodyContains: "",
    httpHeadersJson: "",
    minSeverityToAlert: "Warning",
    severityWhenFailing: "Critical",
    isActive: true,
    targetOs: defaultTargetOs,
    scriptId: "",
    linuxScriptId: "",
    windowsScriptMode: "catalog",
    windowsInlineContent: "",
    windowsInlineShell: "powershell",
    linuxScriptMode: "catalog",
    linuxInlineContent: "",
    linuxInlineShell: "bash",
    extractorsJson: "",
    exitCodeMapJson: "",
    autoTicketPolicy: "OnEscalation",
    autoTicketMinDurationSeconds: "",
    autoTicketImpact: "Medium",
  };
}

function numberToInput(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}

function hydrateScriptFields(
  targetOs: SensorTargetOs,
  scriptId: string | null | undefined,
  linuxScriptId: string | null | undefined,
  options: ReturnType<typeof sensorOptionsFromJson>,
) {
  const isLinuxOnly = targetOs === "Linux";
  const rawScriptId = scriptId ?? "";
  const rawLinuxScriptId = linuxScriptId ?? "";
  const legacyInlineContent = options.inlineContent ?? "";
  const legacyInlineShell = options.inlineShell ?? "";

  const effectiveLinuxScriptId =
    isLinuxOnly && !rawLinuxScriptId && rawScriptId ? rawScriptId : rawLinuxScriptId;

  const hasWindowsInline = Boolean(
    options.windowsInlineContent || (!isLinuxOnly && !rawScriptId && legacyInlineContent),
  );
  const hasLinuxInline = Boolean(
    options.linuxInlineContent || (isLinuxOnly && legacyInlineContent),
  );

  return {
    scriptId: rawScriptId,
    linuxScriptId: effectiveLinuxScriptId,
    windowsScriptMode: (hasWindowsInline ? "inline" : "catalog") as "catalog" | "inline",
    windowsInlineContent: isLinuxOnly
      ? options.windowsInlineContent || ""
      : options.windowsInlineContent || legacyInlineContent || "",
    windowsInlineShell: isLinuxOnly
      ? options.windowsInlineShell || "powershell"
      : options.windowsInlineShell || legacyInlineShell || "powershell",
    linuxScriptMode: (hasLinuxInline ? "inline" : "catalog") as "catalog" | "inline",
    linuxInlineContent: isLinuxOnly
      ? options.linuxInlineContent || legacyInlineContent || ""
      : options.linuxInlineContent || "",
    linuxInlineShell: isLinuxOnly
      ? options.linuxInlineShell || legacyInlineShell || "bash"
      : options.linuxInlineShell || "bash",
  };
}

/**
 * Fallback quando a definição completa não veio na listagem (catálogo grande ou
 * erro de rede): hidrata com o que a aba já tem, para não abrir um formulário
 * vazio em modo edição. O servidor continua validando tudo.
 */
function valuesFromItem(
  item: SensorItem,
  clientId: string | null,
  siteId: string | null,
): FormValues {
  // sustainSamples/restartIfStopped não têm coluna no contrato: vêm do optionsJson.
  const options = sensorOptionsFromJson(item.optionsJson);
  const targetOs: SensorTargetOs = item.targetOs ?? "All";
  return {
    name: item.name,
    key: item.key ?? "",
    description: item.description ?? "",
    sensorType: item.sensorType,
    // Item traz o canal efetivo (monitoredChannel > legado > nativo).
    monitoredChannel:
      item.monitoredChannel ??
      item.primaryChannel ??
      item.channels.find((channel) => channel.isPrimary)?.key ??
      "",
    scopeType: item.scopeType,
    clientId: clientId ?? "",
    siteId: siteId ?? "",
    target: item.target ?? "",
    warningThreshold: numberToInput(item.warningThreshold),
    criticalThreshold: numberToInput(item.criticalThreshold),
    thresholdUnit: item.thresholdUnit,
    comparison: item.comparison,
    intervalSeconds: String(item.intervalSeconds),
    timeoutSeconds: String(item.timeoutSeconds),
    failsBeforeAlert: String(item.failsBeforeAlert),
    sustainSamples: String(options.sustainSamples),
    restartIfStopped: options.restartIfStopped,
    httpInsecureSkipVerify: options.insecureSkipVerify === true,
    httpFollowRedirects: options.followRedirects !== false,
    httpExpectedBodyContains: options.expectedBodyContains ?? "",
    httpHeadersJson: options.headers ? JSON.stringify(options.headers, null, 2) : "",
    minSeverityToAlert: item.minSeverityToAlert,
    severityWhenFailing: "Critical",
    isActive: true,
    targetOs,
    ...hydrateScriptFields(targetOs, item.scriptId, item.linuxScriptId, options),
    extractorsJson: "",
    exitCodeMapJson: "",
    // O SensorItemDto não carrega estes campos; assume-se o default (que é o
    // mesmo aplicado pelo backend). A definição completa corrige na edição.
    autoTicketPolicy: "OnEscalation",
    autoTicketMinDurationSeconds: "",
    autoTicketImpact: "Medium",
  };
}

function valuesFromDefinition(
  definition: SensorDefinition,
  clientId: string | null,
  siteId: string | null,
): FormValues {
  const options = sensorOptionsFromJson(definition.optionsJson);
  const targetOs: SensorTargetOs = definition.targetOs ?? "All";
  return {
    name: definition.name,
    key: definition.key ?? "",
    description: definition.description ?? "",
    sensorType: definition.sensorType,
    // Definicao persistida manda; sem override, o isPrimary dos canais já é o
    // canal efetivo (inclusive override legado vindo de ChannelsJson).
    monitoredChannel:
      definition.monitoredChannel ??
      definition.channels.find((channel) => channel.isPrimary)?.key ??
      "",
    scopeType: definition.scopeType,
    clientId: definition.clientId ?? clientId ?? "",
    siteId: definition.siteId ?? siteId ?? "",
    target: definition.target ?? "",
    warningThreshold: numberToInput(definition.warningThreshold),
    criticalThreshold: numberToInput(definition.criticalThreshold),
    thresholdUnit: definition.thresholdUnit,
    comparison: definition.comparison,
    intervalSeconds: String(definition.intervalSeconds),
    timeoutSeconds: String(definition.timeoutSeconds),
    failsBeforeAlert: String(definition.failsBeforeAlert),
    sustainSamples: String(options.sustainSamples),
    restartIfStopped: options.restartIfStopped,
    httpInsecureSkipVerify: options.insecureSkipVerify === true,
    httpFollowRedirects: options.followRedirects !== false,
    httpExpectedBodyContains: options.expectedBodyContains ?? "",
    httpHeadersJson: options.headers ? JSON.stringify(options.headers, null, 2) : "",
    minSeverityToAlert: definition.minSeverityToAlert,
    severityWhenFailing: definition.severityWhenFailing,
    isActive: definition.isActive,
    targetOs,
    ...hydrateScriptFields(targetOs, definition.scriptId, definition.linuxScriptId, options),
    extractorsJson: definition.extractorsJson ?? "",
    exitCodeMapJson: definition.exitCodeMapJson ?? "",
    autoTicketPolicy: definition.autoTicketPolicy ?? "OnEscalation",
    autoTicketMinDurationSeconds:
      definition.autoTicketMinDurationSeconds > 0
        ? String(definition.autoTicketMinDurationSeconds)
        : "",
    autoTicketImpact: definition.autoTicketImpact ?? "Medium",
  };
}

/** Limiar opcional: texto vazio = sem limiar (null), não zero. */
function parseThreshold(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const parsed = Number(text.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

/** Validação que espelha SensorDefinitionService.ValidateAsync (mesmas regras/mensagens). */
function validate(
  values: FormValues,
  channelRows: SensorChannelRow[],
  catalog?: SensorChannelCatalog | null,
  isSharedPythonScript = false,
): FormErrors {
  const errors: FormErrors = {};
  const name = values.name.trim();
  if (!name) errors.name = "Nome do sensor é obrigatório.";
  else if (name.length > MAX_NAME_LENGTH) {
    errors.name = `Nome do sensor deve ter no máximo ${MAX_NAME_LENGTH} caracteres.`;
  }

  if (!(values.sensorType in SENSOR_TYPE_LABELS)) {
    errors.sensorType = "Tipo de sensor inválido.";
  }

  // A métrica monitorada vem do catálogo do servidor (só canais thresholdable).
  // Sem catálogo não há como escolher/validar: o submit fica bloqueado.
  if (values.sensorType !== "Script") {
    if (!catalog) {
      errors.monitoredChannel =
        "Aguarde o catálogo de métricas carregar para escolher a métrica monitorada.";
    } else {
      const channels = sensorMonitoredChannelOptions(catalog, values.sensorType);
      if (channels.length > 0) {
        if (!values.monitoredChannel) {
          errors.monitoredChannel = "Selecione a métrica monitorada.";
        } else if (!channels.some((channel) => channel.key === values.monitoredChannel)) {
          errors.monitoredChannel =
            "Selecione uma métrica monitorada válida para este tipo de sensor.";
        }
      }
    }
  }

  if (values.scopeType === AppApprovalScopeType.Client && !values.clientId) {
    errors.scope = "Escopo Cliente exige um cliente.";
  }
  if (values.scopeType === AppApprovalScopeType.Site) {
    if (!values.clientId) errors.scope = "Escopo Site exige um cliente.";
    else if (!values.siteId) errors.scope = "Escopo Site exige um site.";
  }

  const interval = Number(values.intervalSeconds || "0");
  if (!Number.isFinite(interval)) {
    errors.intervalSeconds = "Intervalo inválido.";
  } else if (
    interval !== 0 &&
    (interval < MIN_INTERVAL_SECONDS || interval > MAX_INTERVAL_SECONDS)
  ) {
    errors.intervalSeconds = `Intervalo deve ser 0 (herdar) ou estar entre ${MIN_INTERVAL_SECONDS} e ${MAX_INTERVAL_SECONDS} segundos.`;
  }

  const timeout = Number(values.timeoutSeconds);
  if (!Number.isFinite(timeout) || timeout < MIN_TIMEOUT_SECONDS || timeout > MAX_TIMEOUT_SECONDS) {
    errors.timeoutSeconds = `Timeout deve estar entre ${MIN_TIMEOUT_SECONDS} e ${MAX_TIMEOUT_SECONDS} segundos.`;
  }

  const fails = Number(values.failsBeforeAlert);
  if (
    !Number.isFinite(fails) ||
    fails < MIN_FAILS_BEFORE_ALERT ||
    fails > MAX_FAILS_BEFORE_ALERT
  ) {
    errors.failsBeforeAlert = `Falhas antes de alertar deve estar entre ${MIN_FAILS_BEFORE_ALERT} e ${MAX_FAILS_BEFORE_ALERT}.`;
  }

  // Histerese: 1 = a primeira amostra ruim já agrava. Vazio assume o padrão.
  const sustainRaw = values.sustainSamples.trim();
  if (sustainRaw) {
    const sustain = Number(sustainRaw);
    if (
      !Number.isFinite(sustain) ||
      !Number.isInteger(sustain) ||
      sustain < MIN_SUSTAIN_SAMPLES ||
      sustain > MAX_SUSTAIN_SAMPLES
    ) {
      errors.sustainSamples = `Amostras para agravar deve ser um inteiro entre ${MIN_SUSTAIN_SAMPLES} e ${MAX_SUSTAIN_SAMPLES}.`;
    }
  }

  const warning = parseThreshold(values.warningThreshold);
  const critical = parseThreshold(values.criticalThreshold);
  const hasWarningText = values.warningThreshold.trim().length > 0;
  const hasCriticalText = values.criticalThreshold.trim().length > 0;
  if (hasWarningText && warning === null) errors.warningThreshold = "Limiar inválido.";
  if (hasCriticalText && critical === null) errors.criticalThreshold = "Limiar inválido.";

  // Limiar numérico só existe quando o catálogo oferece canal thresholdable.
  // Script declara os próprios canais e mantém o comportamento legado.
  const thresholdChannels = catalog
    ? sensorMonitoredChannelOptions(catalog, values.sensorType)
    : [];
  const thresholdsAvailable = values.sensorType === "Script" || thresholdChannels.length > 0;
  // Sem canal thresholdable (Service e tipos excluídos pelo plano) não há
  // limiares: valores legados são limpos pelo efeito do catálogo e vão null.
  if (thresholdsAvailable) {
    // A unidade do limiar de um built-in é a do canal monitorado — não uma
    // escolha independente (a API sobrescreve pela unidade do canal). Script
    // mantém a unidade própria declarada/editada.
    const selectedThresholdChannel = catalog
      ? sensorCatalogChannel(catalog, values.sensorType, values.monitoredChannel)
      : null;
    const effectiveThresholdUnit =
      values.sensorType === "Script"
        ? values.thresholdUnit
        : selectedThresholdChannel?.unit ?? values.thresholdUnit;

    if (warning === null && critical === null) {
      if (SENSOR_THRESHOLD_REQUIRED_TYPES.has(values.sensorType)) {
        errors.warningThreshold = "Informe o limiar de atenção e/ou crítico.";
      }
    }
    if (effectiveThresholdUnit === "Percent") {
      if (warning !== null && (warning < 0 || warning > 100)) {
        errors.warningThreshold = "Limiares em percentual devem estar entre 0 e 100.";
      }
      if (critical !== null && (critical < 0 || critical > 100)) {
        errors.criticalThreshold = "Limiares em percentual devem estar entre 0 e 100.";
      }
    }
    if (warning !== null && critical !== null) {
      const invalid =
        values.comparison === "LowerIsWorse" ? warning <= critical : warning >= critical;
      if (invalid) {
        errors.warningThreshold =
          values.comparison === "LowerIsWorse"
            ? "Com “quanto menor, pior” o limiar de atenção deve ser MAIOR que o crítico (ex.: atenção 15%, crítico 10%)."
            : "Com “quanto maior, pior” o limiar de atenção deve ser MENOR que o crítico (ex.: atenção 85%, crítico 95%).";
      }
    }
  }

  if (values.sensorType === "Script") {
    const needsWindows = values.targetOs === "Windows" || values.targetOs === "All";
    const needsLinux = values.targetOs === "Linux" || values.targetOs === "All";
    if (needsWindows) {
      if (values.windowsScriptMode === "inline") {
        if (!values.windowsInlineContent.trim()) {
          errors.windowsInlineContent = "Informe o conteúdo do script inline para Windows.";
        }
      } else if (!values.scriptId.trim()) {
        errors.scriptId = "Selecione um script Windows do catálogo (ou mude para modo inline).";
      }
    }
    if (needsLinux) {
      const canReusePythonFromWindows =
        values.targetOs === "All" &&
        values.windowsScriptMode === "catalog" &&
        isSharedPythonScript;
      if (values.linuxScriptMode === "inline") {
        if (!values.linuxInlineContent.trim()) {
          errors.linuxInlineContent = "Informe o conteúdo do script inline para Linux.";
        }
      } else if (!values.linuxScriptId.trim() && !canReusePythonFromWindows) {
        errors.linuxScriptId = "Selecione um script Linux do catálogo (ou mude para modo inline).";
      }
    }
    // O backend recusa sensor de script sem canal declarado: o editor estruturado
    // valida chave obrigatória (e chaves repetidas) antes de montar o request.
    const channelsError = validateSensorChannelRows(channelRows);
    if (channelsError) errors.channels = channelsError;
    const extractorsError = firstError(
      validateExtractors(
        values.extractorsJson,
        channelRows.map((row) => row.key.trim()),
      ),
    );
    if (extractorsError) errors.extractorsJson = extractorsError;
    const exitMapError = firstError(validateExitCodeMap(values.exitCodeMapJson));
    if (exitMapError) errors.exitCodeMapJson = exitMapError;
  }

  if (values.sensorType === "HttpProbe" && values.httpHeadersJson.trim()) {
    try {
      const parsed: unknown = JSON.parse(values.httpHeadersJson);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        errors.httpHeadersJson = "Cabeçalhos HTTP devem ser um objeto JSON {\"Chave\":\"Valor\"}.";
      } else {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (!k.trim() || typeof v !== "string") {
            errors.httpHeadersJson = "Cada cabeçalho HTTP deve ter chave e valor em texto.";
            break;
          }
        }
      }
    } catch {
      errors.httpHeadersJson = "JSON de cabeçalhos HTTP inválido.";
    }
  }

  return errors;
}

/**
 * Extratores/exit codes são validados pelas mesmas regras que o editor
 * dedicado usa (utils/sensorScriptValidation), em vez do antigo
 * "é uma lista JSON?": o agente descarta extrator malformado em silêncio,
 * então o erro precisa aparecer aqui, antes de salvar.
 */
function firstError(result: ScriptValidationResult): string | null {
  return result.errors[0] ?? null;
}

function buildRequest(
  values: FormValues,
  agentId: string,
  channels: SensorChannel[],
  /** optionsJson atual do sensor em edição — preserva chaves de outros recursos. */
  currentOptionsJson: string | null = null,
  /** Canal monitorado validado contra o catálogo (null = sem override/Script). */
  monitoredChannel: string | null = null,
  /** Unidade efetiva do limiar (built-in = unidade do canal monitorado). */
  thresholdUnit: SensorChannelUnit = values.thresholdUnit,
): SensorUpsertRequest {
  // channels vem do editor estruturado (linhas convertidas): só o sensor de
  // script os usa; os built-in têm canais definidos pelo servidor.
  const isScript = values.sensorType === "Script";
  const sustainText = values.sustainSamples.trim();
  const sustainSamples =
    sustainText === ""
      ? DEFAULT_SUSTAIN_SAMPLES
      : Math.min(Math.max(Number(sustainText), MIN_SUSTAIN_SAMPLES), MAX_SUSTAIN_SAMPLES);
  return {
    name: values.name.trim(),
    // Chave vazia = o backend normaliza a partir do nome na criação.
    key: values.key.trim() || null,
    description: values.description.trim() || null,
    sensorType: values.sensorType,
    scopeType: values.scopeType,
    clientId: values.scopeType === AppApprovalScopeType.Client ? values.clientId || null : null,
    siteId: values.scopeType === AppApprovalScopeType.Site ? values.siteId || null : null,
    agentId: values.scopeType === AppApprovalScopeType.Agent ? agentId : null,
    target: values.target.trim() || null,
    warningThreshold: parseThreshold(values.warningThreshold),
    criticalThreshold: parseThreshold(values.criticalThreshold),
    thresholdUnit,
    comparison: values.comparison,
    monitoredChannel: isScript ? null : monitoredChannel,
    intervalSeconds: Number(values.intervalSeconds || "0"),
    timeoutSeconds: Number(values.timeoutSeconds),
    failsBeforeAlert: Number(values.failsBeforeAlert),
    minSeverityToAlert: values.minSeverityToAlert,
    severityWhenFailing: values.severityWhenFailing,
    // Vínculo com o auto-ticket: define se ESTE sensor pode abrir chamado.
    autoTicketPolicy: values.autoTicketPolicy,
    // Vazio = 0 = herda a duração da política hierárquica.
    autoTicketMinDurationSeconds: Number(values.autoTicketMinDurationSeconds || "0"),
    autoTicketImpact: values.autoTicketImpact,
    isActive: values.isActive,
    targetOs: values.targetOs,
    scriptId:
      isScript &&
      (values.targetOs === "Windows" || values.targetOs === "All") &&
      values.windowsScriptMode === "catalog"
        ? values.scriptId.trim() || null
        : null,
    linuxScriptId:
      isScript &&
      (values.targetOs === "Linux" || values.targetOs === "All") &&
      values.linuxScriptMode === "catalog"
        ? values.linuxScriptId.trim() || null
        : null,
    extractorsJson: isScript ? values.extractorsJson.trim() || null : null,
    exitCodeMapJson: isScript ? values.exitCodeMapJson.trim() || null : null,
    // Preserva os canais já declarados do sensor de script (não há editor aqui).
    channels: isScript ? channels : null,
    // Merge (não substituição): mantém outras chaves que o optionsJson já tinha.
    optionsJson: mergeSensorOptionsJson(currentOptionsJson, {
      sustainSamples,
      // O reinício só faz sentido para sensor de serviço; nos demais o campo é
      // ignorado pelo agente, mas gravamos explicitamente para não herdar lixo.
      restartIfStopped: values.sensorType === "Service" ? values.restartIfStopped : false,
      // Sempre limpa chaves inline legadas para evitar conflito com catálogo ou chaves por SO.
      inlineContent: "",
      inlineShell: "",
      ...(isScript
        ? {
            windowsInlineContent:
              (values.targetOs === "Windows" || values.targetOs === "All") &&
              values.windowsScriptMode === "inline"
                ? values.windowsInlineContent
                : "",
            windowsInlineShell:
              (values.targetOs === "Windows" || values.targetOs === "All") &&
              values.windowsScriptMode === "inline"
                ? values.windowsInlineShell || "powershell"
                : "",
            linuxInlineContent:
              (values.targetOs === "Linux" || values.targetOs === "All") &&
              values.linuxScriptMode === "inline"
                ? values.linuxInlineContent
                : "",
            linuxInlineShell:
              (values.targetOs === "Linux" || values.targetOs === "All") &&
              values.linuxScriptMode === "inline"
                ? values.linuxInlineShell || "bash"
                : "",
          }
        : {
            windowsInlineContent: "",
            windowsInlineShell: "",
            linuxInlineContent: "",
            linuxInlineShell: "",
          }),
      ...(values.sensorType === "HttpProbe"
        ? {
            insecureSkipVerify: values.httpInsecureSkipVerify,
            followRedirects: values.httpFollowRedirects,
            expectedBodyContains: values.httpExpectedBodyContains,
            headers: parseHttpHeadersJson(values.httpHeadersJson),
          }
        : {}),
    }),
  };
}

function parseHttpHeadersJson(raw: string): Record<string, string> | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (k.trim() && typeof v === "string") result[k.trim()] = v;
    }
    return result;
  } catch {
    return undefined;
  }
}

/** Bloco do formulário com título — o modal é longo e precisa de seções visíveis. */
function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border border-border bg-surface-light/40 p-3">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</h4>
      {children}
    </section>
  );
}

interface SensorFormModalProps {
  open: boolean;
  onClose: () => void;
  agentId: string;
  clientId: string | null;
  siteId: string | null;
  /** True quando aberto a partir de um agente Linux. */
  isLinux?: boolean;
  /** Sensor em edição; null = criar. */
  sensor: SensorItem | null;
  isSaving: boolean;
  onSave: (data: SensorUpsertRequest, sensorId?: string) => Promise<void>;
}

/**
 * Formulário de criação/edição de sensor.
 *
 * Em edição a definição completa vem de GET /api/v1/sensors (o item da aba não
 * traz extratores/script/opções): busca-se a lista e filtra-se pelo id, já que o
 * contrato não expõe GET /sensors/{id} no console.
 */
export default function SensorFormModal({
  open,
  onClose,
  agentId,
  clientId,
  siteId,
  isLinux = false,
  sensor,
  isSaving,
  onSave,
}: SensorFormModalProps) {
  const navigate = useNavigate();
  const [values, setValues] = useState<FormValues>(() =>
    emptyValues(agentId, clientId, siteId, isLinux),
  );
  const [activeTab, setActiveTab] = useState<SensorModalTab>("general");
  const tabRefs = useRef<Record<SensorModalTab, HTMLButtonElement | null>>({
    general: null,
    thresholds: null,
    alerts: null,
    script: null,
  });
  // O editor de canais trabalha com LINHAS (key/label/unit/isPrimary) e converte
  // para o contrato da API só no submit — ver sensorChannelsFromRows.
  const [channelRows, setChannelRows] = useState<SensorChannelRow[]>([]);
  const [errors, setErrors] = useState<FormErrors>({});
  /** Aviso da última troca de métrica/tipo (limiares limpos, unidade/direção). */
  const [metricNotice, setMetricNotice] = useState<string | null>(null);
  /** True só quando o operador escolheu a métrica (ou trocou o Tipo) nesta sessão. */
  const [monitoredChannelTouched, setMonitoredChannelTouched] = useState(false);
  const channels = useMemo(() => sensorChannelsFromRows(channelRows), [channelRows]);

  const definitions = useSensorDefinitions(
    { includeInactive: true },
    open && Boolean(sensor),
  );
  const definition = useMemo(
    () => definitions.data?.find((item) => item.id === sensor?.sensorId) ?? null,
    [definitions.data, sensor?.sensorId],
  );

  // Catálogo de canais built-in: fonte de verdade do select "Métrica monitorada"
  // (unidade, direção sugerida e quais canais aceitam limiar).
  const catalogQuery = useSensorChannelCatalog(open);
  const catalog = catalogQuery.data;
  const catalogLoading = Boolean(catalogQuery.isLoading) && !catalog;
  const catalogError = Boolean(catalogQuery.isError) && !catalog;

  const clients = useClients(open);
  const sites = useSites(values.clientId || undefined);
  const scripts = useAutomationScripts({ limit: 100, activeOnly: true });

  // Hidrata o formulário na abertura: edição usa a definição completa; criação
  // começa do zero com os defaults do escopo do agente.
  useEffect(() => {
    if (!open) return;
    setErrors({});
    setMetricNotice(null);
    setMonitoredChannelTouched(false);
    setActiveTab("general");
    if (!sensor) {
      setValues(emptyValues(agentId, clientId, siteId, isLinux));
      setChannelRows([]);
      return;
    }
    if (definition) {
      setValues(valuesFromDefinition(definition, clientId, siteId));
      setChannelRows(sensorChannelRowsFromChannels(definition.channels));
      return;
    }
    // Ainda carregando a definição completa: mantém o formulário como está.
    if (definitions.isLoading) return;
    // Sem a definição na listagem, usa o item da aba (evita formulário vazio).
    setValues(valuesFromItem(sensor, clientId, siteId));
    setChannelRows(sensorChannelRowsFromChannels(sensor.channels));
  }, [open, sensor, definition, definitions.isLoading, agentId, clientId, siteId, isLinux]);

  // Depois que o catálogo chega (ou o tipo muda), garante que a seleção seja um
  // canal thresholdable do tipo e que a unidade do limiar seja a do canal.
  // Sem canal thresholdable, limpa limiares legados (não bloqueia o salvar).
  // Não mexe em quem já tem seleção válida (preserva edição/override legado).
  useEffect(() => {
    if (!open || !catalog) return;
    // O updater reavalia o estado MAIS RECENTE: a hidratação da edição roda no
    // mesmo commit e pode ter acabado de trazer um override válido.
    setValues((current) => {
      if (current.sensorType === "Script") return current;
      const options = sensorMonitoredChannelOptions(catalog, current.sensorType);
      if (options.length === 0) {
        // Tipo sem métrica thresholdable (Service/excluídos): limpa o que veio
        // do legado para a UI escondida e o payload null não travar o salvar.
        if (
          current.monitoredChannel === "" &&
          current.warningThreshold === "" &&
          current.criticalThreshold === ""
        ) {
          return current;
        }
        return {
          ...current,
          monitoredChannel: "",
          warningThreshold: "",
          criticalThreshold: "",
        };
      }
      const currentChannel = options.find((channel) => channel.key === current.monitoredChannel);
      if (currentChannel) {
        // A unidade do limiar é derivada do canal monitorado; se o legado veio
        // com unidade diferente, alinha o estado à unidade efetiva.
        return current.thresholdUnit === currentChannel.unit
          ? current
          : { ...current, thresholdUnit: currentChannel.unit };
      }
      const fallback = defaultMonitoredChannel(catalog, current.sensorType);
      if (!fallback) return current;
      return {
        ...current,
        monitoredChannel: fallback.key,
        thresholdUnit: fallback.unit,
        comparison: fallback.defaultComparison ?? current.comparison,
      };
    });
  }, [
    open,
    catalog,
    values.sensorType,
    values.monitoredChannel,
    values.thresholdUnit,
    values.warningThreshold,
    values.criticalThreshold,
  ]);

  const isSharedPythonScript = useMemo(() => {
    const id = values.scriptId.trim();
    if (!id) return false;
    const found = scripts.data?.items?.find((item) => item.id === id);
    return found
      ? normalizeAutomationScriptType(found.scriptType) === AutomationScriptType.Python
      : false;
  }, [scripts.data, values.scriptId]);

  // Ao editar um sensor TargetOs="All" que usa um script Python compartilhado
  // sem linuxScriptId explícito, auto-hidrata linuxScriptId para refletir na UI.
  useEffect(() => {
    if (!open || !sensor) return;
    if (
      values.sensorType === "Script" &&
      values.targetOs === "All" &&
      values.windowsScriptMode === "catalog" &&
      values.linuxScriptMode === "catalog" &&
      !values.linuxScriptId.trim() &&
      isSharedPythonScript
    ) {
      setValues((current) =>
        current.linuxScriptId.trim() || current.linuxScriptMode !== "catalog"
          ? current
          : { ...current, linuxScriptId: current.scriptId },
      );
    }
  }, [
    open,
    sensor,
    values.sensorType,
    values.targetOs,
    values.windowsScriptMode,
    values.linuxScriptMode,
    values.linuxScriptId,
    isSharedPythonScript,
  ]);

  /**
   * Leva o estado atual do formulário para /sensors/script: o editor dedicado
   * recebe os JSONs já digitados, então nada do que foi preenchido se perde.
   */
  function abrirEditorCompleto() {
    const params = new URLSearchParams();
    params.set("targetOs", values.targetOs);
    if (values.scriptId.trim()) params.set("scriptId", values.scriptId.trim());
    if (values.linuxScriptId.trim()) params.set("linuxScriptId", values.linuxScriptId.trim());
    if (values.windowsScriptMode === "inline") {
      params.set("windowsScriptMode", "inline");
      if (values.windowsInlineShell.trim()) {
        params.set("windowsInlineShell", values.windowsInlineShell.trim());
      }
      if (
        values.windowsInlineContent.trim() &&
        values.windowsInlineContent.length <= MAX_INLINE_QUERY_PARAM_LENGTH
      ) {
        params.set("windowsInlineContent", values.windowsInlineContent);
      }
    }
    if (values.linuxScriptMode === "inline") {
      params.set("linuxScriptMode", "inline");
      if (values.linuxInlineShell.trim()) {
        params.set("linuxInlineShell", values.linuxInlineShell.trim());
      }
      if (
        values.linuxInlineContent.trim() &&
        values.linuxInlineContent.length <= MAX_INLINE_QUERY_PARAM_LENGTH
      ) {
        params.set("linuxInlineContent", values.linuxInlineContent);
      }
    }
    if (values.extractorsJson.trim()) params.set("extractorsJson", values.extractorsJson);
    if (values.exitCodeMapJson.trim()) params.set("exitCodeMapJson", values.exitCodeMapJson);
    const chaves = channelRows.map((row) => row.key.trim()).filter(Boolean);
    if (chaves.length > 0) params.set("channels", chaves.join(","));
    navigate(`/sensors/script?` + params.toString());
  }

  const setField = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  /**
   * Trocar o tipo reseta a métrica monitorada para o default nativo do novo
   * tipo (catálogo), reajusta unidade/direção e limpa os limiares — a métrica
   * mudou, então os números antigos não valem mais.
   */
  const handleTypeChange = (sensorType: SensorType) => {
    if (sensorType !== "Script" && activeTab === "script") {
      setActiveTab("general");
    }
    if (sensorType === values.sensorType) return;
    setMonitoredChannelTouched(true);
    const nextChannel = defaultMonitoredChannel(catalog, sensorType);
    setValues((current) => ({
      ...current,
      sensorType,
      monitoredChannel: nextChannel?.key ?? "",
      thresholdUnit: nextChannel?.unit ?? "Count",
      comparison: nextChannel?.defaultComparison ?? "HigherIsWorse",
      warningThreshold: "",
      criticalThreshold: "",
    }));
    setMetricNotice(
      nextChannel
        ? `Tipo alterado para “${SENSOR_TYPE_LABELS[sensorType]}”. A métrica monitorada foi redefinida para “${nextChannel.label}” e os limiares de atenção e crítico foram limpos.`
        : `Tipo alterado para “${SENSOR_TYPE_LABELS[sensorType]}”. Os limiares de atenção e crítico foram limpos.`,
    );
    setErrors((current) => {
      const { monitoredChannel: _monitored, warningThreshold: _warning, criticalThreshold: _critical, ...rest } = current;
      return rest;
    });
  };

  /**
   * Trocar a métrica aplica a unidade e a direção sugerida do canal (catálogo)
   * e limpa os limiares com aviso: mudar a métrica muda a escala e o sentido.
   */
  const handleMetricChange = (channelKey: string) => {
    const channel = sensorMonitoredChannelOptions(catalog, values.sensorType).find(
      (option) => option.key === channelKey,
    );
    if (!channel) return;
    setMonitoredChannelTouched(true);
    setValues((current) => ({
      ...current,
      monitoredChannel: channel.key,
      thresholdUnit: channel.unit,
      comparison: channel.defaultComparison ?? current.comparison,
      warningThreshold: "",
      criticalThreshold: "",
    }));
    const direction = channel.defaultComparison
      ? ` Direção sugerida: “${SENSOR_COMPARISON_LABELS[channel.defaultComparison]}”.`
      : "";
    setMetricNotice(
      `Métrica monitorada alterada para “${channel.label}”. Unidade ajustada para ${SENSOR_UNIT_LABELS[channel.unit]}.${direction} Os limiares de atenção e crítico foram limpos — revise-os em “Limiares & Coleta”.`,
    );
    setErrors((current) => {
      const { monitoredChannel: _monitored, warningThreshold: _warning, criticalThreshold: _critical, ...rest } = current;
      return rest;
    });
  };

  // Guia do tipo escolhido: alimenta o bloco de orientação abaixo do select.
  const guide = SENSOR_TYPE_GUIDE[values.sensorType];
  const guideExamples = sensorGuideExamples(values.sensorType);
  const thresholdHint = sensorThresholdHint(values.sensorType);

  const scopeOptions = [
    { value: String(AppApprovalScopeType.Agent), label: sensorScopeLabel(AppApprovalScopeType.Agent) },
    { value: String(AppApprovalScopeType.Site), label: sensorScopeLabel(AppApprovalScopeType.Site) },
    { value: String(AppApprovalScopeType.Client), label: sensorScopeLabel(AppApprovalScopeType.Client) },
    { value: String(AppApprovalScopeType.Global), label: sensorScopeLabel(AppApprovalScopeType.Global) },
  ];

  const clientOptions = [
    { value: "", label: "Selecione o cliente..." },
    ...(clients.data ?? []).map((item) => ({ value: item.id, label: item.name })),
  ];
  const siteOptions = [
    { value: "", label: "Selecione o site..." },
    ...(sites.data ?? []).map((item) => ({ value: item.id, label: item.name })),
  ];

  const windowsScriptOptions = useMemo(() => {
    const options = [{ value: "", label: "Selecione o script Windows..." }];
    for (const script of scripts.data?.items ?? []) {
      if (!isScriptCompatibleWithOs(script.scriptType, "Windows")) continue;
      options.push({ value: script.id, label: `${script.name} v${script.version}` });
    }
    if (values.scriptId && !options.some((option) => option.value === values.scriptId)) {
      options.push({ value: values.scriptId, label: "Script atual (indisponível na lista)" });
    }
    return options;
  }, [scripts.data, values.scriptId]);

  const linuxScriptOptions = useMemo(() => {
    const options = [{ value: "", label: "Selecione o script Linux..." }];
    for (const script of scripts.data?.items ?? []) {
      if (!isScriptCompatibleWithOs(script.scriptType, "Linux")) continue;
      options.push({ value: script.id, label: `${script.name} v${script.version}` });
    }
    if (values.linuxScriptId && !options.some((option) => option.value === values.linuxScriptId)) {
      options.push({ value: values.linuxScriptId, label: "Script Linux atual (indisponível na lista)" });
    }
    return options;
  }, [scripts.data, values.linuxScriptId]);

  const availableSensorTypeOptions = useMemo(() => {
    if (values.targetOs === "Linux" || (isLinux && values.scopeType === AppApprovalScopeType.Agent)) {
      return SENSOR_TYPE_OPTIONS.filter((opt) => !WINDOWS_ONLY_SENSOR_TYPES.has(opt.value));
    }
    return SENSOR_TYPE_OPTIONS;
  }, [values.targetOs, isLinux, values.scopeType]);

  const isEditing = Boolean(sensor);
  const isScript = values.sensorType === "Script";
  const scopeNeedsClient =
    values.scopeType === AppApprovalScopeType.Client ||
    values.scopeType === AppApprovalScopeType.Site;
  // Só canais thresholdable viram opção de "Métrica monitorada".
  const catalogChannels = useMemo(
    () => sensorMonitoredChannelOptions(catalog, values.sensorType),
    [catalog, values.sensorType],
  );
  const selectedChannel =
    catalogChannels.find((channel) => channel.key === values.monitoredChannel) ?? null;
  // Override JÁ persistido (null quando o sensor existente não tem override).
  // Em edição intocada não criamos override novo só por abrir/salvar.
  const persistedMonitoredChannel = definition
    ? definition.monitoredChannel
    : sensor?.monitoredChannel ?? null;
  // Primário NATIVO do tipo (metadado puro do catálogo; não é o efetivo).
  const nativePrimaryChannelKey =
    sensorTypeChannels(catalog, values.sensorType).find((channel) => channel.isPrimary)?.key ?? null;
  const showingDefaultMetric = !monitoredChannelTouched && !persistedMonitoredChannel;
  // Sem catálogo não há como escolher/validar a métrica: bloqueia o salvar.
  const catalogBlocked = !isScript && !catalog;
  // Só há limiares numéricos quando o catálogo oferece canal thresholdable para
  // o tipo (Service e os tipos excluídos pelo plano não têm canal alertável e
  // têm os limiares legados limpos pelo efeito do catálogo).
  const thresholdsAvailable = isScript || catalogChannels.length > 0;
  // Unidade do limiar: built-in = unidade do canal monitorado (não editável);
  // Script mantém o select com a unidade própria do editor.
  const effectiveThresholdUnit = isScript
    ? values.thresholdUnit
    : selectedChannel?.unit ?? values.thresholdUnit;
  const metricChannelDetail = selectedChannel
    ? `Chave ${selectedChannel.key} · unidade ${SENSOR_UNIT_LABELS[selectedChannel.unit]} · ${
        selectedChannel.defaultComparison
          ? SENSOR_COMPARISON_LABELS[selectedChannel.defaultComparison].toLowerCase()
          : "direção definida por você"
      }.`
    : "";
  // Em edição intocada sem override, o canal mostrado é só a sugestão padrão
  // de limiar: o primário efetivo no servidor segue o do tipo (ex.: booleanos
  // Smart/Defender/TcpPort) até o operador escolher outra métrica.
  const metricHint = selectedChannel
    ? showingDefaultMetric
      ? sensor
        ? `Sugestão padrão para os limiares até você escolher uma métrica. Enquanto não escolher, o valor principal segue o canal efetivo do tipo (sem override). ${metricChannelDetail}`
        : `Sugestão padrão para os limiares; escolha outra métrica se preferir. ${metricChannelDetail}`
      : `${metricChannelDetail} Define o valor principal, a série inicial do gráfico e os limiares.`
    : "Define o valor principal, a série inicial do gráfico e a sugestão de unidade/direção dos limiares.";

  /** Editor de canais do sensor Script: adiciona/remove/edita linhas. */
  const addChannelRow = () => {
    setChannelRows((rows) => [...rows, emptySensorChannelRow()]);
  };
  const removeChannelRow = (index: number) => {
    setChannelRows((rows) => rows.filter((_, position) => position !== index));
  };
  const updateChannelRow = <K extends keyof SensorChannelRow>(
    index: number,
    key: K,
    value: SensorChannelRow[K],
  ) => {
    setChannelRows((rows) =>
      rows.map((row, position) => (position === index ? { ...row, [key]: value } : row)),
    );
  };
  /** Marcar um canal como primário desmarca os demais (o servidor espera no máx. 1). */
  const markPrimaryChannelRow = (index: number) => {
    setChannelRows((rows) =>
      rows.map((row, position) => ({ ...row, isPrimary: position === index })),
    );
  };

  const modalTabs = useMemo<
    Array<{ id: SensorModalTab; label: string; icon: "tune" | "speed" | "notifications" | "code" }>
  >(() => {
    const base: Array<{
      id: SensorModalTab;
      label: string;
      icon: "tune" | "speed" | "notifications" | "code";
    }> = [
      { id: "general", label: "Geral", icon: "tune" },
      { id: "thresholds", label: "Limiares & Coleta", icon: "speed" },
      { id: "alerts", label: "Alertas & Auto-ticket", icon: "notifications" },
    ];
    if (isScript) {
      base.push({ id: "script", label: "Script", icon: "code" });
    }
    return base;
  }, [isScript]);

  const selectModalTab = (tab: SensorModalTab) => {
    setActiveTab(tab);
    tabRefs.current[tab]?.scrollIntoView?.({
      behavior: "smooth",
      block: "nearest",
      inline: "center",
    });
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % modalTabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + modalTabs.length) % modalTabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = modalTabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = modalTabs[nextIndex];
    selectModalTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (catalogBlocked) return;
    const nextErrors = validate(values, channelRows, catalog, isSharedPythonScript);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const firstErrorTab = tabForErrors(nextErrors);
      if (firstErrorTab) selectModalTab(firstErrorTab);
      return;
    }
    try {
      const validSelected = catalogChannels.some(
        (channel) => channel.key === values.monitoredChannel,
      )
        ? values.monitoredChannel
        : null;
      let monitoredChannel: string | null = null;
      if (!isScript && validSelected) {
        if (!sensor) {
          // Criação: o default nativo fica como null (sem override à toa).
          monitoredChannel = validSelected === nativePrimaryChannelKey ? null : validSelected;
        } else if (monitoredChannelTouched) {
          monitoredChannel = validSelected;
        } else if (
          persistedMonitoredChannel &&
          catalogChannels.some((channel) => channel.key === persistedMonitoredChannel)
        ) {
          // Edição intocada: preserva o override persistido, se havia um.
          monitoredChannel = persistedMonitoredChannel;
        }
      }
      await onSave(
        buildRequest(
          // Tipo sem canal thresholdable: limiares legados saem null do payload.
          thresholdsAvailable
            ? values
            : { ...values, warningThreshold: "", criticalThreshold: "" },
          agentId,
          channels,
          sensor?.optionsJson ?? null,
          monitoredChannel,
          effectiveThresholdUnit,
        ),
        sensor?.sensorId,
      );
      onClose();
    } catch (error) {
      setErrors({ general: describeSensorsError(error, "Falha ao salvar o sensor.") });
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? `Editar sensor — ${sensor?.name ?? ""}` : "Novo sensor"}
      maxWidth="max-w-3xl"
    >
      {isEditing && definitions.isLoading ? (
        <Loading message="Carregando definição do sensor..." />
      ) : (
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
          {errors.general ? (
            <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-2 text-sm text-danger">
              {errors.general}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface-light/40 px-3 py-2 text-xs">
            <Badge color="accent">{SENSOR_TYPE_LABELS[values.sensorType]}</Badge>
            <Badge color="slate">Escopo: {sensorScopeLabel(values.scopeType)}</Badge>
            <Badge color={values.isActive ? "success" : "warning"}>
              {values.isActive ? "Ativo" : "Inativo"}
            </Badge>
          </div>

          <div
            role="tablist"
            aria-label="Seções do formulário de sensor"
            className="flex flex-nowrap overflow-x-auto border-b border-border gap-1"
          >
            {modalTabs.map((tab, index) => {
              const isSelected = activeTab === tab.id;
              const hasError = tabHasError(tab.id, errors);
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => selectModalTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                  className={[
                    "relative flex-none whitespace-nowrap inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
                    isSelected
                      ? "text-primary after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary"
                      : "text-text-secondary hover:text-text-primary",
                  ].join(" ")}
                >
                  <Icon name={tab.icon} className="h-4 w-4" />
                  {tab.label}
                  {hasError ? (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-danger"
                      aria-label="Contém erros"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div role="tabpanel" className="space-y-4">
            {activeTab === "general" ? (
              <>
                <FormSection title="Identificação">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      label="Nome"
                      value={values.name}
                      onChange={(event) => setField("name", event.target.value)}
                      error={errors.name}
                      autoFocus
                    />
                    <Input
                      label="Chave (opcional)"
                      value={values.key}
                      onChange={(event) => setField("key", event.target.value)}
                      error={errors.key}
                      hint="Gerada do nome quando vazia. Minúsculas, números, - e _."
                    />
                  </div>
                  <TextArea
                    label="Descrição (opcional)"
                    value={values.description}
                    rows={2}
                    onChange={(event) => setField("description", event.target.value)}
                  />
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={values.isActive}
                      onChange={(event) => setField("isActive", event.target.checked)}
                      className="h-4 w-4 rounded border-border accent-primary"
                    />
                    Sensor ativo (entra na policy enviada ao agente)
                  </label>
                </FormSection>

                <FormSection title="Escopo">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Select
                      label="Escopo"
                      value={String(values.scopeType)}
                      options={scopeOptions}
                      onChange={(event) =>
                        setField("scopeType", Number(event.target.value) as AppApprovalScopeType)
                      }
                      error={errors.scope}
                    />
                    {scopeNeedsClient ? (
                      <Select
                        label="Cliente"
                        value={values.clientId}
                        options={clientOptions}
                        onChange={(event) => {
                          setField("clientId", event.target.value);
                          setField("siteId", "");
                        }}
                        error={errors.scope}
                      />
                    ) : null}
                    {values.scopeType === AppApprovalScopeType.Site ? (
                      <Select
                        label="Site"
                        value={values.siteId}
                        options={siteOptions}
                        onChange={(event) => setField("siteId", event.target.value)}
                      />
                    ) : null}
                  </div>
                  {values.scopeType === AppApprovalScopeType.Agent ? (
                    <p className="text-xs text-muted">
                      O sensor vale apenas para este agente — herança de cliente/site/global é
                      resolvida pelo servidor.
                    </p>
                  ) : null}
                </FormSection>

                <FormSection title="Tipo e Alvo">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Select
                      label="Sistema Operacional Alvo"
                      value={values.targetOs}
                      options={[...SENSOR_TARGET_OS_OPTIONS]}
                      onChange={(event) => {
                        const nextOs = event.target.value as SensorTargetOs;
                        setField("targetOs", nextOs);
                        if (nextOs === "Linux" && WINDOWS_ONLY_SENSOR_TYPES.has(values.sensorType)) {
                          handleTypeChange("DiskSpace");
                        }
                      }}
                      hint="Define em quais sistemas operacionais o sensor será aplicado."
                    />
                    <Select
                      label="Tipo"
                      value={values.sensorType}
                      options={availableSensorTypeOptions}
                      onChange={(event) => handleTypeChange(event.target.value as SensorType)}
                      error={errors.sensorType}
                    />
                    <Input
                      label="Alvo"
                      value={values.target}
                      onChange={(event) => setField("target", event.target.value)}
                      hint={guide.targetHint}
                    />
                    {isScript ? (
                      <p className="text-xs text-muted sm:col-span-2">
                        Em sensores de Script, os canais e o primário são definidos no editor da aba
                        Script.
                      </p>
                    ) : (
                      <div className="space-y-2 sm:col-span-2">
                        {catalog ? (
                          catalogChannels.length > 0 ? (
                            <Select
                              label="Métrica monitorada"
                              value={values.monitoredChannel}
                              options={catalogChannels.map((channel) => ({
                                value: channel.key,
                                label: channel.label,
                              }))}
                              onChange={(event) => handleMetricChange(event.target.value)}
                              error={errors.monitoredChannel}
                              hint={metricHint}
                            />
                          ) : (
                            <p className="rounded-lg border border-border bg-surface-light/60 px-3 py-2 text-xs text-muted">
                              Este tipo não tem métricas com limiar configurável: o valor exibido vem
                              do coletor.
                            </p>
                          )
                        ) : (
                          <>
                            <Select
                              label="Métrica monitorada"
                              value=""
                              options={[
                                {
                                  value: "",
                                  label: catalogLoading
                                    ? "Carregando métricas..."
                                    : "Catálogo de métricas indisponível",
                                },
                              ]}
                              disabled
                              error={errors.monitoredChannel}
                              hint="Catálogo de canais do servidor (unidade, direção e canais com limiar)."
                            />
                            {catalogLoading ? (
                              <p role="status" className="text-xs text-muted">
                                Carregando métricas disponíveis…
                              </p>
                            ) : catalogError ? (
                              <div
                                role="alert"
                                className="flex flex-wrap items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 p-2 text-xs text-danger"
                              >
                                <span className="min-w-0 flex-1">
                                  Não foi possível carregar as métricas monitoradas. O salvamento
                                  fica bloqueado até carregar o catálogo.
                                </span>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => void catalogQuery.refetch()}
                                >
                                  Tentar novamente
                                </Button>
                              </div>
                            ) : null}
                          </>
                        )}
                      </div>
                    )}
                    <div
                      className="space-y-3 rounded-lg border border-border bg-surface-light/60 p-3 sm:col-span-2"
                      data-testid="sensor-type-guide"
                    >
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                          Alvo esperado
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">{guide.targetHint}</p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                          Campos relacionados
                        </p>
                        <ul className="mt-1 flex flex-wrap gap-1.5">
                          {guide.relatedFields.map((field) => (
                            <li
                              key={field}
                              className="rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground"
                            >
                              {field}
                            </li>
                          ))}
                        </ul>
                        <p className="mt-2 text-[11px] text-muted">{thresholdHint}</p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                          Exemplos — clique para preencher o alvo
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {guideExamples.map((example) => (
                            <button
                              key={example || "__padrao__"}
                              type="button"
                              onClick={() => setField("target", example)}
                              className="rounded-md border border-border bg-surface px-2 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
                              aria-label={`Usar exemplo de alvo ${example || "padrão"}`}
                            >
                              {example || "(vazio = padrão)"}
                            </button>
                          ))}
                        </div>
                      </div>
                      {guide.optionsExample ? (
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Opções (optionsJson)
                          </p>
                          <code className="mt-1 block overflow-x-auto rounded border border-border bg-surface px-2 py-1 text-[11px] text-muted-foreground">
                            {guide.optionsExample}
                          </code>
                        </div>
                      ) : null}
                    </div>
                  </div>
                  {metricNotice ? (
                    <p
                      role="status"
                      aria-live="polite"
                      className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning"
                    >
                      {metricNotice}
                    </p>
                  ) : null}
                </FormSection>
              </>
            ) : null}

            {activeTab === "thresholds" ? (
              <>
                <FormSection title="Limiares">
                  {!thresholdsAvailable ? (
                    <p className="text-xs text-muted">
                      {catalog
                        ? "Este tipo não tem métrica com limiar configurável: o status vem do estado coletado (ex.: serviço em execução)."
                        : "Carregando o catálogo de métricas para definir os limiares..."}
                    </p>
                  ) : (
                    <>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Select
                          label="Direção"
                          value={values.comparison}
                          options={SENSOR_COMPARISON_OPTIONS}
                          onChange={(event) =>
                            setField("comparison", event.target.value as SensorComparison)
                          }
                        />
                        <Input
                          label="Atenção"
                          type="number"
                          step="any"
                          value={values.warningThreshold}
                          onChange={(event) => setField("warningThreshold", event.target.value)}
                          error={errors.warningThreshold}
                        />
                        <Input
                          label="Crítico"
                          type="number"
                          step="any"
                          value={values.criticalThreshold}
                          onChange={(event) => setField("criticalThreshold", event.target.value)}
                          error={errors.criticalThreshold}
                        />
                      </div>
                      {isScript ? (
                        <Select
                          label="Unidade dos limiares"
                          value={values.thresholdUnit}
                          options={SENSOR_UNIT_OPTIONS}
                          onChange={(event) =>
                            setField("thresholdUnit", event.target.value as SensorChannelUnit)
                          }
                        />
                      ) : (
                        <div className="space-y-1">
                          <span className="block text-sm font-medium text-muted-foreground">
                            Unidade dos limiares
                          </span>
                          <p
                            aria-label="Unidade dos limiares"
                            data-testid="threshold-unit"
                            className="rounded-xl border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
                          >
                            {SENSOR_UNIT_LABELS[effectiveThresholdUnit]}
                          </p>
                          <p className="text-xs text-muted">
                            Definida pela métrica monitorada selecionada (não editável).
                          </p>
                        </div>
                      )}
                      <p className="text-xs text-muted">
                        {values.comparison === "LowerIsWorse"
                          ? "Quanto menor, pior: atenção deve ser MAIOR que o crítico (espaço livre, uptime)."
                          : "Quanto maior, pior: atenção deve ser MENOR que o crítico (CPU, latência)."}
                      </p>
                    </>
                  )}
                </FormSection>

                <FormSection title="Coleta e Estabilidade">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      label="Intervalo (segundos)"
                      type="number"
                      min={0}
                      value={values.intervalSeconds}
                      onChange={(event) => setField("intervalSeconds", event.target.value)}
                      error={errors.intervalSeconds}
                      hint="0 = herdar o intervalo padrão do agente."
                    />
                    <Input
                      label="Timeout (segundos)"
                      type="number"
                      min={MIN_TIMEOUT_SECONDS}
                      max={MAX_TIMEOUT_SECONDS}
                      value={values.timeoutSeconds}
                      onChange={(event) => setField("timeoutSeconds", event.target.value)}
                      error={errors.timeoutSeconds}
                    />
                    <Input
                      label="Falhas antes de alertar"
                      type="number"
                      min={MIN_FAILS_BEFORE_ALERT}
                      max={MAX_FAILS_BEFORE_ALERT}
                      value={values.failsBeforeAlert}
                      onChange={(event) => setField("failsBeforeAlert", event.target.value)}
                      error={errors.failsBeforeAlert}
                      hint="Amostras consecutivas falhando antes de abrir alerta."
                    />
                    <Input
                      label="Amostras para agravar (histerese)"
                      type="number"
                      min={MIN_SUSTAIN_SAMPLES}
                      max={MAX_SUSTAIN_SAMPLES}
                      value={values.sustainSamples}
                      onChange={(event) => setField("sustainSamples", event.target.value)}
                      error={errors.sustainSamples}
                      hint={describeSustainSamples(
                        Number(values.sustainSamples.trim() || DEFAULT_SUSTAIN_SAMPLES),
                      )}
                    />
                  </div>
                  {values.sensorType === "Service" ? (
                    <div className="space-y-1 pt-1">
                      <label className="flex items-center gap-2 text-sm text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={values.restartIfStopped}
                          onChange={(event) => setField("restartIfStopped", event.target.checked)}
                          className="h-4 w-4 rounded border-border accent-primary"
                        />
                        Reiniciar se parado
                      </label>
                      <p className="pl-6 text-[11px] text-muted">
                        Tenta reiniciar o serviço automaticamente quando ele estiver parado.
                        O resultado volta no próprio sensor (tentativa e sucesso do reinício).
                      </p>
                    </div>
                  ) : null}
                  {values.sensorType === "HttpProbe" ? (
                    <div className="space-y-3 border-t border-border pt-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Opções HTTP
                      </p>
                      <div className="flex flex-wrap gap-4">
                        <label className="flex items-center gap-2 text-sm text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={values.httpInsecureSkipVerify}
                            onChange={(event) =>
                              setField("httpInsecureSkipVerify", event.target.checked)
                            }
                            className="h-4 w-4 rounded border-border accent-primary"
                          />
                          Ignorar erros de certificado TLS
                        </label>
                        <label className="flex items-center gap-2 text-sm text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={values.httpFollowRedirects}
                            onChange={(event) =>
                              setField("httpFollowRedirects", event.target.checked)
                            }
                            className="h-4 w-4 rounded border-border accent-primary"
                          />
                          Seguir redirecionamentos
                        </label>
                      </div>
                      <Input
                        label="Texto esperado no corpo (opcional)"
                        value={values.httpExpectedBodyContains}
                        onChange={(event) =>
                          setField("httpExpectedBodyContains", event.target.value)
                        }
                        placeholder="Ex.: ok"
                        hint="Se preenchido, o sensor falha quando o corpo da resposta (até 4 MiB) não contiver este texto."
                      />
                      <TextArea
                        label="Cabeçalhos HTTP (JSON opcional)"
                        value={values.httpHeadersJson}
                        onChange={(event) => setField("httpHeadersJson", event.target.value)}
                        error={errors.httpHeadersJson}
                        placeholder={'{"Authorization": "Bearer ..."}'}
                        rows={3}
                      />
                    </div>
                  ) : null}
                </FormSection>
              </>
            ) : null}

            {activeTab === "alerts" ? (
              <>
                <FormSection title="Alertas">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Select
                      label="Severidade mínima para alertar"
                      value={values.minSeverityToAlert}
                      options={SENSOR_SEVERITY_OPTIONS}
                      onChange={(event) =>
                        setField("minSeverityToAlert", event.target.value as SensorSeverity)
                      }
                    />
                    <Select
                      label="Severidade quando falha"
                      value={values.severityWhenFailing}
                      options={SENSOR_SEVERITY_OPTIONS}
                      onChange={(event) =>
                        setField("severityWhenFailing", event.target.value as SensorSeverity)
                      }
                    />
                  </div>
                </FormSection>

                {/* Vínculo do sensor com o auto-ticket. É a resposta à pergunta
                    "quais sensores podem abrir chamado?" no nível do próprio sensor. */}
                <FormSection title="Auto-ticket">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Select
                      label="Este sensor pode abrir chamado?"
                      value={values.autoTicketPolicy}
                      options={[
                        { value: "Never", label: "Nunca" },
                        { value: "OnEscalation", label: "Só na abertura/escala" },
                        { value: "Always", label: "Sempre que alertar" },
                      ]}
                      onChange={(event) =>
                        setField("autoTicketPolicy", event.target.value as SensorAutoTicketPolicy)
                      }
                      hint="“Nunca” vence as listas da política, mesmo que o sensor esteja nelas."
                    />
                    <Select
                      label="Impacto"
                      value={values.autoTicketImpact}
                      options={[
                        { value: "Low", label: "Baixo" },
                        { value: "Medium", label: "Médio" },
                        { value: "High", label: "Alto" },
                        { value: "Critical", label: "Crítico" },
                      ]}
                      onChange={(event) =>
                        setField("autoTicketImpact", event.target.value as AutoTicketImpact)
                      }
                      hint="Funciona como piso da prioridade sugerida pela IA."
                    />
                    <Input
                      label="Duração mínima em falha (s)"
                      type="number"
                      min={0}
                      value={values.autoTicketMinDurationSeconds}
                      onChange={(event) =>
                        setField("autoTicketMinDurationSeconds", event.target.value)
                      }
                      hint="Vazio ou 0 = herda a política hierárquica."
                    />
                  </div>
                  <p className="text-xs text-muted">
                    O chamado só é aberto se a política do escopo (Global/Cliente/Site) também
                    permitir. Estas opções restringem <strong>este</strong> sensor dentro dela.
                  </p>
                </FormSection>
              </>
            ) : null}

            {activeTab === "script" && isScript ? (
              <FormSection title="Script">
                <Select
                  label="Sistema Operacional Alvo"
                  value={values.targetOs}
                  options={[...SENSOR_TARGET_OS_OPTIONS]}
                  onChange={(event) => setField("targetOs", event.target.value as SensorTargetOs)}
                  hint="Escolha Windows, Linux ou Ambos (exige script para os dois sistemas)."
                />

                {(values.targetOs === "Windows" || values.targetOs === "All") ? (
                  <div className="space-y-3 rounded-lg border border-border bg-surface-light/60 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Script Windows
                      </p>
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant={values.windowsScriptMode === "catalog" ? "primary" : "ghost"}
                          onClick={() => setField("windowsScriptMode", "catalog")}
                        >
                          Catálogo
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={values.windowsScriptMode === "inline" ? "primary" : "ghost"}
                          onClick={() => setField("windowsScriptMode", "inline")}
                        >
                          Inline
                        </Button>
                      </div>
                    </div>
                    {values.windowsScriptMode === "catalog" ? (
                      <Select
                        label="Script Windows do catálogo"
                        value={values.scriptId}
                        options={windowsScriptOptions}
                        onChange={(event) => setField("scriptId", event.target.value)}
                        error={errors.scriptId}
                        hint="O script deve emitir as métricas no protocolo MDZ_METRIC."
                      />
                    ) : (
                      <div className="space-y-2">
                        <Select
                          label="Interpretador"
                          value={values.windowsInlineShell}
                          options={[
                            { value: "powershell", label: "PowerShell" },
                            { value: "cmd", label: "CMD / Batch" },
                            { value: "python", label: "Python" },
                          ]}
                          onChange={(event) => setField("windowsInlineShell", event.target.value)}
                        />
                        <TextArea
                          label="Conteúdo do script Windows"
                          value={values.windowsInlineContent}
                          rows={5}
                          onChange={(event) => setField("windowsInlineContent", event.target.value)}
                          error={errors.windowsInlineContent}
                          placeholder='Write-Output "MDZ_METRIC:valor=42"'
                        />
                      </div>
                    )}
                  </div>
                ) : null}

                {(values.targetOs === "Linux" || values.targetOs === "All") ? (
                  <div className="space-y-3 rounded-lg border border-border bg-surface-light/60 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Script Linux
                      </p>
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant={values.linuxScriptMode === "catalog" ? "primary" : "ghost"}
                          onClick={() => setField("linuxScriptMode", "catalog")}
                        >
                          Catálogo
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={values.linuxScriptMode === "inline" ? "primary" : "ghost"}
                          onClick={() => setField("linuxScriptMode", "inline")}
                        >
                          Inline
                        </Button>
                      </div>
                    </div>
                    {values.linuxScriptMode === "catalog" ? (
                      <Select
                        label="Script Linux do catálogo"
                        value={values.linuxScriptId}
                        options={linuxScriptOptions}
                        onChange={(event) => setField("linuxScriptId", event.target.value)}
                        error={errors.linuxScriptId}
                        hint="Aceita Shell (bash/sh) ou Python. Deve emitir MDZ_METRIC."
                      />
                    ) : (
                      <div className="space-y-2">
                        <Select
                          label="Interpretador"
                          value={values.linuxInlineShell}
                          options={[
                            { value: "bash", label: "Bash" },
                            { value: "sh", label: "POSIX sh" },
                            { value: "python3", label: "Python 3" },
                          ]}
                          onChange={(event) => setField("linuxInlineShell", event.target.value)}
                        />
                        <TextArea
                          label="Conteúdo do script Linux"
                          value={values.linuxInlineContent}
                          rows={5}
                          onChange={(event) => setField("linuxInlineContent", event.target.value)}
                          error={errors.linuxInlineContent}
                          placeholder='echo "MDZ_METRIC:valor=42"'
                        />
                      </div>
                    )}
                  </div>
                ) : null}
                <div className="space-y-2 rounded-lg border border-border bg-surface-light/60 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Canais de métrica
                      </p>
                      <p className="text-[11px] text-muted">
                        Cada canal vira uma série no gráfico. A chave é obrigatória e única;
                        um deles deve ser o primário (valor exibido na tabela).
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={addChannelRow}
                    >
                      <Icon name="add" className="h-4 w-4" />
                      Adicionar canal
                    </Button>
                  </div>
                  {channelRows.length === 0 ? (
                    <p className="text-xs text-muted">
                      Nenhum canal declarado — o backend exige ao menos um.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {channelRows.map((row, index) => (
                        <div
                          key={index}
                          className="grid items-end gap-2 sm:grid-cols-[1.1fr_1.1fr_1.2fr_auto_auto]"
                        >
                          <Input
                            aria-label={`Chave do canal ${index + 1}`}
                            placeholder="ex.: uso_cpu"
                            value={row.key}
                            onChange={(event) =>
                              updateChannelRow(index, "key", event.target.value)
                            }
                          />
                          <Input
                            aria-label={`Rótulo do canal ${index + 1}`}
                            placeholder="ex.: Uso de CPU"
                            value={row.label}
                            onChange={(event) =>
                              updateChannelRow(index, "label", event.target.value)
                            }
                          />
                          <Select
                            aria-label={`Unidade do canal ${index + 1}`}
                            value={row.unit}
                            options={SENSOR_UNIT_OPTIONS}
                            onChange={(event) =>
                              updateChannelRow(
                                index,
                                "unit",
                                event.target.value as SensorChannelUnit,
                              )
                            }
                          />
                          <label className="flex items-center gap-1.5 pb-2 text-xs text-muted-foreground">
                            <input
                              type="checkbox"
                              checked={row.isPrimary}
                              aria-label={`Canal ${index + 1} é o primário`}
                              onChange={(event) => {
                                if (event.target.checked) markPrimaryChannelRow(index);
                                else updateChannelRow(index, "isPrimary", false);
                              }}
                              className="h-4 w-4 rounded border-border accent-primary"
                            />
                            Primário
                          </label>
                          <button
                            type="button"
                            aria-label={`Remover canal ${index + 1}`}
                            title="Remover canal"
                            onClick={() => removeChannelRow(index)}
                            className="mb-1 rounded-lg p-1.5 text-muted-foreground hover:bg-surface-hover hover:text-danger"
                          >
                            <Icon name="delete" className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {errors.channels ? (
                    <p role="alert" className="text-xs text-danger">
                      {errors.channels}
                    </p>
                  ) : null}
                </div>
                <TextArea
                  label="Extratores (JSON)"
                  value={values.extractorsJson}
                  rows={5}
                  onChange={(event) => setField("extractorsJson", event.target.value)}
                  error={errors.extractorsJson}
                  hint="Lista de extratores (regex/json/mdz) por canal. Use as mesmas chaves declaradas acima."
                />
                <TextArea
                  label="Mapa de exit codes (JSON)"
                  value={values.exitCodeMapJson}
                  rows={4}
                  onChange={(event) => setField("exitCodeMapJson", event.target.value)}
                  error={errors.exitCodeMapJson}
                  hint="Regras de status/severidade por código de saída (status/severity por exit code)."
                />
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-light/60 p-3">
                  <p className="text-xs text-muted-foreground">
                    Presets de exit code, exemplos de extrator por tipo e o protocolo MDZ
                    ficam no editor completo.
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={abrirEditorCompleto}
                  >
                    <Icon name="open_in_new" className="h-4 w-4" />
                    Abrir editor completo
                  </Button>
                </div>
              </FormSection>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={isSaving}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isSaving}
              disabled={catalogBlocked}
            >
              {isEditing ? "Salvar" : "Criar sensor"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
