import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FilesHubPage, { accessLogEventLabel, fileSourceLabel } from './FilesHubPage';

/**
 * Alguns testes mutam campos do DTO (source, sourceUploadLinkId). Sem tipar
 * explicitamente, o TS infere a união dos literais e recusa a atribuição.
 */
interface MockFile {
  id: string;
  name: string;
  fileName: string;
  description: string | null;
  sizeBytes: number;
  downloadCount: number;
  scope: number;
  visibility: number;
  folderPath: string;
  clientName: string | null;
  siteName: string | null;
  source?: number;
  sourceUploadLinkId?: string | null;
}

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
  ] as MockFile[],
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
  auditLogs: [] as Array<Record<string, unknown>>,
}));

// Importado depois do vi.mock (que é hoisted): permite asseverar as chamadas reais.
import * as filesApi from '@/api/files';

vi.mock('@/api/files', () => ({
  listManagedFiles: vi.fn(async () => ({ items: mocks.files, totalCount: mocks.files.length })),
  listManagedFolders: vi.fn(async () => mocks.folders),
  getFileHubStats: vi.fn(async () => ({ totalFiles: 2, totalBytes: 6144, publicFiles: 1 })),
  listShareLinks: vi.fn(async () => []),
  listUploadLinks: vi.fn(async () => []),
  listFileAccessLogs: vi.fn(async () => mocks.auditLogs),
  createManagedFolder: vi.fn(),
  createShareLink: vi.fn(),
  createUploadLink: vi.fn(),
  deleteManagedFile: vi.fn(async () => undefined),
  deleteManagedFolder: vi.fn(),
  getManagedFileDownloadUrl: vi.fn(async () => ({ downloadUrl: 'https://example.test/f1' })),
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

/** Abre o menu (kebab) do item e devolve o menuitem pelo nome. */
async function openMenuAction(itemLabel: string, action: string) {
  fireEvent.click(await screen.findByLabelText(itemLabel));
  return screen.findByRole('menuitem', { name: action });
}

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
    // A tabela some; os cards aparecem com o MESMO botão de menu por item.
    expect(screen.queryByText('Arquivo / Pasta')).toBeNull();
    expect(screen.getAllByLabelText(/^Ações de /).length).toBe(3); // 1 pasta + 2 arquivos
    // O menu do card oferece as mesmas ações do modo lista.
    const acao = await openMenuAction('Ações de Relatório Mensal', 'Compartilhar');
    expect(acao).toBeTruthy();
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

describe('FilesHubPage - clique na linha/card (task-25)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.open = vi.fn() as unknown as typeof window.open;
  });

  it('clicar na LINHA de uma pasta navega para dentro dela', async () => {
    renderPage();
    fireEvent.click(await screen.findByLabelText('Abrir pasta Documentos'));
    expect(screen.queryByLabelText('Abrir pasta Documentos')).toBeNull();
    expect(await screen.findByText('Documentos')).toBeTruthy();
  });

  it('clicar na LINHA de um arquivo dispara o download', async () => {
    renderPage();
    fireEvent.click(await screen.findByLabelText('Baixar arquivo Relatório Mensal'));
    expect(filesApi.getManagedFileDownloadUrl).toHaveBeenCalledWith('f1');
  });

  it('acionar Excluir pelo menu NAO baixa o arquivo (prova do stopPropagation)', async () => {
    renderPage();
    const acao = await openMenuAction('Ações de Relatório Mensal', 'Excluir');
    fireEvent.click(acao);
    expect(filesApi.getManagedFileDownloadUrl).not.toHaveBeenCalled();
  });

  it('acionar Compartilhar pelo menu NAO baixa o arquivo', async () => {
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Compartilhar'));
    expect(filesApi.getManagedFileDownloadUrl).not.toHaveBeenCalled();
  });

  it('acionar Baixar pelo menu baixa exatamente uma vez (sem vazar para a linha)', async () => {
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Baixar'));
    expect(filesApi.getManagedFileDownloadUrl).toHaveBeenCalledTimes(1);
  });

  it('no modo GRADE o card de arquivo baixa igual a linha', async () => {
    renderPage();
    const selector = (await screen.findByLabelText('Modo de exibição')) as HTMLSelectElement;
    fireEvent.change(selector, { target: { value: 'grid' } });
    fireEvent.click(await screen.findByLabelText('Baixar arquivo Relatório Mensal'));
    expect(filesApi.getManagedFileDownloadUrl).toHaveBeenCalledWith('f1');
  });

  it('no modo GRADE o card de pasta navega', async () => {
    renderPage();
    const selector = (await screen.findByLabelText('Modo de exibição')) as HTMLSelectElement;
    fireEvent.change(selector, { target: { value: 'grid' } });
    fireEvent.click(await screen.findByLabelText('Abrir pasta Documentos'));
    expect(screen.queryByLabelText('Abrir pasta Documentos')).toBeNull();
  });

  it('no modo GRADE acionar uma acao do menu do card NAO baixa o arquivo', async () => {
    renderPage();
    const selector = (await screen.findByLabelText('Modo de exibição')) as HTMLSelectElement;
    fireEvent.change(selector, { target: { value: 'grid' } });
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Compartilhar'));
    expect(filesApi.getManagedFileDownloadUrl).not.toHaveBeenCalled();
  });

  it('Enter na linha focada baixa o arquivo (teclado)', async () => {
    renderPage();
    const row = await screen.findByLabelText('Baixar arquivo Relatório Mensal');
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(filesApi.getManagedFileDownloadUrl).toHaveBeenCalledWith('f1');
  });
});

