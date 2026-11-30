import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * task-29/task-32: a query de /files/logs precisa montar os filtros corretamente
 * E continuar retrocompatível com quem chama sem parâmetro (a aba "Auditoria")
 * ou com a assinatura antiga (string = eventType).
 */
const apiGet = vi.hoisted(() => vi.fn(async () => []));
const apiPatch = vi.hoisted(() => vi.fn(async () => ({})));

vi.mock('./client', () => ({
  api: { get: apiGet, post: vi.fn(), patch: apiPatch, del: vi.fn() },
  API_VERSION_PREFIX: '/api/v1',
  API_BASE_URL: '',
}));

import { listFileAccessLogs, updateShareLink, updateUploadLink } from './files';

function lastUrl(): string {
  const calls = apiGet.mock.calls as unknown as string[][];
  return calls[calls.length - 1][0];
}

beforeEach(() => {
  apiGet.mockClear();
  apiPatch.mockClear();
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

  it('monta shareLinkId e uploadLinkId (task-32)', async () => {
    await listFileAccessLogs({ shareLinkId: 's1', limit: 200 });
    expect(lastUrl()).toContain('shareLinkId=s1');

    await listFileAccessLogs({ uploadLinkId: 'u1', limit: 200 });
    expect(lastUrl()).toContain('uploadLinkId=u1');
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

/**
 * task-32: editar/desativar links. O backend (task-31) pode ainda não existir —
 * o erro 404/405 tem de virar uma mensagem ACIONÁVEL, não "Erro HTTP 404".
 */
describe('updateShareLink / updateUploadLink', () => {
  it('faz PATCH no endpoint certo do share', async () => {
    await updateShareLink('s1', { title: 'Novo título' });
    // apiRequest já desserializa o body antes de chamar api.patch (ver files.ts).
    const [url, body] = apiPatch.mock.calls[0] as unknown as [string, unknown];
    expect(url).toBe('/api/v1/files/share-links/s1');
    expect(body).toEqual({ title: 'Novo título' });
  });

  it('faz PATCH no endpoint certo do upload', async () => {
    await updateUploadLink('u1', { isActive: false });
    const [url] = apiPatch.mock.calls[0] as unknown as [string];
    expect(url).toBe('/api/v1/files/upload-links/u1');
  });

  it('traduz 404 numa mensagem acionavel (endpoint ainda nao existe)', async () => {
    apiPatch.mockRejectedValueOnce(new Error('Erro HTTP 404'));
    await expect(updateShareLink('s1', { title: 'x' })).rejects.toThrow(/ainda não está disponível no servidor/i);
  });

  it('traduz 405 (method not allowed) tambem', async () => {
    apiPatch.mockRejectedValueOnce(new Error('Erro HTTP 405'));
    await expect(updateUploadLink('u1', { title: 'x' })).rejects.toThrow(/ainda não está disponível/i);
  });

  it('NAO mascara outros erros (ex.: validacao/permissao)', async () => {
    apiPatch.mockRejectedValueOnce(new Error('Título é obrigatório'));
    await expect(updateShareLink('s1', {})).rejects.toThrow('Título é obrigatório');
  });
});
