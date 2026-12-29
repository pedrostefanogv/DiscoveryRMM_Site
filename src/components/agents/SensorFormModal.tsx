import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Badge, Button, Icon, Loading, Modal } from "@/components/ui";
import { AppApprovalScopeType, AutomationScriptType } from "@/api/types";
import { describeSensorsError } from "@/api/sensors";
import type {
  SensorItem,
  SensorType,
  SensorUpsertRequest,
} from "@/api";
import { useSensorChannelCatalog, useSensorDefinitions } from "@/hooks/useSensors";
import { useAutomationScripts } from "@/hooks/useAutomation";
import { useClients } from "@/hooks/useClients";
import { useSites } from "@/hooks/useSites";
import {
  SENSOR_COMPARISON_LABELS,
  SENSOR_TYPE_LABELS,
  SENSOR_TYPE_OPTIONS,
  SENSOR_UNIT_LABELS,
  WINDOWS_ONLY_SENSOR_TYPES,
  defaultMonitoredChannel,
  emptySensorChannelRow,
  isScriptCompatibleWithOs,
  normalizeAutomationScriptType,
  sensorChannelRowsFromChannels,
  sensorChannelsFromRows,
  sensorMonitoredChannelOptions,
  sensorScopeLabel,
  sensorTargetOsBadgeColor,
  sensorTargetOsLabel,
  sensorTypeChannels,
  type SensorChannelRow,
} from "@/components/agents/sensorUtils";
import {
  buildSensorUpsertRequest,
  emptyValues,
  tabErrorCount,
  tabForErrors,
  tabHasError,
  validateSensorForm,
  valuesFromDefinition,
  valuesFromItem,
  type FormErrors,
  type FormValues,
  type SensorModalTab,
} from "./sensor-form/sensorFormTypes";
import { SensorGeneralTab } from "./sensor-form/SensorGeneralTab";
import { SensorScriptsTab } from "./sensor-form/SensorScriptsTab";
import { SensorFieldsTab } from "./sensor-form/SensorFieldsTab";
import { SensorThresholdsTab } from "./sensor-form/SensorThresholdsTab";
import { SensorAlertsTab } from "./sensor-form/SensorAlertsTab";
import type { SensorScriptTemplate } from "./sensor-form/sensorTemplates";
import {
  clearSensorScriptDraft,
  loadSensorScriptDraft,
  saveSensorScriptDraft,
} from "./sensor-form/sensorScriptDraft";

interface SensorFormModalProps {
  open: boolean;
  onClose: () => void;
  agentId: string;
  clientId: string | null;
  siteId: string | null;
  /** True quando aberto a partir de um agente Linux. */
  isLinux?: boolean;
  /** RBAC: false bloqueia criação/edição de scripts inline (Admin/Manager = true). */
  canUseInlineScript?: boolean;
  /** Sensor em edição; null = criar. */
  sensor: SensorItem | null;
  isSaving: boolean;
  onSave: (data: SensorUpsertRequest, sensorId?: string) => Promise<void>;
}

const FORM_ID = "sensor-form-modal-form";

