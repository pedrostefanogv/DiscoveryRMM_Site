import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { hasAnyPermissionMock, toggleModeMock } = vi.hoisted(() => ({
  hasAnyPermissionMock: vi.fn((_perms?: string[]) => true),
  toggleModeMock: vi.fn(),
}));

vi.mock('@/theme/ThemeContext', () => ({
  useTheme: () => ({
    mode: 'dark',
    toggleMode: toggleModeMock,
    branding: {
      applicationName: 'Discovery RMM',
      companyName: 'Discovery',
      showLoginFeatureCards: true,
    },
  }),
}));

vi.mock('@/auth/authorization', () => ({
  useAuthorization: () => ({
    hasAnyPermission: hasAnyPermissionMock,
  }),
}));

vi.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({
    logout: vi.fn(),
    isAuthenticated: true,
    session: { stage: 'authenticated', expiresAt: null },
  }),
}));

vi.mock('@/hooks/useIdentity', () => ({
  useMyProfile: () => ({
    data: { fullName: 'Operador Teste', login: 'operador', email: 'op@test.local' },
  }),
}));

vi.mock('@/hooks/useSearch', () => ({
  useSearch: () => ({
    query: '',
    setQuery: vi.fn(),
    results: null,
    loading: false,
    error: null,
  }),
}));

vi.mock('@/components/RealtimeConnectionStatus', () => ({
  RealtimeConnectionStatus: () => <div data-testid="realtime-status" />,
}));

vi.mock('@/components/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notification-bell" />,
}));

vi.mock('@/components/ui/ParticlesBackground', () => ({
  ParticlesBackground: () => <div data-testid="particles" />,
}));

import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { AuthLayout } from '@/components/auth/AuthLayout';
import { MobileBottomNav } from './MobileBottomNav';
import { PwaBanner } from './PwaBanner';
import { MobileFilterDrawer } from '@/components/ui/MobileFilterDrawer';

