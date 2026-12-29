import { formatBytes } from "@/utils/format";
import { AppApprovalScopeType, AutomationScriptType } from "@/api/types";
import type {
  SensorChannel,
  SensorChannelCatalog,
  SensorChannelCatalogEntry,
  SensorChannelUnit,
  SensorComparison,
  SensorEventKind,
  SensorFieldDataType,
  SensorItem,
  SensorSeries,
  SensorSeriesChannel,
  SensorSeverity,
  SensorStatus,
  SensorType,
  SensorUpsertRequest,
} from "@/api";

/**
 * Rótulos e formatadores da aba "Sensores".
 *
 * Ficam fora do painel porque badge, sparkline, gráfico e formulário precisam
 * das MESMAS palavras (status/tipo/unidade) — se a tradução viver em dois
 * lugares, um deles diverge.
 */

export interface SensorStatusMeta {
  label: string;
  /** Cor do Badge do kit. */
  color: "success" | "warning" | "danger" | "slate";
  /** Glifo Material Symbols usado no badge e nos chips. */
  icon: "check_circle" | "warning" | "error" | "help" | "schedule";
  /** Classe do ponto colorido (mesmo formato de HEALTH_DOT_CLASSES). */
  dotClass: string;
}

export const SENSOR_STATUS_META: Record<SensorStatus, SensorStatusMeta> = {
  Passing: { label: "OK", color: "success", icon: "check_circle", dotClass: "bg-success" },
  Warning: { label: "Atenção", color: "warning", icon: "warning", dotClass: "bg-warning" },
  Failing: { label: "Crítico", color: "danger", icon: "error", dotClass: "bg-danger" },
  Unknown: { label: "Sem dados", color: "slate", icon: "help", dotClass: "bg-muted" },
  Pending: { label: "Aguardando", color: "slate", icon: "schedule", dotClass: "bg-muted" },
};

/**
 * Estado "sem dados recentes": o sensor tem histórico mas não coleta há mais de
 * N× o intervalo. É diferente de Unknown (nunca/sem leitura) — o operador
 * precisa saber que a definição existe e está atrasada.
 */
export const SENSOR_STALE_META: SensorStatusMeta = {
  label: "Sem dados recentes",
  color: "slate",
  icon: "schedule",
  dotClass: "bg-warning",
};

/**
 * Metadados de exibição de um item: o "stale" (coleta atrasada) tem prioridade
 * sobre o último status conhecido, mas nunca esconde um Crítico — quem está
 * falhando e parou de coletar continua crítico.
 */
export function sensorStatusMeta(
  status: SensorStatus,
  isStale = false,
): SensorStatusMeta {
  if (isStale && status !== "Failing") return SENSOR_STALE_META;
  return SENSOR_STATUS_META[status] ?? SENSOR_STATUS_META.Unknown;
}

export const SENSOR_TYPE_LABELS: Record<SensorType, string> = {
  DiskSpace: "Espaço em disco",
  Cpu: "CPU",
  Memory: "Memória",
  Uptime: "Tempo ligado",
  Service: "Serviço do Windows",
  Process: "Processo",
  Ping: "Ping (ICMP)",
  TcpPort: "Porta TCP",
  HttpProbe: "HTTP (probe)",
  HttpThroughput: "HTTP (throughput)",
  DnsLatency: "Latência de DNS",
  Bandwidth: "Banda (rede)",
  DiskIo: "I/O de disco",
  EventLogRate: "Taxa de eventos (log)",
  SmartStatus: "Saúde do disco (SMART)",
  CertificateExpiry: "Expiração de certificado",
  DefenderStatus: "Microsoft Defender",
  BitLocker: "BitLocker",
  ADConsistency: "Consistência do AD",
  WindowsUpdateStatus: "Windows Update",
  ScheduledTaskStatus: "Tarefa agendada",
  FileAge: "Idade de arquivo",
  FolderSize: "Tamanho de pasta",
  Script: "Script (métricas)",
};

/** Grupo do select de Tipo para a família de armazenamento (HD/SSD). */
export const SENSOR_STORAGE_GROUP = "Armazenamento (HD/SSD)";

const SENSOR_TYPE_GROUP: Partial<Record<SensorType, string>> = {
  DiskSpace: SENSOR_STORAGE_GROUP,
  DiskIo: SENSOR_STORAGE_GROUP,
  SmartStatus: SENSOR_STORAGE_GROUP,
};

/** Ordem dos tipos no select do formulário (built-ins primeiro, Script por último). */
export const SENSOR_TYPE_OPTIONS: { value: SensorType; label: string; group?: string }[] = (
  Object.keys(SENSOR_TYPE_LABELS) as SensorType[]
).map((value) => ({
  value,
  label: SENSOR_TYPE_LABELS[value],
  ...(SENSOR_TYPE_GROUP[value] ? { group: SENSOR_TYPE_GROUP[value] } : {}),
}));

export function sensorTypeLabel(value: SensorType | string | null | undefined): string {
  if (!value) return "—";
  return SENSOR_TYPE_LABELS[value as SensorType] ?? String(value);
}

export const SENSOR_SCOPE_LABELS: Record<AppApprovalScopeType, string> = {
  [AppApprovalScopeType.Global]: "Global",
  [AppApprovalScopeType.Client]: "Cliente",
  [AppApprovalScopeType.Site]: "Site",
  [AppApprovalScopeType.Agent]: "Agente",
};

export function sensorScopeLabel(value: AppApprovalScopeType | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return SENSOR_SCOPE_LABELS[value] ?? "—";
}

export const SENSOR_SEVERITY_LABELS: Record<SensorSeverity, string> = {
  Info: "Informativo",
  Warning: "Atenção",
  Critical: "Crítico",
};

export const SENSOR_SEVERITY_OPTIONS: { value: SensorSeverity; label: string }[] = [
  { value: "Info", label: SENSOR_SEVERITY_LABELS.Info },
  { value: "Warning", label: SENSOR_SEVERITY_LABELS.Warning },
  { value: "Critical", label: SENSOR_SEVERITY_LABELS.Critical },
];

export const SENSOR_UNIT_LABELS: Record<SensorChannelUnit, string> = {
  Percent: "Porcentagem (%)",
  Bytes: "Bytes",
  BytesPerSecond: "Bytes por segundo",
  Milliseconds: "Milissegundos (ms)",
  Seconds: "Segundos (s)",
  Count: "Contagem",
  Boolean: "Sim/Não",
  MegabitsPerSecond: "Megabits por segundo (Mbps)",
  Days: "Dias",
  Celsius: "Celsius (°C)",
};

export const SENSOR_UNIT_OPTIONS = (
  Object.keys(SENSOR_UNIT_LABELS) as SensorChannelUnit[]
).map((value) => ({ value, label: SENSOR_UNIT_LABELS[value] }));

export const SENSOR_COMPARISON_LABELS: Record<SensorComparison, string> = {
  HigherIsWorse: "Quanto maior, pior",
  LowerIsWorse: "Quanto menor, pior",
};

export const SENSOR_COMPARISON_OPTIONS = [
  { value: "HigherIsWorse", label: SENSOR_COMPARISON_LABELS.HigherIsWorse },
  { value: "LowerIsWorse", label: SENSOR_COMPARISON_LABELS.LowerIsWorse },
];

