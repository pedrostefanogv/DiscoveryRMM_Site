import { afterEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

import { deployTokensApi, normalizeDeployTokenDelivery } from './deploy-tokens';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers({ 'content-type': 'application/json' }),
    blob: async () => new Blob([]),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

const DEFAULTS = {
  channel: 'online',
  installDir: '',
  downloadTimeoutSec: 600,
  installTimeoutSec: 1800,
  retryCount: 3,
  retryIntervalSec: 10,
  verboseLog: false,
};

const LIMITS = {
  channel: { values: ['online', 'offline'] },
  downloadTimeoutSec: { min: 30, max: 3600 },
  installTimeoutSec: { min: 60, max: 7200 },
  retryCount: { min: 0, max: 20 },
  retryIntervalSec: { min: 1, max: 300 },
};

const DELIVERY = {
  tokenId: 't1',
  serverUrl: 'https://rmm.example.com',
  instanceId: 'instance-1',
  enrollmentCode: 'tok@https://rmm.example.com',
  fileContent: 'tok@https://rmm.example.com\r\n',
  fileName: 'discovery-agent.dagent',
  deepLink: 'discovery-agent://enroll?v=1&code=tok',
  installCommand: 'irm https://rmm.example.com/api/v1/agent-install/install.ps1 | iex',
  scriptContent: 'param([switch]$UseDefaults)',
  scriptSha256: 'a'.repeat(64),
  defaults: DEFAULTS,
  limits: LIMITS,
};

describe('deploy-tokens delivery', () => {
  afterEach(() => {
    fetchMock.mockReset();
  });

  it('faz POST /deploy-tokens/{id}/delivery com rawToken e settings e normaliza a resposta', async () => {
    fetchMock.mockResolvedValue(jsonResponse(DELIVERY));
    const settings = { ...DEFAULTS, channel: 'offline' as const, downloadTimeoutSec: 900 };

    const result = await deployTokensApi.deliver('id-1', { rawToken: 'tok', settings });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/deploy-tokens/id-1/delivery');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ rawToken: 'tok', settings });
    expect(result.installCommand).toBe(DELIVERY.installCommand);
    expect(result.defaults).toEqual(DEFAULTS);
    expect(result.limits.downloadTimeoutSec).toEqual({ min: 30, max: 3600 });
  });

  it('primeira entrega omite settings para a API aplicar os padrões', async () => {
    fetchMock.mockResolvedValue(jsonResponse(DELIVERY));
    await deployTokensApi.deliver('id-1', { rawToken: 'tok' });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ rawToken: 'tok' });
  });

  it('normaliza resposta mínima com defaults e limites de fallback', () => {
    const result = normalizeDeployTokenDelivery({ tokenId: 'x' });
    expect(result.tokenId).toBe('x');
    expect(result.fileName).toBe('discovery-agent.dagent');
    expect(result.defaults).toEqual(DEFAULTS);
    expect(result.limits.channel.values).toEqual(['online', 'offline']);
    expect(result.limits.downloadTimeoutSec).toEqual({ min: 30, max: 3600 });
  });

  it('aceita limites numéricos como texto e descarta canais inválidos', () => {
    const result = normalizeDeployTokenDelivery({
      defaults: { channel: 'offline', downloadTimeoutSec: '120' },
      limits: {
        channel: { values: ['offline', 'x'] },
        downloadTimeoutSec: { min: '15', max: '120' },
      },
    });
    expect(result.defaults.channel).toBe('offline');
    expect(result.defaults.downloadTimeoutSec).toBe(120);
    expect(result.limits.channel.values).toEqual(['offline']);
    expect(result.limits.downloadTimeoutSec).toEqual({ min: 15, max: 120 });
  });

  it('propaga 401 como ApiError com status', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ message: 'Token inválido' }, 401));
    await expect(deployTokensApi.deliver('id-1', { rawToken: 'bad' })).rejects.toMatchObject({
      status: 401,
      message: 'Token inválido',
    });
  });

  it('probeGenericInstaller preserva o corpo JSON de erro 503 antes de cancelar o stream', async () => {
    let bodyCancelled = false;
    const cancel = vi.fn(async () => {
      bodyCancelled = true;
    });
    fetchMock.mockResolvedValue({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      headers: new Headers({ 'content-type': 'application/json' }),
      body: { cancel },
      json: async () => {
        if (bodyCancelled) throw new TypeError('Body has already been cancelled');
        return { message: 'Build NSIS em andamento, tente em instantes.' };
      },
      text: async () => {
        if (bodyCancelled) throw new TypeError('Body has already been cancelled');
        return JSON.stringify({ message: 'Build NSIS em andamento, tente em instantes.' });
      },
    } as unknown as Response);

    await expect(deployTokensApi.probeGenericInstaller()).rejects.toMatchObject({
      status: 503,
      message: 'Build NSIS em andamento, tente em instantes.',
    });
    expect(cancel).not.toHaveBeenCalled();
  });

  it('probeGenericInstaller cancela o stream quando a resposta é 200 OK', async () => {
    const cancel = vi.fn(async () => undefined);
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers({ 'content-type': 'application/octet-stream' }),
      body: { cancel },
    } as unknown as Response);

    await expect(deployTokensApi.probeGenericInstaller()).resolves.toBeUndefined();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('sendEmail faz POST /deploy-tokens/{id}/send-email com recipients e opções', async () => {
    const responseBody = {
      totalRequested: 2,
      sentCount: 2,
      filedropCount: 0,
      failedCount: 0,
      allSucceeded: true,
      message: 'Convite enviado por e-mail para 2 destinatário(s).',
      results: [
        {
          recipientEmail: 'a@empresa.com',
          sent: true,
          transport: 'smtp',
          messageId: 'm1',
          fallbackReason: null,
          error: null,
          message: 'Convite enviado por e-mail para a@empresa.com.',
        },
        {
          recipientEmail: 'b@empresa.com',
          sent: true,
          transport: 'smtp',
          messageId: 'm2',
          fallbackReason: null,
          error: null,
          message: 'Convite enviado por e-mail para b@empresa.com.',
        },
      ],
    };
    fetchMock.mockResolvedValue(jsonResponse(responseBody));

    const result = await deployTokensApi.sendEmail('id-1', {
      rawToken: 'tok',
      recipients: ['a@empresa.com', 'b@empresa.com'],
      attachDagentFile: true,
      includeDeepLink: true,
      includeInstallCommand: false,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/deploy-tokens/id-1/send-email');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      rawToken: 'tok',
      recipients: ['a@empresa.com', 'b@empresa.com'],
      attachDagentFile: true,
      includeDeepLink: true,
      includeInstallCommand: false,
    });
    expect(result.sentCount).toBe(2);
    expect(result.allSucceeded).toBe(true);
  });
});
