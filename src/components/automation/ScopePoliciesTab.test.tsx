import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AutomationTaskSummary } from '@/api';

const state = vi.hoisted(() => ({
  canView: true,
  canCreate: true,
  listTasks: vi.fn(),
}));

vi.mock('@/api', () => ({
  AppApprovalScopeType: { Global: 0, Client: 1, Site: 2, Agent: 3 },
  automationApi: { listTasks: state.listTasks },
}));

vi.mock('@/auth/authorization', () => ({
  useAuthorization: () => ({
    hasAnyPermission: () => state.canView,
    canCreateAutomation: state.canCreate,
  }),
}));

vi.mock('@/pages/automation/components/TaskFormModal', () => ({
  TaskFormModal: ({
    open,
    initialScope,
    editing,
    onTransitionToEdit,
  }: {
    open: boolean;
    initialScope?: { scopeType: number | string; clientId?: string; siteId?: string };
    editing?: { id: string } | null;
    onTransitionToEdit?: (task: { id: string }) => void;
  }) =>
    open ? (
      <div
        data-testid="policy-form"
        data-scope={String(initialScope?.scopeType)}
        data-client-id={initialScope?.clientId ?? ''}
        data-site-id={initialScope?.siteId ?? ''}
        data-editing-id={editing?.id ?? ''}
      >
        <button
          type="button"
          onClick={() => onTransitionToEdit?.({ id: 'created-1' })}
        >
          simular transição
        </button>
      </div>
    ) : null,
}));

import { ScopePoliciesTab } from './ScopePoliciesTab';

function task(overrides: Partial<AutomationTaskSummary>): AutomationTaskSummary {
  return {
    id: 'task',
    name: 'Política',
    description: null,
    actionType: 'RunScript',
    scopeType: 0,
    scopeId: null,
    isActive: true,
    requiresApproval: false,
    executionOrder: 50,
    lastUpdatedAt: '2026-02-01T00:00:00Z',
    ...overrides,
  };
}

function page(
  items: AutomationTaskSummary[],
  overrides: Partial<{ hasMore: boolean; nextCursor: string | null }> = {},
) {
  return {
    items,
    returnedItems: items.length,
    cursor: null,
    nextCursor: overrides.nextCursor ?? null,
    hasMore: overrides.hasMore ?? false,
    limit: 50,
  };
}

function renderTab(
  props: Partial<{
    scope: 'client' | 'site';
    clientId: string;
    clientName: string;
    siteId: string;
    siteName: string;
  }> = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ScopePoliciesTab
          scope={props.scope ?? 'client'}
          clientId={props.clientId ?? 'c1'}
          clientName={props.clientName ?? 'Acme'}
          siteId={props.siteId}
          siteName={props.siteName}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.canView = true;
  state.canCreate = true;
  state.listTasks.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('ScopePoliciesTab — herança de escopo', () => {
  it('no cliente mostra somente Global e o próprio cliente, sem escopos de site/agente', async () => {
    state.listTasks.mockResolvedValue(
      page([
        task({ id: 'g1', name: 'Global A', scopeType: 0 }),
        task({ id: 'c1', name: 'Cliente A', scopeType: 1, scopeId: 'c1', scopeClientId: 'c1' }),
        task({ id: 'c2', name: 'Outro cliente', scopeType: 1, scopeId: 'c2', scopeClientId: 'c2' }),
        task({ id: 's1', name: 'Site não herdado', scopeType: 2, scopeId: 's1', scopeClientId: 'c1', scopeSiteId: 's1' }),
        task({ id: 'a1', name: 'Agente não herdado', scopeType: 3, scopeId: 'a1', scopeClientId: 'c1', scopeSiteId: 's1' }),
      ]),
    );

    renderTab();

    expect(await screen.findByText('Global A')).toBeTruthy();
    expect(screen.getByText('Cliente A')).toBeTruthy();
    expect(screen.getByText('Herdadas do global')).toBeTruthy();
    expect(screen.getByText('Deste cliente')).toBeTruthy();
    expect(screen.queryByText('Herdadas do cliente')).toBeNull();
    expect(screen.queryByText('Outro cliente')).toBeNull();
    expect(screen.queryByText('Site não herdado')).toBeNull();
    expect(screen.queryByText('Agente não herdado')).toBeNull();
    expect(screen.queryByText('Deste site')).toBeNull();
    expect(state.listTasks).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeType: 1,
        scopeId: 'c1',
        clientId: 'c1',
        siteId: undefined,
        includeInherited: true,
        activeOnly: true,
      }),
    );
  });

  it('no site mostra Global, o cliente herdado e o site, sem escopo de agente', async () => {
    state.listTasks.mockResolvedValue(
      page([
        task({ id: 'g1', name: 'Global A', scopeType: 0 }),
        task({ id: 'c1', name: 'Cliente A', scopeType: 1, scopeId: 'c1', scopeClientId: 'c1' }),
        task({ id: 'c2', name: 'Outro cliente', scopeType: 1, scopeId: 'c2', scopeClientId: 'c2' }),
        task({ id: 's1', name: 'Site A', scopeType: 2, scopeId: 's1', scopeClientId: 'c1', scopeSiteId: 's1' }),
        task({ id: 's2', name: 'Outro site', scopeType: 2, scopeId: 's2', scopeClientId: 'c1', scopeSiteId: 's2' }),
        task({ id: 'a1', name: 'Agente A', scopeType: 3, scopeId: 'a1', scopeClientId: 'c1', scopeSiteId: 's1' }),
      ]),
    );

    renderTab({ scope: 'site', siteId: 's1', siteName: 'Site Matriz' });

    expect(await screen.findByText('Site A')).toBeTruthy();
    expect(screen.getByText('Herdadas do global')).toBeTruthy();
    expect(screen.getByText('Herdadas do cliente')).toBeTruthy();
    expect(screen.getByText('Deste site')).toBeTruthy();
    expect(screen.queryByText('Outro cliente')).toBeNull();
    expect(screen.queryByText('Outro site')).toBeNull();
    expect(screen.queryByText('Agente A')).toBeNull();
    expect(state.listTasks).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeType: 2,
        scopeId: 's1',
        clientId: 'c1',
        siteId: 's1',
        includeInherited: true,
        activeOnly: true,
      }),
    );
  });

  it('carrega a próxima página com o cursor retornado', async () => {
    state.listTasks
      .mockResolvedValueOnce(
        page([task({ id: 'g1', name: 'Global A', scopeType: 0 })], {
          hasMore: true,
          nextCursor: 'pagina-2',
        }),
      )
      .mockResolvedValueOnce(
        page([task({ id: 'c1', name: 'Cliente A', scopeType: 1, scopeId: 'c1', scopeClientId: 'c1' })]),
      );

    renderTab();
    expect(await screen.findByText('Global A')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Carregar mais/ }));

    expect(await screen.findByText('Cliente A')).toBeTruthy();
    expect(state.listTasks).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ cursor: 'pagina-2' }),
    );
  });

  it('mantém a lista quando só o Carregar mais falha e permite tentar novamente', async () => {
    state.listTasks
      .mockResolvedValueOnce(
        page([task({ id: 'g1', name: 'Global A', scopeType: 0 })], {
          hasMore: true,
          nextCursor: 'pagina-2',
        }),
      )
      .mockRejectedValueOnce(new Error('falhou ao paginar'));

    renderTab();
    expect(await screen.findByText('Global A')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Carregar mais/ }));

    expect(
      await screen.findByText('Não foi possível carregar mais políticas. Tente novamente.'),
    ).toBeTruthy();
    expect(screen.getByText('Global A')).toBeTruthy();
  });

  it('envia a busca ao backend e mantém o campo disponível durante o carregamento', async () => {
    state.listTasks
      .mockResolvedValueOnce(page([task({ id: 'g1', name: 'Global A', scopeType: 0 })]))
      .mockResolvedValueOnce(page([]));

    renderTab();
    await screen.findByText('Global A');

    fireEvent.change(screen.getByLabelText('Buscar políticas'), {
      target: { value: 'não existe' },
    });

    await waitFor(() =>
      expect(state.listTasks).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'não existe' }),
      ),
    );
    expect(screen.getByLabelText('Buscar políticas')).toBeTruthy();
    expect(await screen.findByText('Nenhuma política encontrada')).toBeTruthy();
  });
});