export const SENSOR_EVENT_KIND_LABELS: Record<SensorEventKind, string> = {
  FirstRun: "Primeira coleta",
  StatusChanged: "Mudança de estado",
  SeverityChanged: "Mudança de severidade",
  AlertRaised: "Alerta aberto",
  AlertResolved: "Alerta resolvido",
  RunError: "Erro de coleta",
  Reset: "Estado zerado",
};

/** Tipos em que o backend EXIGE ao menos um limiar numérico (espelho do serviço). */
export const SENSOR_THRESHOLD_REQUIRED_TYPES: ReadonlySet<SensorType> = new Set<SensorType>([
  "DiskSpace",
  "Cpu",
  "Memory",
  "Uptime",
  "Ping",
  "HttpProbe",
  "HttpThroughput",
  "DnsLatency",
  "Bandwidth",
  "DiskIo",
  // Espelha ThresholdRequiredTypes do SensorDefinitionService (Fase 5).
  "EventLogRate",
  "CertificateExpiry",
]);

/**
 * Tipos sem limiar numérico no console: o status legado é decidido pelo estado
 * coletado. Service não tem canal thresholdable; Process, BitLocker e
 * ADConsistency ficam FORA do seletor de métrica e da configuração de limiares
 * por decisão do plano (a API também os marca thresholdable=false).
 */
export const SENSOR_NO_THRESHOLD_TYPES: ReadonlySet<SensorType> = new Set<SensorType>([
  "Service",
  "Process",
  "BitLocker",
  "ADConsistency",
]);

/**
 * Canais que o servidor declara para um tipo (GET /sensors/channel-catalog).
 *
 * Fonte de verdade da métrica monitorada, da unidade e da direção sugerida.
 * Os antigos mapas estáticos por tipo (canal primário/fallbacks de canais)
 * saíram daqui para não divergirem do backend.
 */
export function sensorTypeChannels(
  catalog: SensorChannelCatalog | null | undefined,
  sensorType: SensorType | string | null | undefined,
): SensorChannelCatalogEntry[] {
  if (!catalog || !sensorType) return [];
  const channels = catalog[sensorType as SensorType];
  return Array.isArray(channels) ? channels : [];
}

/** Só os canais que podem governar um limiar (thresholdable=true). */
export function thresholdableSensorChannels(
  catalog: SensorChannelCatalog | null | undefined,
  sensorType: SensorType | string | null | undefined,
): SensorChannelCatalogEntry[] {
  return sensorTypeChannels(catalog, sensorType).filter((channel) => channel.thresholdable);
}

/**
 * Tipos que o plano exclui do seletor de métrica monitorada (e dos limiares):
 * primário booleano legado. A API os marca thresholdable=false e restaura a
 * validação legada; o console mantém a exclusão para não liberá-los à toa.
 */
export const SENSOR_MONITORED_CHANNEL_EXCLUDED_TYPES: ReadonlySet<SensorType> =
  new Set<SensorType>(["Process", "BitLocker", "ADConsistency"]);

/**
 * Canais oferecidos no select "Métrica monitorada" para o tipo: somente
 * thresholdable, exceto Script e os tipos excluídos pelo plano.
 */
export function sensorMonitoredChannelOptions(
  catalog: SensorChannelCatalog | null | undefined,
  sensorType: SensorType | string | null | undefined,
): SensorChannelCatalogEntry[] {
  if (!sensorType || sensorType === "Script") return [];
  if (SENSOR_MONITORED_CHANNEL_EXCLUDED_TYPES.has(sensorType as SensorType)) return [];
  return thresholdableSensorChannels(catalog, sensorType);
}

/** Canal padrão do tipo: o primário nativo entre os canais thresholdable. */
export function defaultMonitoredChannel(
  catalog: SensorChannelCatalog | null | undefined,
  sensorType: SensorType | string | null | undefined,
): SensorChannelCatalogEntry | null {
  const channels = sensorMonitoredChannelOptions(catalog, sensorType);
  return channels.find((channel) => channel.isPrimary) ?? channels[0] ?? null;
}

/** Metadados de um canal do catálogo pela chave. */
export function sensorCatalogChannel(
  catalog: SensorChannelCatalog | null | undefined,
  sensorType: SensorType | string | null | undefined,
  channelKey: string | null | undefined,
): SensorChannelCatalogEntry | null {
  if (!channelKey) return null;
  return (
    sensorTypeChannels(catalog, sensorType).find((channel) => channel.key === channelKey) ?? null
  );
}

/**
 * Resolve o canal monitorado exibido no formulário: monitoredChannel explícito
 * (se ainda thresholdable) > isPrimary legado dos canais > primário nativo do
 * catálogo. Script não tem canal monitorado (usa o editor de canais/primário).
 */
export function resolveMonitoredChannel(
  catalog: SensorChannelCatalog | null | undefined,
  sensorType: SensorType | string | null | undefined,
  monitoredChannel?: string | null,
  legacyChannels?: readonly Pick<SensorChannel, "key" | "isPrimary">[] | null,
): string | null {
  if (!sensorType || sensorType === "Script") return null;
  const channels = sensorMonitoredChannelOptions(catalog, sensorType);
  if (channels.length === 0) return null;
  const explicit = monitoredChannel?.trim();
  if (explicit && channels.some((channel) => channel.key === explicit)) return explicit;
  const legacy = legacyChannels?.find((channel) => channel.isPrimary)?.key;
  if (legacy && channels.some((channel) => channel.key === legacy)) return legacy;
  return (channels.find((channel) => channel.isPrimary) ?? channels[0])?.key ?? null;
}

/** Guia de autoria por tipo: alvo, campos que importam e exemplos reais. */
export interface SensorTypeGuide {
  /** O que colocar no campo Alvo (vazio = comportamento padrao do coletor). */
  targetHint: string;
  /** Campos do formulario que mudam de sentido neste tipo. */
  relatedFields: string[];
  /** Exemplos de alvo clicaveis no formulario. */
  examples: string[];
  /** Exemplo de JSON para o campo de opcoes, quando o tipo aceita um. */
  optionsExample?: string;
}

const GUIDE_BASE_FIELDS: readonly string[] = [
  "Alvo",
  "Intervalo e timeout",
  "Severidade mínima para alertar",
];

function guide(
  targetHint: string,
  relatedFields: string[],
  examples: string[],
  optionsExample?: string,
): SensorTypeGuide {
  return {
    targetHint,
    relatedFields: [...GUIDE_BASE_FIELDS, ...relatedFields],
    examples,
    ...(optionsExample ? { optionsExample } : {}),
  };
}

/**
 * Guia por tipo usado no formulário de sensor. É um Record TOTAL: incluir um
 * tipo novo em SensorType sem preencher aqui quebra o typecheck de propósito.
 */
