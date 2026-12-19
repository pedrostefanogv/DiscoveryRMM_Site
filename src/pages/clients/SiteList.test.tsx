import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sitesData = [
  {
    id: 's1',
    clientId: 'c1',
    name: 'Site Matriz',
    notes: 'Observação do site',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-02-01T00:00:00Z',
    clientName: 'Acme',
    clientActive: true,
    agentCount: 3,
    agentOnlineCount: 2,
    agentMaintenanceCount: 0,
  },
  {
    id: 's2',
    clientId: 'c1',
    name: 'Site Inativo',
    notes: null,
    isActive: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-02-01T00:00:00Z',
    clientName: 'Acme',
    clientActive: true,
    agentCount: 0,
    agentOnlineCount: 0,
    agentMaintenanceCount: 0,
  },
  {
    id: 's3',
    clientId: 'c2',
    name: 'Site Outro Cliente',
    notes: null,
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-02-01T00:00:00Z',
    clientName: 'Outra Empresa',
    clientActive: true,
    agentCount: 0,
    agentOnlineCount: 0,
    agentMaintenanceCount: 0,
  },
];

vi.mock('@/hooks/useSites', () => ({
  useAllSites: () => ({
    data: sitesData,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useDeleteSite: () => ({ mutate: vi.fn(), isPending: false }),
  useRestartSite: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useShutdownSite: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useWakeOnLanSite: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/useClients', () => ({
  useClients: () => ({
    data: [
      { id: 'c1', name: 'Acme', isActive: true },
      { id: 'c2', name: 'Outra Empresa', isActive: true },
    ],
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/hooks/useAgents', () => ({
  useAgentsBySite: () => ({ data: [], isLoading: false }),
}));

vi.mock('@/auth/authorization', () => ({
  useAuthorization: () => ({ hasAnyPermission: () => true }),
}));

vi.mock('@/components/entity/SiteFormModal', () => ({
  SiteFormModal: (props: {
    open: boolean;
    clientId?: string;
    clients?: { id: string; name: string }[];
  }) =>
    props.open ? (
      <div
        data-testid="site-form"
        data-client-id={props.clientId ?? ''}
        data-clients={String(props.clients?.length ?? 0)}
      />
    ) : null,
}));

vi.mock('@/components/notes/NotesPanel', () => ({
  NotesPanel: ({ entityId }: { entityId: string }) => (
    <div data-testid="notes-panel" data-entity-id={entityId} />
  ),
}));

import SiteList from './SiteList';

function renderList(clientId?: string, initialEntry = '/sites') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/sites" element={<SiteList embedded clientId={clientId} />} />
        <Route
          path="/clients/:id/sites/:siteId"
          element={<div>Detalhe do site</div>}
        />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => cleanup());

describe('SiteList — escopo de cliente', () => {
  it('mostra a tabela padrão filtrada no cliente, sem o seletor de outro cliente', () => {
    renderList('c1');

    expect(screen.getByText('Site Matriz')).toBeTruthy();
    expect(screen.getByText('3 agentes')).toBeTruthy();
    expect(screen.getAllByText('2 online').length).toBeGreaterThan(0);
    expect(screen.queryByText('Site Outro Cliente')).toBeNull();
    expect(screen.queryByText('Site Inativo')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Cliente' })).toBeNull();
    // O detalhe do cliente já tem os cards de resumo no topo da página.
    expect(screen.queryByText('Total de sites')).toBeNull();
    expect(screen.queryByText('Agentes nos sites')).toBeNull();

    const statusFilter = screen.getByRole('combobox', { name: 'Status' }) as HTMLSelectElement;
    expect(statusFilter.value).toBe('active');
    fireEvent.change(statusFilter, { target: { value: 'inactive' } });
    expect(screen.getByText('Site Inativo')).toBeTruthy();
    expect(screen.queryByText('Site Matriz')).toBeNull();
    fireEvent.change(statusFilter, { target: { value: 'all' } });
    expect(screen.getByText('Site Matriz')).toBeTruthy();
    expect(screen.getByText('Site Inativo')).toBeTruthy();
  });

  it('reabre o mesmo menu de contexto do /sites com clique direito e preserva notas', () => {
    renderList('c1');

    const row = screen.getByText('Site Matriz').closest('tr');
    expect(row).not.toBeNull();
    fireEvent.contextMenu(row!);

    expect(screen.getByRole('menuitem', { name: /Editar site/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Notas do site/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Energia/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Modo de manutenção/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Transferir Agentes/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Apagar/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('menuitem', { name: /Notas do site/ }));
    expect(screen.getByTestId('notes-panel').getAttribute('data-entity-id')).toBe('s1');
  });

  it('abre a criação de site com o cliente fixo e sem seletor de clientes', () => {
    renderList('c1');
    fireEvent.click(screen.getByRole('button', { name: /Novo Site/ }));

    const form = screen.getByTestId('site-form');
    expect(form.getAttribute('data-client-id')).toBe('c1');
    expect(form.getAttribute('data-clients')).toBe('0');
  });

  it('clique na linha continua navegando para o detalhe do site', () => {
    renderList('c1');
    fireEvent.click(screen.getByText('Site Matriz'));
    expect(screen.getByText('Detalhe do site')).toBeTruthy();
  });

  it('o filtro global ?client= continua funcionando sem a prop de cliente', () => {
    renderList(undefined, '/sites?client=c2');

    expect(screen.getByText('Site Outro Cliente')).toBeTruthy();
    expect(screen.queryByText('Site Matriz')).toBeNull();
    expect(screen.getByText('Total de sites')).toBeTruthy();
    const select = screen.getByRole('combobox', { name: 'Cliente' }) as HTMLSelectElement;
    expect(select.value).toBe('c2');
  });
});
