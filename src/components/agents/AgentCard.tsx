import type { KeyboardEvent, MouseEvent } from 'react';
import { Icon, Badge, MetricBar, BatteryGauge } from '@/components/ui';
import { agentRebootTooltip, hasPendingReboot } from '@/utils/agentReboot';
import type { Agent } from '@/api';
import { getAgentLastSeen, isAgentOnlineNow, isAgentStaleNow } from '@/utils/agentStatus';
import {
  formatAgentFullOsText,
  formatAgentOsDetail,
  getAgentOsBadge,
  isAgentLinuxServer,
  isLinuxAgent,
} from '@/utils/agentPlatform';
import { formatDateCompact } from '@/utils/format';
import {
  batteryFromMetrics,
  batteryTone,
  isAgentLaptop,
  machineTypeLabel,
  type AgentMachineLike,
  type BatteryTone,
} from '@/utils/agentPower';

/** Cor do badge de bateria conforme a faixa do percentual. */
const BATTERY_BADGE_TONE: Record<BatteryTone, 'success' | 'warning' | 'danger' | 'slate'> = {
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  neutral: 'slate',
};

/** Agente com cliente/site já resolvidos para exibição. */
export type AgentCardAgent = Agent & { clientName: string; clientId: string; siteName?: string };

/**
 * Detecta Windows Server pelo TEXTO do operatingSystem.
 *
 * A partir da exposição de isServer/productType no DTO, esta função deixou de
 * ser o caminho principal: virou o FALLBACK para agentes antigos, que ainda não
 * reportaram esses campos (ou cujo registro é anterior à migração M272).
 * Continua sendo por string porque operatingSystem traz o ProductName do
 * registry, e nos servidores a Microsoft publica nomes como
 * "Windows Server 2022 Datacenter" ou "Windows Server Standard".
 */

export function isWindowsServerOs(os: string | null | undefined): boolean {
  if (!os) return false;
  // Normaliza caixa e separadores (hífen/underscore) para cobrir
  // "Windows Server 2022", "windows-server-2019" e "WindowsServer 2019".
  // O split de "windowsserver" é feito só na forma colada exata, para não
  // quebrar palavras que apenas começam com "server" (ex.: "Serverless").
  const normalizado = os
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/windowsserver/g, 'windows server')
    .replace(/\s+/g, ' ')
    .trim();
  // O \b final garante que "Windows Server" seja uma palavra inteira: evita
  // casar "Windows Serverless"/"Windows ServerX". O nome real sempre continua
  // com Standard/Datacenter/ano/versão, então o prefixo basta.
  return /^windows server\b/.test(normalizado);
}

/** Campos mínimos de SO de um agente (subconjunto de Agent). */
export type AgentOsIdentity = {
  operatingSystem?: string | null;
  platform?: string | null;
  isServer?: boolean | null;
  productType?: string | null;
  machineType?: string | null;
  hasGraphicalSession?: boolean | null;
  displayServer?: string | null;
};

/**
 * Decide se o agente é Windows Server, PREFERINDO o campo dedicado.
 *
 * Quando o backend entrega productType, ele é a fonte da verdade e o texto é
 * ignorado (inclusive para dizer "não é servidor"). Só quando o campo está
 * ausente/null — agente antigo ou anterior à migração M272 — caímos para a
 * detecção por texto. O fallback é obrigatório: sem ele, esses agentes
 * perderiam o ícone.
 */
export function isAgentWindowsServer(agent: AgentOsIdentity): boolean {
  if (isLinuxAgent(agent)) return false;

  const productType = agent.productType?.trim();
  if (productType) {
    // ProductType "1" = workstation, "2" = controlador de domínio,
    // "3" = servidor. Qualquer outro valor desconhecido cai no texto.
    if (productType === '1') return false;
    if (productType === '2' || productType === '3') return true;
  }
  if (typeof agent.isServer === 'boolean') return agent.isServer;
  return isWindowsServerOs(agent.operatingSystem);
}

/** Ícone de servidor Windows (reaproveitado pelo card e pela listagem). */
const windowsServerIcon = () => <Icon name="storage" className="h-5 w-5 text-warning" />;