export const SENSOR_TYPE_GUIDE: Record<SensorType, SensorTypeGuide> = {
  DiskSpace: guide(
    "Volume a medir. Vazio = todos os volumes (o pior decide).",
    [
      "Unidade do limiar",
      "Limiares de atenção e crítico",
      "Direção da comparação (padrão: quanto menor, pior)",
    ],
    [
      "C:",
      "D:",
      "",
    ],
  ),
  Cpu: guide(
    "Vazio = uso total do processador. Aceita o número do núcleo lógico.",
    [
      "Unidade do limiar",
      "Limiares de atenção e crítico (padrão: uso %)",
    ],
    [
      "",
      "0",
      "1",
    ],
  ),
  Memory: guide(
    "Vazio = memória física total.",
    [
      "Unidade do limiar",
      "Limiares de atenção e crítico (padrão: uso %)",
    ],
    [
      "",
    ],
  ),
  Uptime: guide(
    "Vazio = tempo desde o último boot do sistema.",
    [
      "Unidade do limiar (segundos)",
      "Limiares de atenção e crítico",
    ],
    [
      "",
    ],
  ),
  Service: guide(
    "Nome EXATO do serviço do Windows, como aparece em services.msc.",
    [
      "Reiniciar se parado",
      "Limiar (o servidor decide pelo estado do serviço)",
    ],
    [
      "Spooler",
      "W32Time",
      "wuauserv",
    ],
    "{\"restartIfStopped\":true,\"restartWaitMs\":5000}",
  ),
  Process: guide(
    "Nome do executável, sem caminho e sem .exe quando possível.",
    [
      "Limiar (o servidor decide pela presença do processo)",
    ],
    [
      "explorer",
      "MsMpEng",
    ],
  ),
  Ping: guide(
    "Host ou IP alcançável pela rede.",
    [
      "Limiares de atenção e crítico (ms)",
      "Direção da comparação (padrão: quanto maior, pior)",
    ],
    [
      "8.8.8.8",
      "gateway.interno.local",
    ],
  ),
  TcpPort: guide(
    "host:porta — sem esquema e sem caminho.",
    [
      "Timeout em segundos",
      "Limiar (o servidor decide pela abertura da porta)",
    ],
    [
      "10.0.0.1:443",
      "srv-arquivos:445",
    ],
  ),
  HttpProbe: guide(
    "URL completa, com esquema http:// ou https://.",
    [
      "Timeout em segundos",
      "Limiares de atenção e crítico (ms)",
      "Opções HTTP (TLS, redirects, headers e corpo esperado)",
    ],
    [
      "https://intranet.local",
      "http://10.0.0.5/health",
    ],
    "{\"insecureSkipVerify\":false,\"followRedirects\":true,\"expectedBodyContains\":\"ok\"}",
  ),
  HttpThroughput: guide(
    "URL usada para medir download/upload.",
    [
      "Unidade do limiar (Mbps)",
      "Intervalo (afeta a média)",
      "Limiares de atenção e crítico",
    ],
    [
      "https://speed.interno.local/10MB.bin",
    ],
  ),
  DnsLatency: guide(
    "Nome a resolver (não use IP).",
    [
      "Timeout em segundos",
      "Limiares de atenção e crítico (ms)",
    ],
    [
      "exemplo.com",
      "intranet.local",
    ],
  ),
  Bandwidth: guide(
    "Adaptador/interface de rede. Vazio = soma de todas.",
    [
      "Unidade do limiar (bps)",
      "Intervalo (define a janela da amostra)",
      "Limiares de atenção e crítico",
    ],
    [
      "Ethernet",
      "Intel(R) I219-V",
    ],
    "{\"sampleMs\":1000}",
  ),
  DiskIo: guide(
    "Disco a observar. Vazio usa o Alvo; sem Alvo, o disco do sistema. A opção específica disk em optionsJson vence o Alvo.",
    [
      "Unidade do limiar (percentual de tempo ocupado)",
      "Limiares de atenção e crítico",
    ],
    [
      "C:",
      "0",
    ],
    "{\"disk\":\"C:\"}",
  ),
  EventLogRate: guide(
    "Log de eventos a contar (nome exato do canal). Vazio = System.",
    [
      "Unidade do limiar (eventos)",
      "Intervalo (define a janela de contagem)",
      "Limiares de atenção e crítico",
    ],
    [
      "System",
      "Application",
    ],
    "{\"logName\":\"System\",\"levels\":[1,2],\"windowMinutes\":60}",
  ),
  SmartStatus: guide(
    "Disco físico. Vazio usa o Alvo; sem Alvo, todos os discos (o pior decide). A opção específica disk em optionsJson vence o Alvo.",
    [
      "Limiar (o servidor traduz o estado SMART)",
    ],
    [
      "\\\\\\\\.\\\\PhysicalDrive0",
      "0",
      "C:",
    ],
    "{\"disk\":\"\\\\\\\\.\\\\PhysicalDrive0\"}",
  ),
  CertificateExpiry: guide(
    "Host do certificado. A porta padrão é 443.",
    [
      "Unidade do limiar (dias)",
      "Direção da comparação (padrão: quanto menor, pior)",
    ],
    [
      "example.com",
      "intranet.local:8443",
    ],
    "{\"host\":\"example.com\",\"port\":443}",
  ),
  DefenderStatus: guide(
    "Vazio = estado geral do Defender no agente.",
    [
      "Limiar (o servidor traduz o estado da proteção)",
    ],
    [
      "",
    ],
    "{}",
  ),
  BitLocker: guide(
    "Volume a verificar. Vazio usa o Alvo; sem Alvo, o volume do sistema. A opção específica drive em optionsJson vence o Alvo.",
    [
      "Limiar (o servidor traduz o estado da proteção)",
    ],
    [
      "C:",
      "D:",
    ],
    "{\"drive\":\"C:\"}",
  ),
  ADConsistency: guide(
    "Vazio = controlador de domínio local (repadmin, dcdiag e w32tm).",
    [
      "Sem limiar obrigatório (o servidor avalia replicação, dcdiag e relógio)",
    ],
    [
      "",
    ],
  ),
  WindowsUpdateStatus: guide(
    "Vazio = verifica updates pendentes e reinício pendente neste Windows.",
    [
      "Limiares opcionais (quantidade de updates pendentes)",
    ],
    [
      "",
    ],
  ),
  ScheduledTaskStatus: guide(
    "Nome ou caminho completo da tarefa agendada do Windows (ex.: \\Backups\\Nightly).",
    [
      "Opções (maxAgeMinutes opcional)",
    ],
    [
      "\\Backups\\Nightly",
      "BackupDiario",
    ],
    "{\"maxAgeMinutes\":1440}",
  ),
  FileAge: guide(
    "Caminho de arquivo ou glob (ex.: C:\\Backups\\*.bak). Mede o mais recente.",
    [
      "Unidade do limiar (minutos / contagem)",
      "Limiares de atenção e crítico",
    ],
    [
      "C:\\Backups\\*.bak",
      "C:\\Logs\\app.log",
    ],
  ),
  FolderSize: guide(
    "Caminho da pasta a medir (ex.: C:\\Logs).",
    [
      "Unidade do limiar (Bytes)",
      "Limiares de atenção e crítico",
      "Opções (maxDepth / maxFiles)",
    ],
    [
      "C:\\Logs",
      "C:\\Temp",
    ],
    "{\"maxDepth\":3,\"maxFiles\":100000}",
  ),
  Script: guide(
    "Valor repassado ao script (opcional).",
    [
      "Script do catálogo",
      "Canais de métrica",
      "Extratores (JSON)",
      "Mapa de exit codes (JSON)",
    ],
    [
      "",
      "C:",
    ],
    "{\"parametro\":\"valor\"}",
  ),
};