describe('ScopePoliciesTab — permissões, erro e criação contextual', () => {
  it('não consulta nem oferece criação quando falta Automation.View', async () => {
    state.canView = false;
    state.canCreate = true;

    renderTab();

    expect(screen.getByText('Sem permissão para ver as políticas')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Nova política/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Abrir catálogo/ })).toBeNull();
    await waitFor(() => expect(state.listTasks).not.toHaveBeenCalled());
  });

  it('oculta Nova política sem Automation.Create', async () => {
    state.canCreate = false;
    state.listTasks.mockResolvedValue(page([]));

    renderTab();

    expect(await screen.findByText('Nenhuma política ativa neste escopo')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Nova política/ })).toBeNull();
  });

  it('abre o formulário já vinculado ao cliente', async () => {
    state.listTasks.mockResolvedValue(page([]));
    renderTab();
    await screen.findByText('Nenhuma política ativa neste escopo');

    fireEvent.click(screen.getByRole('button', { name: /Nova política/ }));

    const form = screen.getByTestId('policy-form');
    expect(form.getAttribute('data-scope')).toBe('1');
    expect(form.getAttribute('data-client-id')).toBe('c1');
    expect(form.getAttribute('data-site-id')).toBe('');
  });

  it('abre o formulário já vinculado ao cliente e ao site', async () => {
    state.listTasks.mockResolvedValue(page([]));
    renderTab({ scope: 'site', siteId: 's1', siteName: 'Site Matriz' });
    await screen.findByText('Nenhuma política ativa neste escopo');

    fireEvent.click(screen.getByRole('button', { name: /Nova política/ }));

    const form = screen.getByTestId('policy-form');
    expect(form.getAttribute('data-scope')).toBe('2');
    expect(form.getAttribute('data-client-id')).toBe('c1');
    expect(form.getAttribute('data-site-id')).toBe('s1');
  });

  it('depois de um create com aviso, passa o formulário para edição do resultado', async () => {
    state.listTasks.mockResolvedValue(page([]));
    renderTab();
    await screen.findByText('Nenhuma política ativa neste escopo');

    fireEvent.click(screen.getByRole('button', { name: /Nova política/ }));
    expect(screen.getByTestId('policy-form').getAttribute('data-editing-id')).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'simular transição' }));
    expect(screen.getByTestId('policy-form').getAttribute('data-editing-id')).toBe('created-1');
  });

  it('mostra erro com tentativa de recarga em vez de lista vazia', async () => {
    state.listTasks.mockRejectedValueOnce(new Error('falhou'));
    renderTab();

    expect(await screen.findByText('Não foi possível carregar as políticas')).toBeTruthy();
    state.listTasks.mockResolvedValueOnce(page([task({ id: 'g1', name: 'Global A', scopeType: 0 })]));
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    expect(await screen.findByText('Global A')).toBeTruthy();
  });
});