describe('Layout mobile — Sidebar, Header e AuthLayout', () => {
  afterEach(() => cleanup());

  it('Sidebar no drawer mobile exibe filtro e rótulos mesmo com collapsed=true', () => {
    render(
      <MemoryRouter>
        <Sidebar
          collapsed={true}
          onToggle={vi.fn()}
          isDesktop={false}
          mobileOpen={true}
          onCloseMobile={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByLabelText('Filtrar menu')).toBeTruthy();
    const closeBtn = screen.getByRole('button', { name: 'Fechar menu lateral' });
    expect(closeBtn.className).toContain('h-11');
    expect(closeBtn.className).toContain('w-11');
  });

  it('Header no mobile remove botão de menu duplicado e oferece botão de busca que expande o campo global', () => {
    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    );

    expect(screen.queryByRole('button', { name: 'Abrir menu lateral' })).toBeNull();

    const searchToggle = screen.getByRole('button', { name: 'Abrir busca global' });
    expect(searchToggle.className).toContain('sm:hidden');
    expect(searchToggle.className).toContain('h-11');

    fireEvent.click(searchToggle);

    expect(screen.getByLabelText('Buscar agentes, clientes, chamados')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fechar busca global' })).toBeTruthy();
  });

  it('Header move o alternador de tema para dentro do menu do usuário', () => {
    toggleModeMock.mockReset();
    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    );

    // Fora do menu do usuário, não deve existir o botão de tema no topo
    expect(screen.queryByRole('button', { name: /Mudar para tema/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Conta de Operador Teste' }));
    const themeItem = screen.getByRole('menuitem', { name: 'Mudar para tema claro' });
    expect(themeItem).toBeTruthy();

    fireEvent.click(themeItem);
    expect(toggleModeMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('AuthLayout oculta os 4 cards informativos no mobile (hidden lg:grid)', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/auth/login']}>
        <Routes>
          <Route path="/auth" element={<AuthLayout />}>
            <Route path="login" element={<div data-testid="login-form">Form</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('login-form')).toBeTruthy();
    const cardsGrid = container.querySelector('.hidden.lg\\:grid');
    expect(cardsGrid).toBeTruthy();
  });

  it('MobileBottomNav adapta itens conforme a página atual e respeita permissões', () => {
    const onOpenMenu = vi.fn();

    // 1. Dashboard (padrão)
    hasAnyPermissionMock.mockImplementation(() => true);
    const { unmount: u1 } = render(
      <MemoryRouter initialEntries={['/']}>
        <MobileBottomNav onOpenMenu={onOpenMenu} mobileMenuOpen={false} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Início').closest('a')?.getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('Agentes')).toBeTruthy();
    expect(screen.getByText('Chamados')).toBeTruthy();
    expect(screen.getByText('Fila')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
    u1();

    // 2. Detalhe do Agente (/agents/:id e com trailing slash /agents/:id/)
    const { unmount: u2 } = render(
      <MemoryRouter initialEntries={['/agents/a-1/']}>
        <MobileBottomNav onOpenMenu={onOpenMenu} mobileMenuOpen={false} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Remoto').closest('a')?.getAttribute('href')).toBe(
      '/agents/remote-session?agentId=a-1&tab=screen&autoConnect=1',
    );
    expect(screen.getByText('Terminal').closest('a')?.getAttribute('href')).toBe(
      '/agents/remote-session?agentId=a-1&tab=terminal&autoConnect=1',
    );
    expect(screen.getByText('Arquivos').closest('a')?.getAttribute('href')).toBe(
      '/agents/remote-session?agentId=a-1&tab=files&autoConnect=1',
    );
    expect(screen.getByText('Chat').closest('a')?.getAttribute('href')).toBe(
      '/agents/a-1/support-chat?start=1',
    );
    u2();

    // 2b. Detalhe do Agente sem permissão remota/chat usa slugs canônicos das abas
    hasAnyPermissionMock.mockImplementation(() => false);
    const { unmount: u2b } = render(
      <MemoryRouter initialEntries={['/agents/a-1?tab=sensores']}>
        <MobileBottomNav onOpenMenu={onOpenMenu} mobileMenuOpen={false} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Sensores' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'Apps' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Logs' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chamados' })).toBeTruthy();
    u2b();
    hasAnyPermissionMock.mockImplementation(() => true);

    // 3. Detalhe do Chamado (/tickets/:id)
    const { unmount: u3 } = render(
      <MemoryRouter initialEntries={['/tickets/t-1']}>
        <MobileBottomNav onOpenMenu={onOpenMenu} mobileMenuOpen={false} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Comentários' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'Timeline' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Anexos' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chat' })).toBeTruthy();
    u3();

    // 4. Automação (/automation)
    const { unmount: u4 } = render(
      <MemoryRouter initialEntries={['/automation/scripts']}>
        <MobileBottomNav onOpenMenu={onOpenMenu} mobileMenuOpen={false} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Scripts').closest('a')?.getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('Tarefas')).toBeTruthy();
    expect(screen.getByText('Operações')).toBeTruthy();
    u4();

    // 5. Filtragem por permissão em /agents (sem clients/sensors/patches) e encaminhamento de ref no Menu
    const menuRef = { current: null as HTMLButtonElement | null };
    hasAnyPermissionMock.mockImplementation((perms?: string[]) =>
      Boolean(perms?.includes('agents.view')),
    );
    render(
      <MemoryRouter initialEntries={['/agents']}>
        <MobileBottomNav onOpenMenu={onOpenMenu} mobileMenuOpen={false} menuButtonRef={menuRef} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Agentes')).toBeTruthy();
    expect(screen.queryByText('Clientes')).toBeNull();
    expect(menuRef.current).toBe(screen.getByRole('button', { name: 'Menu' }));
    hasAnyPermissionMock.mockImplementation(() => true);
  });

  it('PwaBanner exibe aviso offline quando navigator.onLine é false', () => {
    const originalOnLine = navigator.onLine;
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const qc = new QueryClient();

    render(
      <QueryClientProvider client={qc}>
        <PwaBanner />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('status').textContent).toContain('Sem conexão com a internet');
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: originalOnLine });
  });

  it('MobileFilterDrawer abre, exibe badge de contagem e fecha com Escape', () => {
    const onOpen = vi.fn();
    const onClose = vi.fn();
    const onClear = vi.fn();

    const { rerender } = render(
      <MobileFilterDrawer open={false} onOpen={onOpen} onClose={onClose} activeCount={2} onClear={onClear}>
        <div>Filtro interno</div>
      </MobileFilterDrawer>,
    );

    const trigger = screen.getByRole('button', { name: 'Filtros (2 ativos)' });
    fireEvent.click(trigger);
    expect(onOpen).toHaveBeenCalledTimes(1);

    rerender(
      <MobileFilterDrawer open={true} onOpen={onOpen} onClose={onClose} activeCount={2} onClear={onClear}>
        <div>Filtro interno</div>
      </MobileFilterDrawer>,
    );

    expect(screen.getByRole('dialog', { name: 'Filtros' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