/** Rótulo curto do limiar deste tipo, para o bloco de orientação. */
export function sensorThresholdHint(sensorType: SensorType): string {
  if (SENSOR_NO_THRESHOLD_TYPES.has(sensorType)) {
    return "Este tipo não usa limiar numérico: o servidor decide o status pelo estado coletado (aberto/parado/em execução).";
  }
  if (SENSOR_THRESHOLD_REQUIRED_TYPES.has(sensorType)) {
    return "Este tipo exige ao menos um limiar numérico (atenção ou crítico).";
  }
  return "Limiar opcional: sem números o status vem direto do coletor.";
}

/** Exemplos que preenchem o Alvo; o vazio (padrão) vem por último. */
export function sensorGuideExamples(sensorType: SensorType): string[] {
  const examples = SENSOR_TYPE_GUIDE[sensorType]?.examples ?? [];
  return [...examples.filter((value) => value !== ""), ""];
}

/** Sufixo curto da unidade (para limiares/valores). */
export function sensorUnitSuffix(unit: SensorChannelUnit): string {
  switch (unit) {
    case "Percent":
      return "%";
    case "Bytes":
      return " B";
    case "BytesPerSecond":
      return " B/s";
    case "Milliseconds":
      return " ms";
    case "Seconds":
      return " s";
    case "MegabitsPerSecond":
      return " Mbps";
    case "Days":
      return " d";
    case "Celsius":
      return " °C";
    default:
      return "";
  }
}

/** Número em pt-BR: inteiro quando >= 100, até 2 casas abaixo disso. */
export function formatSensorNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 2,
  }).format(value);
}

/** Valor de canal pronto para exibição (unidade aplicada). */
export function formatSensorValue(
  value: number | null | undefined,
  unit: SensorChannelUnit,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  switch (unit) {
    case "Bytes":
      return formatBytes(value);
    case "BytesPerSecond":
      return `${formatBytes(value)}/s`;
    case "Seconds":
      // Uptime em segundos vira "12d 4h" — em segundos crus não serve de nada.
      return value >= 60 ? formatUptime(value) : `${formatSensorNumber(value)} s`;
    case "Boolean":
      return value >= 1 ? "Sim" : "Não";
    default:
      return `${formatSensorNumber(value)}${sensorUnitSuffix(unit)}`;
  }
}