describe('FilesHubPage - menu e modal (task-26)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auditLogs = [];
    window.open = vi.fn() as unknown as typeof window.open;
  });

  it('a coluna Acoes tem UM botao de menu por item, nao a fileira de botoes', async () => {
    renderPage();
    await screen.findByText('Relatório Mensal');
    // 1 pasta + 2 arquivos = 3 kebabs, e nenhum botao de acao em texto solto.
    expect(screen.getAllByLabelText(/^Ações de /).length).toBe(3);
    expect(screen.queryByText('Link /download')).toBeNull();
    expect(screen.queryByText('Editar/Mover')).toBeNull();
    expect(screen.queryByText('Compartilhar')).toBeNull();
  });

  it('o menu de ARQUIVO mostra as acoes esperadas', async () => {
    renderPage();
    fireEvent.click(await screen.findByLabelText('Ações de Relatório Mensal'));
    for (const label of ['Baixar', 'Compartilhar', 'Detalhes e auditoria', 'Editar/Mover', 'Excluir']) {
      expect(screen.getByRole('menuitem', { name: label })).toBeTruthy();
    }
  });

  it('o menu de PASTA mostra as acoes esperadas', async () => {
    renderPage();
    fireEvent.click(await screen.findByLabelText('Ações de Documentos'));
    for (const label of ['Abrir', 'Copiar link /download', 'Compartilhar', 'Detalhes e auditoria', 'Editar', 'Excluir']) {
      expect(screen.getByRole('menuitem', { name: label })).toBeTruthy();
    }
  });

  it('clicar com o botao direito na LINHA abre o menu de contexto', async () => {
    renderPage();
    const row = await screen.findByLabelText('Baixar arquivo Relatório Mensal');
    fireEvent.contextMenu(row, { clientX: 120, clientY: 80 });
    expect(screen.getByRole('menuitem', { name: 'Detalhes e auditoria' })).toBeTruthy();
  });

  it('clicar com o botao direito num CARD da grade abre o menu de contexto', async () => {
    renderPage();
    const selector = (await screen.findByLabelText('Modo de exibição')) as HTMLSelectElement;
    fireEvent.change(selector, { target: { value: 'grid' } });
    const card = await screen.findByLabelText('Abrir pasta Documentos');
    fireEvent.contextMenu(card, { clientX: 200, clientY: 120 });
    expect(screen.getByRole('menuitem', { name: 'Abrir' })).toBeTruthy();
  });

  it('o menu fecha com Esc', async () => {
    renderPage();
    fireEvent.click(await screen.findByLabelText('Ações de Relatório Mensal'));
    expect(screen.getByRole('menuitem', { name: 'Baixar' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menuitem', { name: 'Baixar' })).toBeNull();
  });

  it('o menu fecha ao clicar fora', async () => {
    renderPage();
    fireEvent.click(await screen.findByLabelText('Ações de Relatório Mensal'));
    expect(screen.getByRole('menuitem', { name: 'Baixar' })).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menuitem', { name: 'Baixar' })).toBeNull();
  });

  it('Detalhes abre o modal com os campos do DTO', async () => {
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Detalhes e auditoria'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Detalhes do arquivo')).toBeTruthy();
    expect(within(dialog).getByText('relatorio.pdf')).toBeTruthy();  // fileName
    expect(within(dialog).getByText('Relatório Mensal')).toBeTruthy(); // name
    expect(within(dialog).getByText('f1')).toBeTruthy();             // id
    expect(within(dialog).getByText('Fechamento do mês')).toBeTruthy(); // description
    expect(within(dialog).getByText('2048 B')).toBeTruthy();         // sizeBytes formatado
  });

  it('a auditoria vazia mostra a mensagem e o modal continua funcionando', async () => {
    mocks.auditLogs = [];
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Detalhes e auditoria'));
    expect(await screen.findByText('Nenhum evento registrado para este arquivo.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('a auditoria exibe apenas os eventos do arquivo aberto', async () => {
    mocks.auditLogs = [
      { id: 'l1', eventType: 'Download', managedFileId: 'f1', createdAt: '2026-11-01T10:00:00Z', clientIp: '10.0.0.1' },
      { id: 'l2', eventType: 'Upload', managedFileId: 'f2', createdAt: '2026-11-01T11:00:00Z', clientIp: null },
    ];
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Detalhes e auditoria'));
    expect(await screen.findByText('Download')).toBeTruthy();
    // O evento do OUTRO arquivo (f2) nao pode aparecer.
    expect(screen.queryByText('Upload')).toBeNull();
  });

  it('se a auditoria falhar, o modal mostra erro mas segue exibindo os dados', async () => {
    (filesApi.listFileAccessLogs as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('boom'));
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Detalhes e auditoria'));
    expect(await screen.findByText(/Não foi possível carregar a auditoria/)).toBeTruthy();
    // O nome do arquivo aparece tambem na tabela atras do modal: escopamos no dialog.
    expect(within(screen.getByRole('dialog')).getByText('relatorio.pdf')).toBeTruthy();
  });

  it('Detalhes de uma PASTA mostra os campos da pasta e nao quebra', async () => {
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Documentos', 'Detalhes e auditoria'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Detalhes da pasta')).toBeTruthy();
    expect(within(dialog).getByText('/Documentos')).toBeTruthy();
  });

  it('acionar uma acao do menu NAO dispara o clique da linha', async () => {
    renderPage();
    // 'Abrir' no menu de pasta navega, mas nao pode baixar nada; e 'Compartilhar' no
    // menu de arquivo nao pode baixar nem navegar.
    fireEvent.click(await openMenuAction('Ações de Documentos', 'Compartilhar'));
    expect(filesApi.getManagedFileDownloadUrl).not.toHaveBeenCalled();
  });
});

