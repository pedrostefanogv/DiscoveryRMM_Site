import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RequesterIdentityBadge } from "./RequesterIdentityBadge";

describe("RequesterIdentityBadge", () => {
  it("exibe 'Verificado via SSO' para oidc e saml2", () => {
    const { rerender } = render(
      <RequesterIdentityBadge requesterClientUserId="cu-1" requesterAuthMethod="oidc" />,
    );
    expect(screen.getByText("Verificado via SSO")).toBeTruthy();

    rerender(
      <RequesterIdentityBadge requesterClientUserId="cu-1" requesterAuthMethod="SAML2" />,
    );
    expect(screen.getByText("Verificado via SSO")).toBeTruthy();
  });

  it("exibe 'Identificado via AD (Agente)' para ad_agent_asserted", () => {
    render(
      <RequesterIdentityBadge
        requesterClientUserId="cu-1"
        requesterAuthMethod="ad_agent_asserted"
      />,
    );
    expect(screen.getByText("Identificado via AD (Agente)")).toBeTruthy();
  });

  it("exibe 'Portal do Cliente' quando há requesterClientUserId sem método específico", () => {
    render(<RequesterIdentityBadge requesterClientUserId="cu-1" />);
    expect(screen.getByText("Portal do Cliente")).toBeTruthy();
  });

  it("exibe 'Via Máquina' quando há agentId sem requesterClientUserId, requesterUserId ou método", () => {
    render(<RequesterIdentityBadge agentId="agent-123" />);
    expect(screen.getByText("Via Máquina")).toBeTruthy();
  });

  it("não renderiza badge quando há requesterUserId (técnico) mesmo com agentId", () => {
    const { container } = render(
      <RequesterIdentityBadge requesterUserId="tech-user-1" agentId="agent-123" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("não renderiza quando nenhuma identidade ou máquina é informada", () => {
    const { container } = render(<RequesterIdentityBadge />);
    expect(container.firstChild).toBeNull();
  });

  it("exibe requesterName quando showName é true", () => {
    render(
      <RequesterIdentityBadge
        agentId="agent-123"
        requesterName="DESKTOP-FIN01"
        showName
      />,
    );
    expect(screen.getByText("DESKTOP-FIN01")).toBeTruthy();
    expect(screen.getByText("Via Máquina")).toBeTruthy();
  });
});