/** Rótulo compacto para ticks do eixo Y do gráfico, respeitando a unidade. */
export function formatSensorAxisTick(value: number, unit: SensorChannelUnit): string {
  if (!Number.isFinite(value)) return "—";
  switch (unit) {
    case "Bytes":
      return formatBytes(value, "0 B");
    case "BytesPerSecond":
      return `${formatBytes(value, "0 B")}/s`;
    case "Percent":
      return `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(value)}%`;
    case "Milliseconds":
      return Math.abs(value) >= 1000
        ? `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(value / 1000)}s`
        : `${Math.round(value)} ms`;
    case "Seconds":
      return value >= 60 ? formatUptime(value) : `${Math.round(value)}s`;
    case "Boolean":
      return value >= 1 ? "Sim" : "Não";
    case "Celsius":
      return `${Math.round(value)}°C`;
    case "Days":
      return `${Math.round(value)}d`;
    case "MegabitsPerSecond":
      return `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(value)} Mbps`;
    default:
      return new Intl.NumberFormat("pt-BR", {
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(value);
  }
}

/**
 * Rótulo amigável de canal: remove o sufixo redundante "(bytes)" quando o
 * valor já é formatado em KB/MB/GB/TB.
 */
export function formatSensorChannelLabel(
  label: string | null | undefined,
  key: string,
  unit: SensorChannelUnit,
): string {
  const base = (label ?? "").trim() || key;
  if (unit === "Bytes") {
    return base.replace(/\s*\(bytes\)$/i, "").trim() || base;
  }
  return base;
}

/* ------------------------------------------------------------------ *
 * Sensores de infraestrutura (F6b)
 *
 * Bandwidth/DiskIo já existiam; EventLogRate, SmartStatus,
 * CertificateExpiry, DefenderStatus e BitLocker entraram depois e têm
 * canais com valores que NÃO são números puros (SMART, Defender,
 * BitLocker) e datas (expiração de certificado). Sem estes mapas a aba
 * mostraria "128" onde o operador precisa ler "Bom".
 * ------------------------------------------------------------------ */

/** Canais textuais: o valor numérico vira um rótulo legível. */
export const SENSOR_ENUM_CHANNEL_VALUES: Record<string, Record<number, string>> = {
  smart_status: {
    0: "Desconhecido",
    1: "Bom",
    2: "Atenção",
    3: "Ruim",
  },
  defender_status: {
    0: "Desconhecido",
    1: "Ativo",
    2: "Inativo",
    3: "Desatualizado",
  },
  defender_real_time: {
    0: "Desligada",
    1: "Ligada",
  },
  bitlocker_status: {
    0: "Desconhecido",
    1: "Protegido",
    2: "Proteção desligada",
    3: "Proteção suspensa",
    4: "Criptografando",
    5: "Descriptografando",
  },
};

/** Canais que carregam data/hora (ISO em segundos desde a época). */
export const SENSOR_TIMESTAMP_CHANNELS: ReadonlySet<string> = new Set([
  "last_event_at",
  "expires_at",
]);

/**
 * Rótulo de um canal enum ("smart_status" = 1 -> "Bom"). Sem mapa conhecido
 * devolve null, e quem chamou cai no formatador numérico normal.
 */
export function sensorEnumChannelLabel(
  channelKey: string | null | undefined,
  value: number | null | undefined,
): string | null {
  if (!channelKey || value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  const map = SENSOR_ENUM_CHANNEL_VALUES[channelKey];
  if (!map) return null;
  return map[Math.round(value)] ?? null;
}

/**
 * Valor de canal pronto para exibição: trata enums, datas e, no resto,
 * delega para formatSensorValue. O painel usa esta função porque o canal
 * primário de SMART/Defender/BitLocker é textual.
 */
export function formatSensorChannelValue(
  channelKey: string | null | undefined,
  value: number | null | undefined,
  unit: SensorChannelUnit,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const enumLabel = sensorEnumChannelLabel(channelKey, value);
  if (enumLabel) return enumLabel;
  if (channelKey && SENSOR_TIMESTAMP_CHANNELS.has(channelKey)) {
    return formatSensorTimestamp(value);
  }
  return formatSensorValue(value, unit);
}

/** Segundos desde a época -> data local pt-BR (ou "—" se inválido). */
export function formatSensorTimestamp(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    return "—";
  }
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}min`;
  return `${minutes}min`;
}

/** "há X" a partir de um timestamp — o painel usa useNowTick para re-renderizar. */
export function formatAgo(value: string | null | undefined, nowMs: number): string {
  if (!value) return "—";
  const parsed = new Date(value).getTime();
  if (Number.isNaN(parsed)) return "—";
  const diffMs = Math.max(0, nowMs - parsed);
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "há instantes";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours}h`;
  const days = Math.floor(hours / 24);
  return `há ${days}d`;
}

/** Intervalo efetivo legível ("5 min", "1h", "30 s"). */
export function formatSensorInterval(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "herdado";
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  return `${hours}h`;
}

/**
 * Paleta das linhas do gráfico. Usa os tokens do tema (funciona nos dois temas,
 * claro/escuro) e é compartilhada com a legenda do modal — a cor da legenda tem
 * de ser a MESMA da linha.
 */
export const SENSOR_CHART_COLORS = [
  "var(--color-primary)",
  "var(--color-success)",
  "var(--color-warning)",
  "var(--color-accent)",
  "var(--color-danger)",
] as const;

export function sensorChartColor(index: number): string {
  return SENSOR_CHART_COLORS[index % SENSOR_CHART_COLORS.length];
}

/** Descrição PT-BR dos limiares, respeitando a direção e a unidade. */
export function describeSensorThresholds(
  warningThreshold: number | null,
  criticalThreshold: number | null,
  unit: SensorChannelUnit,
  comparison: SensorComparison,
): string {
  const parts: string[] = [];
  if (warningThreshold !== null && warningThreshold !== undefined) {
    parts.push(`atenção ${formatSensorValue(warningThreshold, unit)}`);
  }
  if (criticalThreshold !== null && criticalThreshold !== undefined) {
    parts.push(`crítico ${formatSensorValue(criticalThreshold, unit)}`);
  }
  if (parts.length === 0) return "Sem limiares";
  const direction = comparison === "LowerIsWorse" ? "quanto menor, pior" : "quanto maior, pior";
  return `${parts.join(" · ")} (${direction})`;
}

/** Versão compacta sem a direção entre parênteses (para tabelas em 2 linhas). */
export function describeSensorThresholdsCompact(
  warningThreshold: number | null,
  criticalThreshold: number | null,
  unit: SensorChannelUnit,
): string {
  const parts: string[] = [];
  if (warningThreshold !== null && warningThreshold !== undefined) {
    parts.push(`atenção ${formatSensorValue(warningThreshold, unit)}`);
  }
  if (criticalThreshold !== null && criticalThreshold !== undefined) {
    parts.push(`crítico ${formatSensorValue(criticalThreshold, unit)}`);
  }
  return parts.length === 0 ? "Sem limiares" : parts.join(" · ");
}

/**
 * Série da sparkline do item: o canal primário declarado ou, nos sensores de
 * script, o primeiro canal que tenha amostras.
 */
export function sensorSparklineValues(item: SensorItem): number[] {
  const primary = sensorPrimaryChannelKey(item);
  if (primary && item.sparkline[primary]?.length) return item.sparkline[primary];
  for (const channel of item.channels) {
    const values = item.sparkline[channel.key];
    if (values?.length) return values;
  }
  for (const values of Object.values(item.sparkline)) {
    if (values.length) return values;
  }
  return [];
}

/**
 * Chave do canal primário EFETIVO do item. O servidor já projeta
 * primaryChannel resolvido (monitoredChannel > override legado > nativo);
 * quando ainda não há estado, cai no isPrimary dos canais oficiais do tipo.
 */
export function sensorPrimaryChannelKey(
  sensor: Pick<SensorItem, "primaryChannel" | "channels"> | null | undefined,
): string | null {
  if (!sensor) return null;
  return (
    sensor.primaryChannel ?? sensor.channels.find((channel) => channel.isPrimary)?.key ?? null
  );
}

// ── Editor de canais (sensor de script) ────────────────────────────────────

/**
 * Linha editável do editor de canais do sensor Script.
 *
 * O formulário edita linhas (key/label/unit/isPrimary) e converte para
 * SensorChannel[] só no submit: assim o operador adiciona/remove canais sem
 * lidar com JSON, e o contrato da API continua o mesmo.
 */
export const SENSOR_DATA_TYPE_LABELS: Record<SensorFieldDataType, string> = {
  Number: "Número",
  Boolean: "Booleano",
  String: "Texto",
  DateTime: "Data/Hora",
  Enum: "Enum",
};

export const SENSOR_DATA_TYPE_OPTIONS: { value: SensorFieldDataType; label: string }[] = (
  Object.keys(SENSOR_DATA_TYPE_LABELS) as SensorFieldDataType[]
).map((value) => ({ value, label: SENSOR_DATA_TYPE_LABELS[value] }));

export interface SensorChannelRow {
  key: string;
  label: string;
  unit: SensorChannelUnit;
  dataType?: SensorFieldDataType;
  store?: boolean;
  rollup?: boolean;
  isPrimary: boolean;
}

/** Linha em branco para o botão "Adicionar campo". */
export function emptySensorChannelRow(
  unit: SensorChannelUnit = "Count",
  dataType: SensorFieldDataType = "Number",
): SensorChannelRow {
  return {
    key: "",
    label: "",
    unit,
    dataType,
    store: true,
    rollup: false,
    isPrimary: false,
  };
}

/** Converte os canais de uma definição para as linhas do editor. */
export function sensorChannelRowsFromChannels(channels: SensorChannel[]): SensorChannelRow[] {
  return channels.map((channel) => {
    const dataType: SensorFieldDataType = channel.dataType ?? "Number";
    const isNumericOrBool = dataType === "Number" || dataType === "Boolean";
    return {
      key: channel.key,
      label: channel.label,
      unit: channel.unit,
      dataType,
      store: channel.store !== false,
      rollup:
        isNumericOrBool &&
        (channel.rollup === true || (channel.rollup == null && channel.isPrimary)),
      isPrimary: channel.isPrimary,
    };
  });
}

/**
 * Converte as linhas para o contrato da API.
 *
 * Regras de normalização (o servidor valida de novo, isto é só UX):
 * - chave vazia ou repetida é descartada;
 * - rótulo vazio cai para a chave;
 * - no máximo UM canal primário (o primeiro marcado ganha, apenas Number/Boolean).
 */
export function sensorChannelsFromRows(rows: SensorChannelRow[]): SensorChannel[] {
  const channels: SensorChannel[] = [];
  const usedKeys = new Set<string>();
  let primaryTaken = false;
  for (const row of rows) {
    const key = row.key.trim();
    if (!key || usedKeys.has(key)) continue;
    usedKeys.add(key);
    const dataType = row.dataType ?? "Number";
    const isNumericOrBool = dataType === "Number" || dataType === "Boolean";
    const isPrimary = isNumericOrBool && row.isPrimary && !primaryTaken;
    if (isPrimary) primaryTaken = true;
    channels.push({
      key,
      label: row.label.trim() || key,
      unit: row.unit,
      display: "chart",
      isPrimary,
      dataType,
      store: row.store !== false,
      rollup: isNumericOrBool ? row.rollup === true : false,
    });
  }
  return channels;
}

/**
 * Validação do editor de canais (mensagem PT-BR pronta para o formulário).
 * Devolve null quando as linhas estão válidas.
 */
export function validateSensorChannelRows(rows: SensorChannelRow[]): string | null {
  if (rows.length === 0) {
    return "Sensor de script exige ao menos um canal de métrica declarado.";
  }
  const seen = new Set<string>();
  for (const row of rows) {
    const key = row.key.trim();
    if (!key) return "Informe a chave de todos os canais.";
    if (/\s/.test(key)) return "A chave do canal não pode conter espaços.";
    if (seen.has(key)) return `Chave de canal duplicada: ${key}.`;
    seen.add(key);
  }
  return null;
}

// ── Sensores recomendados (CTA do estado vazio) ────────────────────────────

/**
 * Conjunto mínimo de sensores que cobre a saúde básica de uma máquina.
 *
 * Os valores espelham a recomendação do produto: disco livre < 15% (atenção) e
 * < 10% (crítico); CPU/memória > 85% (atenção) e > 95% (crítico); uptime < 24h
 * (atenção) pega reinícios inesperados. Todos no escopo do próprio agente.
 */
export function buildRecommendedSensorRequests(agentId: string): SensorUpsertRequest[] {
  const common: SensorUpsertRequest = {
    scopeType: AppApprovalScopeType.Agent,
    agentId,
    intervalSeconds: 0,
    timeoutSeconds: 10,
    failsBeforeAlert: 2,
    isActive: true,
  };
  return [
    {
      ...common,
      key: "disco",
      name: "Espaço em disco (todos os volumes)",
      description: "Alerta quando o espaço livre de qualquer volume ficar baixo.",
      sensorType: "DiskSpace",
      // Vazio = todos os volumes do dispositivo.
      target: null,
      warningThreshold: 15,
      criticalThreshold: 10,
      thresholdUnit: "Percent",
      comparison: "LowerIsWorse",
    },
    {
      ...common,
      key: "cpu",
      name: "CPU",
      description: "Uso de CPU acima do normal de forma sustentada.",
      sensorType: "Cpu",
      target: null,
      warningThreshold: 85,
      criticalThreshold: 95,
      thresholdUnit: "Percent",
      comparison: "HigherIsWorse",
    },
    {
      ...common,
      key: "memoria",
      name: "Memória",
      description: "Uso de memória acima do normal de forma sustentada.",
      sensorType: "Memory",
      target: null,
      warningThreshold: 85,
      criticalThreshold: 95,
      thresholdUnit: "Percent",
      comparison: "HigherIsWorse",
    },
    {
      ...common,
      key: "uptime",
      name: "Tempo ligado",
      description: "Reinício recente do dispositivo (uptime abaixo de 24h).",
      sensorType: "Uptime",
      target: null,
      warningThreshold: 86_400,
      criticalThreshold: null,
      thresholdUnit: "Seconds",
      comparison: "LowerIsWorse",
    },
  ];
}

/* ------------------------------------------------------------------ *
 * OptionsJson: histerese (sustainSamples) e reinício automático
 *
 * O contrato de SensorDefinition/SensorUpsertRequest NÃO tem colunas para
 * esses dois campos — eles viajam dentro de `optionsJson` (string JSON).
 * Como o mesmo JSON pode carregar chaves de outros recursos, a gravação
 * faz MERGE: lê o objeto atual, troca só as chaves nossas e devolve.
 * ------------------------------------------------------------------ */

export const MIN_SUSTAIN_SAMPLES = 1;
export const MAX_SUSTAIN_SAMPLES = 50;
export const DEFAULT_SUSTAIN_SAMPLES = 1;

/** Chaves que a aba "Sensores" gerencia dentro de optionsJson. */
export const SENSOR_OPTION_KEYS = [
  "sustainSamples",
  "restartIfStopped",
  "insecureSkipVerify",
  "followRedirects",
  "expectedBodyContains",
  "headers",
] as const;

export interface SensorOptions {
  /**
   * Histerese: quantas amostras ruins CONSECUTIVAS antes de escalar para um
   * estado pior. 1 = sem histerese. A PRIMEIRA falha e a recuperação sempre
   * valem imediatamente; só a piora espera N amostras.
   */
  sustainSamples: number;
  /** Só para sensores de Serviço: reiniciar o serviço quando estiver parado. */
  restartIfStopped: boolean;
  /** HttpProbe: ignorar erros de certificado TLS. */
  insecureSkipVerify?: boolean;
  /** HttpProbe: seguir redirecionamentos HTTP (default true). */
  followRedirects?: boolean;
  /** HttpProbe: texto esperado no corpo da resposta. */
  expectedBodyContains?: string;
  /** HttpProbe: cabeçalhos HTTP extras. */
  headers?: Record<string, string>;
  /** Inline script options per OS (fallback: inlineContent / inlineShell). */
  windowsInlineContent?: string;
  windowsInlineShell?: string;
  linuxInlineContent?: string;
  linuxInlineShell?: string;
  inlineContent?: string;
  inlineShell?: string;
  /** Overrides opcionais por SO (target, args e envVars). */
  windowsTarget?: string;
  linuxTarget?: string;
  windowsArguments?: string[];
  linuxArguments?: string[];
  windowsEnvVars?: string[];
  linuxEnvVars?: string[];
  /** Política de captura de stdout/stderr: onFailure (default) | always | none. */
  captureOutput?: "onFailure" | "always" | "none";
}

/** Normaliza o tipo de script (enum numérico, string numérica ou nome) para AutomationScriptType. */
export function normalizeAutomationScriptType(
  scriptType: AutomationScriptType | string | number | null | undefined,
): AutomationScriptType | null {
  if (scriptType === null || scriptType === undefined || scriptType === "") return null;
  if (typeof scriptType === "number") {
    return Object.values(AutomationScriptType).includes(scriptType)
      ? (scriptType as AutomationScriptType)
      : null;
  }
  const normalized = String(scriptType).trim().toLowerCase();
  if (normalized === "powershell" || normalized === String(AutomationScriptType.PowerShell)) {
    return AutomationScriptType.PowerShell;
  }
  if (normalized === "shell" || normalized === String(AutomationScriptType.Shell)) {
    return AutomationScriptType.Shell;
  }
  if (normalized === "python" || normalized === String(AutomationScriptType.Python)) {
    return AutomationScriptType.Python;
  }
  if (normalized === "batch" || normalized === String(AutomationScriptType.Batch)) {
    return AutomationScriptType.Batch;
  }
  if (normalized === "custom" || normalized === String(AutomationScriptType.Custom)) {
    return AutomationScriptType.Custom;
  }
  return null;
}

/**
 * Verifica se um script do catálogo é compatível com o SO alvo:
 * - Windows: exclui Shell (1)
 * - Linux: exclui PowerShell (0) e Batch (3)
 */
export function isScriptCompatibleWithOs(
  scriptType: AutomationScriptType | string | number | null | undefined,
  os: "Windows" | "Linux",
): boolean {
  const normalized = normalizeAutomationScriptType(scriptType);
  if (os === "Windows") {
    return normalized !== AutomationScriptType.Shell;
  }
  return (
    normalized !== AutomationScriptType.PowerShell &&
    normalized !== AutomationScriptType.Batch
  );
}

/** Tipos built-in exclusivos de Windows (ocultos em agentes Linux). */
export const WINDOWS_ONLY_SENSOR_TYPES: ReadonlySet<string> = new Set([
  "ADConsistency",
  "DefenderStatus",
  "BitLocker",
  "WindowsUpdateStatus",
  "ScheduledTaskStatus",
  "EventLogRate",
]);

/** Rótulos e cores do direcionamento de SO (TargetOs). */
export const SENSOR_TARGET_OS_OPTIONS = [
  { value: "All", label: "Ambos (Windows e Linux)" },
  { value: "Windows", label: "Windows" },
  { value: "Linux", label: "Linux" },
] as const;

export function sensorTargetOsLabel(targetOs: string | null | undefined): string {
  switch (targetOs) {
    case "Windows":
      return "Windows";
    case "Linux":
      return "Linux";
    default:
      return "Ambos";
  }
}

export function sensorTargetOsBadgeColor(
  targetOs: string | null | undefined,
): "primary" | "warning" | "slate" {
  switch (targetOs) {
    case "Windows":
      return "primary";
    case "Linux":
      return "warning";
    default:
      return "slate";
  }
}

/** Lê o objeto de optionsJson; JSON inválido/vazio vira objeto vazio. */
export function parseSensorOptionsJson(raw: string | null | undefined): Record<string, unknown> {
  const text = (raw ?? "").trim();
  if (!text) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

/** Normaliza sustainSamples para o intervalo válido (1..50). */
export function normalizeSustainSamples(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_SUSTAIN_SAMPLES;
  const rounded = Math.round(parsed);
  if (rounded < MIN_SUSTAIN_SAMPLES) return MIN_SUSTAIN_SAMPLES;
  if (rounded > MAX_SUSTAIN_SAMPLES) return MAX_SUSTAIN_SAMPLES;
  return rounded;
}

/** Opções efetivas do sensor, com os padrões aplicados. */
export function sensorOptionsFromJson(raw: string | null | undefined): SensorOptions {
  const parsed = parseSensorOptionsJson(raw);
  const rawHeaders = parsed.headers;
  let headers: Record<string, string> | undefined;
  if (rawHeaders && typeof rawHeaders === "object" && !Array.isArray(rawHeaders)) {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawHeaders as Record<string, unknown>)) {
      if (k.trim() && typeof v === "string") clean[k.trim()] = v;
    }
    if (Object.keys(clean).length > 0) headers = clean;
  }
  return {
    sustainSamples: normalizeSustainSamples(parsed.sustainSamples ?? DEFAULT_SUSTAIN_SAMPLES),
    restartIfStopped: parsed.restartIfStopped === true,
    insecureSkipVerify: parsed.insecureSkipVerify === true,
    followRedirects: parsed.followRedirects === false ? false : true,
    expectedBodyContains:
      typeof parsed.expectedBodyContains === "string" ? parsed.expectedBodyContains : "",
    ...(headers ? { headers } : {}),
    windowsInlineContent:
      typeof parsed.windowsInlineContent === "string" ? parsed.windowsInlineContent : "",
    windowsInlineShell:
      typeof parsed.windowsInlineShell === "string" ? parsed.windowsInlineShell : "",
    linuxInlineContent:
      typeof parsed.linuxInlineContent === "string" ? parsed.linuxInlineContent : "",
    linuxInlineShell:
      typeof parsed.linuxInlineShell === "string" ? parsed.linuxInlineShell : "",
    inlineContent:
      typeof parsed.inlineContent === "string" ? parsed.inlineContent : "",
    inlineShell:
      typeof parsed.inlineShell === "string" ? parsed.inlineShell : "",
    windowsTarget:
      typeof parsed.windowsTarget === "string" ? parsed.windowsTarget : "",
    linuxTarget:
      typeof parsed.linuxTarget === "string" ? parsed.linuxTarget : "",
    windowsArguments: Array.isArray(parsed.windowsArguments)
      ? parsed.windowsArguments.filter((v): v is string => typeof v === "string")
      : [],
    linuxArguments: Array.isArray(parsed.linuxArguments)
      ? parsed.linuxArguments.filter((v): v is string => typeof v === "string")
      : [],
    windowsEnvVars: Array.isArray(parsed.windowsEnvVars)
      ? parsed.windowsEnvVars.filter((v): v is string => typeof v === "string")
      : [],
    linuxEnvVars: Array.isArray(parsed.linuxEnvVars)
      ? parsed.linuxEnvVars.filter((v): v is string => typeof v === "string")
      : [],
    captureOutput:
      parsed.captureOutput === "none" ||
      parsed.captureOutput === "always" ||
      parsed.captureOutput === "onFailure"
        ? parsed.captureOutput
        : "onFailure",
  };
}

