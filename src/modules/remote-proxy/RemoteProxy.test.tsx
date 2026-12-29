import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { sendRequestMock } = vi.hoisted(() => ({
  sendRequestMock: vi.fn(),
}));

vi.mock('./useProxyStream', () => ({
  bytesFromBase64: (b64: string) => new TextEncoder().encode(b64),
  useProxyStream: () => ({
    status: 'connected',
    error: null,
    sendRequest: sendRequestMock,
    onTunnelClose: () => () => {},
    onTunnelControl: () => () => {},
  }),
}));

import RemoteProxy from './RemoteProxy';

describe('RemoteProxy — contraste e tema padronizado', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('usa tokens padronizados sem text-muted-foreground e com alto contraste nos botões principais', () => {
    const { container } = render(
      <RemoteProxy sessionId="sess-1" agentId="agent-1" destinations={[]} />,
    );

    // Nenhum texto secundário deve usar text-muted-foreground (baixo contraste no dark mode).
    expect(container.querySelector('.text-muted-foreground')).toBeNull();

    // Botão "Navegar" usa texto branco explícito sobre bg-primary.
    const navigateBtn = screen.getByRole('button', { name: /^Navegar$/i });
    expect(navigateBtn.className).toContain('bg-primary');
    expect(navigateBtn.className).toContain('text-white');

    // Placeholder do input de URL é curto e usa placeholder:text-muted.
    const urlInput = screen.getByLabelText('URL de destino na rede local');
    expect(urlInput.className).toContain('bg-input');
    expect(urlInput.className).toContain('placeholder:text-muted');
    expect(urlInput.getAttribute('placeholder')).toBe('http://192.168.10.250:8006/');

    // Botão "Abrir no Router" do empty state tem texto branco sobre bg-primary.
    const routerButtons = screen.getAllByRole('button', { name: /Abrir no Router/i });
    expect(routerButtons.some((btn) => btn.className.includes('bg-primary') && btn.className.includes('text-white'))).toBe(true);
  });

  it('alterna para Discovery Router mantendo tokens consistentes e sem text-muted-foreground', () => {
    const { container } = render(
      <RemoteProxy sessionId="sess-1" agentId="agent-1" destinations={[]} />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Discovery Router$/i }));

    expect(screen.getByText('Discovery RMM Router')).toBeTruthy();
    expect(container.querySelector('.text-muted-foreground')).toBeNull();

    const mainRouterBtn = screen.getByRole('button', { name: /Abrir no Discovery Router/i });
    expect(mainRouterBtn.className).toContain('bg-primary');
    expect(mainRouterBtn.className).toContain('text-white');
  });
});
