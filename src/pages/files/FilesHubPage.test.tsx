import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FilesHubPage from './FilesHubPage';

// A página busca tudo pela camada @/api/files. Mockar essa camada é suficiente:
// não há contexto de auth no caminho de render da aba Arquivos.
const mocks = vi.hoisted(() => ({
  files: [
    {
      id: 'f1',
      name: 'Relatório Mensal',
      fileName: 'relatorio.pdf',
      description: 'Fechamento do mês',
      sizeBytes: 2048,
      downloadCount: 3,
      scope: 0,
      visibility: 2,
      folderPath: '/',
      clientName: null,
      siteName: null,
    },
    {
      id: 'f2',
      name: 'Backup',
      fileName: 'backup.zip',
      description: null,
      sizeBytes: 4096,
      downloadCount: 0,
      scope: 0,
      visibility: 0,
      folderPath: '/',
      clientName: null,
      siteName: null,
    },
  ],
  folders: [
    {
      id: 'd1',
      name: 'Documentos',
      path: '/Documentos',
      description: null,
      scope: 0,
      visibility: 2,
      fileCount: 2,
      subfolderCount: 0,
      parentPath: '/',
      isVirtual: false,
      clientId: null,
      siteId: null,
      clientName: null,
      siteName: null,
    },
  ],
}));

vi.mock('@/api/files', () => ({
  listManagedFiles: vi.fn(async () => ({ items: mocks.files, totalCount: mocks.files.length })),
  listManagedFolders: vi.fn(async () => mocks.folders),
  getFileHubStats: vi.fn(async () => ({ totalFiles: 2, totalBytes: 6144, publicFiles: 1 })),
  listShareLinks: vi.fn(async () => []),
  listUploadLinks: vi.fn(async () => []),
  listFileAccessLogs: vi.fn(async () => []),
  createManagedFolder: vi.fn(),
  createShareLink: vi.fn(),
  createUploadLink: vi.fn(),
  deleteManagedFile: vi.fn(),
  deleteManagedFolder: vi.fn(),
  getManagedFileDownloadUrl: vi.fn(),
  revokeShareLink: vi.fn(),
  revokeUploadLink: vi.fn(),
  updateManagedFile: vi.fn(),
  updateManagedFolder: vi.fn(),
  uploadManagedFile: vi.fn(),
}));

vi.mock('@/api/tickets', () => ({ ticketsApi: { list: vi.fn(async () => []) } }));
vi.mock('@/api/client', () => ({ api: { get: vi.fn(async () => []) } }));
vi.mock('@/pages/public/PublicPortalLayout', () => ({
  formatBytes: (n: number) => `${n} B`,
}));

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <FilesHubPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('FilesHubPage — modo de exibição', () => {
  it('começa em Lista e mostra a TABELA original com todas as colunas', async () => {
    renderPage();
    const selector = (await screen.findByLabelText('Modo de exibição')) as HTMLSelectElement;
    expect(selector.value).toBe('list');
    expect(screen.getByText('Arquivo / Pasta')).toBeTruthy();
    expect(screen.getByText('Escopo')).toBeTruthy();
    expect(screen.getByText('Visibilidade')).toBeTruthy();
    expect(screen.getByText('Tamanho / Itens')).toBeTruthy();
    expect(screen.getByText('Downloads')).toBeTruthy();
    expect(screen.getByText('Ações')).toBeTruthy();
    expect(await screen.findByText('Relatório Mensal')).toBeTruthy();
  });

  it('usa o fileName para escolher o ícone de cada arquivo', async () => {
    renderPage();
    expect(await screen.findByRole('img', { name: 'Documento PDF' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Arquivo compactado' })).toBeTruthy();
  });

  it('alterna para Miniaturas e mantém as MESMAS ações nos cards', async () => {
    renderPage();
    await screen.findByText('Relatório Mensal');
    const selector = screen.getByLabelText('Modo de exibição') as HTMLSelectElement;
    fireEvent.change(selector, { target: { value: 'grid' } });
    // A tabela some; os cards aparecem com os mesmos botões de ação.
    expect(screen.queryByText('Arquivo / Pasta')).toBeNull();
    expect(screen.getAllByText('Compartilhar').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Baixar').length).toBe(2);
    expect(screen.getAllByText('Excluir').length).toBeGreaterThan(0);
  });

  it('persiste o modo no localStorage e o relê ao montar', async () => {
    renderPage();
    const selector = (await screen.findByLabelText('Modo de exibição')) as HTMLSelectElement;
    fireEvent.change(selector, { target: { value: 'grid' } });
    expect(window.localStorage.getItem('discovery.files.viewMode')).toBe('grid');
    cleanup();
    renderPage();
    const again = (await screen.findByLabelText('Modo de exibição')) as HTMLSelectElement;
    expect(again.value).toBe('grid');
  });

  it('não quebra o render quando o localStorage lança (private mode)', async () => {
    const getSpy = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const setSpy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      renderPage();
      const selector = (await screen.findByLabelText('Modo de exibição')) as HTMLSelectElement;
      expect(selector.value).toBe('list');
      fireEvent.change(selector, { target: { value: 'grid' } });
      expect(selector.value).toBe('grid');
      expect(await screen.findByText('Relatório Mensal')).toBeTruthy();
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
    }
  });
});