/**
 * Grava as opções preservando as demais chaves do JSON. Devolve `null` quando
 * o resultado fica vazio (sem opções), em vez de "{}".
 */
export function mergeSensorOptionsJson(
  raw: string | null | undefined,
  options: Partial<SensorOptions>,
): string | null {
  const merged: Record<string, unknown> = { ...parseSensorOptionsJson(raw) };
  if (options.sustainSamples !== undefined) {
    merged.sustainSamples = normalizeSustainSamples(options.sustainSamples);
  }
  if (options.restartIfStopped !== undefined) {
    merged.restartIfStopped = options.restartIfStopped === true;
  }
  if (options.insecureSkipVerify !== undefined) {
    if (options.insecureSkipVerify) merged.insecureSkipVerify = true;
    else delete merged.insecureSkipVerify;
  }
  if (options.followRedirects !== undefined) {
    if (options.followRedirects === false) merged.followRedirects = false;
    else delete merged.followRedirects;
  }
  if (options.expectedBodyContains !== undefined) {
    const trimmed = options.expectedBodyContains.trim();
    if (trimmed) merged.expectedBodyContains = trimmed;
    else delete merged.expectedBodyContains;
  }
  if (options.headers !== undefined) {
    if (options.headers && Object.keys(options.headers).length > 0) {
      merged.headers = options.headers;
    } else {
      delete merged.headers;
    }
  }
  for (const key of [
    "windowsInlineContent",
    "windowsInlineShell",
    "linuxInlineContent",
    "linuxInlineShell",
    "inlineContent",
    "inlineShell",
    "windowsTarget",
    "linuxTarget",
  ] as const) {
    const val = options[key];
    if (val !== undefined) {
      const trimmed = key.endsWith("Shell") || key.endsWith("Target") ? val.trim() : val;
      if (trimmed.trim()) merged[key] = trimmed;
      else delete merged[key];
    }
  }
  for (const key of [
    "windowsArguments",
    "linuxArguments",
    "windowsEnvVars",
    "linuxEnvVars",
  ] as const) {
    const list = options[key];
    if (list !== undefined) {
      const clean = list.map((item) => item.trim()).filter(Boolean);
      if (clean.length > 0) merged[key] = clean;
      else delete merged[key];
    }
  }
  if (options.captureOutput !== undefined) {
    if (options.captureOutput === "onFailure") delete merged.captureOutput;
    else merged.captureOutput = options.captureOutput;
  }
  return Object.keys(merged).length === 0 ? null : JSON.stringify(merged);
}

