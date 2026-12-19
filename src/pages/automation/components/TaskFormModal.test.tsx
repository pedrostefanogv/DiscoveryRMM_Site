import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/api', () => ({
  AppApprovalScopeType: { Global: 0, Client: 1, Site: 2, Agent: 3 },
  AppInstallationType: { Winget: 0, Chocolatey: 1, Custom: 2 },
  AutomationTaskActionType: {
    InstallPackage: 0,
    UpdatePackage: 1,
    RunScript: 2,
    CustomCommand: 3,
    RemovePackage: 4,
    UpdateOrInstallPackage: 5,
  },
  AutomationNotificationMode: { Silent: 0, Prompt: 1, Toast: 2, NativeToast: 3 },
  AutomationToastTiming: { Before: 0, After: 1 },
}));

vi.mock('@/hooks/useAutomation', () => ({
  useAutomationKnownTags: () => ({ data: [] }),
  useAutomationScripts: () => ({ data: { items: [] }, isLoading: false }),
  useAutomationScript: () => ({ data: undefined, isLoading: false }),
  useAutomationTask: () => ({ data: undefined, isLoading: false }),
  useCreateAutomationTask: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateAutomationTask: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/useClients', () => ({
  useClients: (includeInactive?: boolean) => ({
    data: [
      { id: 'c1', name: 'Acme' },
      { id: 'c2', name: 'Outra Empresa' },
      ...(includeInactive
        ? [{ id: 'c-inactive', name: 'Cliente Inativo', isActive: false }]
        : []),
    ],
  }),
}));

vi.mock('@/hooks/useSites', () => ({
  useSites: (clientId?: string, includeInactive?: boolean) => ({
    data: clientId
      ? [
          { id: 's1', clientId, name: 'Site Matriz', isActive: true },
          ...(includeInactive
            ? [{ id: 's-inactive', clientId, name: 'Site Inativo', isActive: false }]
            : []),
        ]
      : [],
  }),
}));

vi.mock('@/hooks/useAgents', () => ({
  useAgentsBySite: () => ({ data: [] }),
}));

vi.mock('@/hooks/useCustomFields', () => ({
  useAgentCustomFieldMap: () => ({ data: { definitions: [] } }),
  useCustomFieldsBoundToExecution: () => ({ data: [] }),
}));

vi.mock('@/components/custom-fields/CustomFieldsUsedByPanel', () => ({
  CustomFieldsUsedByPanel: () => null,
}));

vi.mock('./TaskCronAssistant', () => ({ TaskCronAssistant: () => null }));
vi.mock('./TaskPackagePickerModal', () => ({ TaskPackagePickerModal: () => null }));
vi.mock('./TaskTagSelector', () => ({ TaskTagSelector: () => null }));

import { AppApprovalScopeType } from '@/api';
import { TaskFormModal } from './TaskFormModal';

function renderForm(initialScope: {
  scopeType: number | string;
  clientId?: string;
  siteId?: string;
}) {
  return render(
    <MemoryRouter>
      <TaskFormModal
        open
        editing={null}
        editingId=""
        initialScope={initialScope}
        onClose={vi.fn()}
      />
    </MemoryRouter>,
  );
}

afterEach(() => cleanup());

describe('TaskFormModal — escopo inicial', () => {
  it('inicia a criação vinculada ao cliente', () => {
    renderForm({ scopeType: AppApprovalScopeType.Client, clientId: 'c1' });

    fireEvent.click(screen.getByRole('tab', { name: /Escopo & Tags/ }));

    const scope = screen.getByLabelText(/^Escopo/) as HTMLSelectElement;
    const client = screen.getByLabelText(/Cliente alvo/) as HTMLSelectElement;
    expect(scope.value).toBe(String(AppApprovalScopeType.Client));
    expect(client.value).toBe('c1');
    expect(screen.queryByLabelText(/Site alvo/)).toBeNull();
  });

  it('inicia a criação vinculada ao cliente e ao site', () => {
    renderForm({
      scopeType: AppApprovalScopeType.Site,
      clientId: 'c1',
      siteId: 's1',
    });

    fireEvent.click(screen.getByRole('tab', { name: /Escopo & Tags/ }));

    const scope = screen.getByLabelText(/^Escopo/) as HTMLSelectElement;
    const client = screen.getByLabelText(/Cliente alvo/) as HTMLSelectElement;
    const site = screen.getByLabelText(/Site alvo/) as HTMLSelectElement;
    expect(scope.value).toBe(String(AppApprovalScopeType.Site));
    expect(client.value).toBe('c1');
    expect(site.value).toBe('s1');
  });

  it('mantém visíveis os alvos inativos fornecidos pelo escopo inicial', () => {
    const { unmount } = renderForm({
      scopeType: AppApprovalScopeType.Client,
      clientId: 'c-inactive',
    });
    fireEvent.click(screen.getByRole('tab', { name: /Escopo & Tags/ }));
    expect(screen.getByRole('option', { name: 'Cliente Inativo (inativo)' })).toBeTruthy();
    expect((screen.getByLabelText(/Cliente alvo/) as HTMLSelectElement).value).toBe(
      'c-inactive',
    );
    unmount();

    renderForm({
      scopeType: AppApprovalScopeType.Site,
      clientId: 'c1',
      siteId: 's-inactive',
    });
    fireEvent.click(screen.getByRole('tab', { name: /Escopo & Tags/ }));
    expect(screen.getByRole('option', { name: 'Site Inativo (inativo)' })).toBeTruthy();
    expect((screen.getByLabelText(/Site alvo/) as HTMLSelectElement).value).toBe(
      's-inactive',
    );
  });
});
