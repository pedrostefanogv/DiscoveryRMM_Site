// ── Enums ──────────────────────────────────────────────

/**
 * Tipo de log. Valores duplicados são aliases históricos para manter
 * compatibilidade com versões anteriores da API.
 *
 * ATENÇÃO: Em JavaScript, enums numéricos com valores duplicados fazem
 * reverse-lookup retornar apenas o último nome definido.
 * Ex: LogType[0] === "Hardware" (não "Inventory").
 * Use comparação por valor numérico, não por nome string.
 */
export enum LogType {
  Inventory = 0,
  Hardware = 0, // alias de Inventory
  Command = 1,
  Auth = 2,
  Security = 2, // alias de Auth
  System = 3,
  Application = 3, // alias de System
  Agent = 4,
  Ticket = 5,
  Workflow = 6,
  AiChat = 7,
  Automation = 8,
  CustomField = 9,
}

/**
 * Nível de log. Valores duplicados são aliases.
 * ATENÇÃO: LogLevel[3] === "Warning", LogLevel[5] === "Critical".
 */
export enum LogLevel {
  Trace = 0,
  Debug = 1,
  Info = 2,
  Warn = 3,
  Warning = 3, // alias de Warn
  Error = 4,
  Fatal = 5,
  Critical = 5, // alias de Fatal
}

/**
 * Origem do log. Valores duplicados são aliases.
 * ATENÇÃO: LogSource[0] === "Portal" (último alias definido).
 */
export enum LogSource {
  Api = 0,
  Server = 0, // alias de Api
  Portal = 0, // alias de Api
  Agent = 1,
  Scheduler = 2,
  Nats = 3,
}

export enum CommandType {
  Shell = 0,
  PowerShell = 1,
  Script = 2,
  FileTransfer = 3,
  SystemInfo = 4,
  Restart = 5,
  Shutdown = 6,
  Update = 7,
  RemoteDebug = 8,
  ShowPsadtAlert = 9,
  Notification = 10,
  WakeOnLan = 11,
  StartupItem = 18,
  ScheduledTask = 19,
}

export type TicketPriority = "Low" | "Medium" | "High" | "Critical";

export type MfaRequirement = "None" | "Totp" | "Fido2";

export type TicketActivityType =
  | "Created"
  | "StateChanged"
  | "Assigned"
  | "Commented"
  | "SlaWarning"
  | "SlaBreached"
  | "Escalated"
  | "Reopened"
  | "DepartmentChanged"
  | "PriorityChanged"
  | "DescriptionUpdated"
  | "CategoryChanged"
  | "Deleted"
  | "RemoteSessionStarted"
  | "RemoteSessionEnded"
  | "AutomationLinked"
  | "AutomationApproved"
  | "AutomationRejected"
  | "AutoCreatedFromAlert"
  | "TicketMerged"
  | "TicketRelationAdded"
  | "TicketRelationRemoved"
  | "KnowledgeLinked"
  | "KnowledgeUnlinked"
  | "Rated"
  | "RequesterChanged"
  | "AgentChanged"
  | "AiAssigned"
  | "AiAssignmentSuggested"
  | "ChatStarted"
  | "ChatEnded"
  | "ApprovalRequested"
  | "ApprovalApproved"
  | "ApprovalRejected"
  | "ApprovalCancelled";

// ── Base Entities (response shapes) ────────────────────

