import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TicketKanbanBoard } from './TicketKanbanBoard';
import type { Ticket, WorkflowState } from '@/api';

const states: WorkflowState[] = [
  { id: 's1', clientId: null, name: 'Aberto', color: '#3b82f6', sortOrder: 1, isInitial: true, isFinal: false, pausesSla: false },
  { id: 's2', clientId: null, name: 'Em atendimento', color: '#f59e0b', sortOrder: 2, isInitial: false, isFinal: false, pausesSla: false },
];

const tickets: Ticket[] = [
  {
    id: 't1-abcdef12',
    title: 'Falha na impressora',
    description: 'Sem resposta',
    priority: 'High',
    clientId: 'c1',
    siteId: 'site1',
    workflowStateId: 's1',
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-16T10:00:00Z',
    slaBreached: false,
    onHold: false,
  } as Ticket,
];

describe('TicketKanbanBoard — seletor mobile de estado', () => {
  afterEach(() => cleanup());

  it('permite mover o card de estado sem arrastar via seletor mobile', () => {
    const onMoveState = vi.fn().mockResolvedValue(undefined);
    const onOpenTicket = vi.fn();

    render(
      <TicketKanbanBoard
        tickets={tickets}
        states={states}
        clientNames={new Map([['c1', 'Acme']])}
        userNames={new Map()}
        onOpenTicket={onOpenTicket}
        onMoveState={onMoveState}
      />,
    );

    const select = screen.getByLabelText('Mover chamado para estado') as HTMLSelectElement;
    fireEvent.click(select);
    expect(onOpenTicket).not.toHaveBeenCalled();

    fireEvent.change(select, { target: { value: 's2' } });
    expect(onMoveState).toHaveBeenCalledWith(tickets[0], 's2');
  });
});
