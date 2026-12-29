export type AgentPlatform = 'windows' | 'linux' | 'macos' | 'unknown';

export interface LinuxDistroMeta {
  id: string;
  label: string;
  shortLabel: string;
  badgeClassName: string;
}

export interface AgentPlatformInput {
  operatingSystem?: string | null;
  osVersion?: string | null;
  platform?: string | null;
  isServer?: boolean | null;
  productType?: string | null;
  machineType?: string | null;
  machineTypeOverride?: string | null;
  machineTypeSource?: 'manual' | 'auto' | string | null;
  hasGraphicalSession?: boolean | null;
  displayServer?: 'x11' | 'wayland' | string | null;
}

export interface AgentOsBadge {
  id: string;
  label: string;
  shortLabel: string;
  badgeClassName: string;
}

const WINDOWS_BADGE_META: AgentOsBadge = {
  id: 'windows',
  label: 'Windows',
  shortLabel: 'Windows',
  badgeClassName: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30',
};

const WINDOWS_SERVER_BADGE_META: AgentOsBadge = {
  id: 'windows-server',
  label: 'Windows Server',
  shortLabel: 'Win Server',
  badgeClassName: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
};

const MACOS_BADGE_META: AgentOsBadge = {
  id: 'macos',
  label: 'macOS',
  shortLabel: 'macOS',
  badgeClassName: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
};

const LINUX_SERVER_DISTRO_PATTERNS =
  /\b(proxmox|rhel|red\s*hat|centos|rocky|alma|oracle\s+linux|alpine)\b/i;

const LINUX_DESKTOP_DISTRO_PATTERNS =
  /\b(zorin|pop!?(?:_|\s)?os|elementary|mint|kubuntu|xubuntu|lubuntu|manjaro|deepin|endeavouros|garuda|nobara|bazzite|cachyos|solus|kde\s+neon)\b/i;

function isWindowsServerText(os: string | null | undefined): boolean {
  if (!os) return false;
  const normalized = os
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/windowsserver/g, 'windows server')
    .replace(/\s+/g, ' ')
    .trim();
  return /^windows server\b/.test(normalized);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripLeadingOsPrefix(os: string, badge: AgentOsBadge): string {
  const candidates = [badge.label, badge.shortLabel];
  if (badge.id === 'windows-server') {
    candidates.push('Windows Server', 'Windows');
  } else if (badge.id === 'linux') {
    candidates.push('GNU/Linux', 'Linux');
  } else if (badge.id === 'macos') {
    candidates.push('Mac OS X', 'OS X', 'macOS');
  }

  // Mais longos primeiro para remover "Zorin OS" antes de "Zorin",
  // e "Windows Server" antes de "Windows".
  const uniqueSorted = Array.from(new Set(candidates.map((c) => c.trim()).filter(Boolean))).sort(
    (a, b) => b.length - a.length,
  );

  for (const prefix of uniqueSorted) {
    const regex = new RegExp(`^${escapeRegExp(prefix)}(?:\\s+(?:gnu\\/linux|linux))?(?:\\s*[-:/·—]\\s*|\\s+|$)`, 'i');
    if (regex.test(os)) {
      return os.replace(regex, '').trim();
    }
  }
  return os;
}

