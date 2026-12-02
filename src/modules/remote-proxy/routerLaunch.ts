export interface RouterBootstrapPayload {
  version: number;
  apiBaseUrl: string;
  ticket: string;
  hostname?: string;
}

export function resolveApiBaseUrl(configuredBase?: string, origin?: string): string {
  const raw = (configuredBase ?? '').trim().replace(/\/+$/, '');
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    return raw;
  }
  const fallbackOrigin = (origin ?? (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '');
  if (!raw || raw === '/') return fallbackOrigin;
  return `${fallbackOrigin}${raw.startsWith('/') ? '' : '/'}${raw}`;
}

export function buildRouterUri(apiBaseUrl: string, ticket: string, hostname?: string): string {
  const params = new URLSearchParams();
  params.set('api', apiBaseUrl.replace(/\/+$/, ''));
  params.set('ticket', ticket);
  if (hostname?.trim()) {
    params.set('hostname', hostname.trim());
  }
  return `discovery-router://connect?${params.toString()}`;
}

export function buildDrouterFileContent(apiBaseUrl: string, ticket: string, hostname?: string): string {
  const payload: RouterBootstrapPayload = {
    version: 1,
    apiBaseUrl: apiBaseUrl.replace(/\/+$/, ''),
    ticket,
    ...(hostname?.trim() ? { hostname: hostname.trim() } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

export function buildDrouterFileName(hostname?: string): string {
  const safe = (hostname ?? 'agent')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'agent';
  return `discovery-router-${safe}.drouter`;
}
