import type { ReactNode } from "react";
import { AppApprovalScopeType } from "@/api/types";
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
import {
  DEFAULT_SUSTAIN_SAMPLES,
  MAX_SUSTAIN_SAMPLES,
  MIN_SUSTAIN_SAMPLES,
  SENSOR_THRESHOLD_REQUIRED_TYPES,
  SENSOR_TYPE_LABELS,
  mergeSensorOptionsJson,
  sensorCatalogChannel,
  sensorMonitoredChannelOptions,
  sensorOptionsFromJson,
  type SensorChannelRow,
  validateSensorChannelRows,
} from "@/components/agents/sensorUtils";
import {
  validateExitCodeMap,
  validateExtractors,
  type ScriptValidationResult,
} from "@/utils/sensorScriptValidation";

export const MIN_INTERVAL_SECONDS = 30;
export const MAX_INTERVAL_SECONDS = 86_400;
export const MIN_TIMEOUT_SECONDS = 5;
export const MAX_TIMEOUT_SECONDS = 3_600;
export const MIN_FAILS_BEFORE_ALERT = 1;
export const MAX_FAILS_BEFORE_ALERT = 100;
export const MAX_NAME_LENGTH = 200;

export type CaptureOutputMode = "onFailure" | "always" | "none";

export interface FormValues {
  name: string;
  key: string;
  description: string;
  runbook: string;
  sensorType: SensorType;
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
  sustainSamples: string;
  storeSamples: boolean;
  captureOutput: CaptureOutputMode;
  restartIfStopped: boolean;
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
  windowsTarget: string;
  windowsArguments: string;
  windowsEnvVars: string;
  linuxScriptMode: "catalog" | "inline";
  linuxInlineContent: string;
  linuxInlineShell: string;
  linuxTarget: string;
  linuxArguments: string;
  linuxEnvVars: string;
  extractorsJson: string;
  exitCodeMapJson: string;
  autoTicketPolicy: SensorAutoTicketPolicy;
  autoTicketMinDurationSeconds: string;
  autoTicketImpact: AutoTicketImpact;
}

export type FormErrors = Partial<
  Record<keyof FormValues | "scope" | "general" | "channels", string>
>;

export type SensorModalTab = "general" | "scripts" | "fields" | "thresholds" | "alerts";

export const TAB_ERROR_FIELDS: Record<SensorModalTab, Array<keyof FormErrors>> = {
  general: ["name", "key", "description", "scope", "sensorType", "target", "monitoredChannel"],
  scripts: [
    "scriptId",
    "linuxScriptId",
    "windowsInlineContent",
    "linuxInlineContent",
  ],
  fields: ["channels", "extractorsJson", "exitCodeMapJson"],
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
};

export function tabErrorCount(tab: SensorModalTab, errors: FormErrors): number {
  return TAB_ERROR_FIELDS[tab].filter((field) => Boolean(errors[field])).length;
}

export function tabHasError(tab: SensorModalTab, errors: FormErrors): boolean {
  return tabErrorCount(tab, errors) > 0;
}

export function tabForErrors(errors: FormErrors): SensorModalTab | null {
  const order: SensorModalTab[] = ["general", "scripts", "fields", "thresholds", "alerts"];
  return order.find((tab) => tabHasError(tab, errors)) ?? null;
}

export function defaultScopeType(
  agentId: string,
  clientId: string | null,
  siteId: string | null,
): AppApprovalScopeType {
  if (agentId) return AppApprovalScopeType.Agent;
  if (siteId) return AppApprovalScopeType.Site;
  if (clientId) return AppApprovalScopeType.Client;
  return AppApprovalScopeType.Global;
}

export function emptyValues(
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
    runbook: "",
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
    storeSamples: true,
    captureOutput: "onFailure",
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
    windowsTarget: "",
    windowsArguments: "",
    windowsEnvVars: "",
    linuxScriptMode: "catalog",
    linuxInlineContent: "",
    linuxInlineShell: "bash",
    linuxTarget: "",
    linuxArguments: "",
    linuxEnvVars: "",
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
    windowsTarget: options.windowsTarget ?? "",
    windowsArguments: (options.windowsArguments ?? []).join("\n"),
    windowsEnvVars: (options.windowsEnvVars ?? []).join("\n"),
    linuxScriptMode: (hasLinuxInline ? "inline" : "catalog") as "catalog" | "inline",
    linuxInlineContent: isLinuxOnly
      ? options.linuxInlineContent || legacyInlineContent || ""
      : options.linuxInlineContent || "",
    linuxInlineShell: isLinuxOnly
      ? options.linuxInlineShell || legacyInlineShell || "bash"
      : options.linuxInlineShell || "bash",
    linuxTarget: options.linuxTarget ?? "",
    linuxArguments: (options.linuxArguments ?? []).join("\n"),
    linuxEnvVars: (options.linuxEnvVars ?? []).join("\n"),
  };
}

export function valuesFromItem(
  item: SensorItem,
  clientId: string | null,
  siteId: string | null,
): FormValues {
  const options = sensorOptionsFromJson(item.optionsJson);
  const targetOs: SensorTargetOs = item.targetOs ?? "All";
  return {
    name: item.name,
    key: item.key ?? "",
    description: item.description ?? "",
    runbook: item.runbook ?? "",
    sensorType: item.sensorType,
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
    storeSamples: true,
    captureOutput: options.captureOutput ?? "onFailure",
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
    autoTicketPolicy: item.autoTicketPolicy ?? "OnEscalation",
    autoTicketMinDurationSeconds:
      item.autoTicketMinDurationSeconds && item.autoTicketMinDurationSeconds > 0
        ? String(item.autoTicketMinDurationSeconds)
        : "",
    autoTicketImpact: item.autoTicketImpact ?? "Medium",
  };
}