const LINUX_DISTRO_PATTERNS: Array<{ pattern: RegExp; meta: LinuxDistroMeta }> = [
  // Derivadas Ubuntu/Debian vêm ANTES de ubuntu/debian genéricos para não
  // serem engolidas quando o texto de OS inclui a base (ex.: "Pop!_OS (Ubuntu)").
  {
    pattern: /zorin/i,
    meta: {
      id: 'zorin',
      label: 'Zorin OS',
      shortLabel: 'Zorin',
      badgeClassName: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
    },
  },
  {
    pattern: /pop!?(?:_|\s)?os/i,
    meta: {
      id: 'popos',
      label: 'Pop!_OS',
      shortLabel: 'Pop!_OS',
      badgeClassName: 'bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-500/30',
    },
  },
  {
    pattern: /elementary/i,
    meta: {
      id: 'elementary',
      label: 'elementary OS',
      shortLabel: 'elementary',
      badgeClassName: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30',
    },
  },
  {
    pattern: /\bmint\b/i,
    meta: {
      id: 'mint',
      label: 'Linux Mint',
      shortLabel: 'Mint',
      badgeClassName: 'bg-green-500/15 text-green-600 dark:text-green-400 border-green-500/30',
    },
  },
  {
    pattern: /\bkali\b/i,
    meta: {
      id: 'kali',
      label: 'Kali Linux',
      shortLabel: 'Kali',
      badgeClassName: 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30',
    },
  },
  {
    pattern: /\bkubuntu\b/i,
    meta: {
      id: 'kubuntu',
      label: 'Kubuntu',
      shortLabel: 'Kubuntu',
      badgeClassName: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30',
    },
  },
  {
    pattern: /\bxubuntu\b/i,
    meta: {
      id: 'xubuntu',
      label: 'Xubuntu',
      shortLabel: 'Xubuntu',
      badgeClassName: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
    },
  },
  {
    pattern: /\blubuntu\b/i,
    meta: {
      id: 'lubuntu',
      label: 'Lubuntu',
      shortLabel: 'Lubuntu',
      badgeClassName: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/30',
    },
  },
  {
    pattern: /\braspbian\b/i,
    meta: {
      id: 'raspbian',
      label: 'Raspbian',
      shortLabel: 'Raspbian',
      badgeClassName: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
    },
  },
  {
    pattern: /\barmbian\b/i,
    meta: {
      id: 'armbian',
      label: 'Armbian',
      shortLabel: 'Armbian',
      badgeClassName: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30',
    },
  },
  {
    pattern: /\bproxmox\b/i,
    meta: {
      id: 'proxmox',
      label: 'Proxmox',
      shortLabel: 'Proxmox',
      badgeClassName: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
    },
  },
  {
    pattern: /ubuntu/i,
    meta: {
      id: 'ubuntu',
      label: 'Ubuntu',
      shortLabel: 'Ubuntu',
      badgeClassName: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
    },
  },
  {
    pattern: /debian/i,
    meta: {
      id: 'debian',
      label: 'Debian',
      shortLabel: 'Debian',
      badgeClassName: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30',
    },
  },
  {
    pattern: /rocky/i,
    meta: {
      id: 'rocky',
      label: 'Rocky Linux',
      shortLabel: 'Rocky',
      badgeClassName: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    },
  },
  {
    pattern: /alma/i,
    meta: {
      id: 'alma',
      label: 'AlmaLinux',
      shortLabel: 'Alma',
      badgeClassName: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/30',
    },
  },
  {
    pattern: /rhel|red\s*hat/i,
    meta: {
      id: 'rhel',
      label: 'Red Hat Enterprise Linux',
      shortLabel: 'RHEL',
      badgeClassName: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
    },
  },
  {
    pattern: /centos/i,
    meta: {
      id: 'centos',
      label: 'CentOS',
      shortLabel: 'CentOS',
      badgeClassName: 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30',
    },
  },
  {
    pattern: /fedora/i,
    meta: {
      id: 'fedora',
      label: 'Fedora',
      shortLabel: 'Fedora',
      badgeClassName: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30',
    },
  },
  {
    pattern: /suse|opensuse/i,
    meta: {
      id: 'suse',
      label: 'SUSE Linux',
      shortLabel: 'SUSE',
      badgeClassName: 'bg-lime-500/15 text-lime-700 dark:text-lime-400 border-lime-500/30',
    },
  },
  {
    pattern: /manjaro/i,
    meta: {
      id: 'manjaro',
      label: 'Manjaro',
      shortLabel: 'Manjaro',
      badgeClassName: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    },
  },
  {
    pattern: /\barch(\s+linux)?\b/i,
    meta: {
      id: 'arch',
      label: 'Arch Linux',
      shortLabel: 'Arch',
      badgeClassName: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
    },
  },
  {
    pattern: /alpine/i,
    meta: {
      id: 'alpine',
      label: 'Alpine Linux',
      shortLabel: 'Alpine',
      badgeClassName: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30',
    },
  },
  {
    pattern: /oracle\s+linux/i,
    meta: {
      id: 'oracle',
      label: 'Oracle Linux',
      shortLabel: 'Oracle',
      badgeClassName: 'bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30',
    },
  },
  {
    pattern: /nixos/i,
    meta: {
      id: 'nixos',
      label: 'NixOS',
      shortLabel: 'NixOS',
      badgeClassName: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30',
    },
  },
  {
    pattern: /gentoo/i,
    meta: {
      id: 'gentoo',
      label: 'Gentoo',
      shortLabel: 'Gentoo',
      badgeClassName: 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30',
    },
  },
  {
    pattern: /deepin|endeavouros|garuda|nobara|bazzite|cachyos|solus|\bvoid\s+linux\b|parrot|kde\s+neon|slackware|mageia/i,
    meta: {
      id: 'linux',
      label: 'Linux',
      shortLabel: 'Linux',
      badgeClassName: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
    },
  },
];

