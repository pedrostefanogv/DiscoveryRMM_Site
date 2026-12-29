import type { ReactNode } from 'react';
import { Icon, type MaterialSymbolName } from '@/components/ui';

export interface RemoteAccessMode {
  tab: string;
  label: string;
  icon: MaterialSymbolName;
  separatorBefore?: boolean;
}

/**
 * Fonte única das abas/modos disponíveis no submenu "Acesso remoto".
 * Alinhado às abas reais de RemoteSession.tsx e às capacidades suportadas no
 * agente Go (Linux recusa rdp/registry; Linux headless oculta screen).
 */
export function getRemoteAccessModes(options: {
  isLinux: boolean;
  supportsScreen: boolean;
}): RemoteAccessMode[] {
  const { isLinux, supportsScreen } = options;
  const modes: RemoteAccessMode[] = [];

  if (supportsScreen) {
    modes.push({ tab: 'screen', label: 'Tela (Desktop)', icon: 'desktop_windows' });
  }
  modes.push({ tab: 'terminal', label: 'Terminal', icon: 'terminal' });
  modes.push({ tab: 'files', label: 'Arquivos', icon: 'folder' });
  if (!isLinux) {
    modes.push({ tab: 'rdp', label: 'RDP', icon: 'important_devices' });
  }
  modes.push({ tab: 'processes', label: 'Processos', icon: 'monitoring', separatorBefore: true });
  modes.push({ tab: 'services', label: 'Serviços', icon: 'settings' });
  if (!isLinux) {
    modes.push({ tab: 'registry', label: 'Registro', icon: 'key' });
  }
  modes.push({ tab: 'proxy', label: 'Proxy', icon: 'link', separatorBefore: true });

  return modes;
}

/** Ícone padronizado para o gatilho principal de Acesso remoto (Windows e Linux). */
export const REMOTE_ACCESS_MENU_ICON: MaterialSymbolName = 'desktop_windows';

export function remoteAccessModeIcon(mode: RemoteAccessMode, className = 'h-4 w-4'): ReactNode {
  return <Icon name={mode.icon} className={className} />;
}
