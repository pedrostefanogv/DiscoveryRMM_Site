import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  useClientsMock,
  useSitesMock,
  useDeployTokensMock,
  createTokenMutateMock,
  deliverMutateMock,
  sendEmailMutateMock,
  downloadMutateMock,
  revokeMutateMock,
  toastErrorMock,
  toastSuccessMock,
  refetchTokensMock,
} = vi.hoisted(() => ({
  useClientsMock: vi.fn(),
  useSitesMock: vi.fn(),
  useDeployTokensMock: vi.fn(),
  createTokenMutateMock: vi.fn(),
  deliverMutateMock: vi.fn(),
  sendEmailMutateMock: vi.fn(),
  downloadMutateMock: vi.fn(),
  revokeMutateMock: vi.fn(),
  toastErrorMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  refetchTokensMock: vi.fn(),
}));

vi.mock('react-hot-toast', () => ({
  default: {
    error: toastErrorMock,
    success: toastSuccessMock,
  },
}));

vi.mock('@/hooks/useClients', () => ({
  useClients: useClientsMock,
}));

vi.mock('@/hooks/useSites', () => ({
  useSites: useSitesMock,
}));

vi.mock('@/hooks/useNowTick', () => ({
  useNowTick: () => Date.parse('2026-11-21T20:00:00Z'),
}));

vi.mock('@/hooks/useDeployTokens', () => ({
  useDeployTokens: useDeployTokensMock,
  useCreateDeployToken: () => ({
    mutate: createTokenMutateMock,
    isPending: false,
    reset: vi.fn(),
  }),
  useDeliverDeployToken: () => ({
    mutate: deliverMutateMock,
    isPending: false,
    reset: vi.fn(),
  }),
  useSendDeployTokenEmail: () => ({
    mutate: sendEmailMutateMock,
    isPending: false,
    reset: vi.fn(),
  }),
  useDownloadDeployInstaller: () => ({
    mutate: downloadMutateMock,
    isPending: false,
    reset: vi.fn(),
  }),
  useRevokeDeployToken: () => ({
    mutate: revokeMutateMock,
    isPending: false,
  }),
}));

vi.mock('@/api', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    errors?: { message?: string }[];
    constructor(status: number, message: string, errors?: { message?: string }[]) {
      super(message);
      this.status = status;
      this.errors = errors;
    }
  },
  agentUpdatesApi: { refreshBuild: vi.fn() },
  deployTokensApi: { probeGenericInstaller: vi.fn() },
}));

vi.mock('@/api/deploy-tokens', () => ({
  genericInstallerUrl: () => '/api/v1/deploy-tokens/generic-installer',
}));

import DeployTokens from './DeployTokens';
import { ApiError, deployTokensApi } from '@/api';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.search}</div>;
}

function renderPage(initialPath = '/deploy') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <DeployTokens />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { queryClient, ...result };
}

const TOKEN_ACTIVE = {
  id: 't1',
  tokenPrefix: 'dpt_active1',
  description: 'Onboarding Matriz',
  createdAt: '2026-11-21T19:00:00Z',
  expiresAt: '2026-11-22T19:00:00Z',
  isRevoked: false,
  isExpired: false,
  usedCount: 0,
};

const TOKEN_EXPIRED = {
  id: 't2',
  tokenPrefix: 'dpt_expired2',
  description: 'Lote Antigo',
  createdAt: '2026-11-10T10:00:00Z',
  expiresAt: '2026-11-11T10:00:00Z',
  isRevoked: false,
  isExpired: true,
  usedCount: 3,
};

const CREATE_TOKEN = { ...TOKEN_ACTIVE, rawToken: 'raw-secret-token' };

const SCRIPT_DEFAULTS = {
  channel: 'online' as const,
  installDir: '',
  downloadTimeoutSec: 600,
  installTimeoutSec: 1800,
  retryCount: 3,
  retryIntervalSec: 10,
  verboseLog: false,
};

const SCRIPT_LIMITS = {
  channel: { values: ['online', 'offline'] as ('online' | 'offline')[] },
  downloadTimeoutSec: { min: 30, max: 3600 },
  installTimeoutSec: { min: 60, max: 7200 },
  retryCount: { min: 1, max: 10 },
  retryIntervalSec: { min: 1, max: 300 },
};

const INSTALL_COMMAND = 'irm https://rmm.example.com/api/v1/agent-install/install.ps1 | iex';
const DEEP_LINK = 'discovery-agent://enroll?v=1&code=raw-secret-token%40https%3A%2F%2Frmm.example.com';
const FILE_CONTENT = 'raw-secret-token@https://rmm.example.com\r\n';