/** Ícone de servidor Linux (rack/dns em âmbar para diferenciar de desktop Linux). */
const linuxServerIcon = () => <Icon name="dns" className="h-5 w-5 text-warning" />;

/** Ícone de desktop Linux (monitor em sky para diferenciar de servidor Linux e desktop Windows). */
const linuxDesktopIcon = () => <Icon name="desktop_windows" className="h-5 w-5 text-sky-600 dark:text-sky-400" />;

/**
 * Ícone de NOTEBOOK/TABLET (reaproveitado pelo card e pela listagem).
 *
 * Sem glifo próprio de notebook no registry (só laptop_mac/laptop_chromebook),
 * usamos o glifo de laptop já registrado — o que importa é o card parar de
 * mostrar o ícone genérico de DESKTOP em uma máquina que é claramente portátil.
 * Cor accent (roxo) para não colidir com o text-primary do desktop nem com o
 * text-warning do servidor.
 */
const laptopIcon = () => <Icon name="laptop_mac" className="h-5 w-5 text-accent" />;

/**
 * Ícone do SO usado no card (extraído do AgentList para reuso).
 *
 * `isServer` permite que quem já sabe a resposta pelo campo dedicado desligue a
 * detecção por texto. É o que evita o caso contraditório: um agente cujo campo
 * diz "não é servidor" (isServer=false) mas cujo operatingSystem ainda parece
 * servidor — o campo vence e o glifo de servidor não é reintroduzido.
 * Omitido/null = decide pelo texto (comportamento do fallback).
 */
/**
 * Ícone do DISPOSITIVO exibido no card/listagem, com precedência explícita:
 * servidor > notebook/tablet > ícone do SO.
 *
 * Antes o card mostrava sempre o ícone do SO (desktop_windows no Windows), então
 * um notebook ficava indistinguível de um desktop na listagem.
 */
export function isAgentManualMachineType(agent: AgentMachineLike): boolean {
  return agent.machineTypeSource === 'manual' || Boolean(agent.machineTypeOverride?.trim());
}

/**
 * Tooltip do ícone do dispositivo. Mantém o rótulo explícito de `machineType`
 * quando reportado, diferencia Servidor/Desktop para Linux e indica se a
 * classificação é Automática ou Manual.
 */
export function getAgentDeviceTooltip(agent: AgentOsIdentity & AgentMachineLike): string | undefined {
  const sourceLabel = isAgentManualMachineType(agent) ? 'Manual' : 'Automático';
  const deviceTypeLabel = machineTypeLabel(agent);
  if (deviceTypeLabel) return `Dispositivo: ${deviceTypeLabel} · ${sourceLabel}`;
  if (isLinuxAgent(agent)) {
    const label = isAgentLinuxServer(agent) ? 'Servidor Linux' : 'Desktop / Workstation Linux';
    return `Dispositivo: ${label} · ${sourceLabel}`;
  }
  return undefined;
}

function isExplicitServer(agent: AgentOsIdentity & AgentMachineLike): boolean {
  const override = agent.machineTypeOverride?.trim().toLowerCase();
  if (override) return override === 'server';
  if (isAgentWindowsServer(agent)) return true;
  const rawType = agent.machineType?.trim().toLowerCase();
  if (isLinuxAgent(agent) && (rawType === 'desktop' || rawType === 'notebook' || rawType === 'tablet')) {
    return false;
  }
  if (agent.isServer === true) return true;
  return rawType === 'server';
}

function isExplicitTablet(agent: AgentMachineLike): boolean {
  const effective = (agent.machineTypeOverride ?? agent.machineType)?.trim().toLowerCase();
  return effective === 'tablet';
}

export function resolveEffectiveMachineType(
  agent: AgentOsIdentity & AgentMachineLike,
): 'server' | 'desktop' | 'notebook' | 'tablet' {
  if (isExplicitServer(agent)) return 'server';
  if (isExplicitTablet(agent)) return 'tablet';
  if (isAgentLaptop(agent)) return 'notebook';
  if (isAgentLinuxServer(agent)) return 'server';
  return 'desktop';
}