/** Texto de ajuda da histerese — o mesmo no formulário e no detalhe. */
export function describeSustainSamples(samples: number): string {
  const normalized = normalizeSustainSamples(samples);
  if (normalized <= 1) return "Sem histerese: a primeira amostra ruim já alerta.";
  return `Escala para um estado pior só após ${normalized} amostras ruins consecutivas. A primeira falha e a recuperação valem na hora.`;
}



/* -------------------------------------------------------------------------- */
/* Exportação CSV do gráfico                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Separador de campo. O CSV sai com ponto e vírgula porque o alvo é o Excel em
 * pt-BR, onde a vírgula é o separador decimal — usar "," aqui quebraria os
 * números na planilha.
 */
export const CSV_SEPARATOR = ";";

/** Escapa um campo do CSV (aspas duplicadas e campo entre aspas quando precisa). */
export function escapeCsvField(value: string): string {
  const text = value ?? "";
  if (text.includes(String.fromCharCode(34))) {
    return quoteCsv(text.replace(/"/g, String.fromCharCode(34, 34)));
  }
  if (text.includes(CSV_SEPARATOR) || text.includes(",") || text.includes("\n") || text.includes("\r")) {
    return quoteCsv(text);
  }
  return text;
}

function quoteCsv(text: string): string {
  return String.fromCharCode(34) + text + String.fromCharCode(34);
}

/**
 * Nome de arquivo sugerido para o download: identifica o sensor, a janela
 * exportada e o alvo (sem acentos/espaços, que atrapalham no sistema de arquivos).
 */
export function sensorCsvFileName(series: SensorSeries, sensorName?: string | null): string {
  const slug = (value: string): string =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase();
  const name = slug(sensorName ?? "") || "sensor";
  const target = slug(series.targetKey ?? "");
  const from = slug(series.from ?? "");
  const to = slug(series.to ?? "");
  const window = from && to ? from + "_" + to : "janela";
  return target
    ? "sensor-" + name + "-" + target + "-" + window + ".csv"
    : "sensor-" + name + "-" + window + ".csv";
}

/**
 * Monta o CSV da série exibida: uma linha por instante e uma coluna por canal
 * (além de `min`/`max` do canal quando o servidor agregou a janela).
 *
 * Exporta apenas o que está na tela: a série já vem recortada pela janela
 * (`from`/`to`) e pelos canais/filtros escolhidos no gráfico.
 */
export function sensorSeriesToCsv(series: SensorSeries): string {
  const channels = series.channels ?? [];
  const first = channels.find((channel) => channel.points.length > 0);
  if (!first) return "";

  // Os canais compartilham o mesmo eixo de tempo: o primeiro com pontos vira a
  // espinha dorsal e os demais são casados pelo instante.
  const stamps = first.points.map((point) => point.t);
  const index = new Map<string, Map<string, SensorSeriesPointLike>>();
  for (const channel of channels) {
    const byStamp = new Map<string, SensorSeriesPointLike>();
    for (const point of channel.points) byStamp.set(point.t, point);
    index.set(channel.key, byStamp);
  }

  const header = ["instante"];
  for (const channel of channels) {
    header.push(channel.key || channel.label);
    // Só cria colunas de agregação quando o servidor realmente as preencheu.
    if (channel.points.some((point) => point.min !== null)) header.push(channel.key + "_min");
    if (channel.points.some((point) => point.max !== null)) header.push(channel.key + "_max");
  }

  const lines = [header.map(escapeCsvField).join(CSV_SEPARATOR)];
  for (const stamp of stamps) {
    const cells = [stamp];
    for (const channel of channels) {
      const point = index.get(channel.key)?.get(stamp) ?? null;
      cells.push(exportedNumber(point?.v ?? null));
      if (header.includes(channel.key + "_min")) cells.push(exportedNumber(point?.min ?? null));
      if (header.includes(channel.key + "_max")) cells.push(exportedNumber(point?.max ?? null));
    }
    lines.push(cells.map(escapeCsvField).join(CSV_SEPARATOR));
  }
  return lines.join("\r\n");
}

/** Ponto da série (subconjunto usado na exportação). */
interface SensorSeriesPointLike {
  t: string;
  v: number | null;
  min: number | null;
  max: number | null;
}

/**
 * Número para o CSV: vazio quando não houve medição (não usar 0, que viraria
 * uma queda falsa no gráfico da planilha) e vírgula decimal para o Excel pt-BR.
 */
function exportedNumber(value: number | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  return String(value).replace(".", ",");
}

/** Dispara o download de um texto como arquivo (Blob + link temporário). */
export function downloadTextFile(
  fileName: string,
  contents: string,
  mimeType = "text/csv;charset=utf-8",
): void {
  const blob = new Blob(["\uFEFF" + contents], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Sem o revoke o blob fica na memória até o unload da página.
  URL.revokeObjectURL(url);
}

/* -------------------------------------------------------------------------- */
/* Silenciamento (Snooze) e Previsão de tendência (Forecast)                  */
/* -------------------------------------------------------------------------- */

/** Indica se o sensor ainda está dentro da janela de silenciamento. */
export function isSensorMuted(
  mutedUntil: string | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!mutedUntil) return false;
  const parsed = Date.parse(mutedUntil);
  return Number.isFinite(parsed) && parsed > nowMs;
}

export interface SensorForecast {
  level: "critical" | "warning";
  thresholdValue: number;
  etaHours: number;
  etaLabel: string;
  slopePerDay: number;
  rSquared: number;
}

function formatForecastEta(hours: number): string {
  if (hours < 1) return "< 1h";
  if (hours < 48) return `~${Math.round(hours)}h`;
  const days = Math.round(hours / 24);
  if (days < 60) return days === 1 ? "~1 dia" : `~${days} dias`;
  const months = Math.round(days / 30);
  return months === 1 ? "~1 mês" : `~${months} meses`;
}

/**
 * Calcula previsão linear simples até o próximo limiar (crítico primeiro,
 * depois atenção) quando há tendência consistente (R² >= 0.25) na direção
 * de piora. Devolve null quando não há tendência confiável ou já violou.
 */
export function computeSensorForecast(
  channel: SensorSeriesChannel | undefined,
  series: SensorSeries,
): SensorForecast | null {
  if (!channel) return null;
  const pts = channel.points
    .map((p) => ({ tMs: new Date(p.t).getTime(), v: p.v }))
    .filter((p): p is { tMs: number; v: number } =>
      Number.isFinite(p.tMs) && p.v !== null && Number.isFinite(p.v),
    )
    .sort((a, b) => a.tMs - b.tMs);

  if (pts.length < 4) return null;
  const firstT = pts[0].tMs;
  const lastPt = pts[pts.length - 1];
  const spanHours = (lastPt.tMs - firstT) / 3_600_000;
  if (spanHours < 0.5) return null;

  const n = pts.length;
  let sumX = 0;
  let sumY = 0;
  for (const pt of pts) {
    sumX += (pt.tMs - firstT) / 3_600_000;
    sumY += pt.v;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const pt of pts) {
    const dx = (pt.tMs - firstT) / 3_600_000 - meanX;
    const dy = pt.v - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (sxx <= 0 || syy <= 0) return null;

  const slopePerHour = sxy / sxx;
  const rSquared = (sxy * sxy) / (sxx * syy);
  if (!Number.isFinite(rSquared) || rSquared < 0.25) return null;

  const lowerIsWorse = series.comparison === "LowerIsWorse";
  if (lowerIsWorse && slopePerHour >= -1e-9) return null;
  if (!lowerIsWorse && slopePerHour <= 1e-9) return null;

  const candidates: { level: "critical" | "warning"; threshold: number | null | undefined }[] = [
    { level: "critical", threshold: series.criticalThreshold },
    { level: "warning", threshold: series.warningThreshold },
  ];

  for (const candidate of candidates) {
    if (candidate.threshold === null || candidate.threshold === undefined) continue;
    const threshold = candidate.threshold;
    const notBreached = lowerIsWorse ? lastPt.v > threshold : lastPt.v < threshold;
    if (!notBreached) continue;

    const etaHours = (threshold - lastPt.v) / slopePerHour;
    if (Number.isFinite(etaHours) && etaHours > 0 && etaHours <= 365 * 24) {
      return {
        level: candidate.level,
        thresholdValue: threshold,
        etaHours,
        etaLabel: formatForecastEta(etaHours),
        slopePerDay: slopePerHour * 24,
        rSquared,
      };
    }
  }

  return null;
}