export default function SensorFormModal({
  open,
  onClose,
  agentId,
  clientId,
  siteId,
  isLinux = false,
  canUseInlineScript = true,
  sensor,
  isSaving,
  onSave,
}: SensorFormModalProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [values, setValues] = useState<FormValues>(() =>
    emptyValues(agentId, clientId, siteId, isLinux),
  );
  const [activeTab, setActiveTab] = useState<SensorModalTab>("general");
  const tabRefs = useRef<Record<SensorModalTab, HTMLButtonElement | null>>({
    general: null,
    scripts: null,
    fields: null,
    thresholds: null,
    alerts: null,
  });
  const [channelRows, setChannelRows] = useState<SensorChannelRow[]>([]);
  const [errors, setErrors] = useState<FormErrors>({});
  const [metricNotice, setMetricNotice] = useState<string | null>(null);
  const [monitoredChannelTouched, setMonitoredChannelTouched] = useState(false);

  const channels = useMemo(() => sensorChannelsFromRows(channelRows), [channelRows]);

  const definitions = useSensorDefinitions({ includeInactive: true }, open && Boolean(sensor));
  const definition = useMemo(
    () => definitions.data?.find((item) => item.id === sensor?.sensorId) ?? null,
    [definitions.data, sensor?.sensorId],
  );

  const catalogQuery = useSensorChannelCatalog(open);
  const catalog = catalogQuery.data;
  const catalogLoading = Boolean(catalogQuery.isLoading) && !catalog;
  const catalogError = Boolean(catalogQuery.isError) && !catalog;

  const clients = useClients(open);
  const sites = useSites(values.clientId || undefined);
  const scripts = useAutomationScripts({ limit: 100, activeOnly: true });

  // Hidratação na abertura (incluindo retorno do editor completo /sensors/script).
  useEffect(() => {
    if (!open) return;
    setErrors({});
    setMetricNotice(null);
    setMonitoredChannelTouched(false);
    setActiveTab("general");

    const draft = !sensor ? loadSensorScriptDraft() : null;
    if (draft?.applied) {
      const base = emptyValues(agentId, clientId, siteId, isLinux);
      setValues({
        ...base,
        sensorType: "Script",
        autoTicketPolicy: "Never",
        targetOs: draft.targetOs,
        scriptId: draft.scriptId,
        linuxScriptId: draft.linuxScriptId,
        windowsScriptMode: draft.windowsScriptMode,
        windowsInlineShell: draft.windowsInlineShell || "powershell",
        windowsInlineContent: draft.windowsInlineContent,
        linuxScriptMode: draft.linuxScriptMode,
        linuxInlineShell: draft.linuxInlineShell || "bash",
        linuxInlineContent: draft.linuxInlineContent,
        extractorsJson: draft.extractorsJson,
        exitCodeMapJson: draft.exitCodeMapJson,
      });
      const keys = draft.channelsCsv
        .split(/[,\n]/)
        .map((k) => k.trim())
        .filter(Boolean);
      setChannelRows(
        keys.map((key, idx) => ({
          ...emptySensorChannelRow("Count", "Number"),
          key,
          label: key,
          isPrimary: idx === 0,
          rollup: idx === 0,
        })),
      );
      setActiveTab("scripts");
      clearSensorScriptDraft();
      return;
    }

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
    if (definitions.isLoading) return;
    setValues(valuesFromItem(sensor, clientId, siteId));
    setChannelRows(sensorChannelRowsFromChannels(sensor.channels));
  }, [open, sensor, definition, definitions.isLoading, agentId, clientId, siteId, isLinux]);

  // Alinha métrica monitorada e unidade ao catálogo oficial.
  useEffect(() => {
    if (!open || !catalog) return;
    setValues((current) => {
      if (current.sensorType === "Script") return current;
      const options = sensorMonitoredChannelOptions(catalog, current.sensorType);
      if (options.length === 0) {
        if (
          current.monitoredChannel === "" &&
          current.warningThreshold === "" &&
          current.criticalThreshold === ""
        ) {
          return current;
        }
        return { ...current, monitoredChannel: "", warningThreshold: "", criticalThreshold: "" };
      }
      const currentChannel = options.find((ch) => ch.key === current.monitoredChannel);
      if (currentChannel) {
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

  const setField = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const handleTypeChange = (sensorType: SensorType) => {
    if (sensorType !== "Script" && (activeTab === "scripts" || activeTab === "fields")) {
      setActiveTab("general");
    }
    if (sensorType === values.sensorType) return;
    setMonitoredChannelTouched(true);
    const nextChannel = defaultMonitoredChannel(catalog, sensorType);
    setValues((current) => ({
      ...current,
      sensorType,
      // Novos sensores de Script nascem em Homologação (AutoTicketPolicy = Never).
      autoTicketPolicy:
        !sensor && sensorType === "Script" ? "Never" : current.autoTicketPolicy,
      monitoredChannel: nextChannel?.key ?? "",
      thresholdUnit: nextChannel?.unit ?? "Count",
      comparison: nextChannel?.defaultComparison ?? "HigherIsWorse",
      warningThreshold: "",
      criticalThreshold: "",
    }));
    setMetricNotice(
      nextChannel
        ? `Tipo alterado para “${SENSOR_TYPE_LABELS[sensorType]}”. Métrica redefinida para “${nextChannel.label}” e os limiares de atenção e crítico foram limpos.`
        : `Tipo alterado para “${SENSOR_TYPE_LABELS[sensorType]}”. Os limiares de atenção e crítico foram limpos.`,
    );
    setErrors((current) => {
      const { monitoredChannel: _m, warningThreshold: _w, criticalThreshold: _c, ...rest } = current;
      return rest;
    });
  };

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
      `Métrica alterada para “${channel.label}” (${SENSOR_UNIT_LABELS[channel.unit]}).${direction} Os limiares de atenção e crítico foram limpos.`,
    );
  };

  const handleApplyTemplate = (template: SensorScriptTemplate) => {
    setValues((current) => ({
      ...current,
      name: current.name.trim() || template.label,
      windowsTarget: template.windowsTarget,
      linuxTarget: template.linuxTarget,
      exitCodeMapJson: template.exitCodeMapJson,
      autoTicketPolicy: !sensor ? "Never" : current.autoTicketPolicy,
      ...(canUseInlineScript
        ? {
            windowsScriptMode: "inline" as const,
            windowsInlineShell: template.windowsShell,
            windowsInlineContent: template.windowsContent,
            linuxScriptMode: "inline" as const,
            linuxInlineShell: template.linuxShell,
            linuxInlineContent: template.linuxContent,
          }
        : {}),
    }));
    setChannelRows(template.channels.map((ch) => ({ ...ch })));
  };

  const abrirEditorCompleto = () => {
    const chaves = channelRows.map((row) => row.key.trim()).filter(Boolean).join(",");
    saveSensorScriptDraft({
      returnPath: `${location.pathname}${location.search}`,
      targetOs: values.targetOs,
      scriptId: values.scriptId,
      linuxScriptId: values.linuxScriptId,
      windowsScriptMode: values.windowsScriptMode,
      windowsInlineShell: values.windowsInlineShell,
      windowsInlineContent: values.windowsInlineContent,
      linuxScriptMode: values.linuxScriptMode,
      linuxInlineShell: values.linuxInlineShell,
      linuxInlineContent: values.linuxInlineContent,
      extractorsJson: values.extractorsJson,
      exitCodeMapJson: values.exitCodeMapJson,
      channelsCsv: chaves,
      applied: false,
    });
    const params = new URLSearchParams();
    params.set("targetOs", values.targetOs);
    if (values.scriptId.trim()) params.set("scriptId", values.scriptId.trim());
    if (values.linuxScriptId.trim()) params.set("linuxScriptId", values.linuxScriptId.trim());
    if (chaves) params.set("channels", chaves);
    navigate(`/sensors/script?${params.toString()}`);
  };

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
    if (values.scriptId && !options.some((o) => o.value === values.scriptId)) {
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
    if (values.linuxScriptId && !options.some((o) => o.value === values.linuxScriptId)) {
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

  const catalogChannels = useMemo(
    () => sensorMonitoredChannelOptions(catalog, values.sensorType),
    [catalog, values.sensorType],
  );
  const selectedChannel =
    catalogChannels.find((ch) => ch.key === values.monitoredChannel) ?? null;
  const persistedMonitoredChannel = definition
    ? definition.monitoredChannel
    : sensor?.monitoredChannel ?? null;
  const nativePrimaryChannelKey =
    sensorTypeChannels(catalog, values.sensorType).find((ch) => ch.isPrimary)?.key ?? null;
  const showingDefaultMetric = !monitoredChannelTouched && !persistedMonitoredChannel;
  const catalogBlocked = !isScript && !catalog;
  const thresholdsAvailable = isScript || catalogChannels.length > 0;
  const effectiveThresholdUnit = isScript
    ? values.thresholdUnit
    : selectedChannel?.unit ?? values.thresholdUnit;
  const metricChannelDetail = selectedChannel
    ? `Chave ${selectedChannel.key} · ${SENSOR_UNIT_LABELS[selectedChannel.unit]}.`
    : "";
  const metricHint = selectedChannel
    ? showingDefaultMetric
      ? sensor
        ? `Sugestão padrão para os limiares até você escolher uma métrica. Enquanto não escolher, o valor principal segue o canal efetivo do tipo (sem override). ${metricChannelDetail}`
        : `Sugestão padrão para os limiares até você escolher uma métrica. ${metricChannelDetail}`
      : `${metricChannelDetail} Define o valor principal e a série inicial do gráfico.`
    : "Define o valor principal e a série inicial do gráfico.";

  const addChannelRow = () => setChannelRows((rows) => [...rows, emptySensorChannelRow()]);
  const removeChannelRow = (index: number) =>
    setChannelRows((rows) => rows.filter((_, pos) => pos !== index));
  const updateChannelRow = <K extends keyof SensorChannelRow>(
    index: number,
    key: K,
    value: SensorChannelRow[K],
  ) => {
    setChannelRows((rows) =>
      rows.map((row, pos) => (pos === index ? { ...row, [key]: value } : row)),
    );
  };
  const markPrimaryChannelRow = (index: number) => {
    setChannelRows((rows) =>
      rows.map((row, pos) => ({ ...row, isPrimary: pos === index })),
    );
  };

  const modalTabs = useMemo<
    Array<{
      id: SensorModalTab;
      label: string;
      icon: "tune" | "code" | "description" | "speed" | "notifications";
      count?: number;
    }>
  >(() => {
    if (isScript) {
      return [
        { id: "general", label: "Geral", icon: "tune" },
        { id: "scripts", label: "Scripts", icon: "code" },
        { id: "fields", label: "Campos", icon: "description", count: channelRows.length || undefined },
        { id: "thresholds", label: "Limiares", icon: "speed" },
        { id: "alerts", label: "Alertas", icon: "notifications" },
      ];
    }
    return [
      { id: "general", label: "Geral", icon: "tune" },
      { id: "thresholds", label: "Limiares & Coleta", icon: "speed" },
      { id: "alerts", label: "Alertas & Auto-ticket", icon: "notifications" },
    ];
  }, [isScript, channelRows.length]);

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
    const nextErrors = validateSensorForm(values, channelRows, catalog, isSharedPythonScript);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const firstErrorTab = tabForErrors(nextErrors);
      if (firstErrorTab) selectModalTab(firstErrorTab);
      return;
    }
    try {
      const validSelected = catalogChannels.some((ch) => ch.key === values.monitoredChannel)
        ? values.monitoredChannel
        : null;
      let monitoredChannel: string | null = null;
      if (!isScript && validSelected) {
        if (!sensor) {
          monitoredChannel = validSelected === nativePrimaryChannelKey ? null : validSelected;
        } else if (monitoredChannelTouched) {
          monitoredChannel = validSelected;
        } else if (
          persistedMonitoredChannel &&
          catalogChannels.some((ch) => ch.key === persistedMonitoredChannel)
        ) {
          monitoredChannel = persistedMonitoredChannel;
        }
      }
      await onSave(
        buildSensorUpsertRequest(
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

  const firstErrTab = tabForErrors(errors);
  const totalErrors = modalTabs.reduce((acc, tab) => acc + tabErrorCount(tab.id, errors), 0);
  const primaryFieldKey = isScript
    ? channelRows.find((r) => r.isPrimary)?.key || channelRows[0]?.key || "—"
    : selectedChannel?.key || "—";

  const footerContent = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0 text-xs text-muted">
        {totalErrors > 0 && firstErrTab ? (
          <button
            type="button"
            onClick={() => selectModalTab(firstErrTab)}
            className="font-medium text-danger hover:underline"
          >
            ⚠ {totalErrors} {totalErrors === 1 ? "erro" : "erros"} — ir para{" "}
            {modalTabs.find((t) => t.id === firstErrTab)?.label}
          </button>
        ) : (
          <span>
            {isScript
              ? `${channelRows.length} campo(s) · padrão: ${primaryFieldKey} · saída: ${
                  values.captureOutput === "onFailure"
                    ? "em falha"
                    : values.captureOutput === "none"
                      ? "desativada"
                      : "sempre"
                }`
              : `Métrica: ${primaryFieldKey} · ${values.storeSamples ? "com histórico" : "sem histórico"}`}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" variant="secondary" onClick={onClose} disabled={isSaving}>
          Cancelar
        </Button>
        <Button
          type="submit"
          form={FORM_ID}
          variant="primary"
          loading={isSaving}
          disabled={catalogBlocked}
        >
          {isEditing ? "Salvar" : "Criar sensor"}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? `Editar sensor — ${sensor?.name ?? ""}` : "Novo sensor"}
      maxWidth="max-w-4xl"
      heightClassName="h-[min(86dvh,660px)]"
      footer={isEditing && definitions.isLoading ? undefined : footerContent}
    >
      {isEditing && definitions.isLoading ? (
        <Loading message="Carregando definição do sensor..." />
      ) : (
        <form id={FORM_ID} onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
          {errors.general ? (
            <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-2 text-sm text-danger">
              {errors.general}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Badge color="accent">{SENSOR_TYPE_LABELS[values.sensorType]}</Badge>
            <Badge color="slate">Escopo: {sensorScopeLabel(values.scopeType)}</Badge>
            <Badge color={sensorTargetOsBadgeColor(values.targetOs)}>
              SO: {sensorTargetOsLabel(values.targetOs)}
            </Badge>
            <Badge color={values.isActive ? "success" : "warning"}>
              {values.isActive ? "Ativo" : "Inativo"}
            </Badge>
            {values.autoTicketPolicy === "Never" ? (
              <Badge color="slate">Homologação</Badge>
            ) : null}
          </div>

          <div
            role="tablist"
            aria-label="Seções do formulário de sensor"
            className="flex flex-nowrap overflow-x-auto border-b border-border gap-1"
          >
            {modalTabs.map((tab, index) => {
              const isSelected = activeTab === tab.id;
              const errCount = tabErrorCount(tab.id, errors);
              const hasError = tabHasError(tab.id, errors);
              return (
                <button
                  key={tab.id}
                  id={`sensor-tab-${tab.id}`}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`sensor-panel-${tab.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => selectModalTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                  className={[
                    "relative flex-none whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
                    isSelected
                      ? "text-primary after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary"
                      : "text-text-secondary hover:text-text-primary",
                  ].join(" ")}
                >
                  <Icon name={tab.icon} className="h-4 w-4" />
                  <span>{tab.label}</span>
                  {tab.count !== undefined && !hasError ? (
                    <span className="rounded-full bg-surface-light px-1.5 text-[10px] text-muted-foreground">
                      {tab.count}
                    </span>
                  ) : null}
                  {hasError ? (
                    <span
                      className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white"
                      aria-label={`${errCount} erro(s)`}
                    >
                      {errCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div
            role="tabpanel"
            id={`sensor-panel-${activeTab}`}
            aria-labelledby={`sensor-tab-${activeTab}`}
          >
            {activeTab === "general" ? (
              <SensorGeneralTab
                values={values}
                errors={errors}
                isScript={isScript}
                scopeNeedsClient={scopeNeedsClient}
                scopeOptions={scopeOptions}
                clientOptions={clientOptions}
                siteOptions={siteOptions}
                availableSensorTypeOptions={availableSensorTypeOptions}
                catalog={catalog}
                catalogChannels={catalogChannels}
                catalogLoading={catalogLoading}
                catalogError={catalogError}
                metricHint={metricHint}
                metricNotice={metricNotice}
                setField={setField}
                handleTypeChange={handleTypeChange}
                handleMetricChange={handleMetricChange}
                onRetryCatalog={() => void catalogQuery.refetch()}
              />
            ) : null}

            {activeTab === "scripts" && isScript ? (
              <SensorScriptsTab
                values={values}
                errors={errors}
                canUseInlineScript={canUseInlineScript}
                windowsScriptOptions={windowsScriptOptions}
                linuxScriptOptions={linuxScriptOptions}
                isSharedPythonScript={isSharedPythonScript}
                setField={setField}
                onApplyTemplate={handleApplyTemplate}
                onOpenFullEditor={abrirEditorCompleto}
              />
            ) : null}

            {activeTab === "fields" && isScript ? (
              <SensorFieldsTab
                values={values}
                errors={errors}
                channelRows={channelRows}
                addChannelRow={addChannelRow}
                removeChannelRow={removeChannelRow}
                updateChannelRow={updateChannelRow}
                markPrimaryChannelRow={markPrimaryChannelRow}
                setField={setField}
              />
            ) : null}

            {activeTab === "thresholds" ? (
              <SensorThresholdsTab
                values={values}
                errors={errors}
                isScript={isScript}
                catalogLoaded={Boolean(catalog)}
                thresholdsAvailable={thresholdsAvailable}
                effectiveThresholdUnit={effectiveThresholdUnit}
                setField={setField}
              />
            ) : null}

            {activeTab === "alerts" ? (
              <SensorAlertsTab values={values} setField={setField} />
            ) : null}
          </div>
        </form>
      )}
    </Modal>
  );
}