export function valuesFromDefinition(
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
    runbook: definition.runbook ?? "",
    sensorType: definition.sensorType,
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
    storeSamples: definition.storeSamples !== false,
    captureOutput: options.captureOutput ?? "onFailure",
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

export function parseThreshold(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const parsed = Number(text.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseLineList(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function firstError(result: ScriptValidationResult): string | null {
  return result.errors[0] ?? null;
}

export function validateSensorForm(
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
  if (!Number.isFinite(fails) || fails < MIN_FAILS_BEFORE_ALERT || fails > MAX_FAILS_BEFORE_ALERT) {
    errors.failsBeforeAlert = `Falhas antes de alertar deve estar entre ${MIN_FAILS_BEFORE_ALERT} e ${MAX_FAILS_BEFORE_ALERT}.`;
  }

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
  if (values.warningThreshold.trim() && warning === null) errors.warningThreshold = "Limiar inválido.";
  if (values.criticalThreshold.trim() && critical === null) errors.criticalThreshold = "Limiar inválido.";

  const thresholdChannels = catalog
    ? sensorMonitoredChannelOptions(catalog, values.sensorType)
    : [];
  const thresholdsAvailable = values.sensorType === "Script" || thresholdChannels.length > 0;
  if (thresholdsAvailable) {
    const selectedThresholdChannel = catalog
      ? sensorCatalogChannel(catalog, values.sensorType, values.monitoredChannel)
      : null;
    const effectiveThresholdUnit =
      values.sensorType === "Script"
        ? values.thresholdUnit
        : selectedThresholdChannel?.unit ?? values.thresholdUnit;

    if (warning === null && critical === null && SENSOR_THRESHOLD_REQUIRED_TYPES.has(values.sensorType)) {
      errors.warningThreshold = "Informe o limiar de atenção e/ou crítico.";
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
    const channelsError = validateSensorChannelRows(channelRows);
    if (channelsError) {
      errors.channels = channelsError;
    } else {
      const primary = channelRows.find((row) => row.isPrimary);
      if (primary && primary.dataType !== "Number" && primary.dataType !== "Boolean") {
        errors.channels = "O campo padrão (primário) deve ser do tipo Número ou Booleano.";
      }
    }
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
        errors.httpHeadersJson = 'Cabeçalhos HTTP devem ser um objeto JSON {"Chave":"Valor"}.';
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

export function buildSensorUpsertRequest(
  values: FormValues,
  agentId: string,
  channels: SensorChannel[],
  currentOptionsJson: string | null = null,
  monitoredChannel: string | null = null,
  thresholdUnit: SensorChannelUnit = values.thresholdUnit,
): SensorUpsertRequest {
  const isScript = values.sensorType === "Script";
  const sustainText = values.sustainSamples.trim();
  const sustainSamples =
    sustainText === ""
      ? DEFAULT_SUSTAIN_SAMPLES
      : Math.min(Math.max(Number(sustainText), MIN_SUSTAIN_SAMPLES), MAX_SUSTAIN_SAMPLES);
  return {
    name: values.name.trim(),
    key: values.key.trim() || null,
    description: values.description.trim() || null,
    runbook: values.runbook.trim() || null,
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
    storeSamples: values.storeSamples,
    failsBeforeAlert: Number(values.failsBeforeAlert),
    minSeverityToAlert: values.minSeverityToAlert,
    severityWhenFailing: values.severityWhenFailing,
    autoTicketPolicy: values.autoTicketPolicy,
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
    channels: isScript ? channels : null,
    optionsJson: mergeSensorOptionsJson(currentOptionsJson, {
      sustainSamples,
      captureOutput: values.captureOutput,
      restartIfStopped: values.sensorType === "Service" ? values.restartIfStopped : false,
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
            windowsTarget:
              values.targetOs === "Windows" || values.targetOs === "All"
                ? values.windowsTarget
                : "",
            windowsArguments:
              values.targetOs === "Windows" || values.targetOs === "All"
                ? parseLineList(values.windowsArguments)
                : [],
            windowsEnvVars:
              values.targetOs === "Windows" || values.targetOs === "All"
                ? parseLineList(values.windowsEnvVars)
                : [],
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
            linuxTarget:
              values.targetOs === "Linux" || values.targetOs === "All"
                ? values.linuxTarget
                : "",
            linuxArguments:
              values.targetOs === "Linux" || values.targetOs === "All"
                ? parseLineList(values.linuxArguments)
                : [],
            linuxEnvVars:
              values.targetOs === "Linux" || values.targetOs === "All"
                ? parseLineList(values.linuxEnvVars)
                : [],
          }
        : {
            windowsInlineContent: "",
            windowsInlineShell: "",
            windowsTarget: "",
            windowsArguments: [],
            windowsEnvVars: [],
            linuxInlineContent: "",
            linuxInlineShell: "",
            linuxTarget: "",
            linuxArguments: [],
            linuxEnvVars: [],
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

export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5 rounded-lg border border-border bg-surface-light/40 p-3">
      <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</h4>
      {children}
    </section>
  );
}
