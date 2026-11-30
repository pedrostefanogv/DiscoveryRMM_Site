import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * task-29: a query de /files/logs precisa montar managedFileId/limit corretamente
 * E continuar retrocompatível com quem chama sem parâmetro (a aba "Auditoria")
 * ou com a assinatura antiga (string = eventType).
 */
const apiGet = vi.hoisted(() => vi.fn(async () => []));

vi.mock('./client', () => ({
  api: { get: apiGet, post: vi.fn(), patch: vi.fn(), del: vi.fn() },
  API_VERSION_PREFIX: '/api/v1',
  API_BASE_URL: '',
}));

import { listFileAccessLogs } from './files';

function lastUrl(): string {
  const calls = apiGet.mock.calls as unknown as string[][];
  return calls[calls.length - 1][0];
}

beforeEach(() => {
  apiGet.mockClear();
});

describe('listFileAccessLogs — montagem da query', () => {
  it('sem parametros nao adiciona query string (retrocompatibilidade)', async () => {
    await listFileAccessLogs();
    expect(lastUrl()).toBe('/api/v1/files/logs');
  });

  it('aceita a assinatura ANTIGA (string = eventType)', async () => {
    await listFileAccessLogs('public_download');
    expect(lastUrl()).toBe('/api/v1/files/logs?eventType=public_download');
  });

  it('monta managedFileId e limit juntos', async () => {
    await listFileAccessLogs({ managedFileId: 'f1', limit: 200 });
    const url = lastUrl();
    expect(url).toContain('managedFileId=f1');
    expect(url).toContain('limit=200');
  });

  it('escapa valores na query', async () => {
    await listFileAccessLogs({ eventType: 'a b&c', managedFileId: 'x/y' });
    const url = lastUrl();
    expect(url).toContain('eventType=a+b%26c');
    expect(url).toContain('managedFileId=x%2Fy');
  });

  it('ignora limite invalido (NaN, 0, negativo) em vez de enviar lixo', async () => {
    await listFileAccessLogs({ managedFileId: 'f1', limit: Number.NaN });
    expect(lastUrl()).toBe('/api/v1/files/logs?managedFileId=f1');

    await listFileAccessLogs({ managedFileId: 'f1', limit: 0 });
    expect(lastUrl()).toBe('/api/v1/files/logs?managedFileId=f1');

    await listFileAccessLogs({ managedFileId: 'f1', limit: -5 });
    expect(lastUrl()).toBe('/api/v1/files/logs?managedFileId=f1');
  });

  it('arredonda limite fracionario para baixo', async () => {
    await listFileAccessLogs({ limit: 10.9 });
    expect(lastUrl()).toBe('/api/v1/files/logs?limit=10');
  });
});