/**
 * task-29: a auditoria do modal podia ficar TRUNCADA de forma invisivel.
 *
 * O backend aplica .Take(limit) sobre TODOS os logs (nao por arquivo). Se o modal
 * pedisse a lista sem limite e filtrasse so no cliente, um arquivo COM eventos podia
 * exibir "Nenhum evento registrado" — a tela afirmando algo falso.
 */
describe('FilesHubPage — auditoria com filtro/limite (task-29)', () => {
  it('o modal pede managedFileId e um limite explicito para a API', async () => {
    mocks.auditLogs = [];
    const spy = filesApi.listFileAccessLogs as ReturnType<typeof vi.fn>;
    spy.mockClear();
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Detalhes e auditoria'));
    await screen.findByText('Nenhum evento registrado para este arquivo.');

    expect(spy).toHaveBeenCalledTimes(1);
    const args = spy.mock.calls[0][0];
    expect(args).toMatchObject({ managedFileId: 'f1' });
    // Limite explicito e alto: o corte do servidor e global, nao por arquivo.
    expect(typeof args.limit).toBe('number');
    expect(args.limit).toBeGreaterThanOrEqual(100);
  });

  it('a aba de logs continua chamando a API SEM parametros (retrocompatibilidade)', async () => {
    const spy = filesApi.listFileAccessLogs as ReturnType<typeof vi.fn>;
    spy.mockClear();
    renderPage();
    // A aba se chama "Auditoria" na UI (HubTab 'logs').
    fireEvent.click(await screen.findByRole('button', { name: 'Auditoria' }));
    await screen.findByText('Evento');
    // A chamada da aba nao passa filtro de arquivo nem limite.
    expect(spy.mock.calls.some((call) => call.length === 0 || call[0] === undefined)).toBe(true);
  });

  it('lista TRUNCADA (== limite) NAO afirma ausencia: mostra a mensagem honesta', async () => {
    // O servidor devolveu exatamente o limite e nada disso e do arquivo aberto ->
    // nao podemos concluir que o arquivo nao tem eventos.
    const limitArg = 200;
    mocks.auditLogs = Array.from({ length: limitArg }, (_, i) => ({
      id: `t${i}`,
      eventType: 'public_download',
      managedFileId: 'outro-arquivo',
      createdAt: '2026-11-01T10:00:00Z',
      clientIp: null,
    }));
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Detalhes e auditoria'));

    expect(await screen.findByText(/auditoria pode estar incompleta/i)).toBeTruthy();
    // O texto que AFIRMA ausencia nao pode aparecer neste cenario.
    expect(screen.queryByText('Nenhum evento registrado para este arquivo.')).toBeNull();
  });

  it('lista vazia LEGITIMA (menos que o limite) continua dizendo que nao ha eventos', async () => {
    mocks.auditLogs = [
      { id: 'l9', eventType: 'public_download', managedFileId: 'outro-arquivo', createdAt: '2026-11-01T10:00:00Z', clientIp: null },
    ];
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Detalhes e auditoria'));
    expect(await screen.findByText('Nenhum evento registrado para este arquivo.')).toBeTruthy();
    expect(screen.queryByText(/auditoria pode estar incompleta/i)).toBeNull();
  });

  it('lista truncada AINDA mostra os eventos do arquivo que vieram no corte', async () => {
    const limitArg = 200;
    mocks.auditLogs = [
      { id: 'l1', eventType: 'share_download', managedFileId: 'f1', createdAt: '2026-11-01T12:00:00Z', clientIp: '10.0.0.9' },
      ...Array.from({ length: limitArg - 1 }, (_, i) => ({
        id: `o${i}`,
        eventType: 'public_download',
        managedFileId: 'outro-arquivo',
        createdAt: '2026-11-01T10:00:00Z',
        clientIp: null,
      })),
    ];
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Detalhes e auditoria'));

    // O evento do arquivo aparece com rotulo legivel (nao o valor cru).
    expect(await screen.findByText('Download por link de compartilhamento')).toBeTruthy();
    expect(screen.queryByText('share_download')).toBeNull();
    // E a nota de truncamento acompanha a lista.
    expect(screen.getByText(/eventos mais recentes deste arquivo/i)).toBeTruthy();
  });
});