function makeDelivery(overrides: Record<string, unknown> = {}) {
  return {
    tokenId: 't1',
    serverUrl: 'https://rmm.example.com',
    instanceId: 'instance-1',
    enrollmentCode: 'raw-secret-token@https://rmm.example.com',
    fileContent: FILE_CONTENT,
    fileName: 'discovery-agent.dagent',
    deepLink: DEEP_LINK,
    installCommand: INSTALL_COMMAND,
    scriptContent: 'param([switch]$UseDefaults)',
    scriptSha256: 'a'.repeat(64),
    defaults: SCRIPT_DEFAULTS,
    limits: SCRIPT_LIMITS,
    ...overrides,
  };
}

type MutationCallbacks = {
  onSuccess?: (value: unknown) => void;
  onError?: (error: unknown) => void;
  onSettled?: () => void;
};

/** Simula POST /deploy-tokens seguido de POST /deploy-tokens/{id}/delivery. */
function mockInviteSuccess(delivery: Record<string, unknown> = makeDelivery()) {
  createTokenMutateMock.mockImplementationOnce((_payload: unknown, callbacks: MutationCallbacks) => {
    callbacks.onSuccess?.(CREATE_TOKEN);
  });
  deliverMutateMock.mockImplementationOnce((_vars: unknown, callbacks: MutationCallbacks) => {
    callbacks.onSuccess?.(delivery);
  });
}

async function generateInvite() {
  mockInviteSuccess();
  fireEvent.click(screen.getByRole('button', { name: /Gerar convite/i }));
  await screen.findByText(INSTALL_COMMAND);
}

