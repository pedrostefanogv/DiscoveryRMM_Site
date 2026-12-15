import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Página de detalhes/consulta de um script de automação.
 *
 * Regressões cobertas:
 *  - o detalhe renderiza nome, tipo, versão e conteúdo em modo leitura;
 *  - "Editar" leva para a tela dedicada de edição.
 */
const { detail, auditEntries } = vi.hoisted(() => ({
  detail: {
    id: "s1",
    clientId: "c1",
    name: "Limpar temporarios",
    summary: "Remove arquivos temporarios",
    scriptType: "PowerShell",
    version: "2.0.0",
    isActive: true,
    lastUpdatedAt: "2026-01-01T00:00:00Z",
    createdAt: "2026-01-01T00:00:00Z",
    content: 'Write-Output "ok"',
    contentHashSha256: "abcdef0123456789",
    updatedAt: "2026-01-01T00:00:00Z",
  },
  auditEntries: [
    {
      id: "a1",
      scriptId: "s1",
      changeType: "Updated",
      reason: "Ajuste de output",
      oldValueJson: JSON.stringify({ version: "1.0.0", content: 'Write-Output "old"' }),
      newValueJson: JSON.stringify({ version: "2.0.0", content: 'Write-Output "ok"' }),
      changedBy: "user:u1",
      changedByName: "Pedro Stefano",
      changedByLogin: "pedro",
      changedByEmail: "pedro@empresa.com",
      ipAddress: "127.0.0.1",
      correlationId: "corr-1",
      changedAt: "2026-01-02T00:00:00Z",
    },
  ],
}));

vi.mock("@/auth/authorization", () => ({
  useAuthorization: () => ({
    canCreateAutomation: true,
    canEditAutomation: true,
    canDeleteAutomation: true,
    canExecuteAutomation: true,
    hasAnyPermission: () => true,
  }),
}));

vi.mock("@/components/custom-fields/CustomFieldsUsedByPanel", () => ({
  CustomFieldsUsedByPanel: () => null,
}));

vi.mock("@/hooks/useClients", () => ({
  useClients: () => ({ data: [{ id: "c1", name: "Cliente A" }] }),
}));

vi.mock("@/hooks/useSites", () => ({
  useSites: () => ({ data: [] }),
}));

vi.mock("@/hooks/useAgents", () => ({
  useAgentsBySite: () => ({ data: [] }),
}));

vi.mock("@/hooks/useCustomFields", () => ({
  useCustomFieldsBoundToExecution: () => ({ data: [], isLoading: false, isError: false }),
}));

vi.mock("@/hooks/useAutomation", () => ({
  useAutomationScript: () => ({ data: detail, isLoading: false, isError: false, refetch: vi.fn() }),
  useAutomationScriptAudit: () => ({ data: auditEntries, isLoading: false, isError: false, refetch: vi.fn() }),
  useAutomationScriptExecutions: () => ({
    data: { items: [], returnedItems: 0, cursor: null, nextCursor: null, hasMore: false, limit: 10 },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useTestAutomationScript: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useScriptTestResult: () => ({ data: undefined, isLoading: false }),
}));

import AutomationScriptViewPage from "./AutomationScriptViewPage";

function renderAt(entry: string) {
  const router = createMemoryRouter(
    [
      { path: "/automation/scripts/:id", element: <AutomationScriptViewPage /> },
      { path: "/automation/scripts/:id/edit", element: <p>editor de script</p> },
      { path: "/automation/scripts", element: <p>lista de scripts</p> },
    ],
    { initialEntries: [entry] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AutomationScriptViewPage", () => {
  it("mostra os dados e o conteúdo do script em modo consulta", () => {
    renderAt("/automation/scripts/s1");

    expect(screen.getByText("Limpar temporarios")).toBeTruthy();
    expect(screen.getByText("Cliente A")).toBeTruthy();
    expect(screen.getAllByText("PowerShell").length).toBeGreaterThan(0);
    expect(screen.getByText("v2.0.0")).toBeTruthy();
    expect((screen.getByLabelText("Conteúdo do script") as HTMLTextAreaElement).value).toBe(
      'Write-Output "ok"',
    );
  });

  it("leva para a edição ao clicar em Editar", async () => {
    renderAt("/automation/scripts/s1");
    fireEvent.click(screen.getByRole("button", { name: /editar/i }));
    expect(await screen.findByText("editor de script")).toBeTruthy();
  });

  it("exibe a aba Auditoria com autor enriquecido e sem Registrar consumo", () => {
    renderAt("/automation/scripts/s1");
    fireEvent.click(screen.getByRole("tab", { name: /^Auditoria$/i }));

    expect(screen.queryByRole("button", { name: /registrar consumo/i })).toBeNull();
    expect(screen.getByText("Pedro Stefano")).toBeTruthy();
    expect(screen.getByText(/Ajuste de output/)).toBeTruthy();
    expect(screen.getByText("Versão: 1.0.0 → 2.0.0")).toBeTruthy();
  });

  it("exibe campos detectados no código na aba Campos customizados", () => {
    detail.content = 'Write-Output \'MDZ_COLLECT: {"name":"teamviewer_id","value":"123"}\'';
    try {
      renderAt("/automation/scripts/s1");
      fireEvent.click(screen.getByRole("tab", { name: /Campos customizados/i }));
      expect(screen.getByText("teamviewer_id")).toBeTruthy();
    } finally {
      detail.content = 'Write-Output "ok"';
    }
  });
});