/**
 * task-29 (item 2): o eventType era exibido CRU em mono; o operador lia
 * 'folder_created' em vez de texto legivel. O mapa tem FALLBACK para o valor cru,
 * para um evento novo do backend continuar visivel em vez de sumir.
 */
describe('accessLogEventLabel — rotulo legivel com fallback', () => {
  it('traduz os eventos conhecidos', () => {
    expect(accessLogEventLabel('share_link_revoked')).toBe('Link de compartilhamento revogado');
    expect(accessLogEventLabel('upload_link_created')).toBe('Link de upload criado');
    expect(accessLogEventLabel('folder_created')).toBe('Pasta criada');
    expect(accessLogEventLabel('file_deleted')).toBe('Arquivo excluído');
    expect(accessLogEventLabel('agent_download')).toBe('Download pelo Agent');
  });

  it('FALLBACK: evento desconhecido devolve o valor CRU (nunca some)', () => {
    expect(accessLogEventLabel('evento_novo_da_task_24')).toBe('evento_novo_da_task_24');
    expect(accessLogEventLabel('qualquer_coisa')).toBe('qualquer_coisa');
  });

  it('entrada vazia ou nula nao quebra', () => {
    expect(accessLogEventLabel('')).toBe('—');
    expect(accessLogEventLabel(null)).toBe('—');
    expect(accessLogEventLabel(undefined)).toBe('—');
  });

  it('a aba de logs tambem usa o rotulo legivel', async () => {
    mocks.auditLogs = [
      { id: 'l1', eventType: 'share_link_created', managedFileId: 'f1', createdAt: '2026-11-01T10:00:00Z', clientIp: '10.0.0.1', detailsJson: null },
    ];
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Auditoria' }));
    expect(await screen.findByText('Link de compartilhamento criado')).toBeTruthy();
    expect(screen.queryByText('share_link_created')).toBeNull();
  });
});

