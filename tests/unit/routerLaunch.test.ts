import { describe, expect, it } from 'vitest';
import {
  buildDrouterFileContent,
  buildDrouterFileName,
  buildRouterUri,
  resolveApiBaseUrl,
} from '../../src/modules/remote-proxy/routerLaunch';

describe('routerLaunch helpers', () => {
  it('resolveApiBaseUrl normaliza URLs absolutas e relativas', () => {
    expect(resolveApiBaseUrl('https://api.exemplo.com/', 'https://app.exemplo.com')).toBe('https://api.exemplo.com');
    expect(resolveApiBaseUrl('', 'https://app.exemplo.com/')).toBe('https://app.exemplo.com');
    expect(resolveApiBaseUrl('/backend', 'https://app.exemplo.com')).toBe('https://app.exemplo.com/backend');
  });

  it('buildRouterUri gera URI discovery-router:// com ticket opaco sem JWT', () => {
    const uri = buildRouterUri('https://api.exemplo.com/', 'tkt_abc123', 'SRV-PROXMOX');
    expect(uri.startsWith('discovery-router://connect?')).toBe(true);
    const parsed = new URL(uri);
    expect(parsed.searchParams.get('api')).toBe('https://api.exemplo.com');
    expect(parsed.searchParams.get('ticket')).toBe('tkt_abc123');
    expect(parsed.searchParams.get('hostname')).toBe('SRV-PROXMOX');
  });

  it('buildDrouterFileContent gera JSON v1 valido', () => {
    const raw = buildDrouterFileContent('https://api.exemplo.com/', 'tkt_xyz', 'GW-01');
    const parsed = JSON.parse(raw);
    expect(parsed).toEqual({
      version: 1,
      apiBaseUrl: 'https://api.exemplo.com',
      ticket: 'tkt_xyz',
      hostname: 'GW-01',
    });
  });

  it('buildDrouterFileName sanitiza o hostname', () => {
    expect(buildDrouterFileName('SRV /Matriz 01')).toBe('discovery-router-SRV-Matriz-01.drouter');
    expect(buildDrouterFileName('')).toBe('discovery-router-agent.drouter');
  });
});