export function getAgentDeviceIcon(
  agent: AgentOsIdentity & AgentMachineLike,
) {
  if (isExplicitServer(agent)) return isLinuxAgent(agent) ? linuxServerIcon() : windowsServerIcon();
  if (isExplicitTablet(agent)) return <Icon name="devices" className="h-5 w-5 text-accent" />;
  if (isAgentLaptop(agent)) return laptopIcon();
  if (isAgentLinuxServer(agent)) return linuxServerIcon();
  if (isLinuxAgent(agent)) return linuxDesktopIcon();
  const override = agent.machineTypeOverride?.trim().toLowerCase();
  if (override === 'desktop') return <Icon name="desktop_windows" className="h-5 w-5 text-primary" />;
  return getAgentOsIcon(agent.operatingSystem, agent.isServer, agent.platform);
}

/**
 * Fundo do quadrado do ícone, alinhado ao glifo exibido: servidor (Windows ou
 * Linux) = warning, notebook = accent, desktop Linux = sky, resto = primary.
 */
export function getAgentDeviceIconBoxClass(agent: AgentOsIdentity & AgentMachineLike): string {
  if (isExplicitServer(agent)) return 'bg-warning/15';
  if (isExplicitTablet(agent)) return 'bg-accent/15';
  if (isAgentLaptop(agent)) return 'bg-accent/15';
  if (isAgentLinuxServer(agent)) return 'bg-warning/15';
  if (isLinuxAgent(agent)) return 'bg-sky-500/15';
  return 'bg-primary/15';
}

export function getAgentOsIcon(
  os: string | null | undefined,
  isServer?: boolean | null,
  platform?: string | null,
) {
  if (isLinuxAgent({ operatingSystem: os, platform })) {
    return isAgentLinuxServer({ operatingSystem: os, isServer, platform })
      ? linuxServerIcon()
      : linuxDesktopIcon();
  }
  if (!os) return <Icon name="desktop_windows" className="h-5 w-5 text-primary" />;
  const lower = os.toLowerCase();
  // Windows Server vem ANTES do 'windows' genérico, senão cairia no ícone de desktop.
  // Glifo "storage" (e não "dns") porque "dns" já representa Linux logo abaixo:
  // usar o mesmo glifo para servidor confundiria servidor com Linux. "storage"
  // não colide com nenhum outro SO desta função e existe no conjunto fixo de glifos.
  // Cor "text-warning" (âmbar), também distinta do text-accent do Linux e do
  // text-primary do desktop. Evitei de propósito uma cor fora do conjunto disponível
  // para não depender de um token inexistente no tema.
  // isServer === false vence o texto: não reintroduz o glifo de servidor.
  if (isServer !== false && isWindowsServerOs(os)) return windowsServerIcon();
  if (lower.includes('windows')) return <Icon name="desktop_windows" className="h-5 w-5 text-primary" />;
  if (lower.includes('mac') || lower.includes('darwin')) return <Icon name="phone_iphone" className="h-5 w-5 text-foreground" />;
  return <Icon name="desktop_windows" className="h-5 w-5 text-primary" />;
}

export function formatDateBrazil(value: string): string {
  return formatDateCompact(value, value);
}

export function formatRelative(dateStr: string | null, now: number): { text: string; fullDate: string | null } {
  if (!dateStr) return { text: '—', fullDate: null };
  const diff = now - new Date(dateStr).getTime();
  const fullDate = formatDateBrazil(dateStr);
  if (diff < 60_000) return { text: 'agora mesmo', fullDate };
  if (diff < 3_600_000) return { text: `há ${Math.floor(diff / 60_000)} min`, fullDate };
  if (diff < 86_400_000) return { text: `há ${Math.floor(diff / 3_600_000)} h`, fullDate };
  return { text: fullDate, fullDate };
}

interface AgentCardProps {
  agent: AgentCardAgent;
  now: number;
  onOpen?: (agent: AgentCardAgent) => void;
  onContextMenu?: (event: MouseEvent<HTMLDivElement>, agent: AgentCardAgent) => void;
  /** Exibe o nome do cliente (ocultar quando a lista já é de um único cliente). */
  showClient?: boolean;
  /** Exibe o nome do site (ocultar quando a aba já é de um único cliente/site). */
  showSite?: boolean;
  canApprove?: boolean;
  isApproving?: boolean;
  onApprove?: (agent: AgentCardAgent) => void;
  /** Habilita a seleção múltipla (ações em massa da aba Agentes). */
  selectable?: boolean;
  /** Estado da seleção deste agente. */
  selected?: boolean;
  onToggleSelect?: (agent: AgentCardAgent, next: boolean) => void;
}