const DEFAULT_LINUX_META: LinuxDistroMeta = {
  id: 'linux',
  label: 'Linux',
  shortLabel: 'Linux',
  badgeClassName: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
};

export function getAgentPlatform(agent?: AgentPlatformInput | null): AgentPlatform {
  if (!agent) return 'unknown';

  const explicit = (agent.platform ?? '').trim().toLowerCase();
  if (explicit === 'linux') return 'linux';
  if (explicit === 'windows') return 'windows';
  if (explicit === 'macos' || explicit === 'darwin') return 'macos';

  const os = (agent.operatingSystem ?? '').trim().toLowerCase();
  if (!os) return 'unknown';

  if (os.includes('windows')) return 'windows';
  if (os.includes('mac') || os.includes('darwin')) return 'macos';
  if (
    os.includes('linux') ||
    LINUX_DISTRO_PATTERNS.some((entry) => entry.pattern.test(os))
  ) {
    return 'linux';
  }
  return 'unknown';
}

export function isLinuxAgent(agent?: AgentPlatformInput | null): boolean {
  return getAgentPlatform(agent) === 'linux';
}

export function isWindowsAgent(agent?: AgentPlatformInput | null): boolean {
  return getAgentPlatform(agent) === 'windows';
}

export function agentSupportsRemoteScreen(agent?: AgentPlatformInput | null): boolean {
  return !isLinuxAgent(agent) || Boolean(agent?.hasGraphicalSession);
}

export function formatDisplayServerLabel(displayServer?: string | null): string | null {
  const trimmed = displayServer?.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'wayland') return 'Wayland';
  if (lower === 'x11') return 'X11';
  return trimmed;
}

export function getLinuxDistroMeta(agent?: AgentPlatformInput | null): LinuxDistroMeta | null {
  if (!isLinuxAgent(agent)) return null;
  const os = (agent?.operatingSystem ?? '').trim();
  const matched = LINUX_DISTRO_PATTERNS.find((entry) => entry.pattern.test(os));
  return matched ? matched.meta : DEFAULT_LINUX_META;
}

/**
 * Decide se um agente Linux é servidor ou desktop/estação.
 *
 * Precedência:
 * 1. `isServer` explícito (campo dedicado do inventário).
 * 2. `machineType` explícito (`server` vs `desktop`/`notebook`/`tablet`).
 * 3. Sessão gráfica reportada (`hasGraphicalSession` / `displayServer`).
 * 4. Heurística pelo nome da distro/SO (fallback quando nada acima veio).
 */
export function isAgentLinuxServer(agent?: AgentPlatformInput | null): boolean {
  if (!isLinuxAgent(agent)) return false;

  const override = agent?.machineTypeOverride?.trim().toLowerCase();
  if (override) return override === 'server';

  const machineType = agent?.machineType?.trim().toLowerCase();
  if (machineType === 'server') return true;
  if (machineType === 'desktop' || machineType === 'notebook' || machineType === 'tablet') {
    return false;
  }

  if (typeof agent?.isServer === 'boolean') return agent.isServer;

  if (agent?.hasGraphicalSession === true || Boolean(agent?.displayServer?.trim())) {
    return false;
  }

  const os = (agent?.operatingSystem ?? '').trim();
  if (os) {
    if (/\bserver\b/i.test(os) || LINUX_SERVER_DISTRO_PATTERNS.test(os)) return true;
    if (LINUX_DESKTOP_DISTRO_PATTERNS.test(os)) return false;
  }

  // Fallback: quando não estiver claro, assume desktop por padrão.
  return false;
}