export interface Client {
  id: string;
  name: string;
  notes: string | null;
  isActive: boolean;
  portalSlug?: string | null;
  portalCustomDomain?: string | null;
  portalCustomDomainVerified?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Site {
  id: string;
  clientId: string;
  name: string;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Site com o cliente resolvido no servidor (endpoint global /api/v1/sites). */
export interface SiteWithClient extends Site {
  clientName: string | null;
  clientActive: boolean;
  /** Total de agentes do site (exclui os da lixeira). */
  agentCount?: number;
  /** Agentes com status online no site. */
  agentOnlineCount?: number;
  /** Agentes em modo de manutenção no site. */
  agentMaintenanceCount?: number;
}

export interface AgentHeartbeatMetrics {
  cpuPercent?: number;
  memoryPercent?: number;
  diskPercent?: number;
  memoryTotalGb?: number;
  memoryUsedGb?: number;
  diskTotalGb?: number;
  diskUsedGb?: number;
  diskReadPercent?: number;
  diskWritePercent?: number;
  diskResponseMs?: number;
  p2pPeers?: number;
  uptimeSeconds?: number;
  processCount?: number;
  cpuTemperatureCelsius?: number;
  ipAddress?: string;
  hostname?: string;
  agentVersion?: string;
  commitHash?: string;
  timestampUtc?: string;
  receivedAtUtc?: string;
  // ── Energia (bateria × tomada), ao vivo pelo heartbeat ──
  // undefined = não reportado (agente antigo/leitura incerta). NUNCA tratar
  // ausência como false: o bloco de bateria seria escondido num notebook real.
  hasBattery?: boolean;
  batteryPercent?: number;
  batteryOnAc?: boolean;
  batteryCharging?: boolean;
  /** Sessão gráfica ativa reportada por agentes Linux Desktop. */
  hasGraphicalSession?: boolean | null;
  /** Servidor gráfico ativo em Linux Desktop ("x11" | "wayland"). */
  displayServer?: 'x11' | 'wayland' | string | null;
}

export interface Agent {
  id: string;
  clientId?: string;
  siteId: string;
  hostname: string;
  displayName: string | null;
  machineScore?: number | null;
  zeroTouchPending?: boolean;
  operatingSystem: string | null;
  osVersion: string | null;
  platform?: string | null;
  agentVersion: string | null;
  commitHash?: string | null;
  isOnline: boolean;
  lastSeen: string | null;
  status?: "Online" | "Offline";
  lastSeenAt?: string | null;
  lastIpAddress?: string | null;
  /**
   * Usuário logado no Windows: valor ao vivo do heartbeat; quando o agente está
   * offline (ou é um agent antigo) cai para o último valor persistido.
   * "" = agent novo sem sessão interativa (a UI mostra "—").
   */
  loggedUser?: string | null;
  /** Início da sessão interativa atual (ISO 8601); só com heartbeat ao vivo. */
  loggedUserSince?: string | null;
  heartbeatMetrics?: AgentHeartbeatMetrics;
  createdAt: string;
  updatedAt: string;
  /** Preenchido apenas quando o agente está na lixeira (soft delete). */
  deletedAt?: string | null;
  /** Anel de patch atribuído ao agente (Onda 1). */
  patchRingId?: string | null;
  patchRingName?: string | null;
  patchRingManualOverride?: boolean;
  /** Reinício pendente (Windows Update, CBS, renomeação, arquivos em uso). */
  pendingReboot?: boolean;
  /** Motivos do reinício pendente (windows_update, cbs, file_rename, ...). */
  pendingRebootReasons?: string | null;
  /** Instante da última sonda de reinício (ISO 8601). */
  pendingRebootCheckedAt?: string | null;
  /**
   * Indica se o SO é um Windows Server, reportado pelo agente (coluna
   * os_is_server, migração M272). null/ausente = agente antigo ou que ainda
   * não reportou: a UI cai para a detecção por texto do operatingSystem.
   */
  isServer?: boolean | null;
  /**
   * ProductType do Windows (string, pois vem cru do registry):
   * "1" = workstation, "2" = controlador de domínio, "3" = servidor.
   * null/ausente nos mesmos casos de isServer.
   */
  productType?: string | null;
  /**
   * Notebook/tablet? Coluna is_laptop do inventário (migração M294).
   * null/ausente = NÃO REPORTADO (agente antigo, VM sem WMI ou coleta
   * inconclusiva) — nunca "não é notebook". A UI só mostra o selo com `true`
   * explícito e NUNCA infere desktop a partir de null.
   */
  isLaptop?: boolean | null;
  /**
   * Vocabulário fechado: 'notebook' | 'desktop' | 'tablet' | 'server' |
   * 'unknown'. null/ausente = não reportado.
   */
  machineType?: string | null;
  /** Override manual do tipo de máquina (null = automático). */
  machineTypeOverride?: string | null;
  /** Tipo originalmente detectado pela telemetria (preservado mesmo com override). */
  detectedMachineType?: string | null;
  /** Origem efetiva da classificação: 'manual' ou 'auto'. */
  machineTypeSource?: 'manual' | 'auto' | string | null;
  /** Modo de manutenção ativo no agente. */
  maintenanceEnabled?: boolean;
  /** Motivo informado para o modo de manutenção. */
  maintenanceReason?: string | null;
  /** Data/hora da última alteração do modo de manutenção (ISO 8601). */
  maintenanceChangedAt?: string | null;
  /** ID do usuário que alterou o modo de manutenção. */
  maintenanceChangedByUserId?: string | null;
  /** Expiração automática da manutenção (ISO 8601), quando definida. */
  maintenanceUntilUtc?: string | null;
  /** Verdadeiro quando o agente está Online no banco, mas sem heartbeat recente (indeterminado). */
  isStale?: boolean;
  /**
   * Indica se o host Linux possui sessão gráfica ativa (X11/Wayland).
   * null/ausente = não reportado (agente antigo ou Windows).
   */
  hasGraphicalSession?: boolean | null;
  /**
   * Servidor gráfico ativo em hosts Linux Desktop ("x11" | "wayland").
   */
  displayServer?: 'x11' | 'wayland' | string | null;
}

export interface SetMaintenanceRequest {
  enabled: boolean;
  reason?: string | null;
  untilUtc?: string | null;
}

export interface SetBulkAgentsMaintenanceRequest extends SetMaintenanceRequest {
  agentIds: string[];
}

export interface BulkMaintenanceResult {
  affectedCount: number;
  agentIds: string[];
  maintenanceEnabled: boolean;
  changedAtUtc: string;
  untilUtc?: string | null;
  reason?: string | null;
}

/** Página da lixeira de agentes (GET /agents/deleted). */
export interface DeletedAgentsPage {
  items: Agent[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AgentHardwareInfo {
  id: string;
  agentId: string;
  machineScore?: number | null;
  inventoryRaw: string | null;
  inventorySchemaVersion: string | null;
  inventoryCollectedAt: string | null;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  motherboardManufacturer: string | null;
  motherboardModel: string | null;
  motherboardSerialNumber: string | null;
  processor: string | null;
  processorCores: number | null;
  processorThreads: number | null;
  processorArchitecture: string | null;
  totalMemoryBytes: number | null;
  biosVersion: string | null;
  biosManufacturer: string | null;
  osName: string | null;
  osVersion: string | null;
  osBuild: string | null;
  osArchitecture: string | null;
  /**
   * Identidade de SO/Windows Server reportada pelo agente (M272).
   * Campos nullable: `null` significa "não reportado" (agente antigo),
   * nunca "não é servidor". Trate null como desconhecido.
   */
  osEdition?: string | null;
  isServer?: boolean | null;
  /** "WinNT" (cliente) | "ServerNT" (servidor membro) | "LanmanNT" (domain controller). */
  productType?: string | null;
  domain?: string | null;
  workgroup?: string | null;
  partOfDomain?: boolean | null;
  /**
   * Formato físico da máquina (M294). Mesma convenção nullable de isServer:
   * null = não reportado, nunca "não é notebook".
   */
  isLaptop?: boolean | null;
  machineType?: string | null;
  /** SMBIOS chassis type quando o agente conseguir ler (hoje não envia). */
  chassisType?: number | null;
  /** Win32_ComputerSystem.PCSystemType(Ex) usado na classificação. */
  pcSystemType?: number | null;
  collectedAt: string;
  updatedAt: string;
}

/**
 * Bateria individual do agente (Win32_Battery + estado de energia do SO).
 *
 * `onAc` e `present` são nullable: null = não reportado (agente antigo ou
 * leitura incerta), NUNCA "falso". A UI não pode afirmar "na bateria" a partir
 * de um valor ausente.
 */
export interface BatteryInfo {
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  chemistry: string | null;
  /** Rótulo do estado reportado ("Charging", "On AC", "Discharging"...). */
  state: string | null;
  present?: boolean | null;
  onAc?: boolean | null;
  charging: boolean;
  charged: boolean;
  /** Carga atual em % (0-100). */
  percentRemaining: number;
  /** Capacidade de projeto em mAh (0 = não reportada). */
  designedCapacityMAh: number;
  /** Capacidade máxima atual em mAh — saúde ≈ máxima/desenho. */
  maxCapacityMAh: number;
  currentCapacityMAh: number;
  health: string | null;
  cycleCount: number;
  minutesUntilEmpty: number;
  minutesToCharge: number;
}

export interface DiskInfo {
  id: string;
  agentId: string;
  driveLetter: string;
  label: string | null;
  fileSystem: string | null;
  totalSizeBytes: number;
  freeSpaceBytes: number;
  mediaType: string | null;
  collectedAt: string;
  smartStatus?: string | null;
  temperatureC?: number | null;
  powerOnHours?: number | null;
  reallocatedSectors?: number | null;
}

export interface NetworkAdapterInfo {
  id: string;
  agentId: string;
  name: string;
  macAddress: string | null;
  ipAddress: string | null;
  ipv6Address: string | null;
  subnetMask: string | null;
  gateway: string | null;
  dnsServers: string | null;
  isDhcpEnabled: boolean;
  adapterType: string | null;
  speed: string | null;
  collectedAt: string;
}

export interface MemoryModuleInfo {
  id: string;
  agentId: string;
  slot: string | null;
  capacityBytes: number;
  speedMhz: number | null;
  memoryType: string | null;
  manufacturer: string | null;
  partNumber: string | null;
  serialNumber: string | null;
  collectedAt: string;
}

export interface ListeningPortInfo {
  // Os DTOs da API (/hardware/components e /hardware/network/ports) não expõem
  // o Id/AgentId do registro — não usar como chave de lista (usar chave composta).
  id?: string;
  agentId?: string;
  processName: string | null;
  processId: number;
  processPath: string | null;
  protocol: string | null;
  address: string | null;
  port: number;
  collectedAt: string;
}

export interface OpenSocketInfo {
  // Os DTOs da API não expõem o Id/AgentId do registro — não usar como chave de
  // lista (usar chave composta).
  id?: string;
  agentId?: string;
  processName: string | null;
  processId: number;
  processPath: string | null;
  localAddress: string | null;
  localPort: number;
  remoteAddress: string | null;
  remotePort: number;
  protocol: string | null;
  family: string | null;
  /** Estado TCP (MIB_TCP_STATE) no momento da coleta: ESTABLISHED, TIME_WAIT, CLOSE_WAIT... */
  state: string | null;
  collectedAt: string;
}

/** Página por cursor (ponteiro) sobre listas do snapshot de componentes. */
export interface AgentNetworkCursorPage<T> {
  items: T[];
  totalCount: number;
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export type AgentListeningPortsPage = AgentNetworkCursorPage<ListeningPortInfo>;
export type AgentOpenSocketsPage = AgentNetworkCursorPage<OpenSocketInfo>;

export interface PrinterInfo {
  name: string;
  driverName: string | null;
  portName: string | null;
  printerStatus: string | null;
  isDefault: boolean;
  isNetworkPrinter: boolean;
  shared: boolean;
  shareName: string | null;
  location: string | null;
}

// ── Inicialização do Windows (agent) ───────────────────

export interface StartupItemInfo {
  name: string;
  path: string;
  args: string;
  /** registry | folder | service */
  type: string;
  /** ex.: "HKLM Run", "HKCU RunOnce", "Pasta Startup (Usuário)", "Serviço" */
  source: string;
  /** enabled | disabled */
  status: string;
  username: string;
  /** detalhe de exibição (ex.: serviços: "Automático (Atrasado)") */
  detail: string;
  /** HKLM | HKCU | HKU:<SID> — conta/hive do item */
  hive?: string | null;
}

export interface ScheduledTaskInfo {
  taskPath: string;
  taskName: string;
  /** enabled | disabled */
  state: string;
  /** Ready | Running | Queued | ... */
  status: string;
  author: string;
  actionPath: string;
  actionArgs: string;
  /** boot | logon | daily | weekly | once | idle | event | other */
  triggerType: string;
  /** descrição amigável ("Diário às 03:00") */
  triggerDesc: string;
  nextRunTime: string;
  lastRunTime: string;
  lastResult: number;
}
export interface StartupItemActionRequest {
  action: "enable" | "disable";
  type: string;
  name: string;
  source?: string | null;
  /** HKLM | HKCU | HKU:<SID> — necessário para itens de outros usuários */
  hive?: string | null;
}

export interface ScheduledTaskEditRequest {
  triggerType: "daily" | "weekly" | "once" | "logon" | "boot";
  /** HH:mm (daily/weekly) ou yyyy-MM-dd HH:mm (once) */
  time?: string | null;
  /** 0=Dom..6=Sáb (weekly) */
  daysOfWeek?: number[] | null;
  daysInterval?: number | null;
  actionPath?: string | null;
  actionArgs?: string | null;
}

export interface ScheduledTaskActionRequest {
  action: "enable" | "disable" | "run" | "delete" | "edit";
  taskName: string;
  taskPath?: string | null;
  edit?: ScheduledTaskEditRequest | null;
}

export interface AgentSoftwareInventoryItem {
  inventoryId: string;
  agentId: string;
  softwareId: string;
  name: string;
  version: string | null;
  publisher: string | null;
  installId: string | null;
  serial: string | null;
  source: string | null;
  collectedAt: string;
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  /** Versão disponível quando há atualização pendente (winget/chocolatey). */
  availableVersion: string | null;
  updateAvailable: boolean;
  /** Gerenciador de pacotes do update: "winget" | "chocolatey". */
  updateSource: string | null;
  /** Origem/UninstallString do registro (auxilia a desinstalação). */
  installSource: string | null;
  /** Indica se a desinstalação remota é viável com os dados do inventário. */
  uninstallAvailable: boolean;
}

export type AgentSoftwareOrder = "asc" | "desc";

export interface AgentSoftwareInventoryPage {
  items: AgentSoftwareInventoryItem[];
  returnedItems: number;
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

/**
 * Página por offset (GET /agents/{id}/software/page) com total filtrado —
 * fonte de verdade para a paginação server-side no detalhe do agente.
 */
export interface AgentSoftwarePage {
  items: AgentSoftwareInventoryItem[];
  /** Total de itens APÓS o filtro de busca ativo. */
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface SoftwareInventoryCatalogItem {
  softwareId: string;
  name: string;
  publisher: string | null;
  source: string | null;
  installedCount: number | null;
  firstSeenAt: string | null;
  lastCollectedAt: string | null;
  lastSeenAt: string | null;
  updatedAt: string;
}

export interface SoftwareInventoryCatalogPage {
  items: SoftwareInventoryCatalogItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface SoftwareInstallationItem {
  agentId: string;
  hostname: string;
  agentDisplayName: string | null;
  siteId: string;
  siteName: string;
  clientId: string;
  clientName: string;
  version: string | null;
  source: string | null;
  collectedAt: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface SoftwareInstallationsPage {
  items: SoftwareInstallationItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface AgentSoftwareInventorySnapshot {
  agentId: string;
  totalInstalled: number;
  /** Total de apps com atualização pendente (todo o inventário do agente). */
  updateAvailableCount: number;
  firstSeenAt: string | null;
  lastCollectedAt: string | null;
  lastSeenAt: string | null;
  updatedAt: string;
}

export interface SoftwareInventorySnapshot {
  totalInstalled: number;
  distinctSoftware: number;
  distinctAgents: number;
  lastCollectedAt: string | null;
}

export interface SoftwareInventoryTopItem {
  softwareId: string;
  name: string;
  publisher: string | null;
  source: string | null;
  installedCount: number;
}

export interface SoftwareInventoryTopResponse {
  items: SoftwareInventoryTopItem[];
  count: number;
  limit: number;
}

export interface AgentToken {
  id: string;
  agentId: string;
  description: string | null;
  token: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface AgentCommand {
  id: string;
  agentId: string;
  /** A API serializa o tipo com ToString() — o enum numérico era mentira. */
  commandType: string;
  /** Payload bruto não é exposto pelo endpoint de listagem de comandos. */
  payload?: string;
  status: string;
  /** Output bruto do agente (pode conter JSON, ex.: deferred_to_window + nextRunAt). */
  result: string | null;
  createdAt: string;
  completedAt: string | null;
  /** Exit code reportado pelo agente; null enquanto não há resultado. */
  exitCode?: number | null;
  /** Erro reportado pelo agente, quando houver. */
  errorMessage?: string | null;
}

export type RemoteDebugLogLevel = "trace" | "debug" | "info" | "warn" | "error";

export interface StartRemoteDebugSessionRequest {
  logLevel?: RemoteDebugLogLevel;
  preferredTransport?: "nats";
  ttlMinutes?: number;
}

export interface StartRemoteDebugSessionResponse {
  sessionId: string;
  commandId: string;
  agentId: string;
  logLevel: RemoteDebugLogLevel;
  preferredTransport: "nats";
  startedAtUtc: string;
  expiresAtUtc: string;
  natsTenantSubject: string | null;
  natsWssUrl: string | null;
  /** Teto absoluto da sessão (duração configurada na instalação). */
  maxExpiresAtUtc?: string | null;
  /** Cadência do ping no canal de controle (segundos). */
  pingIntervalSeconds?: number;
  /** Sinais perdidos antes de encerrar por ausência do peer. */
  missedPingsBeforeClose?: number;
  /** Janela para o primeiro sinal do viewer (segundos). */
  initialGraceSeconds?: number;
  /** Cadência do keepalive HTTP do viewer (segundos). */
  keepAliveSeconds?: number;
  /** Subject único de controle (ping/pong/setLevel). */
  natsControlSubject?: string | null;
}

export interface RemoteDebugRenewalResponse {
  sessionId: string;
  expiresAtUtc: string;
  maxExpiresAtUtc?: string | null;
  sessionActive: boolean;
  /** Motivo do encerramento quando sessionActive=false (ex.: max-duration). */
  endReason?: string | null;
}

export interface RemoteDebugLevelResponse {
  sessionId: string;
  logLevel: RemoteDebugLogLevel;
  appliedAtUtc: string;
}

/**
 * Envelope do canal único de controle do debug remoto. O MESMO subject carrega
 * ping/pong (liveness) e setLevel; cada lado descarta o próprio `from`.
 */
export type RemoteDebugControlType =
  | "ping"
  | "pong"
  | "setLevel"
  | "levelChanged"
  | "closed";

export interface RemoteDebugControlEnvelope {
  v: number;
  type: RemoteDebugControlType;
  sessionId: string;
  from: "viewer" | "agent" | "server";
  sequence?: number;
  timestampUtc?: string;
  payload?: Record<string, unknown>;
}

export interface RemoteDebugSessionJoinedEvent {
  sessionId: string;
  agentId: string;
  startedAtUtc: string;
  expiresAtUtc: string;
  preferredTransport: "nats";
}

export interface RemoteDebugLogEvent {
  sessionId: string;
  agentId: string;
  level: RemoteDebugLogLevel;
  message: string;
  timestampUtc: string;
  sequence?: number;
  transport?: string | null;
}

export interface RemoteDebugSessionEndedEvent {
  sessionId: string;
  endedAtUtc: string;
  reason?: string | null;
}

export interface RemoteDebugNatsCredentialsResponse {
  jwt: string;
  nkeySeed: string;
  publicKey: string;
  expiresAtUtc: string;
  subscribeSubjects: string[];
}

export interface Ticket {
  id: string;
  clientId: string;
  siteId: string | null;
  agentId: string | null;
  departmentId: string | null;
  workflowProfileId: string | null;
  title: string;
  description: string;
  priority: TicketPriority;
  category: string | null;
  assignedToUserId: string | null;
  workflowStateId: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  // Avaliação CSAT (1..5) e feedback textual (preenchidos após o fechamento).
  rating?: number | null;
  ratingFeedback?: string | null;
  ratedAt?: string | null;
  ratedBy?: string | null;
  /**
   * Snapshot markdown (somente leitura) do formulário/template enviado na
   * abertura. Ausente/nulo em abertura comum (sem template).
   */
  submissionSnapshotMarkdown?: string | null;
  /** Template usado na abertura (null = abertura normal ou template removido). */
  templateId?: string | null;
  /** Snapshot do nome do template (sobrevive à exclusão do template). */
  templateName?: string | null;
  /** Solicitante (quem abriu). Ausente = legado ou aberto pelo chat/agent. */
  requesterUserId?: string | null;
  /** Solicitante externo (usuário do portal/SSO). */
  requesterClientUserId?: string | null;
  requesterClientUserName?: string | null;
  requesterClientUserEmail?: string | null;
  requesterAuthMethod?: PortalAuthMethod | string | null;
  /** SLA violado (vem do TicketListItemDto). */
  slaBreached?: boolean;
  /** SLA pausado: chamado está num estado com "desconsiderar SLA". */
  onHold?: boolean;
}

/**
 * Configuração de triagem por IA do departamento.
 *
 * Herança: exceto em departamento global, cada campo aceita `null` no update
 * para significar "não definir aqui — herdar do departamento global pai"
 * (ver `UpdateDepartmentRequest`). Por isso os tipos são anuláveis: a tela usa
 * `null` como "override ausente" e precisa distinguir de "valor 0/false".
 */
export interface DepartmentAiAssignmentSettings {
  /** Modo da triagem por IA: 0 = sugerir, 1 = atribuir automaticamente. */
  aiAssignmentMode?: number | null;
  /** Confiança mínima da IA (0..1) para aceitar a escolha. */
  aiAssignmentMinConfidence?: number | null;
  /** Estratégia determinística de fallback (1 = round-robin, 2 = menos abertos). */
  aiAssignmentFallbackStrategy?: number | null;
  /** Quantidade máxima de candidatos enviados ao modelo. */
  aiAssignmentMaxCandidates?: number | null;
  /** Pesos do score por dimensão (JSON de AiAssignmentWeights). */
  aiAssignmentWeightsJson?: string | null;
  /** Orientações livres do gestor anexadas ao prompt de triagem. */
  aiAssignmentInstructions?: string | null;
  /** Usa afinidade com chamados semelhantes já resolvidos. */
  aiAssignmentUseAffinity?: boolean | null;
  /** Teto de tokens de saída da triagem (combinado com a capacidade do modelo). */
  aiAssignmentMaxOutputTokens?: number | null;
  /** Aprendizado de competências: 0=Off, 1=Sugerir, 2=Automático. */
  aiSkillLearningMode?: number | null;
  /** Mínimo de chamados resolvidos para sugerir uma competência. */
  aiSkillMinEvidence?: number | null;
  /** Máximo de competências por atendente. */
  aiSkillMaxTags?: number | null;
  /** Recalibração de pesos: 0=Off, 1=Sugerir, 2=Automático. */
  aiWeightLearningMode?: number | null;
  /** Ajuste máximo por dimensão em cada ciclo. */
  aiWeightMaxDeltaPerCycle?: number | null;
  /** Duração do ciclo de calibração em dias. */
  aiWeightCycleDays?: number | null;
  /** Peso mínimo por dimensão. */
  aiWeightMin?: number | null;
  /** Peso máximo por dimensão. */
  aiWeightMax?: number | null;
}

/** Pesos do score determinístico da triagem por IA (somados e normalizados no servidor). */
export interface AiAssignmentWeights {
  skill: number;
  affinity: number;
  performance: number;
  load: number;
  csat: number;
  slaQuality: number;
}

/** Sugestão de competências derivada do histórico do atendente. */
export interface TechnicianSkillSuggestionDto {
  id: string;
  departmentId: string;
  userId: string;
  userName: string | null;
  windowDays: number;
  suggestedTags: string[];
  appliedTags: string[];
  evidenceJson: string | null;
  status: string;
  autoApplied: boolean;
  createdAt: string;
  decidedAt: string | null;
  decidedByUserId: string | null;
}

/** Proposta de recalibração dos pesos do score. */
export interface AiWeightSuggestionDto {
  id: string;
  departmentId: string;
  cycleDays: number;
  windowStart: string;
  windowEnd: string;
  currentWeights: AiAssignmentWeights;
  suggestedWeights: AiAssignmentWeights;
  evidenceJson: string | null;
  status: string;
  autoApplied: boolean;
  createdAt: string;
  decidedAt: string | null;
  decidedByUserId: string | null;
}

/** Configuração dos ciclos de métricas por atendente. */
export interface TechnicianMetricsProcessingSettings {
  enabled: boolean;
  /** Granularidade mínima de varredura (tick do job) — global. */
  tickSeconds: number;
  intervalMinutes: number;
  staleThresholdMinutes: number;
  windowDays: number;
  batchSize: number;
  maxBatchesPerRun: number;
  maxRunSeconds: number;
  bootstrapMissingSnapshots: boolean;
}

/** Configuração do ciclo de triagem por IA. */
export interface TicketTriageProcessingSettings {
  enabled: boolean;
  enqueueOnCreate: boolean;
  /** Granularidade mínima de varredura (tick do job) — global. */
  tickSeconds: number;
  intervalSeconds: number;
  batchSize: number;
  maxPerClientPerRun: number;
  maxAttempts: number;
  retryAfterMinutes: number;
  batchDelaySeconds: number;
}

export interface BackgroundProcessingSettings {
  metrics: TechnicianMetricsProcessingSettings;
  triage: TicketTriageProcessingSettings;
}

/** Estado do agendamento aplicado pelo Quartz (tick vindo do banco). */
export interface BackgroundScheduleProcessState {
  process: string;
  jobName: string;
  jobGroup: string;
  tickSeconds: number;
  appliedTickSeconds: number | null;
  enabled: boolean;
  nextFireTimeUtc: string | null;
}

export interface BackgroundScheduleSnapshot {
  appliedAt: string;
  processes: BackgroundScheduleProcessState[];
}

/** Estado do backfill de snapshots de métricas. */
export interface BackgroundBackfillStateDto {
  clientId: string;
  status: string;
  requestedAt: string;
  requestedBy: string | null;
  total: number;
  processed: number;
  purgeOrphans: boolean;
  lastError: string | null;
  completedAt: string | null;
}

/** Última execução de um ciclo por escopo (processing_scope_state). */
export interface ProcessingScopeStateDto {
  id: string;
  scopeType: string;
  scopeId: string;
  lastRunAt: string;
  lastResultJson: string | null;
  updatedAt: string;
}

export interface DepartmentLearningSuggestionsDto {
  skills: TechnicianSkillSuggestionDto[];
  weights: AiWeightSuggestionDto[];
}

export interface Department extends DepartmentAiAssignmentSettings {
  id: string;
  clientId: string | null;
  name: string;
  description: string | null;
  /** Departamento GLOBAL pai (null/ausente = sem herança). */
  inheritFromGlobalId: string | null;
  /** Nome do global pai, quando a API já devolve resolvido (opcional). */
  inheritFromGlobalName?: string | null;
  /** Avisos de herança emitidos pela API (ciclo, pai inativo, escopo...). */
  inheritanceWarnings?: string[] | null;
  sortOrder: number;
  isActive: boolean;
  assignmentStrategy?: number;
  /**
   * Override herdável da estratégia de auto-atribuição (aditivo).
   *
   * O backend passou a herdar `assignmentStrategy` do departamento global pai:
   * `null` = herdar, valor = estratégia própria, ausente = backend antigo (não
   * sabe do campo). A tela usa este campo como reserva quando o
   * GET /departments/{id}/effective ainda não está publicado.
   */
  assignmentStrategyOverride?: number | null;
}

/**
 * Origem de um valor na configuração efetiva do departamento:
 * - `own`: definido neste departamento;
 * - `inherited-global`: herdado do departamento global pai;
 * - `default`: nem próprio nem herdado (padrão do sistema).
 */
export type DepartmentEffectiveOrigin = "own" | "inherited-global" | "default";

/** Membro da equipe efetiva: próprios + herdados do departamento global pai. */
export interface DepartmentEffectiveMemberDto {
  userId: string;
  userName?: string | null;
  isActive?: boolean;
  /** true quando o vínculo vem do departamento global pai. */
  inherited?: boolean;
  /** Departamento dono do vínculo (o próprio ou o global pai). */
  sourceDepartmentId?: string | null;
  sourceDepartmentName?: string | null;
  /** Alternativa a `inherited` quando a API devolve a origem explícita. */
  origin?: DepartmentEffectiveOrigin;
}

/**
 * Configuração efetiva do departamento
 * (GET /api/v1/departments/{id}/effective).
 *
 * Todos os campos são opcionais de propósito: a tela precisa continuar
 * funcionando contra um backend que ainda não publicou o endpoint (404).
 */
export interface DepartmentEffectiveDto {
  departmentId?: string;
  inheritFromGlobalId?: string | null;
  /** Nome do global pai (variações aceitas pelo normalizador do client). */
  inheritFromGlobalName?: string | null;
  globalDepartmentName?: string | null;
  /** Config resolvida campo a campo. */
  config?: Record<string, unknown> | null;
  /** Origem por campo (aceita string ou enum numérico). */
  origins?: Record<string, DepartmentEffectiveOrigin | string | number> | null;
  /** Equipe efetiva (próprios + herdados). */
  team?: DepartmentEffectiveMemberDto[] | null;
  /** Avisos de herança (ciclo, auto-herança, pai inativo, escopo). */
  warnings?: string[] | null;
  resolvedAt?: string | null;
}

/** Métricas históricas de um atendente usadas pela triagem por IA. */
export interface TechnicianMetricsDto {
  userId: string;
  windowDays: number;
  assignedTotal: number;
  resolvedTotal: number;
  openNow: number;
  avgFirstResponseMinutes: number | null;
  avgResolutionMinutes: number | null;
  p90ResolutionMinutes: number | null;
  slaBreachRate: number;
  reopenRate: number;
  csatAverage: number | null;
  csatRatedCount: number;
  difficultyAverage: number | null;
  topCategories: string[];
  topTags: string[];
  computedAt: string | null;
}

/** Perfil do membro da equipe (competências/capacidade) + métricas. */
export interface DepartmentMemberProfileDto {
  departmentId: string;
  userId: string;
  userName: string | null;
  isActive: boolean;
  createdAt: string;
  skillTags: string[];
  skillLevel: number;
  maxOpenTickets: number | null;
  weight: number;
  acceptsAiAssignment: boolean;
  metrics: TechnicianMetricsDto | null;
  /**
   * Origem do vínculo na equipe efetiva: `"own"` (próprio) ou
   * `"inherited:<departmentId>"` (herdado do global pai). Campo aditivo do
   * backend; ausente em respostas antigas = tratar como próprio.
   */
  origin?: string | null;
}

export interface UpdateDepartmentMemberProfileRequest {
  skillTags?: string[] | null;
  skillLevel?: number | null;
  maxOpenTickets?: number | null;
  weight?: number | null;
  acceptsAiAssignment?: boolean | null;
  clearMaxOpenTickets?: boolean;
}

/** Sub-scores de um candidato avaliado pela triagem por IA. */
export interface AssignmentCandidateDto {
  userId: string;
  userName: string | null;
  score: number;
  skillScore: number;
  affinityScore: number;
  performanceScore: number;
  loadScore: number;
  csatScore: number;
  slaScore: number;
  overCapacity: boolean;
  openNow: number;
  bestAffinityTicketTitle: string | null;
}

export interface TicketAssignmentDecisionDto {
  id: string;
  ticketId: string;
  departmentId: string;
  mode: number;
  strategySource: string;
  difficulty: number;
  chosenUserId: string | null;
  chosenUserName: string | null;
  confidence: number;
  score: number;
  rationale: string | null;
  model: string | null;
  tokensUsed: number;
  applied: boolean;
  notAppliedReason: string | null;
  overriddenAt: string | null;
  overriddenByUserId: string | null;
  createdAt: string;
  candidates: AssignmentCandidateDto[];
  /** Teto de tokens de saída usado na decisão (auditoria do orçamento). */
  maxOutputTokens: number;
  /** Caracteres do prompt enviado ao modelo. */
  promptChars: number;
}

export interface TicketAssignmentResultDto {
  decision: TicketAssignmentDecisionDto;
  assignedUserId: string | null;
  applied: boolean;
  result: string;
}

export interface WorkflowProfile {
  id: string;
  clientId: string | null;
  departmentId: string;
  name: string;
  description: string | null;
  slaHours: number;
  slaCalendarId: string | null;
  slaWarningPercent: number | null;
  defaultPriority: TicketPriority | null;
  isActive: boolean;
}

export interface TicketTimelineEntry {
  id: string;
  ticketId: string;
  activityType: TicketActivityType;
  changedByUserId: string | null;
  /** Nome de quem alterou (resolvido na API); null = ação do sistema. */
  changedByName: string | null;
  oldValue: string | null;
  newValue: string | null;
  /** Valores já resolvidos (ex.: nome do estado/responsável/departamento). */
  oldLabel: string | null;
  newLabel: string | null;
  comment: string | null;
  /** Descrição legível montada pela API (pt-BR). */
  description: string | null;
  createdAt: string;
}

export interface TicketStatistics {
  totalEvents: number;
  byActivityType: Record<string, number>;
}

export interface TicketRemoteSession {
  id: string;
  ticketId: string;
  agentId?: string | null;
  meshNodeId?: string | null;
  sessionUrl?: string | null;
  startedBy?: string | null;
  note?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  endedBy?: string | null;
  endNote?: string | null;
  status?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface StartTicketRemoteSessionRequest {
  agentId?: string | null;
  meshNodeId?: string | null;
  sessionUrl?: string | null;
  startedBy?: string | null;
  note?: string | null;
}

export interface EndTicketRemoteSessionRequest {
  note?: string | null;
}

export interface TicketAutomationLink {
  id: string;
  ticketId: string;
  automationTaskDefinitionId: string;
  status: string | number;
  statusLabel: string;
  requestedBy: string | null;
  reviewedBy: string | null;
  note: string | null;
  requestedAt: string;
  reviewedAt: string | null;
}

export interface CreateTicketAutomationLinkRequest {
  automationTaskDefinitionId: string;
  requestedBy?: string | null;
  note?: string | null;
}

export interface ReviewTicketAutomationLinkRequest {
  reviewedBy?: string | null;
  note?: string | null;
}

export interface TicketSavedViewFilter extends TicketsQuery { }

export interface TicketSavedView {
  id: string;
  userId: string | null;
  name: string;
  filterJson: string;
  isShared: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * O backend recebe o JSON do filtro como STRING opaca
 * (TicketSavedViewsController.cs:52 — record FilterJson) e devolve o mesmo
 * texto em TicketSavedView.filterJson.
 *
 * Antes o cliente enviava `filter` (objeto camelCase), propriedade que o
 * record NÃO tem: o ASP.NET vinculava FilterJson = null e o handler gravava
 * `"{}"` — ou seja, TODA visão salva perdia os filtros no servidor, e
 * parseSavedViewFilter sempre lia vazio. O nome do campo agora é o do contrato.
 */
export interface CreateTicketSavedViewRequest {
  name: string;
  userId?: string | null;
  isShared?: boolean;
  filterJson?: string | null;
}

export interface UpdateTicketSavedViewRequest {
  name: string;
  isShared?: boolean;
  filterJson?: string | null;
}

export interface TicketKpiByAssignee {
  assignedToUserId: string | null;
  open: number;
  breached: number;
}

export interface TicketKpiByDepartment {
  departmentId: string | null;
  open: number;
  breached: number;
}

export interface TicketKpiByState {
  workflowStateId: string | null;
  count: number;
}

export interface TicketKpiResult {
  totalOpen: number;
  totalClosed: number;
  slaBreached: number;
  slaWarning: number;
  onHold: number;
  frtAchievementRate: number;
  avgResolutionHours: number;
  avgAgeOpenHours: number;
  byAssignee: TicketKpiByAssignee[];
  byDepartment: TicketKpiByDepartment[];
  /** Chamados por estado de workflow (usado em Configurações → Workflow). */
  byState: TicketKpiByState[];
}

export interface TicketKpiQuery {
  clientId?: string;
  siteId?: string;
  workflowStateId?: string;
  departmentId?: string;
  workflowProfileId?: string;
  assignedToUserId?: string;
  priority?: TicketPriority;
  slaBreached?: boolean;
  isClosed?: boolean;
  text?: string;
  since?: string;
  /** Recorte por template de abertura. */
  templateId?: string;
  /** Recorte por resposta do questionário. */
  answerKey?: string;
  answerValue?: string;
  answerMatch?: TicketAnswerMatch;
}

export interface TicketAiBaseResponse {
  ticketId: string;
  tokensUsed: number;
  model: string | null;
}

export interface TicketAiTriageResponse extends TicketAiBaseResponse {
  suggestion: string;
}

export interface TicketAiSummaryResponse extends TicketAiBaseResponse {
  summary: string;
}

export interface TicketExecutiveSummaryDto {
  ticketId: string;
  summary: string | null;
  summaryKind: "ongoing" | "closure" | string;
  status: "ready" | "pending" | "processing" | "failed" | "blocked_injection" | "none" | string;
  isStale: boolean;
  newCommentsSinceSummary: number;
  includesInternalNotes: boolean;
  autoEnabled: boolean;
  ragReady: boolean;
  generatedAtUtc: string | null;
  nextScheduledAtUtc: string | null;
  modelVersion: string | null;
  tokensUsed: number;
}

export interface TicketAiSuggestedReplyResponse extends TicketAiBaseResponse {
  suggestedReply: string;
}

export interface SlaStatus {
  slaExpiresAt?: string | null;
  hoursRemaining?: number | null;
  percentUsed?: number | null;
  breached?: boolean;
  status?: string;
  message?: string | null;
}

export interface SlaFirstResponseStatus {
  slaFirstResponseExpiresAt: string | null;
  firstRespondedAt: string | null;
  hoursRemaining: number | null;
  percentUsed: number | null;
  breached: boolean;
  achieved: boolean;
}

export interface SlaDetails extends SlaStatus {
  ticket?: {
    id: string;
    title: string;
  };
  ticketId?: string;
  createdAt?: string;
  effectiveSlaExpiresAt?: string | null;
  totalSlaHours?: number | null;
  elapsedHours?: number | null;
  onHold?: boolean;
  /** SLA congelado no momento do fechamento do chamado. */
  slaFrozen?: boolean;
  /** Data/hora de encerramento do chamado (usada para congelar o SLA). */
  closedAt?: string | null;
  slaHoldStartedAt?: string | null;
  slaPausedSeconds?: number;
  warningLevel?: "low" | "medium" | "high" | "critical" | null;
  firstResponseSla?: SlaFirstResponseStatus | null;
}

export interface SlaCalendarSummary {
  id: string;
  name: string;
  clientId: string | null;
  timezone: string;
  workDayStartHour: number;
  workDayEndHour: number;
  workDaysJson: string;
  holidayCount: number;
  isDefault: boolean;
}

export interface SlaCalendarHoliday {
  id: string;
  date: string | null;
  name: string;
  holidayType: number; // 0=Fixed, 1=Yearly, 2=Relative
  relativeMonth: number | null;
  relativeDayOfWeek: number | null;
  relativeOccurrence: number | null;
  relativeMethod: number | null; // 0=DayOfWeekOccurrence, 1=NthBusinessDay
}

export interface SlaCalendarDetail extends Omit<
  SlaCalendarSummary,
  "holidayCount"
> {
  holidays: SlaCalendarHoliday[];
}

export interface CreateSlaCalendarRequest {
  name: string;
  clientId?: string | null;
  timezone?: string | null;
  workDayStartHour?: number | null;
  workDayEndHour?: number | null;
  workDaysJson?: string | null;
  isDefault?: boolean | null;
}

export interface UpdateSlaCalendarRequest {
  name?: string | null;
  timezone?: string | null;
  workDayStartHour?: number | null;
  workDayEndHour?: number | null;
  workDaysJson?: string | null;
  isDefault?: boolean | null;
}

export interface AddSlaCalendarHolidayRequest {
  date: string | null;
  name: string;
  holidayType?: number;
  relativeMonth?: number | null;
  relativeDayOfWeek?: number | null;
  relativeOccurrence?: number | null;
  relativeMethod?: number | null;
}

export interface UpdateSlaCalendarHolidayRequest {
  date: string | null;
  name: string;
  holidayType?: number;
  relativeMonth?: number | null;
  relativeDayOfWeek?: number | null;
  relativeOccurrence?: number | null;
  relativeMethod?: number | null;
}

export interface SlaCalendarCreateResponse {
  id: string;
}

export interface SlaCalendarUpdateResponse {
  id: string;
  name: string;
}

export interface TicketEscalationRule {
  id: string;
  workflowProfileId: string;
  name: string;
  triggerAtSlaPercent: number;
  triggerAtHoursBefore: number;
  reassignToUserId: string | null;
  reassignToDepartmentId: string | null;
  bumpPriority: boolean;
  notifyAssignee: boolean;
  isActive: boolean;
  escalationCooldownMinutes: number;
}

export interface CreateEscalationRuleRequest {
  workflowProfileId: string;
  name: string;
  triggerAtSlaPercent?: number;
  triggerAtHoursBefore?: number;
  reassignToUserId?: string | null;
  reassignToDepartmentId?: string | null;
  bumpPriority?: boolean;
  notifyAssignee?: boolean;
  escalationCooldownMinutes?: number;
}

export interface UpdateEscalationRuleRequest {
  name: string;
  triggerAtSlaPercent?: number;
  triggerAtHoursBefore?: number;
  reassignToUserId?: string | null;
  reassignToDepartmentId?: string | null;
  clearReassignToUser?: boolean;
  clearReassignToDepartment?: boolean;
  bumpPriority?: boolean;
  notifyAssignee?: boolean;
  isActive?: boolean;
  escalationCooldownMinutes?: number;
}

/**
 * Anexo de COMENTÁRIO (nível conversa): pequeno (10 MB por padrão), imagens e
 * PDF, com miniatura. Diferente do anexo do chamado (repositório de arquivos
 * grandes), ele fica ligado ao comentário e é soft-deletado junto com ele.
 */
export interface TicketCommentAttachment {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy?: string | null;
  createdAt: string;
}

/**
 * Anexo do chamado na lista CONSOLIDADA (repositório + conversa), com a origem
 * explícita. Vem paginado por cursor do endpoint /tickets/{id}/attachments/all —
 * é o que a aba Anexos usa (antes só via os anexos dos primeiros comentários).
 */
export interface TicketAttachmentEntry {
  id: string;
  fileName: string;
  description?: string | null;
  contentType: string;
  sizeBytes: number;
  uploadedBy?: string | null;
  createdAt: string;
  origin: 'repository' | 'comment';
  commentId?: string | null;
  commentAuthor?: string | null;
  commentDeleted?: boolean;
}

export interface TicketComment {
  id: string;
  ticketId: string;
  author: string;
  authorUserId?: string | null;
  authorClientUserId?: string | null;
  authorAuthMethod?: PortalAuthMethod | string | null;
  content: string;
  isInternal: boolean;
  createdAt: string;
  /** Soft delete: comentário excluído continua legível, apenas marcado. */
  deletedAt?: string | null;
  deletedBy?: string | null;
  attachments?: TicketCommentAttachment[] | null;
}

export interface TicketWatcher {
  id: string;
  ticketId: string;
  userId: string;
  addedBy?: string | null;
  addedAt: string;
}

export interface AddTicketWatcherRequest {
  userId: string;
}

export interface WorkflowState {
  id: string;
  clientId: string | null;
  name: string;
  color: string | null;
  isInitial: boolean;
  isFinal: boolean;
  sortOrder: number;
  /** Quando true, o SLA fica pausado enquanto o chamado estiver neste estado. */
  pausesSla: boolean;
}

export interface WorkflowTransition {
  id: string;
  clientId: string | null;
  fromStateId: string;
  toStateId: string;
  name: string;
}

export interface LogEntry {
  id: string;
  clientId: string | null;
  siteId: string | null;
  agentId: string | null;
  type: LogType;
  level: LogLevel;
  source: LogSource;
  message: string;
  dataJson: unknown;
  createdAt: string;
}

export interface LogFacetCount {
  key: string;
  count: number;
}

export interface LogScopeFacetCount {
  id: string;
  name: string | null;
  count: number;
}

export interface LogCursorPage {
  items: LogEntry[];
  returnedItems: number;
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
  search: string | null;
  traceId: string | null;
  correlationId: string | null;
  requestPath: string | null;
  statusCode: number | null;
  period: string | null;
  from: string | null;
  to: string | null;
}

// ── Generic cursor page (reusable across modules) ─────────

export interface CursorPageDto<T> {
  items: T[];
  returnedItems: number;
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export interface LogSummary {
  total: number;
  search: string | null;
  traceId: string | null;
  correlationId: string | null;
  requestPath: string | null;
  statusCode: number | null;
  period: string | null;
  from: string | null;
  to: string | null;
  levels: LogFacetCount[];
  sources: LogFacetCount[];
  types: LogFacetCount[];
  clients: LogScopeFacetCount[];
  sites: LogScopeFacetCount[];
  agents: LogScopeFacetCount[];
}

export interface LogScopeOption {
  value: string;
  id: number;
}

export interface LogScopeClientOption {
  id: string;
  name: string;
  isActive: boolean;
}

export interface LogScopeSiteOption {
  id: string;
  clientId: string;
  name: string;
  isActive: boolean;
}

export interface LogScopeAgentOption {
  id: string;
  label: string;
  hostname: string;
  siteId: string;
  status?: string | null;
}

export interface LogScopeOptions {
  canViewAll: boolean;
  clients: LogScopeClientOption[];
  sites: LogScopeSiteOption[];
  agents: LogScopeAgentOption[];
  logLevels: LogScopeOption[];
  logSources: LogScopeOption[];
  logTypes: LogScopeOption[];
}

export interface DeployToken {
  id: string;
  /** Prefixo público do token — é o que a listagem retorna (nunca o valor cru). */
  tokenPrefix: string;
  /** Token cru: retornado APENAS na criação (create); a listagem nunca o expõe. */
  rawToken?: string | null;
  description: string | null;
  createdAt: string;
  expiresAt: string | null;
  isRevoked?: boolean;
  isExpired?: boolean;
  usedCount?: number;
}

export interface ApiToken {
  id: string;
  name: string;
  token?: string | null;
  maskedToken?: string | null;
  prefix?: string | null;
  createdAt?: string | null;
  expiresAt?: string | null;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
  isActive?: boolean;
}

export interface MonitoringEvent {
  id: string;
  clientId?: string | null;
  siteId?: string | null;
  agentId?: string | null;
  alertCode?: string | null;
  severity?: number | null;
  title?: string | null;
  message?: string | null;
  metricKey?: string | null;
  metricValue?: number | null;
  payloadJson?: string | null;
  labels?: string[] | null;
  source?: number | null;
  sourceRefId?: string | null;
  correlationId?: string | null;
  occurredAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface MonitoringAutoTicketDecision {
  id?: string | null;
  monitoringEventId?: string | null;
  ruleId?: string | null;
  ticketId?: string | null;
  decision?: string | null;
  reason?: string | null;
  note?: string | null;
  createdAt?: string | null;
  matched?: boolean | null;
}

export interface BackgroundService {
  name: string;
  displayName?: string | null;
  description?: string | null;
  jobGroup?: string | null;
  jobName?: string | null;
  status?: string | null;
  isRunning?: boolean | null;
  isEnabled?: boolean | null;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
  lastError?: string | null;
}

export interface AdminJobActionResult {
  jobGroup: string;
  jobName: string;
  action: string;
  success?: boolean | null;
  message?: string | null;
  status?: string | null;
}

export interface DeployInstallerPayload {
  fileName: string;
  blob: Blob;
}

export type DeployInstallerType = "online" | "offline";

export type DeployInstallerTypeInput =
  | DeployInstallerType
  | "installer"
  | "portable";

export interface DeployInstallerOption {
  type: DeployInstallerType;
  displayName: string;
  description: string;
  requiresInternet: boolean;
  fileExtension: string;
  recommended: boolean;
}

export interface DeployInstallerOptionsResponse {
  tokenId: string;
  clientId: string;
  siteId: string;
  expiresAt: string | null;
  options: DeployInstallerOption[];
}

export type DeployScriptChannel = "online" | "offline";

/** Configurações do script de instalação (seção editável do .ps1). */
export interface DeployScriptSettings {
  channel: DeployScriptChannel;
  /** Vazio = pasta padrão do instalador. */
  installDir: string;
  downloadTimeoutSec: number;
  installTimeoutSec: number;
  retryCount: number;
  retryIntervalSec: number;
  verboseLog: boolean;
}

export interface DeployScriptNumericLimit {
  min: number;
  max: number;
}

export interface DeployScriptLimits {
  channel: { values: DeployScriptChannel[] };
  downloadTimeoutSec: DeployScriptNumericLimit;
  installTimeoutSec: DeployScriptNumericLimit;
  retryCount: DeployScriptNumericLimit;
  retryIntervalSec: DeployScriptNumericLimit;
}

export interface DeployTokenDeliveryRequest {
  rawToken: string;
  /** Todos os campos são opcionais; omitir aplica os padrões do servidor. */
  settings?: Partial<DeployScriptSettings>;
}

/**
 * Resposta de POST /deploy-tokens/{id}/delivery. Contém o convite em texto
 * (enrollmentCode = rawToken@serverUrl), os artefatos prontos e os padrões/
 * limites do script. Nunca é persistida pelo Site.
 */
export interface DeployTokenDeliveryResponse {
  tokenId: string;
  serverUrl: string;
  instanceId: string;
  enrollmentCode: string;
  fileContent: string;
  fileName: string;
  deepLink: string;
  installCommand: string;
  scriptContent: string;
  scriptSha256: string;
  defaults: DeployScriptSettings;
  limits: DeployScriptLimits;
}

export interface SendDeployTokenEmailRequest {
  rawToken: string;
  recipientEmail?: string;
  recipients?: string[];
  recipientName?: string | null;
  customMessage?: string | null;
  attachDagentFile?: boolean;
  includeDeepLink?: boolean;
  includeInstallCommand?: boolean;
  settings?: Partial<DeployScriptSettings>;
}

export interface SendDeployTokenEmailItemResult {
  recipientEmail: string;
  sent: boolean;
  transport: string | null;
  messageId: string | null;
  fallbackReason: string | null;
  error: string | null;
  message: string;
}

export interface SendDeployTokenEmailResponse {
  totalRequested: number;
  sentCount: number;
  filedropCount: number;
  failedCount: number;
  allSucceeded: boolean;
  message: string;
  results: SendDeployTokenEmailItemResult[];
}

export interface ListDeployTokensParams {
  clientId?: string;
  siteId?: string;
}

export interface DownloadDeployPackageRequest {
  rawToken: string;
  artifact: string | null;
}

export interface PrebuildAgentRequest {
  forceRebuild: boolean;
}

export interface Note {
  id: string;
  clientId: string | null;
  siteId: string | null;
  agentId: string | null;
  content: string;
  author: string | null;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ConfigurationValue =
  | string
  | number
  | boolean
  | null
  | string[]
  | number[]
  | Record<string, unknown>;

export type ConfigurationMap = Record<string, ConfigurationValue>;

export type ConfigurationOrigin = "Server" | "Client" | "Site";

export enum ConfigurationPriorityType {
  Block = 0,
  Global = 2,
  Client = 3,
  Site = 4,
  Agent = 5,
}

export enum AppStorePolicyTypeEnum {
  Disabled = 0,
  PreApproved = 1,
  All = 2,
}

export type AppStorePolicyType = "Disabled" | "PreApproved" | "All" | 0 | 1 | 2;

export interface AIIntegrationSettings {
  enabled: boolean;
  chatAIEnabled: boolean;
  knowledgeBaseEnabled: boolean;
  mspServers?: string[];
  timeoutMs?: number;
  /**
   * Teto de tokens de SAÍDA do chat IA.
   * - 0 = AUTOMÁTICO: o backend deriva o orçamento da capacidade real do modelo
   *   selecionado (recomendado; evita respostas truncadas).
   * - 100..450000 = limite explícito (teto do produto).
   * - 1..99 é tratado como automático pelo backend.
   * O efetivo é max(200, min(pedido, teto do departamento, capacidade do modelo,
   * teto do produto)) — ver AiTokenLimits.ResolveOutputCap no backend.
   */
  maxTokensPerRequest?: number;
  provider?: string;
  apiKey?: string;
  baseUrl?: string;
  chatModel?: string;
  embeddingModel?: string;
  embeddingDimensions?: number;
  embeddingBaseUrl?: string;
  embeddingApiKey?: string;
  promptTemplate?: string;
  procedurePrompts?: Record<string, string> | null;
  toolPromptOverrides?: Record<string, string> | null;
  temperature?: number;
  embeddingEnabled?: boolean;
  embeddingArticlesEnabled?: boolean;
  /** Opt-in: indexa as respostas do questionário para busca semântica (envia dados ao provedor). */
  embeddingTicketAnswersEnabled?: boolean;
  maxHistoryMessages?: number;
  maxKbContextTokens?: number;
  /**
   * Orçamento de rounds de ferramentas (tool calls) por turno do chat IA — 1 a 20,
   * padrão 10. Ao esgotar com uma ação pendente, a IA pergunta ao usuário se pode
   * continuar; a autorização renova o orçamento com o mesmo valor.
   */
  maxToolCallIterations?: number;
  rateLimitPerMinute?: number;
  tokenBudgetDaily?: number;
  budgetUsdMonthly?: number | null;
  costControlEnabled?: boolean;
  sendScreenshotImages?: boolean;
  outputGuardrailsEnabled?: boolean;
  minSimilarityScore?: number;
  maxKbChunks?: number;
  // ── Fase 3: Sampling Parameters ──
  topP?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  seed?: number | null;
  // ── OpenRouter features ──
  reasoningEnabled?: boolean;
  reasoningEffort?: string | null;
  webSearchEnabled?: boolean;
  responseFormat?: string | null;
  // ── Fase 4: Rerank ──
  rerankEnabled?: boolean;
  rerankModel?: string;
  rerankTopN?: number;
  // ── Fase 5: Chunking ──
  chunkingStrategy?: string;
  chunkSizeTokens?: number;
  chunkOverlapTokens?: number;
  // ── Fase 6: Citations ──
  citationsEnabled?: boolean;
  // ── Resumo Executivo Automático de Chamados ──
  executiveSummaryAutoEnabled?: boolean;
  executiveSummaryQuietWindowMinutes?: number;
  executiveSummaryMaxDelayMinutes?: number;
  executiveSummaryCooldownMinutes?: number;
  executiveSummaryMinComments?: number;
  executiveSummaryMinChars?: number;
  executiveSummaryIncludeInternalNotes?: boolean;
  executiveSummaryGenerateOnClose?: boolean;
  executiveSummaryDisableReasoning?: boolean;
  executiveSummaryModelOverride?: string | null;
  executiveSummaryDailyBudgetPercent?: number;
}

export interface AIIntegrationSettingsOverride {
  enabled?: boolean;
  chatAIEnabled?: boolean;
  knowledgeBaseEnabled?: boolean;
  chatModel?: string;
  promptTemplate?: string;
  procedurePrompts?: Record<string, string> | null;
  toolPromptOverrides?: Record<string, string> | null;
  temperature?: number;
  /**
   * Teto de tokens de SAÍDA do chat IA.
   * - 0 = AUTOMÁTICO: o backend deriva o orçamento da capacidade real do modelo
   *   selecionado (recomendado; evita respostas truncadas).
   * - 100..450000 = limite explícito (teto do produto).
   * - 1..99 é tratado como automático pelo backend.
   * O efetivo é max(200, min(pedido, teto do departamento, capacidade do modelo,
   * teto do produto)) — ver AiTokenLimits.ResolveOutputCap no backend.
   */
  maxTokensPerRequest?: number;
  maxHistoryMessages?: number;
  maxKbContextTokens?: number;
  maxKbChunks?: number;
  minSimilarityScore?: number;
  budgetUsdMonthly?: number | null;
  // ── Resumo Executivo Automático de Chamados ──
  executiveSummaryAutoEnabled?: boolean;
  executiveSummaryQuietWindowMinutes?: number;
  executiveSummaryMaxDelayMinutes?: number;
  executiveSummaryCooldownMinutes?: number;
  executiveSummaryMinComments?: number;
  executiveSummaryMinChars?: number;
  executiveSummaryIncludeInternalNotes?: boolean;
  executiveSummaryGenerateOnClose?: boolean;
  executiveSummaryDisableReasoning?: boolean;
  executiveSummaryModelOverride?: string | null;
  executiveSummaryDailyBudgetPercent?: number;
}

export interface ReportingSettings {
  databaseRetentionDays: number;
  fileRetentionDays: number;
  allowedRetentionDays?: number[];
}

export interface NatsSettingsRequest {
  natsEnabled?: boolean | null;
  natsAuthEnabled?: boolean | null;
  natsUseWssExternal?: boolean | null;
  natsServerHostInternal?: string | null;
  natsServerHostExternal?: string | null;
  natsAgentJwtTtlMinutes?: number | null;
  natsUserJwtTtlMinutes?: number | null;
}

export interface NatsConnectionTestRequest {
  url?: string | null;
  user?: string | null;
  password?: string | null;
}

export interface ServerRetentionSettings {
  logRetentionDays?: number | null;
  notificationRetentionDays?: number | null;
  agentCommandRetentionDays?: number | null;
  sessionRetentionDays?: number | null;
  tokenExpiredGraceDays?: number | null;
  syncPingRetentionDays?: number | null;
  telemetryRetentionDays?: number | null;
  automationReportRetentionDays?: number | null;
  databaseMaintenance?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface TriggerMaintenanceRequest {
  jobs?: string[] | null;
}

export interface AiCredentialQuery {
  scopeType?: string;
  clientId?: string;
  siteId?: string;
}

export interface AiProviderCredentialUpsertRequest {
  scopeType: string;
  clientId?: string | null;
  siteId?: string | null;
  provider: string;
  baseUrl?: string | null;
  embeddingBaseUrl?: string | null;
  apiKey?: string | null;
  embeddingApiKey?: string | null;
}

export interface AiModelQuery {
  provider?: string;
  capability?: string;
  search?: string;
  refresh?: boolean;
  freeOnly?: boolean;
  clientId?: string;
  siteId?: string;
}

export interface AiModelScopeQuery {
  clientId?: string;
  siteId?: string;
}

export interface AiModelValidationRequest {
  modelId: string;
  capability?: string | null;
  clientId?: string | null;
  siteId?: string | null;
}

/**
 * Branding persistido no servidor (brandingSettingsJson) e distribuído aos agentes.
 * Chaves em camelCase, alinhadas a Discovery.Core.ValueObjects.BrandingSettings.
 */
export type BrandingAssetSlot = "logo-light" | "logo-dark" | "favicon";

export interface BrandingSettings {
  applicationName?: string;
  logoUrl?: string | null;
  logoLightUrl?: string | null;
  logoDarkUrl?: string | null;
  faviconUrl?: string | null;
  primaryColor?: string;
  secondaryColor?: string;
  sidebarColor?: string | null;
  headerColor?: string | null;
  companyName?: string | null;
  companyWebsite?: string | null;
  supportEmail?: string | null;
  loginSubtitle?: string | null;
  loginFooterText?: string | null;
  showLoginFeatureCards?: boolean;
}

export interface BrandingAssetUploadResponse {
  slot: BrandingAssetSlot;
  url: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  settings: BrandingSettings;
}

export interface BrandingAssetDeleteResponse {
  slot: BrandingAssetSlot;
  settings: BrandingSettings;
}

export interface ServerConfiguration {
  id: string;
  recoveryEnabled: boolean;
  discoveryEnabled: boolean;
  p2PFilesEnabled: boolean;
  /** Cofre TPM herdável (servidor -> cliente -> site): grava URL da API + token no TPM. */
  tpmRecoveryEnabled: boolean;
  cloudBootstrapEnabled: boolean;
  chatAIEnabled: boolean;
  supportEnabled: boolean;
  knowledgeBaseEnabled: boolean;
  /** Aba inicial do agent (herdável servidor → cliente → site); default "status". */
  agentHomeTab: string;
  zeroTouchEnabled: boolean;
  appStorePolicy: AppStorePolicyType;
  inventoryIntervalHours: number;
  agentUpdatePolicyJson?: string;
  agentHeartbeatIntervalSeconds: number;
  agentOnlineGraceSeconds: number;
  lockedFieldsJson: string;
  brandingSettingsJson: string;
  aiIntegrationSettingsJson: string;
  /**
   * Teto GLOBAL herdável de chamadas de ferramentas MCP do chat IA por minuto.
   * 0 (ou vazio) = SEM LIMITE, que é o padrão da instalação; 1..600 = limite
   * explícito. null/vazio herda do nível acima. O limite por ferramenta em
   * Ferramentas de IA (MCP) continua valendo e o efetivo é o MENOR dos dois.
   */
  mcpToolCallsPerMinute: number;
  /**
   * Configuração global dos processamentos em segundo plano (JSON): ciclos das
   * métricas por atendente e da triagem por IA. Clientes podem sobrescrever.
   */
  backgroundProcessingSettingsJson?: string | null;
  reportingSettingsJson?: string;
  retentionSettingsJson?: string;
  ticketAttachmentSettingsJson?: string;
  appCatalogSyncSettingsJson?: string;
  natsWebSocketExternalUrl?: string;
  currentEmbeddingDimensions?: number;
  objectStorageSecretKeyConfigured?: boolean;
  aiApiKeyConfigured?: boolean;
  objectStorageBucketName?: string;
  objectStorageEndpoint?: string;
  objectStorageRegion?: string;
  objectStorageAccessKey?: string;
  objectStorageSecretKey?: string;
  objectStorageUrlTtlHours?: number;
  objectStorageUsePathStyle?: boolean;
  /**
   * Usa o storage interno deste servidor (RustFS). Nesse modo as credenciais e o
   * endpoint de loopback vem do env do servidor e o "Endpoint S3" abaixo define a
   * URL PUBLICA usada nas URLs pre-assinadas (agente/navegador).
   */
  objectStorageInternal?: boolean;
  objectStorageSslVerify?: boolean;
  natsEnabled?: boolean;
  natsAuthEnabled?: boolean;
  natsUseWssExternal?: boolean;
  natsServerHostInternal?: string;
  natsServerHostExternal?: string;
  natsAgentJwtTtlMinutes?: number;
  natsUserJwtTtlMinutes?: number;
  /**
   * Allowlist de destinos do proxy do acesso remoto (JSON, ver RemoteProxyPolicy
   * no backend). "{}" = bloqueio total. Editável em Destinos do Proxy.
   */
  remoteProxyPolicyJson?: string;
  /**
   * Habilita o uso dos destinos de proxy cadastrados no escopo GLOBAL.
   * Nasce false: o cadastro global fica pré-pronto, porém inerte.
   */
  remoteProxyGlobalEntriesEnabled?: boolean;
  /**
   * Política de WebRTC do acesso remoto (JSON, ver RemoteAccessWebRtcPolicy no
   * backend): STUN/TURN, kinds e fallback. "{}" = WebRTC desligado, isto é, todo
   * o tráfego pelo NATS (o comportamento anterior). Editável em WebRTC.
   */
  remoteAccessWebRtcPolicyJson?: string;
  /**
   * Kill switch herdável do WebRTC. Separado do blob de propósito: desligar num
   * site não apaga a configuração de STUN/TURN que ele já tinha. Efetivo apenas
   * com o blob e esta flag ligados.
   */
  remoteAccessWebRtcEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
  version: number;
  [key: string]: ConfigurationValue | null | undefined;
}

export interface ClientConfiguration {
  id: string;
  clientId: string;
  recoveryEnabled?: boolean | null;
  discoveryEnabled?: boolean | null;
  p2PFilesEnabled?: boolean | null;
  /** Cofre TPM; null/ausente herda do servidor. */
  tpmRecoveryEnabled?: boolean | null;
  cloudBootstrapEnabled?: boolean | null;
  chatAIEnabled?: boolean | null;
  supportEnabled?: boolean | null;
  knowledgeBaseEnabled?: boolean | null;
  /** Aba inicial do agent; null/vazio herda do servidor. */
  agentHomeTab?: string | null;
  zeroTouchEnabled?: boolean | null;
  appStorePolicy?: AppStorePolicyType | null;
  aiIntegrationSettingsJson?: string | null;
  /** Override (por cliente/site) dos processamentos em segundo plano. */
  backgroundProcessingSettingsJson?: string | null;
  inventoryIntervalHours?: number | null;
  agentUpdatePolicyJson?: string | null;
  agentHeartbeatIntervalSeconds?: number | null;
  agentOnlineGraceSeconds?: number | null;
  /**
   * Teto GLOBAL herdável de chamadas de ferramentas MCP do chat IA por minuto.
   * 0 (ou vazio) = SEM LIMITE, que é o padrão da instalação; 1..600 = limite
   * explícito. null/vazio herda do nível acima. O limite por ferramenta em
   * Ferramentas de IA (MCP) continua valendo e o efetivo é o MENOR dos dois.
   */
  mcpToolCallsPerMinute?: number | null;
  /**
   * Allowlist de destinos do proxy do acesso remoto (JSON). null = herda do
   * servidor; quando definida, substitui a do servidor por inteiro.
   */
  remoteProxyPolicyJson?: string | null;
  /**
   * Política de WebRTC do acesso remoto (JSON). null = herda do servidor;
   * quando definida, substitui a do servidor por inteiro.
   */
  remoteAccessWebRtcPolicyJson?: string | null;
  /** WebRTC habilitado (null = herda servidor). */
  remoteAccessWebRtcEnabled?: boolean | null;
  lockedFieldsJson?: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
  version: number;
  [key: string]: ConfigurationValue | null | undefined;
}

export interface SiteConfiguration {
  id: string;
  siteId: string;
  clientId: string;
  recoveryEnabled?: boolean | null;
  discoveryEnabled?: boolean | null;
  p2PFilesEnabled?: boolean | null;
  /** Cofre TPM; null/ausente herda do cliente/servidor. */
  tpmRecoveryEnabled?: boolean | null;
  chatAIEnabled?: boolean | null;
  supportEnabled?: boolean | null;
  knowledgeBaseEnabled?: boolean | null;
  /** Aba inicial do agent; null/vazio herda do cliente/servidor. */
  agentHomeTab?: string | null;
  zeroTouchEnabled?: boolean | null;
  appStorePolicy?: AppStorePolicyType | null;
  aiIntegrationSettingsJson?: string | null;
  /** Override (por cliente/site) dos processamentos em segundo plano. */
  backgroundProcessingSettingsJson?: string | null;
  inventoryIntervalHours?: number | null;
  agentUpdatePolicyJson?: string | null;
  agentOnlineGraceSeconds?: number | null;
  /**
   * Teto GLOBAL herdável de chamadas de ferramentas MCP do chat IA por minuto.
   * 0 (ou vazio) = SEM LIMITE, que é o padrão da instalação; 1..600 = limite
   * explícito. null/vazio herda do nível acima. O limite por ferramenta em
   * Ferramentas de IA (MCP) continua valendo e o efetivo é o MENOR dos dois.
   */
  mcpToolCallsPerMinute?: number | null;
  /**
   * Allowlist de destinos do proxy do acesso remoto (JSON). null = herda do
   * cliente/servidor; quando definida, substitui a do nível acima por inteiro.
   */
  remoteProxyPolicyJson?: string | null;
  /**
   * Política de WebRTC do acesso remoto (JSON). null = herda do cliente/servidor;
   * quando definida, substitui a do nível acima por inteiro.
   */
  remoteAccessWebRtcPolicyJson?: string | null;
  /** WebRTC habilitado (null = herda cliente/servidor). */
  remoteAccessWebRtcEnabled?: boolean | null;
  timezone?: string | null;
  location?: string | null;
  contactPerson?: string | null;
  contactEmail?: string | null;
  lockedFieldsJson?: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
  version: number;
  [key: string]: ConfigurationValue | null | undefined;
}

export interface ResolvedConfiguration {
  siteId?: string | null;
  clientId?: string | null;
  recoveryEnabled: boolean;
  discoveryEnabled: boolean;
  p2PFilesEnabled: boolean;
  tpmRecoveryEnabled: boolean;
  cloudBootstrapEnabled: boolean;
  chatAIEnabled: boolean;
  supportEnabled: boolean;
  knowledgeBaseEnabled: boolean;
  agentHomeTab: string;
  zeroTouchEnabled: boolean;
  appStorePolicy: AppStorePolicyType;
  inventoryIntervalHours: number;
  agentHeartbeatIntervalSeconds: number;
  agentOnlineGraceSeconds: number;
  aiIntegration: Record<string, unknown>;
  /**
   * Allowlist de proxy já resolvida (servidor → cliente → site). Sempre
   * fail-closed: ausente/ inválida cai em allowlist vazia, nunca em "open".
   */
  remoteProxy?: Record<string, unknown>;
  /** Habilita os destinos de proxy cadastrados no escopo GLOBAL. */
  remoteProxyGlobalEntriesEnabled?: boolean;
  /** Política WebRTC já resolvida (servidor → cliente → site). */
  remoteAccessWebRtc?: Record<string, unknown>;
  /** Kill switch efetivo do WebRTC (herdável). */
  remoteAccessWebRtcEnabled?: boolean;
  inheritance?: Record<string, number>;
  blockedFields?: string[];
  resolvedAt: string;
  [key: string]: ConfigurationValue | null | undefined;
}

export interface ConfigurationFieldMetadata {
  sourceType?: ConfigurationPriorityType;
  isLockedByGlobal?: boolean;
  isLockedByClient?: boolean;
  isLockedBySite?: boolean;
  canEditAtClient?: boolean;
  canEditAtSite?: boolean;
  canEditAtAgent?: boolean;
  lockOwnerForClient?: string | null;
  lockOwnerForSite?: string | null;
  lockOwnerForAgent?: string | null;
}

export interface ConfigurationMetadataResponse {
  fields: Record<string, ConfigurationFieldMetadata>;
  blockedFields?: string[];
  /**
   * Valores aceitos para `agentHomeTab`, publicados pelo servidor
   * (AgentHomeTabCatalog) — evita lista duplicada no console.
   */
  agentHomeTabOptions?: string[];
}

export interface EffectiveConfiguration {
  values: ConfigurationMap;
  origins: Record<string, ConfigurationOrigin>;
}

export interface ConfigurationTemplate {
  id: string;
  name: string;
  description: string | null;
  type: string;
  configuration: ConfigurationMap;
  createdAt: string;
  updatedAt: string;
}

export interface CreateConfigurationTemplateRequest {
  name: string;
  description: string | null;
  type: string;
  configuration: ConfigurationMap;
}

export interface ApplyTemplateToClientsRequest {
  clientIds: string[];
}

export interface ApplyTemplateToSitesRequest {
  siteIds: string[];
}

export interface ConfigurationAuditEntry {
  id: string;
  entityType: "Server" | "Client" | "Site";
  entityId: string;
  fieldName: string;
  oldValue?: string | null;
  newValue?: string | null;
  reason?: string | null;
  changedBy?: string | null;
  changedAt: string;
  ipAddress?: string | null;
  entityVersion: number;
}

export interface ConfigurationAuditQuery {
  days?: number;
  limit?: number;
}

export interface ConfigurationAuditReportQuery {
  startDate: string;
  endDate: string;
}

// ── Request DTOs ───────────────────────────────────────

export interface CreateClientRequest {
  name: string;
  notes: string | null;
}

export interface UpdateClientRequest extends CreateClientRequest {
  isActive: boolean;
}

export interface CreateSiteRequest {
  name: string;
  notes: string | null;
}

export interface UpdateSiteRequest extends CreateSiteRequest {
  isActive: boolean;
}

export interface CreateAgentRequest {
  siteId: string;
  hostname: string;
  displayName: string | null;
  operatingSystem: string | null;
  osVersion: string | null;
  platform?: string | null;
  agentVersion: string | null;
}

export interface UpdateAgentRequest {
  siteId: string;
  hostname: string;
  displayName: string | null;
}

export interface SendCommandRequest {
  commandType: CommandType;
  payload: string;
}

// ── Power Management DTOs ──────────────────────────────

export interface RestartRequest {
  delaySeconds?: number;
  force?: boolean;
  notifyUser?: boolean;
  message?: string;
}

export interface ShutdownRequest {
  delaySeconds?: number;
  force?: boolean;
  notifyUser?: boolean;
  message?: string;
}

/**
 * Verbos do comando genérico de energia (`POST /agents/{id}/power`):
 *
 * - `restart-firmware`: reinicia direto no setup do firmware (BIOS/UEFI) —
 *   `shutdown /r /fw`. Exclusivo de boot UEFI: o agent valida e devolve falha
 *   tipada em BIOS legado (Legacy/CSM).
 * - `restart-advanced`: reinicia nas Opções Avançadas de inicialização (menu
 *   do WinRE, onde ficam modo de segurança e reparo) — `shutdown /r /o`.
 * - `cancel`: cancela um desligamento/reinício pendente — `shutdown /a`.
 * - `lock`: bloqueia a sessão interativa (LockWorkStation).
 */
export type PowerActionKind = 'restart-firmware' | 'restart-advanced' | 'cancel' | 'lock';

export interface PowerActionRequest {
  action: PowerActionKind;
  delaySeconds?: number;
  force?: boolean;
  notifyUser?: boolean;
  message?: string;
}

export interface WakeOnLanRequest {
  broadcastAddress?: string;
}

export interface WakeOnLanResponse {
  dispatchId: string;
  onlineAgentsInSite: number;
  onlineAgentHostnames: string[];
  targetMacAddress: string;
  targetHostname: string;
  broadcastAddress: string;
  expiresAtUtc: string;
}

export interface PowerCommandResponse {
  commandId: string;
  agentId: string;
  commandType: string;
  delaySeconds: number;
  force: boolean;
  status: string;
}

// ── Site Power Management DTOs ─────────────────────────

export interface SiteRestartRequest {
  delaySeconds?: number;
  force?: boolean;
  notifyUser?: boolean;
  message?: string;
}

export interface SiteShutdownRequest {
  delaySeconds?: number;
  force?: boolean;
  notifyUser?: boolean;
  message?: string;
}

export interface SiteFanoutResponseDto {
  dispatchId: string;
  subject: string;
  targetScope: string;
  idempotencyKey: string | null;
  onlineAgents: number;
}

export interface SiteWakeOnLanResponse {
  dispatchId: string;
  targetCount: number;
  onlineRelayCount: number;
  targetAgentNames: string[];
  macAddresses: string[];
  expiresAtUtc: string;
}

export interface CreateTokenRequest {
  description: string | null;
  expirationDays: number | null;
}

export interface CreateTicketRequest {
  clientId: string;
  siteId: string | null;
  agentId: string | null;
  departmentId: string | null;
  workflowProfileId: string | null;
  title: string;
  description: string;
  priority: TicketPriority;
  category: string | null;
  assignedToUserId: string | null;
  /** Template usado na abertura: vincula o chamado (histórico/snapshot) e habilita as respostas. */
  templateId?: string | null;
  customFieldValues?: Record<string, unknown>;
  /** Respostas do mini questionário do template (chave da pergunta → valor). */
  templateAnswers?: Record<string, unknown>;
}

export interface UpdateTicketRequest {
  /** Opcionais: o backend aplica apenas os campos enviados (null = não alterar). */
  title?: string;
  description?: string;
  priority?: TicketPriority;
  assignedToUserId?: string | null;
  category?: string | null;
  /** Departamento do chamado (transferência). Ao trocar, o backend re-herda o
   * perfil de workflow/SLA do novo departamento quando nenhum perfil é enviado. */
  departmentId?: string | null;
  /** Remove o vínculo de departamento sem enviar um novo Id. */
  clearDepartment?: boolean;
  /** Solicitante (quem abriu) e limpeza explícita do vínculo. */
  requesterUserId?: string | null;
  clearRequester?: boolean;
  /** Agent (máquina) vinculado e limpeza explícita do vínculo. */
  agentId?: string | null;
  clearAgent?: boolean;
}

export interface CreateDepartmentRequest extends DepartmentAiAssignmentSettings {
  clientId: string | null;
  name: string;
  description: string | null;
  inheritFromGlobalId: string | null;
  sortOrder: number;
  assignmentStrategy?: number;
}

/**
 * Update do departamento.
 *
 * Herança (patch semântico): `inheritFromGlobalId` SEMPRE precisa ser enviado
 * explicitamente — `null` desfaz a herança (volta a ser independente). O mesmo
 * vale para os campos de override herdados de `DepartmentAiAssignmentSettings`:
 * `null` = "não definir aqui, herdar do global"; por isso a tela nunca remove
 * esses campos do payload.
 */
export interface UpdateDepartmentRequest extends DepartmentAiAssignmentSettings {
  name: string;
  description: string | null;
  inheritFromGlobalId: string | null;
  sortOrder: number;
  isActive: boolean;
  /**
   * Valor base da estratégia de auto-atribuição.
   *
   * Continua sendo enviado quando a estratégia é PRÓPRIA (compatibilidade com
   * o backend que só conhece este campo). Quando a estratégia é herdada a tela
   * NÃO envia este campo — manda apenas `assignmentStrategyOverride: null`.
   */
  assignmentStrategy?: number | null;
  /**
   * Override herdável da estratégia (aditivo): `null` = herdar do global pai,
   * valor = estratégia própria. Ausente = "não mexe" no patch semântico.
   */
  assignmentStrategyOverride?: number | null;
}

export interface CreateWorkflowProfileRequest {
  clientId: string | null;
  departmentId: string;
  name: string;
  description: string | null;
  slaHours: number;
  slaCalendarId?: string | null;
  slaWarningPercent?: number | null;
  defaultPriority: TicketPriority | null;
}

export interface UpdateWorkflowProfileRequest {
  name: string;
  description: string | null;
  departmentId: string;
  slaHours: number;
  slaCalendarId?: string | null;
  clearSlaCalendar?: boolean;
  slaWarningPercent?: number | null;
  defaultPriority: TicketPriority | null;
  isActive: boolean;
}

/**
 * Estado de destino da troca de workflow.
 *
 * O backend (CQRS) chama o campo de `targetStateId`; a console usa o nome
 * histórico `workflowStateId` e o adapter em `api/tickets.ts` converte.
 */
export interface UpdateWorkflowStateRequest {
  workflowStateId: string;
}

export interface AddCommentRequest {
  content: string;
  isInternal?: boolean;
}

export interface CreateWorkflowStateRequest {
  clientId: string | null;
  name: string;
  color: string | null;
  isInitial: boolean;
  isFinal: boolean;
  sortOrder: number;
  pausesSla: boolean;
}

export interface UpdateStateRequest {
  name: string;
  color: string | null;
  isInitial: boolean;
  isFinal: boolean;
  sortOrder: number;
  pausesSla: boolean;
}

export interface CreateWorkflowTransitionRequest {
  clientId: string | null;
  fromStateId: string;
  toStateId: string;
  name: string;
}

export interface CreateDeployTokenRequest {
  clientId: string;
  siteId: string;
  description: string | null;
  expiresInHours: number | null;
  multiUse: boolean | null;
}

export interface CreateDeployTokenAndDownloadRequest {
  clientId: string;
  siteId: string;
  description: string | null;
  expiresInHours: number | null;
  multiUse: boolean | null;
  installerType: DeployInstallerType;
}

export interface CreateApiTokenRequest {
  name: string;
  expiresAt?: string | null;
}

export interface CreateMonitoringEventRequest {
  clientId: string;
  siteId?: string | null;
  agentId: string;
  alertCode: string;
  severity: number;
  title?: string | null;
  message?: string | null;
  metricKey?: string | null;
  metricValue?: number | string | null;
  payloadJson?: string | null;
  labels?: string[] | null;
  source: number;
  sourceRefId?: string | null;
  correlationId?: string | null;
  occurredAt?: string | null;
  evaluateAutoTicket?: boolean;
}

export interface DeployInstallerOptionsRequest {
  rawToken: string;
}

export interface DownloadDeployInstallerRequest {
  rawToken: string;
  installerType: DeployInstallerTypeInput;
}

export interface DownloadPackageRequest {
  rawToken: string;
  artifact: string | null;
}

// CreateLogRequest removido — logs são gerados automaticamente pela API (LoggingActionFilter).
// O frontend não deve criar logs diretamente.

export interface HardwareReportRequest {
  hardware: AgentHardwareInfo | null;
  disks: DiskInfo[] | null;
  networkAdapters: NetworkAdapterInfo[] | null;
  memoryModules: MemoryModuleInfo[] | null;
  inventoryRaw: unknown;
  inventorySchemaVersion: string | null;
  inventoryCollectedAt: string | null;
}

export interface CreateNoteRequest {
  content: string;
  /**
   * Ignorado pelo backend: o autor é sempre resolvido do usuário autenticado
   * (HttpContext.Items["Username"]) a partir do token JWT.
   */
  author?: string | null;
  isPinned?: boolean;
}

export interface UpdateNoteRequest {
  content: string;
  /**
   * Ignorado pelo backend: o autor é sempre resolvido do usuário autenticado.
   */
  author?: string | null;
  isPinned?: boolean;
}

export type KnowledgeSearchMode = "semantic" | "keyword" | "hybrid";
export type ArticleStatus = "Draft" | "Published" | "Internal" | "AiOnly";

export interface KnowledgeArticle {
  id: string;
  title: string;
  content: string;
  category: string | null;
  tags: string[];
  createdBy: string | null;
  updatedBy?: string | null;
  lastEditedBy: string | null;
  lastEditedAt: string | null;
  status: ArticleStatus;
  scope: string;
  scopeOrigin?: string | null;
  clientId: string | null;
  siteId: string | null;
  clientName?: string | null;
  siteName?: string | null;
  departmentId: string | null;
  currentVersionNumber: number;
  publishedAt: string | null;
  chunkCount: number;
  embeddingsReady: boolean;
  aiIndexingEnabled?: boolean;
  embeddedChunkCount?: number;
  createdAt: string;
  updatedAt: string;
}

// ── Sub-páginas internas do artigo (estilo Notion) ──────────────

export interface ArticlePageTreeNode {
  id: string;
  articleId: string;
  parentPageId: string | null;
  title: string;
  content: string;
  sortOrder: number;
  childCount: number;
  children: ArticlePageTreeNode[];
}

export interface ArticlePage {
  id: string;
  articleId: string;
  parentPageId: string | null;
  title: string;
  content: string;
  sortOrder: number;
  childCount: number;
  children: ArticlePage[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateArticlePageRequest {
  title: string;
  content: string;
  parentPageId?: string | null;
  sortOrder?: number;
}

export interface UpdateArticlePageRequest {
  title: string;
  content: string;
  parentPageId?: string | null;
  sortOrder?: number;
}

// Alinhado ao CursorPageDto<ArticleListItem> do backend (camelCase):
// "count" não existe no payload — era sempre undefined.
export interface ArticleListPage {
  items: KnowledgeArticle[];
  returnedItems: number;
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

// Espelha TicketKnowledgeLinkResponse da API (vínculo ticket ↔ artigo KB).
export interface TicketKnowledgeLinkResponse {
  linkId: string;
  ticketId: string;
  articleId: string;
  articleTitle: string;
  category: string | null;
  status?: string | null;
  linkedBy: string | null;
  note: string | null;
  linkedAt: string;
  feedbackUseful?: boolean | null;
}

export interface ArticleVersion {
  id: string;
  articleId: string;
  versionNumber: number;
  title: string;
  content: string;
  category: string | null;
  tags: string[];
  status: string;
  editedBy: string | null;
  changeSummary: string | null;
  createdAt: string;
}

export interface CreateKnowledgeArticleRequest {
  title: string;
  content: string;
  category: string | null;
  tags: string[];
  createdBy?: string | null;
  clientId: string | null;
  siteId: string | null;
  departmentId?: string | null;
  aiIndexingEnabled?: boolean;
}

export interface UpdateKnowledgeArticleRequest {
  title: string;
  content: string;
  category: string | null;
  tags: string[];
  lastEditedBy?: string | null;
  clientId?: string | null;
  siteId?: string | null;
  departmentId?: string | null;
  aiIndexingEnabled?: boolean;
  updateScope?: boolean;
}

export interface PublishArticleRequest {
  status: "Published" | "Internal" | "AiOnly";
  lastEditedBy?: string | null;
  changeSummary?: string | null;
}

export interface KbSearchRequest {
  query: string;
  clientId?: string | null;
  siteId?: string | null;
  departmentId?: string | null;
  mode?: KnowledgeSearchMode;
  maxResults?: number;
}

export interface KnowledgeListQuery {
  clientId?: string;
  siteId?: string;
  status?: ArticleStatus;
  departmentId?: string;
  category?: string;
  scopeMode?: "all-visible";
  cursor?: string;
  limit?: number;
  /** "title" (legacy) | "updatedAt" */
  sortBy?: string;
  /** asc | desc */
  sortDirection?: string;
}

export interface KnowledgeSearchQuery {
  q: string;
  clientId?: string;
  siteId?: string;
  departmentId?: string;
  mode?: KnowledgeSearchMode;
  maxResults?: number;
  scopeMode?: "all-visible";
}

export interface LinkTicketKnowledgeRequest {
  articleId: string;
  linkedBy?: string | null;
  note?: string | null;
}

export interface TicketKnowledgeSuggestQuery {
  q?: string;
  clientId?: string;
  siteId?: string;
  departmentId?: string;
  maxResults?: number;
}

// ── Imagens privadas dos artigos (Base de Conhecimento) ─────────
// O Markdown persiste o token ![<alt>](kbimage:<attachmentId>). O binário não
// tem URL pública: o upload é um PUT pré-assinado (TTL 15 min) e a leitura usa
// URL pré-assinada de curta duração (TTL 4h) obtida por endpoint autenticado.

/** Body de POST /knowledge/{articleId}/images/presigned-upload. */
export interface KbImageUploadRequest {
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

/**
 * Body de POST /knowledge/{articleId}/images/complete-upload.
 * Diferente de CompleteUploadRequest (anexos de chamado), não exige uploadedBy:
 * a autoria da imagem vem do token autenticado.
 */
export interface KbImageCompleteUploadRequest {
  attachmentId: string;
  objectKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

/** Imagem registrada no artigo, sem URL de leitura. */
export interface KbImage {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
  /** Autor do upload (a API devolve null quando não houver). */
  uploadedBy: string | null;
}

/**
 * Item de GET /knowledge/{articleId}/images.
 * url/urlExpiresAtUtc são nulos quando o storage está indisponível no momento da
 * listagem (a API devolve o item sem URL em vez de derrubar a galeria).
 */
export interface KbImageListItem extends KbImage {
  url: string | null;
  urlExpiresAtUtc: string | null;
  /** true quando o token aparece no conteúdo do artigo ou de alguma sub-página. */
  inUse?: boolean;
}

/** Resposta de GET /knowledge/{articleId}/images/{attachmentId}/url. */
export interface KbImageUrlResponse {
  url: string;
  expiresAtUtc: string;
}

export interface KbSearchResult {
  articleId: string;
  articleTitle: string;
  sectionTitle: string | null;
  excerpt: string;
  category: string | null;
  scope: string;
  scopeOrigin?: string | null;
  clientId: string | null;
  siteId: string | null;
  clientName?: string | null;
  siteName?: string | null;
  score: number | null;
}

export interface KbSuggestResult {
  suggestions: KbSearchResult[];
}

// ── Ticket Attachments ─────────────────────────────────

export interface TicketAttachment {
  id: string;
  entityType: string;
  entityId: string;
  clientId: string;
  fileName: string;
  storageObjectKey: string;
  storageBucket: string;
  contentType: string;
  sizeBytes: number;
  storageChecksum: string | null;
  storageProviderType: string;
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PresignedUploadRequest {
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface PresignedUploadResponse {
  attachmentId: string;
  objectKey: string;
  uploadUrl: string;
  httpMethod: string;
  expiresAtUtc: string;
}

export interface CompleteUploadRequest {
  attachmentId: string;
  objectKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string;
}

export type TicketAttachmentFilterMode = "allowlist" | "denylist";

export interface TicketAttachmentSettings {
  enabled: boolean;
  /** Modo de filtragem: allowlist (permitir apenas selecionados) ou denylist (permitir tudo exceto bloqueados). */
  filterMode?: TicketAttachmentFilterMode;
  /** Limite por arquivo nas conversas (comentários, chat do chamado, suporte e IA/LLM). */
  maxFileSizeBytes: number;
  /** Limite por arquivo no repositório/aba Anexos do chamado (upload grande). */
  maxLargeFileSizeBytes: number;
  /** Allowlist ÚNICA de MIME types, aplicada em todos os contextos quando filterMode = allowlist. */
  allowedContentTypes: string[];
  /** Blocklist ÚNICA de MIME types, aplicada quando filterMode = denylist. */
  blockedContentTypes?: string[];
  presignedUploadUrlTtlMinutes: number;
}

export enum PsadtAlertType {
  Toast = 0,
  Modal = 1,
}

export enum AlertScopeType {
  Agent = 0,
  Site = 1,
  Client = 2,
  Label = 3,
}

export interface TicketAlertRule {
  id: string;
  workflowStateId: string;
  title: string;
  message: string;
  alertType: PsadtAlertType;
  timeoutSeconds?: number | null;
  actionsJson?: string | null;
  defaultAction?: string | null;
  icon: AgentAlertIcon;
  scopePreference: AlertScopeType;
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertTicketAlertRuleRequest {
  workflowStateId: string;
  title: string;
  message: string;
  alertType: PsadtAlertType;
  timeoutSeconds?: number | null;
  actionsJson?: string | null;
  defaultAction?: string | null;
  icon?: AgentAlertIcon | null;
  scopePreference: AlertScopeType;
  isEnabled?: boolean | null;
}

export enum AgentAlertScopeType {
  Agent = 0,
  Site = 1,
  Client = 2,
  Label = 3,
}

export type AgentAlertStatus = number;

export interface AgentAlert {
  id: string;
  title: string;
  message: string;
  alertType: number;
  timeoutSeconds?: number | null;
  actionsJson?: string | null;
  defaultAction?: string | null;
  icon?: AgentAlertIcon | null;
  scopeType: AgentAlertScopeType;
  scopeAgentId?: string | null;
  scopeSiteId?: string | null;
  scopeClientId?: string | null;
  scopeLabelName?: string | null;
  scheduledAt?: string | null;
  expiresAt?: string | null;
  ticketId?: string | null;
  createdBy?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  status?: AgentAlertStatus | null;
}

export interface AgentAlertsQuery {
  status?: AgentAlertStatus;
  scopeType?: AgentAlertScopeType;
  scopeClientId?: string;
  scopeSiteId?: string;
  scopeAgentId?: string;
  ticketId?: string;
  cursor?: string;
  limit?: number;
}

export interface AgentAlertScopeOptionAgent {
  id: string;
  label: string;
  hostname: string | null;
  status: string | number | null;
  clientId?: string | null;
  siteId?: string | null;
}

export interface AgentAlertScopeOptionClient {
  id: string;
  name: string;
}

export interface AgentAlertScopeOptionsResponse {
  agents: AgentAlertScopeOptionAgent[];
  clients: AgentAlertScopeOptionClient[];
  labels: string[];
}

export type AgentAlertIcon = "info" | "success" | "warning" | "error" | string;

export interface CreateAgentAlertRequest {
  title: string;
  message: string;
  alertType: number;
  timeoutSeconds?: number | null;
  actionsJson?: string | null;
  defaultAction?: string | null;
  icon?: AgentAlertIcon | null;
  scopeType: AgentAlertScopeType;
  scopeAgentId?: string | null;
  scopeSiteId?: string | null;
  scopeClientId?: string | null;
  scopeLabelName?: string | null;
  scheduledAt?: string | null;
  expiresAt?: string | null;
  ticketId?: string | null;
  createdBy?: string | null;
}

export interface AgentAlertTestDispatchRequest {
  testAgentId: string;
  title: string;
  message: string;
  alertType: number;
  timeoutSeconds?: number | null;
  icon?: AgentAlertIcon | null;
  actionsJson?: string | null;
  defaultAction?: string | null;
}

export interface AgentAlertTestDispatchResponse {
  message: string;
  testAgentId: string;
  alertId: string;
}

/**
 * Notificação avulsa para a sessão interativa do usuário de um agent.
 * alertType: 0 = Toast (auto-fecha), 1 = Modal (prompt PSADT).
 * timeoutSeconds ausente/0 + Modal = aguarda o clique em OK.
 */
export interface SendAgentNotificationRequest {
  agentId: string;
  title: string;
  message: string;
  alertType: number;
  timeoutSeconds?: number | null;
  icon?: AgentAlertIcon | null;
  defaultAction?: string | null;
}

export interface SendAgentNotificationResponse {
  success: boolean;
  dispatched: boolean;
  alertId: string;
  agentId: string;
}

/**
 * Broadcast de notificação para todos os agents de um escopo
 * (cliente, site, label ou agent único).
 */
export interface SendScopeNotificationRequest {
  scopeType: AlertScopeType;
  title: string;
  message: string;
  scopeClientId?: string | null;
  scopeSiteId?: string | null;
  scopeAgentId?: string | null;
  scopeLabelName?: string | null;
  alertType: number;
  timeoutSeconds?: number | null;
  icon?: AgentAlertIcon | null;
}

export interface SendScopeNotificationResponse {
  success: boolean;
  dispatched: boolean;
  alertId: string;
  scopeType: AlertScopeType;
  totalAgents: number;
  dispatchedCount: number;
  failedCount: number;
}

// ── Query params ───────────────────────────────────────

export interface LogsQuery {
  clientId?: string;
  siteId?: string;
  agentId?: string;
  type?: LogType;
  level?: LogLevel;
  source?: LogSource;
  search?: string;
  traceId?: string;
  correlationId?: string;
  requestPath?: string;
  statusCode?: number;
  period?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}

export enum TicketAnswerMatch {
  Exact = 0,
  Contains = 1,
}

export interface TicketsQuery {
  clientId?: string;
  siteId?: string;
  workflowStateId?: string;
  agentId?: string;
  departmentId?: string;
  workflowProfileId?: string;
  assignedToUserId?: string;
  priority?: TicketPriority;
  slaBreached?: boolean;
  isClosed?: boolean;
  text?: string;
  cursor?: string;
  limit?: number;
  /** Filtro por template de abertura. */
  templateId?: string;
  /** Filtro por resposta do mini questionário (chave da pergunta). */
  answerKey?: string;
  /** Valor esperado da resposta (opcional; vazio = "existe resposta"). */
  answerValue?: string;
  /** Correspondência do valor: exact (padrão) ou contains. */
  answerMatch?: TicketAnswerMatch;
}

// ── Reports ────────────────────────────────────────────

// ── Report Enums ──────────────────────────────────────────────

export enum ReportDatasetType {
  SoftwareInventory = 0,
  Logs = 1,
  ConfigurationAudit = 2,
  Tickets = 3,
  AgentHardware = 4,
  AgentInventoryComposite = 5,
  AgentLabels = 6,
  AutomaticLabelRules = 7,
  AutomationExecutions = 8,
  AgentMonitoringEvents = 9,
  AgentAlerts = 10,
  P2pTelemetry = 11,
  AgentDisks = 12,
  NetworkAdapters = 13,
  ListeningPorts = 14,
  Printers = 15,
  SoftwareCatalog = 16,
  AutomationScripts = 17,
  AppPackages = 18,
  TicketActivity = 19,
  TicketEscalations = 20,
  CustomFields = 21,
  TicketAnswers = 23,
  KnowledgeBase = 22,
  // Gerenciador de Patches do Windows (WUA) e inventário/estado dos agentes.
  WindowsUpdates = 24,
  PatchCompliance = 25,
  PatchApprovals = 26,
  PatchApprovalAudit = 27,
  Agents = 28,
  // Estado e métricas dos sensores (aba "Sensores" do agente / página de frota).
  AgentSensors = 29,
}

export enum ReportFormat {
  Xlsx = 0,
  // 1 era Pdf (legado). O valor numerico NAO e reaproveitado para nao quebrar
  // registros ja gravados no banco.
  Csv = 2,
  Markdown = 3,
  // PDF renderizado no servidor (Playwright headless) com seguranca SSRF.
  PdfV2 = 4,
}

export enum ReportExecutionStatus {
  Pending = 0,
  Running = 1,
  Completed = 2,
  Failed = 3,
}

export enum ReportOrientation {
  Portrait = 0,
  Landscape = 1,
}

export enum ReportSortDirection {
  ASC = 0,
  DESC = 1,
}

export enum ReportScopeType {
  Global = 0,
  Client = 1,
  ClientSite = 2,
  ClientSiteAgent = 3,
}

export enum ReportDateMode {
  None = 0,
  OptionalRange = 1,
  RequiredRange = 2,
}

export enum ReportFilterFieldType {
  Text = 0,
  TextExact = 1,
  Enum = 2,
  Guid = 3,
  Integer = 4,
  Decimal = 5,
  Date = 6,
  DateTime = 7,
  Boolean = 8,
}

export enum ReportFilterUiComponent {
  TextInput = 0,
  TextSearch = 1,
  Select = 2,
  MultiSelect = 3,
  GuidInput = 4,
  NumberInput = 5,
  DatePicker = 6,
  DateTimePicker = 7,
  Toggle = 8,
}

export enum NotificationSeverity {
  Informational = 0,
  Warning = 1,
  Critical = 2,
}

// OrderBy Enums (valores em camelCase para JSON)
export enum SoftwareInventoryOrderBy {
  SoftwareName = "softwareName",
  Publisher = "publisher",
  Version = "version",
  LastSeenAt = "lastSeenAt",
  AgentHostname = "agentHostname",
  SiteName = "siteName",
}

export enum LogsOrderBy {
  Timestamp = "timestamp",
  Level = "level",
  Source = "source",
  Type = "type",
}

export enum ConfigurationAuditOrderBy {
  Timestamp = "timestamp",
  EntityType = "entityType",
  ChangedBy = "changedBy",
  FieldName = "fieldName",
}

export enum TicketsOrderBy {
  Timestamp = "timestamp",
  Priority = "priority",
  SlaBreached = "slaBreached",
  ClosedAt = "closedAt",
}

export enum AgentHardwareOrderBy {
  SiteName = "siteName",
  AgentHostname = "agentHostname",
  CollectedAt = "collectedAt",
  OsName = "osName",
}

export enum AgentLabelsOrderBy {
  Label = "label",
  SourceType = "sourceType",
  AgentHostname = "agentHostname",
  UpdatedAt = "updatedAt",
}

export enum KnowledgeBaseOrderBy {
  Title = "title",
  Category = "category",
  Author = "author",
  UpdatedAt = "updatedAt",
}

export enum AgentInventoryCompositeOrderBy {
  SiteName = "siteName",
  AgentHostname = "agentHostname",
  SoftwareName = "softwareName",
  CollectedAt = "collectedAt",
}

export enum AutomaticLabelRulesOrderBy {
  RuleName = "ruleName",
  LabelName = "labelName",
  MatchCount = "matchCount",
  CreatedAt = "createdAt",
}

export enum AutomationExecutionsOrderBy {
  Timestamp = "timestamp",
  AgentHostname = "agentHostname",
  Status = "status",
  ExitCode = "exitCode",
}

// ── Join Compatibility ──────────────────────────────────────

export interface JoinCompatibilityItem {
  sourceA: string;
  sourceB: string;
  commonKeys: string[];
  preferredKey: string;
  recommendedJoinType: string;
}

export interface JoinCompatibilityResponse {
  compatibility: Record<string, string[]>;
  joinSuggestions: JoinCompatibilityItem[];
  note: string;
}

// Legacy type for backward compatibility
export type ReportFilterType = "DateTime" | "Long" | "String" | "Boolean";

// ── Report Interfaces ──────────────────────────────────────────

export interface ReportFilterField {
  name: string;
  label: string;
  type: ReportFilterFieldType;
  required: boolean;
  group: string;
  description?: string;
  uiComponent: ReportFilterUiComponent;
  dependsOn?: string | null;
  placeholder?: string;
  defaultValue?: string;
  allowedValues?: string[];
  min?: number;
  max?: number;
  maxLength?: number;
  isPartialMatch?: boolean;
}

export interface ReportFilterDefinition {
  name: string;
  label: string;
  type: ReportFilterType;
  required: boolean;
  description?: string;
}

export interface DatasetFilterDefinition {
  name: string;
  type: string;
  required: boolean;
  label?: string;
}

export type ReportFormatString =
  | "xlsx"
  | "csv"
  | "markdown"
  | "pdf"
  | "pdfv2"
  | "Xlsx"
  | "Csv"
  | "Markdown"
  | "Pdf"
  | "PdfV2";
export type ReportFormatValue = ReportFormat | ReportFormatString;
export type PreviewMode = "document" | "html";
export type ResponseDisposition = "inline" | "attachment";
export type ScopeTypeString = "global" | "client" | "site" | "agent";
export type ReportDatasetTypeValue = ReportDatasetType | string;

export interface ReportDatasetFieldMetadata {
  field: string;
  label?: string;
  reference?: string;
  dataType?: string;
  isJoinKey?: boolean;
  defaultAlias?: string;
  datasetName?: string;
  description?: string;
}

export interface ReportDatasetJoinCapability {
  sourceDatasetType?: ReportDatasetTypeValue;
  targetDatasetType?: ReportDatasetTypeValue;
  sourceKey: string;
  targetKey: string;
  joinTypes?: string[];
  description?: string;
}

export interface LayoutSchemaLimits {
  maxLayoutJsonLength?: number;
  maxColumns?: number;
  maxSections?: number;
  maxSectionColumns?: number;
  maxSummaries?: number;
  maxGroupDetails?: number;
}

export interface LayoutSchemaResponse {
  previewModes: PreviewMode[];
  responseDispositions: ResponseDisposition[];
  supportedOrientations: string[];
  supportedColumnFormats: string[];
  supportedSummaryAggregates: string[];
  multiSource?: {
    enabled?: boolean;
    fieldReferenceMode?: string;
    dataSources?: Array<{
      datasetType: ReportDatasetTypeValue;
      datasetName?: string;
      defaultAlias?: string;
      description?: string;
    }>;
    joinTypes?: string[];
    joinRules?: Array<{
      sourceDatasetType?: ReportDatasetTypeValue;
      targetDatasetType?: ReportDatasetTypeValue;
      sourceKey: string;
      targetKey: string;
      joinType?: string;
      description?: string;
    }>;
    notes?: string[];
  };
  limits?: LayoutSchemaLimits;
  notes?: string[];
}

export interface ReportLayoutColumnDefinition {
  field: string;
  header?: string;
  label?: string;
  format?: string;
  width?: string;
  align?: "left" | "center" | "right" | string;
}

export interface ReportLayoutDetailDefinition {
  field: string;
  label: string;
}

export interface ReportLayoutSummaryDefinition {
  field?: string;
  label: string;
  aggregate: string;
}

export interface ReportLayoutSectionDefinition {
  title: string;
  source?: string;
  columns: ReportLayoutColumnDefinition[];
}

export interface ReportLayoutDataSourceJoinDefinition {
  joinToAlias: string;
  sourceKey: string;
  targetKey: string;
  joinType?: string;
}

export interface ReportLayoutDataSourceDefinition {
  datasetType: ReportDatasetTypeValue;
  alias: string;
  join?: ReportLayoutDataSourceJoinDefinition;
  /**
   * Marca esta fonte como a PRINCIPAL (a base) do layout multi-source.
   *
   * Aditivo: layouts antigos nao trazem a marca e o backend mantem
   * dataSources[0] como base. A marca existe porque, sem ela, reordenar as
   * fontes no wizard mudava o significado do relatorio em silencio.
   * Emitida apenas na fonte marcada (nunca "base": false).
   */
  base?: boolean;
}

export interface ReportLayoutStyleDefinition {
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  headerBackgroundColor?: string;
  headerTextColor?: string;
  alternateRowColor?: string;
  borderColor?: string;
  fontFamily?: string;
  logoUrl?: string;
  logoMaxHeightPx?: number;
  showRowStripes?: boolean;
}

export interface ReportLayoutWatermarkDefinition {
  text?: string;
  color?: string;
  fontSize?: number;
  angle?: number;
  repeat?: boolean;
  useLogo?: boolean;
  logoUrl?: string;
  imageUrl?: string;
  imageFit?: "contain" | "cover" | string;
  imageOpacity?: number;
}

export interface ReportLayoutDefinition {
  title: string;
  subtitle?: string;
  orientation?: string;
  logoUrl?: string;
  dataSources?: ReportLayoutDataSourceDefinition[];
  groupBy?: string;
  groupTitleTemplate?: string;
  groupTitlePrefix?: string;
  hideGroupColumn?: boolean;
  columns?: ReportLayoutColumnDefinition[];
  sections?: ReportLayoutSectionDefinition[];
  groupDetails?: ReportLayoutDetailDefinition[];
  summaries?: ReportLayoutSummaryDefinition[];
  groupSummaries?: ReportLayoutSummaryDefinition[];
  style?: ReportLayoutStyleDefinition;
  watermark?: ReportLayoutWatermarkDefinition;
}

export interface ReportTemplateContractInput {
  name: string;
  datasetKey?: string;
  datasetType?: ReportDatasetTypeValue;
  description?: string | null;
  format?: ReportFormatValue;
  defaultFormat?: ReportFormatValue;
  scopeType?: ScopeTypeString | ReportScopeType;
  filtersJson?: string | null;
  layoutJson?: string;
}

export interface PreviewReportRequest {
  templateId?: string;
  template?: ReportTemplateContractInput;
  format?: ReportFormatValue;
  filtersJson?: string | null;
  clientId?: string | null;
  siteId?: string | null;
  fileName?: string;
  responseDisposition?: ResponseDisposition;
  previewMode?: PreviewMode;
}

export interface PreviewReportResponse {
  mode: PreviewMode;
  contentType: string;
  headers: {
    rowCount?: number;
    title?: string;
    format?: string;
    isPreview: boolean;
    disposition?: string | null;
  };
  html?: string;
  blob?: Blob;
}

export interface ReportFilterPreset {
  name: string;
  description: string;
  filtersJson: string;
}

export interface ReportExecutionSchema {
  scopeType: ReportScopeType;
  dateMode: ReportDateMode;
  allowedOrientations: string[];
  defaultOrientation: string;
  allowedSortFields: string[];
  defaultSortField: string;
  allowedSortDirections: string[];
  defaultSortDirection: string;
  filters: ReportFilterField[];
  sampleFilterPresets?: ReportFilterPreset[];
}

export interface DatasetCatalogItem {
  type?: string;
  key?: string;
  datasetType?: ReportDatasetTypeValue;
  name?: string;
  description?: string;
  fields?: string[];
  formats?: ReportFormat[];
  supportedFormats?: ReportFormatString[];
  defaultFormat?: ReportFormatString;
  filters?: DatasetFilterDefinition[];
  fieldMetadata?: ReportDatasetFieldMetadata[];
  joinCapabilities?: ReportDatasetJoinCapability[];
  executionSchema?: ReportExecutionSchema;
}

export interface ReportDataset {
  type: ReportDatasetType;
  name: string;
  description: string;
  executionSchema: ReportExecutionSchema;
}

export interface ReportTemplate {
  id: string;
  clientId: string | null;
  name: string;
  description: string | null;
  datasetKey?: string;
  datasetType: ReportDatasetTypeValue;
  instructions?: string | null;
  executionSchema: ReportExecutionSchema;
  executionSchemaJson?: Record<string, any> | null;
  format?: ReportFormatValue;
  defaultFormat: ReportFormatValue;
  scopeType?: ScopeTypeString | ReportScopeType;
  layoutJson: string;
  filtersJson: string | null;
  isActive: boolean;
  isBuiltIn?: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
}

export interface ReportExecution {
  id: string;
  templateId: string;
  clientId: string | null;
  format: ReportFormat;
  filtersJson: string | null;
  status: ReportExecutionStatus;
  resultPath: string | null;
  resultContentType: string | null;
  resultSizeBytes: number | null;
  rowCount: number | null;
  errorMessage: string | null;
  executionTimeMs: number | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  createdBy: string | null;
  updatedBy?: string | null;
}

export interface CreateReportTemplateRequest {
  name: string;
  description?: string | null;
  datasetKey?: string;
  datasetType: ReportDatasetTypeValue;
  instructions?: string | null;
  executionSchemaJson?: Record<string, any> | null;
  format?: ReportFormatValue;
  defaultFormat?: ReportFormatValue;
  scopeType?: ScopeTypeString | ReportScopeType;
  layoutJson?: string;
  filtersJson?: string | null;
  createdBy?: string | null;
}

export interface UpdateReportTemplateRequest {
  name?: string;
  description?: string | null;
  datasetKey?: string;
  datasetType?: ReportDatasetTypeValue;
  instructions?: string | null;
  executionSchemaJson?: Record<string, any> | null;
  format?: ReportFormatValue;
  defaultFormat?: ReportFormatValue;
  scopeType?: ScopeTypeString | ReportScopeType;
  layoutJson?: string;
  filtersJson?: string | null;
  isActive?: boolean;
  updatedBy?: string | null;
}

export interface RunReportRequest {
  templateId: string;
  format?: ReportFormat;
  filtersJson?: string | null;
  clientId?: string | null;
  siteId?: string | null;
  createdBy?: string | null;
  runAsync?: boolean;
}

export interface RunReportResponse {
  executionId: string;
  status: ReportExecutionStatus;
  message?: string;
  rowCount?: number;
  contentType?: string;
  resultSizeBytes?: number;
  downloadPath?: string;
}

export interface ReportTemplateHistory {
  id: string;
  templateId: string;
  version: number;
  eventType: "Created" | "Updated" | "Deleted";
  name: string;
  datasetType: ReportDatasetTypeValue;
  defaultFormat: ReportFormatValue;
  layoutJson: string;
  filtersJson: string | null;
  isActive: boolean;
  createdAt: string;
  createdBy: string | null;
  updatedBy?: string | null;
}

export interface ReportAutocompleteItem {
  datasetType: ReportDatasetTypeValue;
  datasetKey?: string;
  datasetName?: string;
  field: string;
  reference: string;
  dataType?: string;
  isJoinKey?: boolean;
  defaultAlias?: string;
}

export interface ReportAutocompleteResponse {
  fieldReferenceMode?: string;
  total: number;
  items: ReportAutocompleteItem[];
}

// ── Report Schedules ──────────────────────────────────────

export enum ReportScheduleFrequency {
  Daily = 0,
  Weekly = 1,
  Monthly = 2,
}

export type ReportDeliveryMode = "storage" | "email" | "webhook";
export type ReportEmailDeliveryMode = "default" | "attachment" | "secure_link" | "both";

export interface ReportSchedule {
  id: string;
  templateId: string;
  clientId: string | null;
  name: string;
  frequency: ReportScheduleFrequency;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  hourUtc: number;
  minuteUtc: number;
  timeZoneId?: string | null;
  format: ReportFormatValue;
  filtersJson: string | null;
  deliveryMode?: ReportDeliveryMode | string | null;
  emailDeliveryMode?: ReportEmailDeliveryMode | string | null;
  recipients: string[] | null;
  webhookUrl?: string | null;
  retentionDaysOverride?: number | null;
  maxRetainedExecutions?: number | null;
  isActive: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateReportScheduleRequest {
  templateId: string;
  clientId?: string | null;
  name: string;
  frequency: ReportScheduleFrequency;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  hourUtc: number;
  minuteUtc: number;
  timeZoneId?: string | null;
  format?: ReportFormatValue;
  filtersJson?: string | null;
  deliveryMode?: ReportDeliveryMode | string | null;
  emailDeliveryMode?: ReportEmailDeliveryMode | string | null;
  recipients?: string[] | null;
  webhookUrl?: string | null;
  retentionDaysOverride?: number | null;
  maxRetainedExecutions?: number | null;
  isActive?: boolean;
}

export interface UpdateReportScheduleRequest {
  name?: string;
  frequency?: ReportScheduleFrequency;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  hourUtc?: number;
  minuteUtc?: number;
  timeZoneId?: string | null;
  format?: ReportFormatValue;
  filtersJson?: string | null;
  deliveryMode?: ReportDeliveryMode | string | null;
  emailDeliveryMode?: ReportEmailDeliveryMode | string | null;
  recipients?: string[] | null;
  webhookUrl?: string | null;
  retentionDaysOverride?: number | null;
  maxRetainedExecutions?: number | null;
  isActive?: boolean;
}

// ── Report Library Templates ──────────────────────────────

export interface ReportLibraryTemplate {
  id: string;
  name: string;
  description: string | null;
  datasetType: ReportDatasetTypeValue;
  defaultFormat: ReportFormatValue;
  layoutJson: string;
  filtersJson: string | null;
  isBuiltIn: boolean;
  category: string | null;
  tags: string[] | null;
  createdAt?: string;
  updatedAt?: string;
}

// ── Knowledge Feedback ────────────────────────────────────

export interface KbLinkFeedbackRequest {
  useful: boolean;
}

// ── Agent Approve Zero-Touch ──────────────────────────────

export interface ApproveZeroTouchResponse {
  message: string;
  agentId: string;
}

// ── App Store ──────────────────────────────────────────────

export enum AppInstallationType {
  Winget = 0,
  Chocolatey = 1,
  Custom = 2,
}

/** Como o texto do comando de instalação/desinstalação é executado pelo agent. */
export enum AppCommandKind {
  /** Comando único executado via `cmd /C` (comportamento histórico). */
  Command = 0,
  /** Script CMD/BAT gravado num `.cmd` temporário e executado. */
  CmdScript = 1,
  /** Script PowerShell gravado num `.ps1` temporário e executado. */
  PowerShellScript = 2,
}

/** Como o agent descobre se o pacote custom já está instalado no host. */
export enum AppDetectionMode {
  /** Sem detecção (comportamento histórico). */
  None = 0,
  /** Vincula o pacote a um app do inventário (nome/fabricante/versão mínima). */
  InventoryLink = 1,
  /** Executa um comando PowerShell de detecção (exit 0 = instalado). */
  Command = 2,
}

export enum AppApprovalScopeType {
  Global = 0,
  Client = 1,
  Site = 2,
  Agent = 3,
}

export enum AppApprovalActionType {
  Allow = 0,
  Deny = 1,
}

export enum AppApprovalAuditChangeType {
  Created = 0,
  Updated = 1,
  Deleted = 2,
}

export interface AppStoreCatalogPackage {
  packageId: string;
  name: string | null;
  publisher: string | null;
  description: string | null;
  version: string | null;
  architecture: string | null;
  installationType: AppInstallationType;
  installCommand?: string | null;
  uninstallCommand?: string | null;
  extractZip?: boolean;
  fileName?: string | null;
  fileSizeBytes?: number | null;
  fileContentType?: string | null;
  fileChecksum?: string | null;
  hasFile?: boolean;
  lastUpdated?: string | null;
  installerUrlsByArch?: Record<string, string>;
  icon?: string | null;
  homepage?: string | null;
  license?: string | null;
  category?: string | null;
  tags?: string[] | null;
  // ── Pacotes custom: tipo de comando e detecção (§1.2 do plano) ──
  installCommandKind?: number;
  uninstallCommandKind?: number;
  detectionMode?: number;
  /** `softwareId` do catálogo de inventário (sem FK no servidor). */
  inventorySoftwareId?: string | null;
  /** Snapshot do nome do app no inventário (o agent casa pelo inventário local). */
  detectionName?: string | null;
  detectionPublisher?: string | null;
  detectionMinVersion?: string | null;
  /** Comando PowerShell de detecção; exit 0 = já instalado. */
  detectionCommand?: string | null;
}

/** Asset (instalador ou ícone) enviado ao object storage para um pacote custom. */
export interface CustomPackageAsset {
  objectKey: string;
  bucket: string;
  contentType: string;
  fileName: string;
  sizeBytes: number;
  checksum?: string | null;
  url?: string | null;
}

/** Payload de criação/edição de um pacote custom da loja. */
export interface UpsertCustomPackageRequest {
  packageId: string;
  name: string;
  publisher?: string | null;
  version?: string | null;
  description?: string | null;
  iconUrl?: string | null;
  iconObjectKey?: string | null;
  siteUrl?: string | null;
  installCommand?: string | null;
  uninstallCommand?: string | null;
  extractZip?: boolean;
  fileName?: string | null;
  metadataJson?: string | null;
  fileObjectKey?: string | null;
  fileBucket?: string | null;
  filePublicUrl?: string | null;
  fileContentType?: string | null;
  fileSizeBytes?: number | null;
  fileChecksum?: string | null;
  // ── Tipo de comando e detecção/inventário (§1.2 do plano) ──
  installCommandKind?: number;
  uninstallCommandKind?: number;
  detectionMode?: number;
  inventorySoftwareId?: string | null;
  detectionName?: string | null;
  detectionPublisher?: string | null;
  detectionMinVersion?: string | null;
  detectionCommand?: string | null;
}

export interface AppStoreCatalogPage {
  items: AppStoreCatalogPackage[];
  count: number;
  generatedAt?: string | null;
  totalPackagesInSource?: number;
  returnedItems?: number;
  cursor: string | null;
  nextCursor: string | null;
  limit?: number;
  hasMore: boolean;
  search?: string | null;
  architecture?: string | null;
}

export interface SyncChocolateyCatalogResponse {
  installationType?: AppInstallationType | null;
  success: boolean;
  packagesUpserted: number;
  pagesProcessed?: number;
  syncedAt?: string | null;
  sourceGeneratedAt?: string | null;
  duration?: string | null;
  error?: string | null;
}

/** Item da lixeira de pacotes custom (soft delete). */
export interface CustomPackageTrashItem {
  id: string;
  packageId: string;
  name: string;
  publisher?: string | null;
  version?: string | null;
  description?: string | null;
  fileName?: string | null;
  fileSizeBytes?: number | null;
  hasFile: boolean;
  hasIcon: boolean;
  deletedAt: string;
  deletedBy?: string | null;
  deleteReason?: string | null;
  purgeFailedAt?: string | null;
  purgeError?: string | null;
}

/** Pagina da lixeira (cursor). */
export interface CustomPackageTrashPage {
  items: CustomPackageTrashItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

/** Resposta do POST /app-store/custom/{packageId}/restore. */
export interface RestoreCustomPackageResponse {
  packageId: string;
  restored: boolean;
  message: string;
}

/** Corpo do DELETE /app-store/custom/{packageId}: confirmacao digitada na UI. */
export interface DeleteCustomPackageRequest {
  confirm: string;
  reason?: string;
}

/** Corpo de 409 da exclusao definitiva: falhou ao apagar o objeto do storage. */
export interface CustomPackagePurgeFailure {
  purgeFailed: boolean;
  objectKey?: string;
  error: string;
}

/** Regra de aprovacao cujo pacote custom nao existe mais. */
export interface AppApprovalOrphanRule {
  ruleId: string;
  installationType: number;
  packageId: string;
  scopeType: number;
  clientId?: string | null;
  siteId?: string | null;
  agentId?: string | null;
  action: number | null;
  reason?: string | null;
  updatedAt: string;
}

/** Resposta de POST /app-store/approvals/orphans/cleanup (dry-run ou nao). */
export interface AppApprovalOrphanCleanupResponse {
  orphans: AppApprovalOrphanRule[];
  removed?: number;
}

export interface AppApprovalRule {
  ruleId: string;
  id?: string;
  scopeType: AppApprovalScopeType;
  scopeId: string | null;
  installationType: AppInstallationType;
  packageId: string;
  packageName: string | null;
  /** null quando a API devolve um valor não reconhecido. */
  action: AppApprovalActionType | null;
  autoUpdateEnabled: boolean | null;
  reason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppApprovalRulesResponse {
  scopeType: AppApprovalScopeType;
  scopeId: string | null;
  installationType: AppInstallationType;
  count: number;
  items: AppApprovalRule[];
}

/** Um nível da cadeia de herança de uma regra de aprovação. */
export interface AppApprovalRuleSource {
  ruleId: string;
  scopeType: AppApprovalScopeType;
  scopeId: string | null;
  action: AppApprovalActionType | null;
  autoUpdateEnabled: boolean | null;
  reason: string | null;
  updatedAt: string;
  /** Regra que vence a herança (o nível mais específico da cadeia). */
  isEffective: boolean;
  /** Regra substituída por um nível mais específico. */
  isOverridden: boolean;
}

/**
 * Regra já resolvida para o escopo consultado (Global → Cliente → Site → Agente).
 * Uma linha por pacote: a ação efetiva vem do nível mais específico e `sources`
 * mostra quem definiu o quê em cada nível.
 */
export interface AppApprovalResolvedRule {
  packageId: string;
  packageName: string | null;
  installationType: AppInstallationType;
  action: AppApprovalActionType | null;
  /** Auto-update efetivo (herdado do nível anterior quando o mais específico não define). */
  autoUpdateEnabled: boolean;
  effectiveScopeType: AppApprovalScopeType;
  effectiveScopeId: string | null;
  /** true quando a regra efetiva vem de outro escopo (herança). */
  inherited: boolean;
  /** true quando a cadeia tem mais de um nível (houve sobrescrita). */
  overridden: boolean;
  /**
   * Enriquecimento do servidor para pacotes CUSTOM: o pacote ainda existe no
   * catálogo? `undefined` quando o servidor não envia o flag.
   */
  hasPackage?: boolean;
  /** true quando a regra ficou órfã (o pacote custom foi excluído). */
  orphanPackage?: boolean;
  sources: AppApprovalRuleSource[];
}

export interface AppApprovalResolvedResponse {
  scopeType: AppApprovalScopeType;
  scopeId: string | null;
  installationType: AppInstallationType;
  /** Busca aplicada no servidor. */
  search?: string | null;
  /**
   * Política efetiva da loja no escopo. Quando não é PreApproved as regras
   * abaixo NÃO estão sendo aplicadas (All) ou a loja está desabilitada.
   */
  policy?: AppStorePolicyType | null;
  count: number;
  items: AppApprovalResolvedRule[];
}

export interface CreateAppApprovalRuleRequest {
  scopeType: AppApprovalScopeType;
  scopeId?: string | null;
  installationType: AppInstallationType;
  packageId: string;
  action: AppApprovalActionType;
  autoUpdateEnabled?: boolean;
  reason?: string;
}

export interface AppEffectiveEntry {
  packageId: string;
  name?: string | null;
  installCommand?: string | null;
  installerUrlsByArch?: Record<string, string>;
  autoUpdateEnabled: boolean | null;
  sourceScope?: AppApprovalScopeType;
  installationType: AppInstallationType;
  iconUrl?: string | null;
  publisher?: string | null;
  description?: string | null;
  version?: string | null;
}

export interface AppEffectivePage {
  items: AppEffectiveEntry[];
  scopeType?: AppApprovalScopeType;
  scopeId?: string | null;
  installationType?: AppInstallationType;
  search?: string | null;
  returnedItems: number;
  limit: number;
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
}

export interface AppApprovalAuditEntry {
  auditId: string;
  packageId: string;
  scopeType: AppApprovalScopeType;
  scopeId: string | null;
  installationType: AppInstallationType;
  /** Ação resultante do evento; null quando o evento não registra ação (ex.: remoção). */
  action: AppApprovalActionType | null;
  autoUpdateEnabled: boolean | null;
  reason: string | null;
  changeType: AppApprovalAuditChangeType;
  changedBy: string | null;
  changedAt: string;
}

export interface AppApprovalAuditPage {
  items: AppApprovalAuditEntry[];
  installationType?: AppInstallationType;
  packageId?: string | null;
  scopeType?: AppApprovalScopeType;
  scopeId?: string | null;
  returnedItems: number;
  limit: number;
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
}

export interface AppDiffEntry {
  packageId: string;
  packageName: string | null;
  effectiveAction: AppApprovalActionType | null;
  inheritedAction: AppApprovalActionType | null;
  ownAction: AppApprovalActionType | null;
  overridden: boolean;
  installationType: AppInstallationType;
}

export interface AppDiffPage {
  items: AppDiffEntry[];
  count: number;
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
}

// ── Automation ─────────────────────────────────────────────

export enum AutomationTaskActionType {
  InstallPackage = 0,
  UpdatePackage = 1,
  RunScript = 2,
  CustomCommand = 3,
  RemovePackage = 4,
  UpdateOrInstallPackage = 5,
}

/** Como o usuário é notificado durante a execução da automation task. */
export enum AutomationNotificationMode {
  /** Nenhuma notificação. */
  Silent = 0,
  /** Prompt nativo do agent (Continuar/Adiar) — sem autorização, ação padrão continuar. */
  Prompt = 1,
  /** Toast informativo desenhado pela interface do agent, sem interação. */
  Toast = 2,
  /** Toast nativo do sistema (Action Center), enviado pelo próprio app — mesmo caminho do Chat IA. */
  NativeToast = 3,
}

/** Momento do toast informativo (modo Toast). */
export enum AutomationToastTiming {
  /** Antes de iniciar a execução. */
  Before = 0,
  /** Após a conclusão. */
  After = 1,
}

export enum AutomationScriptType {
  PowerShell = 0,
  Shell = 1,
  Python = 2,
  Batch = 3,
  Custom = 4,
}

export enum AutomationExecutionSourceType {
  RunNow = 0,
  Scheduled = 1,
  ForceSync = 2,
  AgentManual = 3,
  SoftwareUpdate = 4,
  SoftwareUninstall = 5,
}

export enum AutomationExecutionStatus {
  Dispatched = 0,
  Acknowledged = 1,
  Completed = 2,
  Failed = 3,
  /** Cancelada pelo operador antes de finalizar. */
  Cancelled = 4,
}

export enum AutomationScriptChangeType {
  Created = 0,
  Updated = 1,
  Deleted = 2,
  Consumed = 3,
  Activated = 4,
  Deactivated = 5,
}

export enum AutomationTaskChangeType {
  Created = 0,
  Updated = 1,
  Deleted = 2,
  Activated = 3,
  Deactivated = 4,
  Synced = 5,
}

export type ScriptParameterType = "string" | "number" | "boolean" | "select" | "secret";

export interface ScriptParameterDefinition {
  name: string;
  label: string;
  type: ScriptParameterType;
  required: boolean;
  defaultValue?: string | null;
  description?: string | null;
  options?: string[] | null;
}

export interface AutomationScriptSummary {
  id: string;
  clientId: string | null;
  name: string;
  summary: string;
  scriptType: AutomationScriptType | string | number;
  version: string;
  isActive: boolean;
  parameterCount?: number;
  logOutputToAgent?: boolean;
  writeOutputToNote?: boolean;
  lastUpdatedAt: string;
  createdAt: string;
}

export interface AutomationScriptDetail extends AutomationScriptSummary {
  content: string;
  contentHashSha256: string;
  parameters?: ScriptParameterDefinition[];
  updatedAt: string;
}

export interface AutomationScriptConsume extends AutomationScriptDetail {
  scriptId: string;
}

export interface CreateAutomationScriptRequest {
  clientId?: string | null;
  name: string;
  summary: string;
  scriptType: AutomationScriptType;
  version?: string | null;
  content: string;
  parameters?: ScriptParameterDefinition[];
  logOutputToAgent?: boolean;
  writeOutputToNote?: boolean;
  isActive?: boolean;
}

export interface UpdateAutomationScriptRequest extends CreateAutomationScriptRequest {
  reason?: string | null;
}

export interface RunAutomationScriptRequest {
  parameters?: Record<string, unknown>;
}

export interface TestAutomationScriptRequest {
  agentId: string;
  scriptId?: string | null;
  name?: string | null;
  scriptType: AutomationScriptType;
  content: string;
  parameterDefinitions?: ScriptParameterDefinition[];
  parameters?: Record<string, unknown>;
  dryRun?: boolean;
  timeoutSeconds?: number;
}

export interface TestAutomationScriptDispatch {
  commandId: string;
  agentId: string;
  dryRun: boolean;
  dispatchedAt: string;
}

export interface ScriptTestFieldWritePreview {
  fieldName: string;
  fieldLabel?: string | null;
  definitionId?: string | null;
  dataType?: string | null;
  currentValue?: unknown;
  proposedValue?: unknown;
  applied: boolean;
  status: "simulated" | "applied" | "denied" | "unknown_field";
  reason?: string | null;
}

export interface TestAutomationScriptResult {
  commandId: string;
  agentId: string;
  status: string;
  isCompleted: boolean;
  exitCode?: number | null;
  durationMs?: number | null;
  stdout?: string | null;
  errorMessage?: string | null;
  customFieldsRead?: Record<string, unknown> | null;
  fieldWrites: ScriptTestFieldWritePreview[];
  parameterNamesSent: string[];
  dryRun: boolean;
}

export interface AvailableScriptCustomField {
  id: string;
  name: string;
  label: string;
  description?: string | null;
  scopeType: string | number;
  dataType: string | number;
  isSecret: boolean;
  allowRuntimeRead: boolean;
  allowAgentWrite: boolean;
  runtimeAccessMode: string | number;
  isBoundToScript: boolean;
  boundCanRead: boolean;
  boundCanWrite: boolean;
}

export interface ScriptExecutionHistoryItem {
  id: string;
  commandId?: string | null;
  agentId: string;
  agentHostname?: string | null;
  taskId?: string | null;
  scriptId?: string | null;
  sourceType: string;
  status: string;
  correlationId?: string | null;
  resultMetadataJson?: string | null;
  acknowledgedAt?: string | null;
  resultReceivedAt?: string | null;
  exitCode?: number | null;
  errorMessage?: string | null;
  createdAt: string;
}

export interface AutomationScriptAudit {
  id: string;
  scriptId: string;
  changeType: AutomationScriptChangeType | string | number;
  reason: string | null;
  oldValueJson: string | null;
  newValueJson: string | null;
  changedBy: string | null;
  changedByName?: string | null;
  changedByLogin?: string | null;
  changedByEmail?: string | null;
  ipAddress: string | null;
  correlationId: string | null;
  changedAt: string;
}

export interface AutomationTaskSummary {
  id: string;
  name: string;
  description: string | null;
  actionType: AutomationTaskActionType | string | number;
  scopeType: AppApprovalScopeType | string | number;
  scopeId: string | null;
  scopeName?: string | null;
  clientName?: string | null;
  siteName?: string | null;
  agentName?: string | null;
  /** ClientId resolvido do escopo (para popular cascata de selects na edição). */
  scopeClientId?: string | null;
  /** SiteId resolvido do escopo (para popular cascata de selects na edição). */
  scopeSiteId?: string | null;
  deletedAt?: string | null;
  isDeleted?: boolean;
  isActive: boolean;
  /** Notifica o usuario (prompt Welcome do PSADT) antes de executar. Nao e aprovacao. */
  requiresApproval: boolean;
  /** Usuario pode adiar a execucao (botao Adiar do Welcome). */
  allowDefer?: boolean;
  /** Processos fechados antes de executar (CloseProcesses). */
  closeProcesses?: string[];
  /** Tempo (s) para a acao padrao continuar quando o usuario nao responde. Default 60. */
  promptTimeoutSeconds?: number;
  /** Como notificar o usuario: Silent, Prompt (Welcome) ou Toast. */
  notificationMode?: AutomationNotificationMode | string | number;
  /** Momento do toast informativo (Before/After); só se aplica ao modo Toast. */
  toastTiming?: AutomationToastTiming | string | number;
  /** Campo customizado de agente que recebe a saída (tarefa coletora). */
  collectorFieldDefinitionId?: string | null;
  /** Grava a saída da execução como nota no agent. */
  writeOutputToNote?: boolean;
  /** Opt-in: respeitar a janela de manutenção do agent nas ações de pacote. */
  taskRespectMaintenanceWindow?: boolean;
  /** Chave padronizada (normalizada [a-z0-9_-]) da tarefa. */
  key?: string | null;
  /**
   * Ordem de execução da tarefa (inteiro 0-99). O agent executa a fila da menor
   * para a maior; empate desempata pela tarefa atualizada há mais tempo.
   */
  executionOrder: number;
  lastUpdatedAt: string;
  /**
   * Pacote autorizado na App Store aprovada (apenas actions de pacote).
   * Ausente = autorizado (compatibilidade com APIs que ainda não expõem).
   */
  packageAuthorized?: boolean;
  /** Aviso para o admin quando packageAuthorized=false; NÃO bloqueia a execução. */
  packageWarning?: string | null;
}

export interface AutomationTaskDetail extends AutomationTaskSummary {
  installationType: AppInstallationType | string | number | null;
  packageId: string | null;
  scriptId: string | null;
  commandPayload: string | null;
  includeTags: string[];
  excludeTags: string[];
  triggerImmediate: boolean;
  triggerRecurring: boolean;
  triggerOnUserLogin: boolean;
  triggerOnAgentCheckIn: boolean;
  scheduleCron: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Referência do script que compõe uma política de automação. O conteúdo NÃO é
 * enviado à UI (a aba "Políticas" mostra só nome/versão/resumo).
 */
export interface AgentAutomationScriptRef {
  scriptId: string;
  name: string;
  version: string;
  summary: string;
  scriptType: AutomationScriptType | string | number;
  lastUpdatedAt: string;
  contentHashSha256: string;
}

/** Política de automação que o agent recebe no policy-sync. */
export interface AgentAutomationTaskPolicy {
  taskId: string;
  name: string;
  description: string | null;
  actionType: AutomationTaskActionType | string | number;
  installationType: AppInstallationType | string | number | null;
  packageId: string | null;
  scriptId: string | null;
  commandPayload: string | null;
  scopeType: AppApprovalScopeType | string | number;
  requiresApproval: boolean;
  allowDefer: boolean;
  closeProcesses: string[];
  promptTimeoutSeconds: number;
  notificationMode: AutomationNotificationMode | string | number;
  toastTiming: AutomationToastTiming | string | number;
  taskRespectMaintenanceWindow?: boolean;
  executionOrder?: number;
  writeOutputToNote?: boolean;
  triggerImmediate: boolean;
  triggerRecurring: boolean;
  triggerOnUserLogin: boolean;
  triggerOnAgentCheckIn: boolean;
  scheduleCron: string | null;
  includeTags: string[];
  excludeTags: string[];
  lastUpdatedAt: string;
  lastExecutionStatus?: AutomationExecutionStatus | string | number | null;
  lastExecutionAt?: string | null;
  script?: AgentAutomationScriptRef | null;
}

/** Pacote que o agent pré-carrega no cache P2P a partir das políticas. */
export interface AgentPreloadPackage {
  packageId: string;
  actionType: AutomationTaskActionType | string | number;
  installationType?: AppInstallationType | string | number | null;
  version?: string | null;
  inLocalCache?: boolean;
  sitePeerCount?: number;
  localCacheLastSeenAt?: string | null;
  source?: 'policy' | 'campaign' | 'both' | string | null;
  campaignId?: string | null;
  campaignName?: string | null;
  scopeType?: string | null;
  pinArtifact?: boolean;
  respectMaintenanceWindow?: boolean;
}

export interface AgentCachedArtifact {
  artifactId: string;
  artifactName?: string | null;
  lastSeenAt: string;
}

/** Prévia das políticas aplicáveis ao agent (aba "Políticas"). */
export interface AgentAutomationPolicyPreview {
  agentId: string;
  /** Fingerprint do que se aplica AGORA ao agent. */
  policyFingerprint: string;
  /** Fingerprint entregue no último policy-sync registrado (null = nunca recebeu). */
  lastSyncedPolicyFingerprint: string | null;
  /** Quando a policy vigente foi entregue/confirmada. */
  lastPolicySyncAt: string | null;
  /** true quando o último fingerprint entregue == o atual. */
  upToDate: boolean;
  generatedAt: string;
  taskCount: number;
  tasks: AgentAutomationTaskPolicy[];
  preloadPackages: AgentPreloadPackage[];
  cachedArtifacts?: AgentCachedArtifact[];
}

export interface CreateAutomationTaskRequest {
  name: string;
  description?: string | null;
  actionType: AutomationTaskActionType;
  installationType?: AppInstallationType | null;
  packageId?: string | null;
  scriptId?: string | null;
  commandPayload?: string | null;
  scopeType: AppApprovalScopeType;
  scopeId?: string | null;
  includeTags?: string[];
  excludeTags?: string[];
  triggerImmediate?: boolean;
  triggerRecurring?: boolean;
  triggerOnUserLogin?: boolean;
  triggerOnAgentCheckIn?: boolean;
  scheduleCron: string | null;
  /** Notifica o usuario (prompt Welcome do PSADT) antes de executar. */
  requiresApproval?: boolean;
  /** Usuario pode adiar a execucao. Default true. */
  allowDefer?: boolean;
  /** Processos fechados antes de executar. */
  closeProcesses?: string[];
  /** Tempo (s) para a acao padrao continuar. Default 60. */
  promptTimeoutSeconds?: number;
  /** Como notificar o usuario. Ausente = derivado de requiresApproval (compatibilidade). */
  notificationMode?: AutomationNotificationMode;
  /** Momento do toast informativo. Ausente = After. */
  toastTiming?: AutomationToastTiming;
  /** Campo customizado de agente que recebe a saída (tarefa coletora). */
  collectorFieldDefinitionId?: string | null;
  /** Grava a saída da execução como nota no agent. */
  writeOutputToNote?: boolean;
  /** Opt-in: respeitar a janela de manutenção do agent nas ações de pacote. Ausente = false. */
  taskRespectMaintenanceWindow?: boolean;
  /** Chave padronizada (normalizada [a-z0-9_-]). Ausente = derivada do nome. */
  key?: string | null;
  /**
   * Ordem de execução (inteiro 0-99). O agent executa da menor para a maior e,
   * em empate, primeiro a tarefa atualizada há mais tempo. Ausente/null = o
   * servidor aplica o default do ActionType.
   */
  executionOrder?: number | null;
  isActive?: boolean;
}

export interface UpdateAutomationTaskRequest extends CreateAutomationTaskRequest {
  reason?: string | null;
}

export interface AutomationTaskAudit {
  id: string;
  taskId: string;
  changeType: AutomationTaskChangeType | string | number;
  reason: string | null;
  oldValueJson: string | null;
  newValueJson: string | null;
  changedBy: string | null;
  changedByName?: string | null;
  changedByLogin?: string | null;
  changedByEmail?: string | null;
  ipAddress: string | null;
  correlationId: string | null;
  changedAt: string;
}

export interface AutomationTaskExecution {
  id: string;
  commandId?: string | null;
  agentId: string;
  agentHostname?: string | null;
  sourceType: string;
  status: string;
  correlationId?: string | null;
  createdAt: string;
  acknowledgedAt?: string | null;
  resultReceivedAt?: string | null;
  exitCode?: number | null;
  errorMessage?: string | null;
  skipReason?: string | null;
  decidedBy?: string | null;
}

export interface AutomationTaskTargetPreviewItem {
  agentId: string;
  siteId: string;
  hostname: string;
  displayName?: string | null;
  status: number | string;
  agentTags: string[];
}

export interface AutomationTaskTargetPreviewPage {
  taskId: string;
  taskName: string;
  scopeType: AppApprovalScopeType | string | number;
  includeTags: string[];
  excludeTags: string[];
  items: AutomationTaskTargetPreviewItem[];
  count: number;
  total: number;
  limit: number;
  offset: number;
}

/** Resposta das ações de disparo/cancelamento (backend `AutomationExecutionDto`). */
export interface AutomationExecutionDto {
  id: string;
  status: string;
  createdAt: string;
  commandId?: string | null;
  agentId?: string;
  taskId?: string | null;
  scriptId?: string | null;
  sourceType?: string | null;
  correlationId?: string | null;
}

export interface AutomationRunNowTaskResponse {
  command: AgentCommand;
  taskId: string;
  taskName?: string | null;
}

export interface AutomationRunNowScriptResponse {
  command: AgentCommand;
  scriptId: string;
  version?: string | null;
  contentHashSha256?: string | null;
}

export interface AutomationForceSyncRequest {
  policies?: boolean;
  inventory?: boolean;
  software?: boolean;
  appStore?: boolean;
}

export interface AutomationExecutionReport {
  id: string;
  commandId: string;
  agentId: string;
  taskId: string | null;
  scriptId: string | null;
  sourceType: AutomationExecutionSourceType | string | number;
  status: AutomationExecutionStatus | string | number;
  correlationId: string | null;
  createdAt: string;
  acknowledgedAt: string | null;
  resultReceivedAt: string | null;
  exitCode: number | null;
  errorMessage: string | null;
  requestMetadataJson: string | null;
  ackMetadataJson: string | null;
  resultMetadataJson: string | null;
  /** Nome da tarefa resolvido pela API (null quando não resolvível). */
  taskName?: string | null;
  /** Nome do script resolvido pela API (null quando não resolvível). */
  scriptName?: string | null;
}

// ── Operações de automação em massa (cliente/site inteiro) ──

/** Escopo de uma operação em massa: cliente ou cliente+site. */
export interface AutomationScopeTarget {
  clientId: string;
  siteId?: string | null;
}

export interface AutomationScopeDispatchItem {
  agentId: string;
  hostname: string;
  /**
   * "dispatched" (enviado agora) | "queued" (agent offline: entrega na
   * reconexão) | "failed" | "skipped-offline" | "skipped-maintenance".
   */
  status: string;
  error: string | null;
}

export interface AutomationScopeDispatchResult {
  /** "client" | "site" */
  scope: string;
  scopeId: string;
  /** Correlation do lote gravada em cada execução do histórico. */
  correlationId: string;
  totalAgents: number;
  eligibleAgents: number;
  /** Enviados imediatamente (agent online). */
  dispatched: number;
  /** Persistidos para agent offline — entregues na reconexão. */
  queued: number;
  failed: number;
  /** Offline sem reentrega ativa (configuração) — não receberam comando. */
  skippedOffline: number;
  skippedMaintenance: number;
  items: AutomationScopeDispatchItem[];
}

// ── Agent Transfer ─────────────────────────────────────

export interface TransferAgentRequest {
  targetSiteId: string;
  reason?: string;
}

export interface TransferAgentBulkRequest {
  agentIds: string[];
  targetSiteId: string;
  reason?: string;
}

export interface TransferAgentResponse {
  agent: Agent;
  previousSiteId: string;
  previousClientId: string;
  targetClientId: string;
  isCrossClient: boolean;
  reason: string | null;
}

// ── Gerenciador de Patches (Windows Update) ───────────────────────────────

export type PatchScope = "global" | "client" | "site";
export type PatchApprovalScopeType = "Global" | "Client" | "Site" | "Agent";
export type PatchApprovalActionType = "Approve" | "Deny";
export type PatchUpdateStatus =
  | "Pending"
  | "Installed"
  | "Approved"
  | "Denied"
  | "Installing"
  | "Failed"
  | "Superseded"
  | "NotApplicable";
export type PatchApprovalState = "Unknown" | "Approved" | "Denied" | "AutoApproved";
export type PatchEnforcementMode = "Monitor" | "AgentEnforced" | "OsEnforced";
export type PatchRebootPolicy = "Never" | "Notify" | "MaintenanceWindow";

export interface AgentWindowsUpdate {
  id: string;
  updateKey: string;
  groupKey: string;
  kbId: string | null;
  kbIds: string[];
  title: string;
  description: string | null;
  classification: string | null;
  severity: string | null;
  isPending: boolean;
  isInstalled: boolean;
  isHidden: boolean;
  requiresReboot: boolean;
  maxDownloadSize: number | null;
  /** Menor download possível (delta/express, bytes); null quando não reportado. */
  minDownloadSize: number | null;
  supportUrl: string | null;
  publishedAt: string | null;
  installedAt: string | null;
  reportedAt: string;
  approvalState: PatchApprovalState;
  approvalSource: string | null;
  status: PatchUpdateStatus;
  installResultCode: number | null;
  installError: string | null;
  source: string;
  /** Baixada pelo Windows Update mas ainda não instalada (campo opcional do agente). */
  isDownloaded?: boolean;
  /** Marcação de obrigatória vinda da busca WUA (campo opcional do agente). */
  isMandatory?: boolean;
  /** Marcação de opcional/prévia vinda da busca WUA/WaaS (campo opcional do agente). */
  isOptional?: boolean;
  /** Proveniência da severidade: vendor (MSRC) | derived (inferida) | unknown. */
  severitySource?: string | null;
  /** feature | driver | software — derivado no agente. */
  updateType?: string | null;
  /** Classe da última falha de instalação (WU-08). */
  failureClass?: string | null;
  /** Tentativas de instalação já feitas. */
  attemptCount?: number;
  /** Quando o backoff vence (só classe transient). */
  nextAttemptAt?: string | null;
}

export interface AgentWindowsUpdatePage {
  items: AgentWindowsUpdate[];
  totalCount: number;
  page: number;
  pageSize: number;
  pendingCount: number;
  installedCount: number;
}

/**
 * Status normalizado da última varredura do Windows Update no agente.
 * O backend aceita: ok, partial, error, timeout, unsupported, unknown.
 */
export type AgentWindowsUpdateScanStatus =
  | "ok"
  | "partial"
  | "error"
  | "timeout"
  | "unsupported"
  | "unknown";

/**
 * Sonda barata de estado do Windows Update reportada junto com o inventário.
 * Todos os campos são opcionais: versões antigas do agente/API não os enviam.
 */
export interface AgentWindowsUpdateProbe {
  /**
   * Estado do serviço wuauserv. A API manda o estado do serviço; o agente usa
   * `serviceState` no envelope e as duas formas são aceitas.
   */
  service?: string | null;
  serviceState?: string | null;
  /** Serviço wuauserv com Start=4 (desabilitado). */
  serviceDisabled?: boolean | null;
  /** Cliente aponta para um servidor WSUS. */
  wsus?: boolean | null;
  /** Estado de política de WU gerenciada por outra entidade (GPO/Intune). */
  policyManaged?: boolean | null;
  /** Status do último resultado "Install" do WU (0 = sucesso). */
  lastInstallResult?: number | null;
  /** Última instalação bem-sucedida (Results\Install\LastSuccessTime). */
  lastInstallSuccessAt?: string | null;
  /** Download em andamento detectado pela sonda. */
  downloadInProgress?: boolean | null;
  /** Percentual do download em andamento, quando informado. */
  downloadPercent?: number | null;
  /** Momento da última sonda de estado. */
  probedAt?: string | null;
  /**
   * Nome do servidor WSUS configurado na máquina (a sonda do agente lê
   * WUServer/UpdateServiceUrlAlternate). Ausente em API/agente antigos.
   */
  wsusServer?: string | null;
  /** AUOptions do Windows Update (2/3/4/5), quando a máquina tem política. */
  auOptions?: number | null;
  /** NoAutoUpdate=1 (atualização automática desligada por política). */
  noAutoUpdate?: boolean | null;
  /** DeferralQualityUpdatesPeriodInDays / DeferralFeatureUpdatesPeriodInDays. */
  deferralDays?: number | null;
  /** Janela de horas ativas configurada na máquina (0-23). */
  activeHoursStart?: number | null;
  activeHoursEnd?: number | null;
  /** KBs instaladas contadas no registro (CBS) pela sonda. */
  qfeInstalledCount?: number | null;
}

/**
 * Snapshot da aba "Atualizações" do agente.
 * Os campos depois de `rebootCheckedAt` são OPCIONAIS: o painel tolera a
 * ausência deles (API/agente antigos) e degrada apenas os avisos.
 */
export interface AgentWindowsUpdateSnapshot {
  agentId: string;
  pendingCount: number;
  installedCount: number;
  deniedCount: number;
  approvedCount: number;
  scanStatus: string;
  scanError: string | null;
  scanDurationMs: number | null;
  lastCollectedAt: string | null;
  pendingReboot: boolean;
  pendingRebootReasons: string[];
  rebootCheckedAt: string | null;
  /** Código estável do erro da última varredura (ex.: "service_disabled"). */
  scanErrorCode?: string | null;
  /** Quantidade de resultados descartados pela varredura (drivers etc.). */
  skippedCount?: number;
  /**
   * Motivo dos descartes da varredura. O agente envia um MAPA motivo → quantidade
   * (driver, no_identity, unreadable); uma lista é aceita por compatibilidade.
   */
  skippedReasons?: string[] | Record<string, number> | null;
  /** Sonda de estado do Windows Update. */
  probe?: AgentWindowsUpdateProbe | null;
  /** COM/WUA utilizável no último scan. */
  wuaAvailable?: boolean | null;
  /** Versão do agente que gerou o último inventário. */
  agentVersion?: string | null;
  /** Origem do último scan: wua | qfe. */
  scanSource?: string | null;
  /** Disparo do último scan: periodic | change | command | install. */
  scanTrigger?: string | null;
  /** Ação decidida pela política de reboot: None | NotifyOperator | NotifyWithWindowHint. */
  rebootAction?: string | null;
  /** Motivo legível da decisão da política de reboot. */
  rebootActionReason?: string | null;
  /** Quando a decisão da política de reboot foi calculada. */
  rebootActionAt?: string | null;
}

export interface PatchInventoryGroup {
  groupKey: string;
  kbIds: string[];
  title: string;
  description?: string | null;
  classification: string | null;
  severity: string | null;
  supportUrl?: string | null;
  updateType?: string | null;
  isOptional?: boolean;
  requiresReboot?: boolean;
  source?: string | null;
  publishedAt: string | null;
  pendingAgents: number;
  installedAgents: number;
  deniedAgents: number;
  reportingAgents: number;
  firstSeenAt: string | null;
  lastSeenAt: string | null;
}

export interface PatchInventoryList {
  items: PatchInventoryGroup[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface PatchInventoryAgent {
  agentId: string;
  updateKey: string;
  hostname: string;
  agentDisplayName: string | null;
  siteId: string;
  siteName: string;
  clientId: string;
  clientName: string;
  status: PatchUpdateStatus;
  approvalState: PatchApprovalState;
  severity: string | null;
  requiresReboot: boolean;
  reportedAt: string;
  lastSeenAt: string;
}

export interface PatchInventoryAgentsPage {
  items: PatchInventoryAgent[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface PatchPendingAgent {
  agentId: string;
  hostname: string;
  agentDisplayName: string | null;
  siteId: string;
  siteName: string;
  clientId: string;
  clientName: string;
  pendingCount: number;
  criticalCount: number;
  deniedCount: number;
  pendingReboot: boolean;
  scanStatus: string | null;
  lastScanAt: string | null;
  /** Status persistido do agente no backend ("Online" | "Offline"). */
  status?: string | null;
  /** Quando o agente foi visto pela última vez (ISO). Frescor do sinal de online. */
  lastSeenAt: string | null;
  /**
   * Status ONLINE autoritativo, lido do Redis (fonte de verdade) pelo backend.
   * `null`/`undefined` = payload antigo (backend sem o campo) → a UI cai no frescor
   * de lastSeenAt e, na falta dele, no `status` persistido.
   *
   * Por que ele existe: `status`/`lastSeenAt` são o ÚLTIMO estado GRAVADO no banco
   * e só mudam na TRANSIÇÃO de heartbeat — para um agente que pulsa a cada ~60s
   * eles ficam defasados por design (até ~3 min). Comparar esse dado congelado com
   * o `now` que avança pintava a frota de "Offline" sozinha.
   */
  isOnline?: boolean | null;
}

export interface PatchPendingList {
  items: PatchPendingAgent[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface PatchScopeSnapshot {
  totalPending: number;
  criticalPending: number;
  deniedPending: number;
  approvedPending: number;
  agentsWithPending: number;
  agentsTotal: number;
  agentsReporting: number;
  rebootPendingAgents: number;
  failedInstallations24h: number;
  compliancePercent: number;
  lastScanAt: string | null;
}

export interface PatchSeverityCount {
  label: string;
  count: number;
}

export interface PatchOverview {
  snapshot: PatchScopeSnapshot;
  bySeverity: PatchSeverityCount[];
  byClassification: PatchSeverityCount[];
}

export interface PatchApproval {
  id: string;
  scopeType: PatchApprovalScopeType;
  scopeId: string | null;
  clientId: string | null;
  siteId: string | null;
  agentId: string | null;
  updateKey: string;
  kbId: string | null;
  action: PatchApprovalActionType;
  reason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PatchApprovalAudit {
  id: string;
  ruleId: string | null;
  changeType: string;
  scopeType: PatchApprovalScopeType;
  scopeId: string | null;
  updateKey: string;
  kbId: string | null;
  oldAction: PatchApprovalActionType | null;
  newAction: PatchApprovalActionType | null;
  reason: string | null;
  changedBy: string | null;
  ipAddress: string | null;
  changedAt: string;
}

export interface PatchPolicy {
  id: string;
  scopeType: PatchApprovalScopeType;
  scopeId: string | null;
  clientId: string | null;
  siteId: string | null;
  enforcementMode: PatchEnforcementMode;
  autoApproveClassifications: string[];
  autoApproveSeverities: string[];
  autoInstallEnabled: boolean;
  maintenanceWindowJson: string | null;
  rebootPolicy: PatchRebootPolicy;
  rebootAllowed: boolean;
  maxInstallsPerRun: number;
  hideDeniedUpdates: boolean;
  /** WU-04/D09: dias de retenção por idade de publicação (0 = sem deferral). */
  deferralDays?: number;
  /** WU-05/D03: deadline de instalação em dias desde a publicação (0 = sem). */
  deadlineDays?: number;
  /** WU-19/WU-20/D22: origens habilitadas ("os", "third_party"). */
  sources?: string[];
  /** Segundo consentimento para apps de terceiros (duplo consentimento). */
  allowThirdPartyApps?: boolean;
  updatedBy: string | null;
  updatedAt: string;
}

export interface PatchDispatchResult {
  success: boolean;
  dispatched: number;
  skipped: number;
  commandIds: string[];
  message: string;
}


export interface TransferBulkResult {
  results: TransferAgentResponse[];
  errors: { agentId: string; error: string }[];
  successCount: number;
  errorCount: number;
}

export interface ValidateTransferResponse {
  isValid: boolean;
  messages: string[];
  isCrossClient: boolean;
  previousSiteName: string | null;
  targetSiteName: string | null;
  previousClientName: string | null;
  targetClientName: string | null;
}

// ── Sensores (monitoramento por dispositivo) ────────────────────────────────
// Contrato: Discovery.Core/DTOs/SensorDtos.cs. A API serializa enums como NOME
// (JsonStringEnumConverter global), por isso os tipos abaixo são unions de
// string; os normalizadores de api/sensors.ts aceitam também o valor numérico
// (respostas antigas/cache) e convertem para o nome.

/** Estado de saúde de um sensor (servidor é a fonte única de verdade). */
export type SensorStatus = "Passing" | "Warning" | "Failing" | "Pending" | "Unknown";

/** Severidade de um alerta de sensor. "Info" nunca alerta. */
export type SensorSeverity = "Info" | "Warning" | "Critical";

/**
 * Vínculo do sensor com o auto-ticket. Never vence as listas da política
 * hierárquica; OnEscalation é o default (preserva o comportamento anterior).
 */
export type SensorAutoTicketPolicy = "Never" | "OnEscalation" | "Always";

/** Impacto do sensor: alimenta a escada e serve de piso para a prioridade da IA. */
export type AutoTicketImpact = "Low" | "Medium" | "High" | "Critical";

/** Tipo de coleta do sensor (built-in) ou Script para métricas customizadas. */
export type SensorType =
  | "DiskSpace"
  | "Cpu"
  | "Memory"
  | "Uptime"
  | "Service"
  | "Process"
  | "Ping"
  | "TcpPort"
  | "HttpProbe"
  | "HttpThroughput"
  | "DnsLatency"
  | "Bandwidth"
  | "DiskIo"
  | "EventLogRate"
  | "SmartStatus"
  | "CertificateExpiry"
  | "DefenderStatus"
  | "BitLocker"
  | "ADConsistency"
  | "WindowsUpdateStatus"
  | "ScheduledTaskStatus"
  | "FileAge"
  | "FolderSize"
  | "Script";

/** Unidade de um canal/limiar. */
export type SensorChannelUnit =
  | "Percent"
  | "Bytes"
  | "BytesPerSecond"
  | "Milliseconds"
  | "Seconds"
  | "Count"
  | "Boolean"
  | "MegabitsPerSecond"
  | "Days"
  | "Celsius";

/** Tipo lógico de um campo coletado pelo sensor. */
export type SensorFieldDataType =
  | "Number"
  | "Boolean"
  | "String"
  | "DateTime"
  | "Enum";

/** Direção da comparação dos limiares. */
export type SensorComparison = "LowerIsWorse" | "HigherIsWorse";

/** Sistema operacional alvo do sensor (All=0, Windows=1, Linux=2). */
export type SensorTargetOs = "All" | "Windows" | "Linux";

/** Tipo do evento do histórico do sensor. */
export type SensorEventKind =
  | "FirstRun"
  | "StatusChanged"
  | "SeverityChanged"
  | "AlertRaised"
  | "AlertResolved"
  | "RunError"
  | "Reset";

/** Canal numérico declarado por um sensor (built-in ou script). */
export interface SensorChannel {
  key: string;
  label: string;
  unit: SensorChannelUnit;
  /** chart | gauge | badge | sparkline */
  display: string;
  isPrimary: boolean;
  /** Metadados do catálogo (também presentes nos canais de definição/item). */
  thresholdable?: boolean;
  defaultComparison?: SensorComparison | null;
  /** Tipo lógico do campo (Number/Boolean em channels_json; String/DateTime/Enum em meta_json). */
  dataType?: SensorFieldDataType;
  /** Quando false, o campo não é persistido. */
  store?: boolean;
  /** Quando null/omitido, rollup agrega apenas o canal primário. */
  rollup?: boolean | null;
}

/**
 * Opção do catálogo de canais de um tipo built-in
 * (GET /api/v1/sensors/channel-catalog).
 */
export interface SensorChannelCatalogEntry {
  key: string;
  label: string;
  unit: SensorChannelUnit;
  isPrimary: boolean;
  /** Só canais thresholdable podem ser escolhidos como métrica monitorada. */
  thresholdable: boolean;
  /** Direção sugerida dos limiares para ESTE canal (null = sem sugestão). */
  defaultComparison: SensorComparison | null;
}

/** Canais por tipo built-in. Script não tem catálogo (declara os seus). */
export type SensorChannelCatalog = Partial<Record<SensorType, SensorChannelCatalogEntry[]>>;

/** Definição completa do sensor (CRUD e listagens). */
export interface SensorDefinition {
  id: string;
  key: string | null;
  name: string;
  description: string | null;
  runbook?: string | null;
  sensorType: SensorType;
  scopeType: AppApprovalScopeType;
  clientId: string | null;
  siteId: string | null;
  agentId: string | null;
  /**
   * Nome do cliente do escopo, resolvido em lote pela API (evita N+1 no front).
   * Null quando o escopo não tem cliente ou o registro não existe mais — a UI
   * cai para o GUID curto.
   */
  clientName: string | null;
  /** Nome do site do escopo, resolvido em lote pela API. */
  siteName: string | null;
  /** Nome de exibição do agente do escopo (fallback: hostname). */
  agentName: string | null;
  includeTags: string[];
  excludeTags: string[];
  target: string | null;
  warningThreshold: number | null;
  criticalThreshold: number | null;
  thresholdUnit: SensorChannelUnit;
  comparison: SensorComparison;
  /**
   * Canal monitorado escolhido pelo operador; null = sem override (vale o
   * primário nativo/legado). Só para built-ins — Script usa os canais
   * declarados (isPrimary).
   */
  monitoredChannel: string | null;
  optionsJson: string | null;
  scriptId: string | null;
  scriptName: string | null;
  targetOs?: SensorTargetOs;
  linuxScriptId?: string | null;
  linuxScriptName?: string | null;
  channels: SensorChannel[];
  extractorsJson: string | null;
  exitCodeMapJson: string | null;
  chartJson: string | null;
  intervalSeconds: number;
  timeoutSeconds: number;
  storeSamples: boolean;
  failsBeforeAlert: number;
  minSeverityToAlert: SensorSeverity;
  severityWhenFailing: SensorSeverity;
  alertOnSensorError: boolean;
  autoTicketPolicy: SensorAutoTicketPolicy;
  autoTicketMinDurationSeconds: number;
  autoTicketImpact: AutoTicketImpact;
  displayOrder: number;
  isPinned: boolean;
  isActive: boolean;
  lastUpdatedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  createdBy: string | null;
  updatedBy?: string | null;
  /** True quando o sensor vem de um escopo superior (não é do próprio agente). */
  isInherited: boolean;
  sourceScope: AppApprovalScopeType | null;
}

/** Contadores por estado usados nos chips da aba. */
export interface SensorCounts {
  total: number;
  passing: number;
  warning: number;
  failing: number;
  pending: number;
  unknown: number;
  stale: number;
}

/** Item da aba "Sensores" do detalhe do agente (definição + estado atual). */
export interface SensorItem {
  sensorId: string;
  key: string | null;
  name: string;
  description: string | null;
  runbook?: string | null;
  sensorType: SensorType;
  target: string | null;
  targetKey: string;
  scopeType: AppApprovalScopeType;
  isInherited: boolean;
  sourceScope: AppApprovalScopeType | null;
  warningThreshold: number | null;
  criticalThreshold: number | null;
  thresholdUnit: SensorChannelUnit;
  comparison: SensorComparison;
  channels: SensorChannel[];
  currentChannels: Record<string, number>;
  currentMeta?: Record<string, string>;
  primaryChannel: string | null;
  /** Override persistido (aditivo); null = sem override. */
  monitoredChannel?: string | null;
  primaryValue: number | null;
  sparkline: Record<string, number[]>;
  status: SensorStatus;
  severity: SensorSeverity | null;
  message: string | null;
  isStale: boolean;
  exitCode: number | null;
  durationMs: number | null;
  outputExcerpt: string | null;
  consecutiveFailures: number;
  totalRuns: number;
  totalFailures: number;
  lastRunAt: string | null;
  lastStatusChangedAt: string | null;
  lastAlertedAt: string | null;
  mutedUntil?: string | null;
  intervalSeconds: number;
  timeoutSeconds: number;
  failsBeforeAlert: number;
  minSeverityToAlert: SensorSeverity;
  scriptId: string | null;
  scriptName: string | null;
  targetOs?: SensorTargetOs;
  linuxScriptId?: string | null;
  linuxScriptName?: string | null;
  chartJson: string | null;
  /**
   * JSON livre de opções do sensor. Carrega a histerese (`sustainSamples`) e
   * o reinício automático de serviço (`restartIfStopped`), que não têm coluna
   * própria no contrato.
   */
  optionsJson: string | null;
  displayOrder: number;
  isPinned: boolean;
  /** Vínculo com o auto-ticket. */
  autoTicketPolicy: SensorAutoTicketPolicy;
  /** Duração mínima própria em segundos. 0 = herda a política. */
  autoTicketMinDurationSeconds: number;
  autoTicketImpact: AutoTicketImpact;
}

/** Payload completo da aba "Sensores" de um agente. */
export interface AgentSensorsPayload {
  agentId: string;
  sensorFingerprint: string;
  lastSyncedSensorFingerprint: string | null;
  lastSensorSyncAt: string | null;
  /** O agent já está com o conjunto de sensores vigente. */
  upToDate: boolean;
  generatedAt: string | null;
  defaultIntervalSeconds: number;
  /** Acima disto um sensor sem resultado é considerado "sem dados recentes". */
  staleAfterSeconds: number;
  counts: SensorCounts;
  items: SensorItem[];
}

export interface SensorSeriesPoint {
  /** Instante do ponto (ISO). */
  t: string;
  v: number | null;
  min: number | null;
  max: number | null;
}

export interface SensorSeriesStats {
  min: number | null;
  avg: number | null;
  max: number | null;
  p95: number | null;
  last: number | null;
  count: number;
}

export interface SensorSeriesChannel {
  key: string;
  label: string;
  unit: SensorChannelUnit;
  points: SensorSeriesPoint[];
  stats: SensorSeriesStats;
}

/** Faixa contínua de status usada na barra colorida abaixo do eixo do gráfico. */
export interface SensorStatusStrip {
  from: string;
  to: string;
  status: SensorStatus;
}

/** Série temporal de um sensor (gráfico). */
export interface SensorSeries {
  agentId: string;
  sensorId: string;
  targetKey: string;
  from: string;
  to: string;
  /** raw | hourly | daily */
  resolution: string;
  stepSeconds: number;
  warningThreshold: number | null;
  criticalThreshold: number | null;
  comparison: SensorComparison;
  thresholdUnit: SensorChannelUnit;
  channels: SensorSeriesChannel[];
  statusStrips: SensorStatusStrip[];
}

/** Evento do histórico do sensor (mudança de estado, alerta, erro, reset). */
export interface SensorEvent {
  id: string;
  targetKey: string;
  kind: SensorEventKind;
  status: SensorStatus;
  severity: SensorSeverity | null;
  previousStatus: SensorStatus | null;
  previousSeverity: SensorSeverity | null;
  message: string | null;
  exitCode: number | null;
  occurredAt: string | null;
}

export interface SensorEventPage {
  items: SensorEvent[];
  nextCursor: string | null;
}

/** Resposta do "executar agora" (um comando por agente). */
export interface SensorRunResponse {
  commandId: string | null;
  dispatched: boolean;
  sensorCount: number;
  message: string | null;
}

/** Creação/edição de sensor. Campos não informados mantêm o valor atual no update. */
export interface SensorUpsertRequest {
  key?: string | null;
  name?: string | null;
  description?: string | null;
  runbook?: string | null;
  sensorType?: SensorType;
  scopeType?: AppApprovalScopeType;
  clientId?: string | null;
  siteId?: string | null;
  agentId?: string | null;
  includeTags?: string[] | null;
  excludeTags?: string[] | null;
  target?: string | null;
  warningThreshold?: number | null;
  criticalThreshold?: number | null;
  thresholdUnit?: SensorChannelUnit | null;
  comparison?: SensorComparison | null;
  /** Canal monitorado (null limpa o override e volta ao primário do tipo). */
  monitoredChannel?: string | null;
  optionsJson?: string | null;
  scriptId?: string | null;
  targetOs?: SensorTargetOs | null;
  linuxScriptId?: string | null;
  channels?: SensorChannel[] | null;
  extractorsJson?: string | null;
  exitCodeMapJson?: string | null;
  chartJson?: string | null;
  intervalSeconds?: number | null;
  timeoutSeconds?: number | null;
  storeSamples?: boolean | null;
  failsBeforeAlert?: number | null;
  minSeverityToAlert?: SensorSeverity | null;
  severityWhenFailing?: SensorSeverity | null;
  alertOnSensorError?: boolean | null;
  /** Vínculo do sensor com o auto-ticket. */
  autoTicketPolicy?: SensorAutoTicketPolicy | null;
  /** Duração mínima própria em segundos. 0 = herda a política. */
  autoTicketMinDurationSeconds?: number | null;
  autoTicketImpact?: AutoTicketImpact | null;
  displayOrder?: number | null;
  isPinned?: boolean | null;
  isActive?: boolean | null;
}

/** Filtros da listagem de definições (GET /api/v1/sensors). */
export interface SensorListParams {
  scopeType?: AppApprovalScopeType;
  clientId?: string;
  siteId?: string;
  agentId?: string;
  includeInactive?: boolean;
  /** Busca textual (nome/chave/alvo) aplicada no servidor. */
  search?: string;
  /** Recorte por tipo de sensor. */
  sensorType?: SensorType;
  /** Recorte por sistema operacional alvo. */
  targetOs?: SensorTargetOs;
  /** Recorte por ativo/inativo (ausente = ambos, com includeInactive). */
  isActive?: boolean;
  /** Página (1-based) e tamanho da página. */
  page?: number;
  pageSize?: number;
}

// ── Frota de sensores (página "Sensores") ───────────────────────────────────
// Contrato: Discovery.Core/DTOs/SensorDtos.cs (SensorFleetSummaryDto). Os
// contadores por STATUS somam "total"; "stale" é uma dimensão SEPARADA (linhas
// sem dado recente) — stale ≤ total e NÃO entra na soma dos status.

/** Contadores da frota inteira (ou do filtro cliente/site). */
export interface SensorFleetCounts {
  total: number;
  passing: number;
  warning: number;
  failing: number;
  pending: number;
  unknown: number;
  /** Sensores sem dado recente (dimensão à parte dos status). */
  stale: number;
  /** Agentes distintos com pelo menos um sensor em falha. */
  agentsWithFailing: number;
}

/** Agregado por tipo de sensor (para a tabela "por tipo"). */
export interface SensorFleetByType {
  sensorType: SensorType;
  total: number;
  warning: number;
  failing: number;
}

/** Agente do "top" da frota (mais sensores fora do normal). */
export interface SensorFleetAgent {
  agentId: string;
  hostname: string;
  displayName: string | null;
  clientId: string | null;
  clientName: string | null;
  siteId: string | null;
  siteName: string | null;
  failing: number;
  warning: number;
  worstSeverity: SensorSeverity | null;
}

/** Resposta de GET /api/v1/sensors/summary?clientId=&siteId=. */
export interface SensorFleetSummary {
  generatedAt: string | null;
  clientId: string | null;
  siteId: string | null;
  counts: SensorFleetCounts;
  byType: SensorFleetByType[];
  top: SensorFleetAgent[];
}

// ── Client Portal & Multi-Tenant SSO ────────────────────────────────────────

export type ClientIdentityProviderType = "oidc" | "saml2";

export type AgentUserAuthMode = "optional" | "encouraged" | "required";

export type PortalRole = "member" | "site_manager" | "client_manager";

export type PortalAuthMethod = "oidc" | "saml2" | "ad_agent_asserted";

export interface ClientIdentityProviderConfigDto {
  // OIDC fields
  authority?: string | null;
  clientId?: string | null;
  clientSecret?: string | null;
  authorizationEndpoint?: string | null;
  tokenEndpoint?: string | null;
  userInfoEndpoint?: string | null;
  jwksUri?: string | null;
  endSessionEndpoint?: string | null;
  scopes?: string[] | null;
  tenantId?: string | null;

  // SAML 2.0 fields
  samlEntityId?: string | null;
  samlSsoUrl?: string | null;
  samlSloUrl?: string | null;
  samlBinding?: string | null;
  samlSigningCertificatesPem?: string[] | null;
  signAuthnRequests?: boolean;
  spSigningCertificatePem?: string | null;
  spSigningPrivateKeyPem?: string | null;

  // Claim mappings
  emailClaim?: string | null;
  nameClaim?: string | null;
  subjectClaim?: string | null;
  departmentClaim?: string | null;
}

export interface ClientSsoProviderConfigViewDto {
  authority: string | null;
  clientId: string | null;
  hasClientSecret: boolean;
  clientSecretMasked: string | null;
  authorizationEndpoint: string | null;
  tokenEndpoint: string | null;
  userInfoEndpoint: string | null;
  jwksUri: string | null;
  endSessionEndpoint: string | null;
  scopes: string[];
  tenantId: string | null;
  samlEntityId: string | null;
  samlSsoUrl: string | null;
  samlSloUrl: string | null;
  samlBinding: string | null;
  samlSigningCertificatesPem: string[];
  signAuthnRequests: boolean;
  hasSpSigningPrivateKey: boolean;
  emailClaim: string | null;
  nameClaim: string | null;
  subjectClaim: string | null;
  departmentClaim: string | null;
}

export interface ClientIdentityProviderDto {
  id: string;
  clientId: string;
  providerType: ClientIdentityProviderType;
  displayName: string;
  isEnabled: boolean;
  isDefault: boolean;
  allowIdpInitiatedSaml: boolean;
  jitProvisioningEnabled: boolean;
  allowedEmailDomains: string[];
  autoLinkByVerifiedEmail: boolean;
  issuer: string | null;
  metadataUrl: string | null;
  certificateThumbprints: string[];
  configuration: ClientSsoProviderConfigViewDto;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertClientIdentityProviderRequest {
  providerType: ClientIdentityProviderType;
  displayName: string;
  isEnabled: boolean;
  isDefault: boolean;
  allowIdpInitiatedSaml?: boolean;
  jitProvisioningEnabled: boolean;
  allowedEmailDomains?: string[] | null;
  autoLinkByVerifiedEmail: boolean;
  issuer?: string | null;
  metadataUrl?: string | null;
  certificateThumbprints?: string[] | null;
  configuration?: ClientIdentityProviderConfigDto | null;
  clearClientSecret?: boolean;
  clearSpSigningPrivateKey?: boolean;
}

export interface TestSsoDiscoveryResult {
  success: boolean;
  providerType: string;
  testedUrl: string;
  issuer?: string | null;
  authorizationEndpoint?: string | null;
  tokenEndpoint?: string | null;
  userInfoEndpoint?: string | null;
  jwksUri?: string | null;
  samlSsoUrl?: string | null;
  samlSloUrl?: string | null;
  certificateThumbprints: string[];
  warnings: string[];
  error?: string | null;
}

export interface ClientPortalSettingsDto {
  clientId: string;
  clientName: string;
  portalSlug: string | null;
  portalCustomDomain: string | null;
  portalCustomDomainVerified: boolean;
  clientPortalEnabled: boolean | null;
  agentUserAuthMode: AgentUserAuthMode | null;
  adAgentAssertionEnabled: boolean | null;
  adAllowedDomains: string[] | null;
  requireStrongSsoForApprovals: boolean | null;
  agentSilentSsoEnabled: boolean | null;
  effectiveClientPortalEnabled: boolean;
  effectiveAgentUserAuthMode: AgentUserAuthMode;
  effectiveAdAgentAssertionEnabled: boolean;
  effectiveAdAllowedDomains: string[];
  effectiveRequireStrongSsoForApprovals: boolean;
  effectiveAgentSilentSsoEnabled: boolean;
  allowedModes: string[];
  baseUrl: string;
  wildcardSuffix: string;
  canonicalApiBaseUrl: string;
}

export interface UpdateClientPortalSettingsRequest {
  portalSlug?: string | null;
  portalCustomDomain?: string | null;
  portalCustomDomainVerified?: boolean | null;
  clientPortalEnabled?: boolean | null;
  agentUserAuthMode?: AgentUserAuthMode | null;
  adAgentAssertionEnabled?: boolean | null;
  adAllowedDomains?: string[] | null;
  requireStrongSsoForApprovals?: boolean | null;
  agentSilentSsoEnabled?: boolean | null;
}

export interface ClientUserDto {
  id: string;
  clientId: string;
  defaultSiteId: string | null;
  portalRole: PortalRole;
  email: string;
  fullName: string;
  departmentName: string | null;
  phone: string | null;
  jobTitle: string | null;
  adSid: string | null;
  adUpn: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface PagedClientUsersResponseDto {
  items: ClientUserDto[];
  totalCount: number;
  page: number;
  pageSize: number;
}

export interface UpdateClientUserStatusResponse {
  id: string;
  clientId: string;
  isActive: boolean;
  revokedSessions: number;
}

export interface RevokeClientUserSessionsResponse {
  clientUserId: string;
  revokedSessions: number;
}