/**
 * task-29, ADENDO 2: o modal mostrava "Origem: 0" (FileSource e um enum numerico) e
 * omitia sourceUploadLinkId. Mesma regra do eventType: rotulo legivel + fallback cru.
 */
describe('fileSourceLabel — origem legivel com fallback', () => {
  it('traduz as origens conhecidas', () => {
    expect(fileSourceLabel(0)).toBe('Upload administrativo');
    expect(fileSourceLabel(1)).toBe('Link de upload');
  });

  it('FALLBACK: origem desconhecida devolve o valor cru (nunca some)', () => {
    expect(fileSourceLabel(2)).toBe('2');
    expect(fileSourceLabel(99)).toBe('99');
  });

  it('ausente nao quebra', () => {
    expect(fileSourceLabel(null)).toBe('—');
    expect(fileSourceLabel(undefined)).toBe('—');
  });
});

describe('FilesHubPage — campo Origem e sourceUploadLinkId no modal (task-29)', () => {
  it('mostra o rotulo da origem em vez do numero cru', async () => {
    mocks.files[0].source = 1;
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Detalhes e auditoria'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Link de upload')).toBeTruthy();
    // Nao pode aparecer o numero cru do enum.
    expect(within(dialog).queryByText('1')).toBeNull();
  });

  it('mostra "Upload administrativo" quando source = 0', async () => {
    mocks.files[0].source = 0;
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Detalhes e auditoria'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Upload administrativo')).toBeTruthy();
    expect(within(dialog).queryByText('0')).toBeNull();
  });

  it('mostra o sourceUploadLinkId quando presente', async () => {
    mocks.files[0].sourceUploadLinkId = 'upl-123';
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Detalhes e auditoria'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Link de upload de origem')).toBeTruthy();
    expect(within(dialog).getByText('upl-123')).toBeTruthy();
  });

  it('esconde o sourceUploadLinkId quando ausente', async () => {
    mocks.files[0].sourceUploadLinkId = null;
    renderPage();
    fireEvent.click(await openMenuAction('Ações de Relatório Mensal', 'Detalhes e auditoria'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('Link de upload de origem')).toBeNull();
  });
});