/**
 * Badge unificado de SO para exibição em cards, tabela e cabeçalho do detalhe.
 * Cobre distros Linux, Windows, Windows Server e macOS.
 */
export function getAgentOsBadge(agent?: AgentPlatformInput | null): AgentOsBadge | null {
  const platform = getAgentPlatform(agent);
  if (platform === 'linux') return getLinuxDistroMeta(agent);
  if (platform === 'macos') return MACOS_BADGE_META;
  if (platform === 'windows') {
    const productType = agent?.productType?.trim();
    const hasManualOverride =
      agent?.machineTypeSource === 'manual' || Boolean(agent?.machineTypeOverride?.trim());
    const isWinServer =
      productType === '2' || productType === '3'
        ? true
        : productType === '1'
          ? false
          : !hasManualOverride && typeof agent?.isServer === 'boolean'
            ? agent.isServer
            : isWindowsServerText(agent?.operatingSystem);
    return isWinServer ? WINDOWS_SERVER_BADGE_META : WINDOWS_BADGE_META;
  }
  return null;
}

/** Texto completo original do SO + versão (para tooltips/acessibilidade). */
export function formatAgentFullOsText(agent?: AgentPlatformInput | null): string {
  const os = agent?.operatingSystem?.trim();
  const ver = agent?.osVersion?.trim();
  if (os && ver) return `${os} · ${ver}`;
  return os || ver || '—';
}

/**
 * Texto complementar exibido AO LADO do badge de SO, sem duplicar o nome já
 * presente no próprio badge (ex.: `[Ubuntu] 24.04`, `[Zorin] 18`,
 * `[Windows] 11 Pro · 10.0 (26H2)`, `[Win Server] 2022 Standard · 10.0`).
 */
export function formatAgentOsDetail(
  agent?: AgentPlatformInput | null,
  badge: AgentOsBadge | null = getAgentOsBadge(agent),
): string {
  const rawOs = agent?.operatingSystem?.trim() ?? '';
  const rawVer = agent?.osVersion?.trim() ?? '';

  if (!badge) {
    return formatAgentFullOsText(agent);
  }

  const remainder = rawOs ? stripLeadingOsPrefix(rawOs, badge) : '';
  if (remainder && rawVer) {
    // Evita repetir versão quando o nome do SO já a contém (ex.: "24.04 LTS" + "24.04").
    if (remainder.toLowerCase().includes(rawVer.toLowerCase())) return remainder;
    return `${remainder} · ${rawVer}`;
  }
  return remainder || rawVer;
}

export interface LinuxInstallOneLinerOptions {
  /** Quando `true`, prefixa `bash` com `sudo`. Padrão: `false` (como root, compatível com Debian/Proxmox minimal). */
  useSudo?: boolean;
}

export function buildLinuxInstallOneLiner(
  serverUrl: string,
  rawTokenOrEnrollment: string,
  options?: LinuxInstallOneLinerOptions,
): string {
  const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
  const cleanValue = rawTokenOrEnrollment.trim();
  const runner = options?.useSudo ? 'sudo bash' : 'bash';
  if (!cleanValue) {
    return `curl -fsSL ${cleanUrl}/api/v1/agent-install/install.sh | ${runner} -s -- --auto-provisioning`;
  }
  const flag = cleanValue.includes('@') ? '--enrollment' : '--token';
  const safeVal = cleanValue.replace(/'/g, "'\\''");
  return `curl -fsSL ${cleanUrl}/api/v1/agent-install/install.sh | ${runner} -s -- ${flag}='${safeVal}'`;
}