/**
 * Card de agente no mesmo estilo da listagem geral (/agents). Reutilizado na
 * página de agentes e na aba "Agentes" do cliente/site.
 */
export function AgentCard({
  agent,
  now,
  onOpen,
  onContextMenu,
  showClient = true,
  showSite = true,
  canApprove = false,
  isApproving = false,
  onApprove,
  selectable = false,
  selected = false,
  onToggleSelect,
}: AgentCardProps) {
  const online = isAgentOnlineNow(agent, now);
  const stale = isAgentStaleNow(agent, now);
  const lastSeen = getAgentLastSeen(agent);
  const displayName = agent.displayName ?? agent.hostname;
  const isZeroTouchPending = agent.zeroTouchPending === true;
  const relativeTime = formatRelative(lastSeen, now);
  const deviceTooltip = getAgentDeviceTooltip(agent);
  // Bateria ao vivo do heartbeat. O merge de frescor já foi feito por quem
  // monta a coleção (AgentList/LiveAgentHeartbeatCard), então aqui não há
  // risco de mostrar leitura velha como se fosse atual.
  const battery = batteryFromMetrics(agent.heartbeatMetrics);
  const osBadge = getAgentOsBadge(agent);
  const osDetail = formatAgentOsDetail(agent, osBadge);
  const fullOsText = formatAgentFullOsText(agent);

  return (
    <div
      onClick={onOpen ? () => onOpen(agent) : undefined}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        if (!onOpen) return;
        // Só o PRÓPRIO card responde a Enter/Espaço. Sem esta guarda, o Espaço
        // no checkbox de seleção (filho) borbulharia para cá e abriria o agente
        // em vez de marcar/desmarcar — o preventDefault matava o toggle.
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(agent);
        }
      }}
      onContextMenu={onContextMenu ? (event) => onContextMenu(event, agent) : undefined}
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
      data-selected={selectable && selected ? 'true' : undefined}
      className={`group relative flex flex-col gap-4 rounded-xl border bg-surface p-5 text-left transition-colors hover:bg-surface-light ${
        selectable && selected
          ? 'border-primary/60 ring-1 ring-primary/40'
          : 'border-border hover:border-primary/30'
      }`}
    >
      {/* Canto superior direito: status e, logo abaixo, a bateria (percentual +
          ícone de tomada/carregando). O selo textual de notebook saiu — o ícone
          do dispositivo já o distingue. */}
      <div className="absolute right-4 top-4 flex flex-col items-end gap-1.5">
        <Badge color={online ? 'success' : stale ? 'warning' : 'slate'}>
          <span
            className="flex items-center gap-1"
            title={stale ? 'Sem atualização recente de heartbeat (status indeterminado)' : undefined}
          >
            {online ? (
              <Icon name="wifi" className="h-2.5 w-2.5" />
            ) : stale ? (
              <Icon name="schedule" className="h-2.5 w-2.5" />
            ) : (
              <Icon name="wifi_off" className="h-2.5 w-2.5" />
            )}
            {online ? 'Online' : stale ? 'Indeterminado' : 'Offline'}
          </span>
        </Badge>
        {battery && (
          <Badge color={BATTERY_BADGE_TONE[batteryTone(battery.percent)]}>
            {/* O title do próprio indicador descreve percentual + estado. */}
            <BatteryGauge
              percent={battery.percent}
              onAc={battery.onAc}
              charging={battery.charging}
              showLabel={false}
            />
          </Badge>
        )}
      </div>
      {/*
        O respiro à direita existe por causa da PILHA de badges do canto
        (Online + bateria). Ele fica AQUI, no cabeçalho (nome/hostname), e não no
        bloco de informações: aplicar no bloco inteiro encolhia também as barras
        de CPU/RAM/HDD, que devem ocupar a largura do card até a borda.
      */}
      <div className={`flex items-start gap-3 ${battery ? 'pr-20' : 'pr-6'}`}>
        {/* Checkbox de seleção em massa. stopPropagation é obrigatório: o card
            inteiro é um botão (onOpen) e sem isso marcar abriria o agente. */}
        {selectable && onToggleSelect && (
          <input
            type="checkbox"
            checked={selected}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => onToggleSelect(agent, event.target.checked)}
            aria-label={`Selecionar ${displayName}`}
            className="mt-1.5 h-4 w-4 shrink-0 cursor-pointer rounded border-border-strong bg-surface-light text-primary focus:ring-primary/30"
          />
        )}
        <div
          className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${getAgentDeviceIconBoxClass(agent)}`}
          title={deviceTooltip}
        >
          {/* Servidor > tablet/notebook > SO (override manual vence tudo). */}
          {getAgentDeviceIcon(agent)}
          {isAgentManualMachineType(agent) && (
            <span
              aria-label="Tipo de máquina definido manualmente"
              data-testid="machine-type-manual-dot"
              className="absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full bg-foreground/50 ring-1 ring-surface"
            />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-foreground transition-colors group-hover:text-primary">{displayName}</p>
          {agent.displayName && agent.displayName !== agent.hostname && (
            <p className="truncate font-mono text-xs text-muted">{agent.hostname}</p>
          )}
          {isZeroTouchPending && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <Badge color="warning">Aguardando aprovação</Badge>
            </div>
          )}
          {hasPendingReboot(agent) && (
            <div className="mt-1.5 flex flex-wrap gap-1.5" title={agentRebootTooltip(agent.pendingRebootReasons)}>
              <Badge color="warning">
                <span className="flex items-center gap-1">
                  <Icon name="restart_alt" className="h-2.5 w-2.5" />
                  Reinício pendente
                </span>
              </Badge>
            </div>
          )}
          {agent.maintenanceEnabled && (
            <div
              className="mt-1.5 flex flex-wrap gap-1.5"
              title={[
                'Em modo de manutenção',
                agent.maintenanceReason ? `Motivo: ${agent.maintenanceReason}` : null,
                agent.maintenanceUntilUtc ? `Até: ${new Date(agent.maintenanceUntilUtc).toLocaleString()}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            >
              <Badge color="warning">
                <span className="flex items-center gap-1">
                  <Icon name="build" className="h-2.5 w-2.5" />
                  Em manutenção
                </span>
              </Badge>
            </div>
          )}
        </div>
      </div>
      <div className="space-y-1.5 text-xs">
        <div className="flex items-center gap-2 text-muted" title={fullOsText !== '—' ? fullOsText : undefined}>
          <Icon name="monitoring" className="h-3.5 w-3.5 shrink-0 text-muted" />
          {osBadge && (
            <span
              className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${osBadge.badgeClassName}`}
              title={osBadge.label}
            >
              {osBadge.shortLabel}
            </span>
          )}
          {osDetail && <span className="truncate">{osDetail}</span>}
        </div>
        <div className="flex items-center gap-2 text-muted">
          <span className="h-3.5 w-3.5 shrink-0 pt-px text-center font-mono text-[10px] leading-none text-muted">IP</span>
          <span className="font-mono">{agent.lastIpAddress ?? 'IP indisponível'}</span>
        </div>
        {/* Cliente → Site → Usuário logado, na mesma linha. */}
        <div className="flex min-w-0 items-center gap-2 text-muted">
          {showClient && <Icon name="apartment" className="h-3.5 w-3.5 shrink-0 text-muted" />}
          {showClient && <span className="truncate">{agent.clientName}</span>}
          {showClient && showSite && agent.siteName && <span className="text-muted/50">·</span>}
          {showSite && agent.siteName && (
            <>
              <Icon name="location_on" className="h-3 w-3 shrink-0 text-muted" />
              <span className="truncate">{agent.siteName}</span>
            </>
          )}
          {(showClient || (showSite && agent.siteName)) && <span className="text-muted/50">·</span>}
          <Icon name="person" className="h-3.5 w-3.5 shrink-0 text-muted" />
          <span
            className="truncate"
            title={
              agent.loggedUser?.trim()
                ? `Usuário logado: ${agent.loggedUser}`
                : 'Sem usuário logado reportado'
            }
          >
            {agent.loggedUser?.trim() || '\u2014'}
          </span>
          {agent.loggedUser?.trim() && agent.loggedUserSince && (
            <span
              className="shrink-0 text-[10px] text-muted/70"
              title={`Sessão iniciada em ${formatRelative(agent.loggedUserSince, now).fullDate ?? agent.loggedUserSince}`}
            >
              {formatRelative(agent.loggedUserSince, now).text}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-muted pt-0.5">
          {agent.heartbeatMetrics?.p2pPeers != null && (
            <span className="flex items-center gap-1 text-[10px]">
              <Icon name="podcasts" className="h-3 w-3" />
              {agent.heartbeatMetrics.p2pPeers} peers
            </span>
          )}
          <span className="flex items-center gap-1 text-[10px]">
            <Icon name="schedule" className="h-3 w-3" />
            {relativeTime.text}
          </span>
          {agent.heartbeatMetrics?.cpuTemperatureCelsius != null && (() => {
            const t = agent.heartbeatMetrics.cpuTemperatureCelsius;
            const tempColor = t > 80 ? 'text-danger' : t > 60 ? 'text-warning' : '';
            return (
              <span className={`flex items-center gap-1 text-[10px] ${tempColor}`}>
                <Icon name="device_thermostat" className="h-3 w-3" />
                {Math.round(t)}°C
              </span>
            );
          })()}
          {agent.heartbeatMetrics?.diskPercent != null && (() => {
            const pct = agent.heartbeatMetrics.diskPercent;
            const colorClass = pct >= 90 ? 'text-danger' : pct >= 70 ? 'text-warning' : '';
            return (
              <span className={`flex items-center gap-1 text-[10px] ${colorClass}`}>
                <Icon name="storage" className="h-3 w-3" />
                {Math.round(pct)}%
              </span>
            );
          })()}
        </div>
        {agent.heartbeatMetrics && (
          <div className="border-t border-border pt-2 mt-1 space-y-1.5">
            <MetricBar label="CPU" value={agent.heartbeatMetrics.cpuPercent} compact />
            <MetricBar label="RAM" value={agent.heartbeatMetrics.memoryPercent} compact />
            {(agent.heartbeatMetrics.diskReadPercent != null || agent.heartbeatMetrics.diskWritePercent != null) && (
              <div className="flex items-stretch gap-2">
                <span className="shrink-0 text-xs text-muted min-w-[2rem]">HDD</span>
                <div className="flex flex-1 items-center gap-1.5">
                  <Icon name="arrow_upward" className="h-3 w-3 shrink-0 text-cyan-600 dark:text-cyan-400" />
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-cyan-500/20">
                    <div
                      className="h-full rounded-full bg-cyan-500 transition-all duration-500"
                      style={{ width: `${Math.min(100, Math.max(0, agent.heartbeatMetrics.diskReadPercent ?? 0))}%` }}
                    />
                  </div>
                  <span className="shrink-0 text-[10px] font-medium tabular-nums text-cyan-600 dark:text-cyan-400">
                    {agent.heartbeatMetrics.diskReadPercent != null ? `${Math.round(agent.heartbeatMetrics.diskReadPercent)}%` : '—'}
                  </span>
                </div>
                <div className="flex flex-1 items-center gap-1.5">
                  <Icon name="arrow_downward" className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-amber-500/20">
                    <div
                      className="h-full rounded-full bg-amber-500 transition-all duration-500"
                      style={{ width: `${Math.min(100, Math.max(0, agent.heartbeatMetrics.diskWritePercent ?? 0))}%` }}
                    />
                  </div>
                  <span className="shrink-0 text-[10px] font-medium tabular-nums text-amber-600 dark:text-amber-400">
                    {agent.heartbeatMetrics.diskWritePercent != null ? `${Math.round(agent.heartbeatMetrics.diskWritePercent)}%` : '—'}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      {canApprove && isZeroTouchPending && onApprove && (
        <div className="pt-1">
          <button
            type="button"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onApprove(agent);
            }}
            disabled={isApproving}
            className="inline-flex items-center gap-1 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning transition-colors hover:bg-warning/20 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Icon name="verified_user" className="h-3.5 w-3.5" />
            {isApproving ? 'Aprovando...' : 'Aprovar'}
          </button>
        </div>
      )}
    </div>
  );
}