describe('DeployTokens', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (deployTokensApi.probeGenericInstaller as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

    useClientsMock.mockReturnValue({
      data: [{ id: 'c1', name: 'TNG Placas', isActive: true }],
      isLoading: false,
    });
    useSitesMock.mockReturnValue({
      data: [{ id: 's1', name: 'Matriz', isActive: true }],
      isLoading: false,
    });
    useDeployTokensMock.mockReturnValue({
      data: [TOKEN_ACTIVE, TOKEN_EXPIRED],
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: refetchTokensMock,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('auto-seleciona cliente e site únicos e carrega tokens automaticamente ao trocar de aba', async () => {
    renderPage();

    await waitFor(() => {
      const search = new URLSearchParams(screen.getByTestId('location').textContent ?? '');
      expect(search.get('client')).toBe('c1');
      expect(search.get('site')).toBe('s1');
    });

    fireEvent.click(screen.getByRole('tab', { name: /Gerenciar tokens/ }));

    await waitFor(() => {
      expect(useDeployTokensMock).toHaveBeenLastCalledWith(
        { clientId: 'c1', siteId: 's1' },
        { enabled: true },
      );
    });

    expect(screen.getByText('Onboarding Matriz')).toBeTruthy();
    expect(screen.getByText('Lote Antigo')).toBeTruthy();
  });

  it('lê client, site e tab da URL e permite filtrar por KPI clicável', async () => {
    renderPage('/deploy?client=c1&site=s1&tab=manage');

    expect(await screen.findByText('Onboarding Matriz')).toBeTruthy();
    expect(screen.getByText('Lote Antigo')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Expirados/i }));

    expect(screen.queryByText('Onboarding Matriz')).toBeNull();
    expect(screen.getByText('Lote Antigo')).toBeTruthy();
  });

  it('mantém o modal de download por token aberto quando ocorre erro e fecha apenas no sucesso', async () => {
    renderPage('/deploy?client=c1&site=s1&tab=manage');

    const downloadButtons = await screen.findAllByRole('button', { name: /Baixar instalador mínimo/i });
    fireEvent.click(downloadButtons[0]);

    const tokenInput = screen.getByLabelText('Token');
    fireEvent.change(tokenInput, { target: { value: 'raw-secret-token' } });

    downloadMutateMock.mockImplementationOnce((_vars: unknown, callbacks: MutationCallbacks) => {
      callbacks.onError?.(new ApiError(401, 'Token inválido'));
      callbacks.onSettled?.();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Baixar' }));

    expect(toastErrorMock).toHaveBeenCalledWith('Token inválido, expirado, revogado ou sem usos disponíveis.');
    expect(screen.getByLabelText('Token')).toBeTruthy();

    const createObjectUrlMock = vi.fn(() => 'blob:mock');
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectUrlMock, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    downloadMutateMock.mockImplementationOnce((_vars: unknown, callbacks: MutationCallbacks) => {
      callbacks.onSuccess?.({ fileName: 'agent.exe', blob: new Blob(['exe']) });
      callbacks.onSettled?.();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Baixar' }));

    await waitFor(() => {
      expect(screen.queryByLabelText('Token')).toBeNull();
    });
    expect(toastSuccessMock).toHaveBeenCalledWith('Download iniciado com sucesso.');
  });

  it('bloqueia a geração do convite quando expiresInHours é menor ou igual a zero', async () => {
    renderPage('/deploy?client=c1&site=s1');

    const hoursInput = screen.getByLabelText('Expira em (horas)');
    fireEvent.change(hoursInput, { target: { value: '0' } });

    fireEvent.click(screen.getByRole('button', { name: /Gerar convite/i }));

    expect(toastErrorMock).toHaveBeenCalledWith('Informe uma validade entre 1 e 8760 horas.');
    expect(createTokenMutateMock).not.toHaveBeenCalled();
  });

  it('gera o convite: POST /deploy-tokens e depois delivery com o rawToken, exibindo os artefatos uma única vez', async () => {
    renderPage('/deploy?client=c1&site=s1');

    fireEvent.change(screen.getByLabelText('Descrição'), {
      target: { value: 'Onboarding filial' },
    });
    mockInviteSuccess();
    fireEvent.click(screen.getByRole('button', { name: /Gerar convite/i }));

    await screen.findByText(INSTALL_COMMAND);

    expect(createTokenMutateMock).toHaveBeenCalledWith(
      {
        clientId: 'c1',
        siteId: 's1',
        description: 'Onboarding filial',
        expiresInHours: 24,
        multiUse: false,
      },
      expect.any(Object),
    );
    expect(deliverMutateMock).toHaveBeenCalledWith(
      { tokenId: 't1', rawToken: 'raw-secret-token' },
      expect.any(Object),
    );

    expect(screen.getByText(/exibido/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copiar comando/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Baixar \.dagent/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copiar link/i })).toBeTruthy();
    const openLink = screen.getByRole('link', { name: /Abrir link/i });
    expect(openLink.getAttribute('href')).toBe(DEEP_LINK);

    // O escopo fica travado enquanto o convite sigiloso está aberto.
    expect((screen.getByLabelText('Cliente') as HTMLSelectElement).disabled).toBe(true);

    // Fechar descarta o convite: só gerando outro token ele volta.
    fireEvent.click(screen.getByRole('button', { name: /Fechar painel/i }));
    expect(screen.queryByText(INSTALL_COMMAND)).toBeNull();
    expect(screen.getByRole('button', { name: /Gerar convite/i })).toBeTruthy();
    expect((screen.getByLabelText('Cliente') as HTMLSelectElement).disabled).toBe(false);
  });

  it('descarta o convite sem quebrar quando o MutationCache contém mutation com variável primitiva', async () => {
    const { queryClient } = renderPage('/deploy?client=c1&site=s1');
    await generateInvite();

    // O useRevokeDeployToken guarda token.id (string) em state.variables;
    // qualquer mutation primitiva no cache global precisa ser ignorada sem erro.
    queryClient.getMutationCache().build(
      queryClient,
      { mutationFn: async (tokenId: string) => tokenId },
      {
        context: undefined,
        data: undefined,
        error: null,
        failureCount: 0,
        failureReason: null,
        isPaused: false,
        status: 'success',
        variables: '01a21468-3b0f-77f0-8000-000000000000',
        submittedAt: 0,
      },
    );

    fireEvent.click(screen.getByRole('button', { name: /Fechar painel/i }));

    expect(screen.queryByText(INSTALL_COMMAND)).toBeNull();
    expect(screen.getByRole('button', { name: /Gerar convite/i })).toBeTruthy();
  });

  it('copia o comando e o link e baixa o .dagent com o mesmo convite', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });
    const createObjectUrlMock = vi.fn((_blob: Blob) => 'blob:convite');
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectUrlMock, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    renderPage('/deploy?client=c1&site=s1');
    await generateInvite();

    fireEvent.click(screen.getByRole('button', { name: /Copiar comando/i }));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalledWith(INSTALL_COMMAND));

    fireEvent.click(screen.getByRole('button', { name: /Copiar link/i }));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalledWith(DEEP_LINK));

    fireEvent.click(screen.getByRole('button', { name: /Baixar \.dagent/i }));

    expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
    const blob = createObjectUrlMock.mock.calls[0][0];
    expect(blob.type).toBe('application/octet-stream');
    expect(await blob.text()).toBe(FILE_CONTENT);
    expect(toastSuccessMock).toHaveBeenCalledWith('Download do arquivo .dagent iniciado.');
  });

  it('abre Configurar script recolhido, valida pelos limites da API e atualiza comando/script sem novo token', async () => {
    renderPage('/deploy?client=c1&site=s1');
    await generateInvite();

    const toggle = screen.getByRole('button', { name: /Configurar script/i });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByLabelText('Tempo máximo de download (s)')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    const timeoutField = screen.getByLabelText('Tempo máximo de download (s)');
    fireEvent.change(timeoutField, { target: { value: '0' } });
    expect(screen.getByText('Use um valor entre 30 e 3600.')).toBeTruthy();
    const applyButton = screen.getByRole('button', {
      name: 'Atualizar comando e script',
    }) as HTMLButtonElement;
    expect(applyButton.disabled).toBe(true);

    fireEvent.change(timeoutField, { target: { value: '900' } });
    expect(applyButton.disabled).toBe(false);

    deliverMutateMock.mockImplementationOnce((_vars: unknown, callbacks: MutationCallbacks) => {
      callbacks.onSuccess?.(
        makeDelivery({
          installCommand: 'COMANDO ATUALIZADO https://rmm.example.com',
          scriptContent: 'SCRIPT ATUALIZADO',
        }),
      );
    });
    fireEvent.click(applyButton);

    await screen.findByText('COMANDO ATUALIZADO https://rmm.example.com');
    expect(deliverMutateMock).toHaveBeenLastCalledWith(
      {
        tokenId: 't1',
        rawToken: 'raw-secret-token',
        settings: { ...SCRIPT_DEFAULTS, downloadTimeoutSec: 900 },
      },
      expect.any(Object),
    );
    expect(createTokenMutateMock).toHaveBeenCalledTimes(1);
    expect(toastSuccessMock).toHaveBeenCalledWith(
      'Comando e script atualizados com o mesmo convite.',
    );
  });

  it('Restaurar padrões reemite comando/script com os defaults da API e o mesmo convite', async () => {
    renderPage('/deploy?client=c1&site=s1');
    await generateInvite();
    fireEvent.click(screen.getByRole('button', { name: /Configurar script/i }));

    fireEvent.change(screen.getByLabelText('Canal de instalação'), {
      target: { value: 'offline' },
    });
    fireEvent.change(screen.getByLabelText('Tempo máximo de instalação (s)'), {
      target: { value: '2000' },
    });
    deliverMutateMock.mockImplementationOnce((_vars: unknown, callbacks: MutationCallbacks) => {
      callbacks.onSuccess?.(makeDelivery({ installCommand: 'COMANDO OFFLINE' }));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar comando e script' }));
    await screen.findByText('COMANDO OFFLINE');

    deliverMutateMock.mockImplementationOnce((_vars: unknown, callbacks: MutationCallbacks) => {
      callbacks.onSuccess?.(makeDelivery());
    });
    fireEvent.click(screen.getByRole('button', { name: /Restaurar padrões/i }));

    await screen.findByText(INSTALL_COMMAND);
    expect(deliverMutateMock).toHaveBeenLastCalledWith(
      { tokenId: 't1', rawToken: 'raw-secret-token', settings: SCRIPT_DEFAULTS },
      expect.any(Object),
    );
    expect((screen.getByLabelText('Canal de instalação') as HTMLSelectElement).value).toBe('online');
    expect((screen.getByLabelText('Tempo máximo de instalação (s)') as HTMLInputElement).value).toBe(
      '1800',
    );
    expect(createTokenMutateMock).toHaveBeenCalledTimes(1);
  });

  it('preserva as configurações aplicadas ao trocar de aba e oferece descartar o convite na aba de gestão', async () => {
    renderPage('/deploy?client=c1&site=s1');
    await generateInvite();
    fireEvent.click(screen.getByRole('button', { name: /Configurar script/i }));
    fireEvent.change(screen.getByLabelText('Tempo máximo de download (s)'), {
      target: { value: '900' },
    });
    deliverMutateMock.mockImplementationOnce((_vars: unknown, callbacks: MutationCallbacks) => {
      callbacks.onSuccess?.(makeDelivery({ installCommand: 'COMANDO COM 900s' }));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar comando e script' }));
    await screen.findByText('COMANDO COM 900s');

    fireEvent.click(screen.getByRole('tab', { name: /Gerenciar tokens/i }));
    expect(screen.getByRole('button', { name: /Descartar convite/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Instalar com convite/i }));
    fireEvent.click(screen.getByRole('button', { name: /Configurar script/i }));

    expect((screen.getByLabelText('Tempo máximo de download (s)') as HTMLInputElement).value).toBe('900');
    expect(
      (screen.getByRole('button', { name: 'Atualizar comando e script' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('mostra mensagem específica quando a entrega falha por convite inválido e permite tentar novamente', async () => {
    renderPage('/deploy?client=c1&site=s1');

    createTokenMutateMock.mockImplementationOnce((_payload: unknown, callbacks: MutationCallbacks) => {
      callbacks.onSuccess?.(CREATE_TOKEN);
    });
    deliverMutateMock.mockImplementationOnce((_vars: unknown, callbacks: MutationCallbacks) => {
      callbacks.onError?.(new ApiError(401, 'Token inválido'));
    });

    fireEvent.click(screen.getByRole('button', { name: /Gerar convite/i }));

    expect(
      await screen.findByText('Convite inválido, expirado ou revogado. Gere um novo convite.'),
    ).toBeTruthy();
    expect(toastErrorMock).toHaveBeenCalledWith(
      'Convite inválido, expirado ou revogado. Gere um novo convite.',
    );

    deliverMutateMock.mockImplementationOnce((_vars: unknown, callbacks: MutationCallbacks) => {
      callbacks.onSuccess?.(makeDelivery());
    });
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/i }));
    await screen.findByText(INSTALL_COMMAND);
  });

  it('separa o zero-touch sem código do convite e não o exibe como parte do segredo', async () => {
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderPage('/deploy?client=c1&site=s1');

    expect(screen.getByText('Zero-touch sem código')).toBeTruthy();
    expect(screen.getByText(/Não usa o token nem o servidor do convite acima/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Baixar instalador zero-touch/i }));

    await waitFor(() => {
      expect(deployTokensApi.probeGenericInstaller).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(anchorClick).toHaveBeenCalled();
    });
  });

  it('exibe abas Windows, Linux e E-mail e alterna comando Linux entre root (padrão) e sudo', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    renderPage('/deploy?client=c1&site=s1');
    await generateInvite();

    const windowsTab = screen.getByRole('tab', { name: /^Windows$/i });
    const linuxTab = screen.getByRole('tab', { name: /^Linux$/i });
    const emailTab = screen.getByRole('tab', { name: /^E-mail$/i });

    expect(windowsTab.getAttribute('aria-selected')).toBe('true');
    expect(linuxTab.getAttribute('aria-selected')).toBe('false');
    expect(emailTab.getAttribute('aria-selected')).toBe('false');

    // Prefixo de painel distinto das abas superiores (evita colisão de IDs no DOM).
    expect(linuxTab.getAttribute('aria-controls')).toBe('deploy-invite-method-panel');
    expect(
      screen.getByRole('tab', { name: /Instalar com convite/i }).getAttribute('aria-controls'),
    ).toBe('deploy-tabs-panel');

    fireEvent.click(linuxTab);
    expect(linuxTab.getAttribute('aria-selected')).toBe('true');

    const rootCommand =
      "curl -fsSL https://rmm.example.com/api/v1/agent-install/install.sh | bash -s -- --enrollment='raw-secret-token@https://rmm.example.com'";
    const sudoCommand =
      "curl -fsSL https://rmm.example.com/api/v1/agent-install/install.sh | sudo bash -s -- --enrollment='raw-secret-token@https://rmm.example.com'";

    // Padrão: como root (sem sudo).
    expect(screen.getByText(rootCommand)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Copiar comando Linux/i }));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalledWith(rootCommand));

    fireEvent.click(screen.getByRole('button', { name: /^Com sudo$/i }));
    expect(screen.getByText(sudoCommand)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Como root \(sem sudo\)/i }));
    expect(screen.getByText(rootCommand)).toBeTruthy();
  });

  it('preserva o rascunho de e-mail ao alternar entre abas do convite e descarta ao fechar', async () => {
    renderPage('/deploy?client=c1&site=s1');
    await generateInvite();

    fireEvent.click(screen.getByRole('tab', { name: /^E-mail$/i }));
    const emailInput = screen.getByLabelText(/E-mail do destinatário/i) as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: 'admin@empresa.com.br' } });

    fireEvent.click(screen.getByRole('tab', { name: /^Linux$/i }));
    fireEvent.click(screen.getByRole('tab', { name: /^E-mail$/i }));

    expect((screen.getByLabelText(/E-mail do destinatário/i) as HTMLInputElement).value).toBe(
      'admin@empresa.com.br',
    );

    fireEvent.click(screen.getByRole('button', { name: /Fechar painel/i }));
    expect(screen.queryByLabelText(/E-mail do destinatário/i)).toBeNull();
  });
});
