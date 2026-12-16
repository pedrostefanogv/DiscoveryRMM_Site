import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { hasAnyPermissionMock } = vi.hoisted(() => ({
  hasAnyPermissionMock: vi.fn((_perms?: string[]) => true),
}));

vi.mock('@/theme/ThemeContext', () => ({
  useTheme: () => ({
    mode: 'dark',
    toggleMode: vi.fn(),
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

  it('Header no mobile oferece botão de busca que expande o campo global', () => {
    render(
      <MemoryRouter>
        <Header onMenuClick={vi.fn()} />
      </MemoryRouter>,
    );

    const searchToggle = screen.getByRole('button', { name: 'Abrir busca global' });
    expect(searchToggle.className).toContain('sm:hidden');
    expect(searchToggle.className).toContain('h-11');

    fireEvent.click(searchToggle);

    expect(screen.getByLabelText('Buscar agentes, clientes, chamados')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fechar busca global' })).toBeTruthy();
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

  it('MobileBottomNav respeita permissões e aciona onOpenMenu', () => {
    hasAnyPermissionMock.mockImplementation((perms?: string[]) =>
      Boolean(perms?.includes('agents.view')),
    );
    const onOpenMenu = vi.fn();

    render(
      <MemoryRouter initialEntries={['/agents']}>
        <MobileBottomNav onOpenMenu={onOpenMenu} mobileMenuOpen={false} />
      </MemoryRouter>,
    );

    expect(screen.getByText('Início')).toBeTruthy();
    expect(screen.getByText('Agentes').closest('a')?.getAttribute('aria-current')).toBe('page');
    expect(screen.queryByText('Chamados')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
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
