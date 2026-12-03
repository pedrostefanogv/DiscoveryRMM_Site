import { useMemo, useState } from 'react';
import { Badge, Button, Icon, Input, Loading, Modal, Select } from '@/components/ui';
import { useClients } from '@/hooks/useClients';
import { useTicketWorklogsReport } from '@/hooks/useTickets';
import { formatDateTime } from '@/utils/format';

function formatHours(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function TicketWorklogsReportModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [clientId, setClientId] = useState('');
  const [billableOnly, setBillableOnly] = useState(false);

  const clientsQuery = useClients();
  const clientOptions = useMemo(
    () => [
      { value: '', label: 'Todos os clientes' },
      ...(clientsQuery.data ?? []).map((c) => ({ value: c.id, label: c.name })),
    ],
    [clientsQuery.data],
  );

  const reportQuery = useTicketWorklogsReport(
    {
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(clientId ? { clientId } : {}),
      ...(billableOnly ? { billableOnly: true } : {}),
    },
    open,
  );

  const report = reportQuery.data;

  const exportCsv = () => {
    if (!report || report.items.length === 0) return;
    const headers = [
      'Data',
      'Cliente',
      'Chamado',
      'TicketId',
      'Tecnico',
      'Minutos',
      'Faturavel',
      'Descricao',
    ];
    const rows = report.items.map((item) =>
      [
        formatDateTime(item.workDate),
        item.clientName,
        item.ticketTitle,
        item.ticketId,
        item.userName,
        item.minutes,
        item.isBillable ? 'Sim' : 'Nao',
        item.description ?? '',
      ]
        .map(escapeCsvCell)
        .join(';'),
    );
    const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(';'), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `worklogs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal open={open} onClose={onClose} title="Relatório de Horas & Faturamento">
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Input
            label="De"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <Input
            label="Até"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
          <Select
            label="Cliente"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            options={clientOptions}
          />
          <div className="flex items-end pb-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={billableOnly}
                onChange={(e) => setBillableOnly(e.target.checked)}
              />
              Somente faturáveis
            </label>
          </div>
        </div>

        {reportQuery.isLoading ? (
          <Loading />
        ) : !report ? (
          <p className="text-sm text-muted">Nenhum dado disponível.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-surface-light/40 p-3">
                <p className="text-xs text-muted">Total registrado</p>
                <p className="text-lg font-semibold text-foreground">
                  {formatHours(report.totalMinutes)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface-light/40 p-3">
                <p className="text-xs text-muted">Horas faturáveis</p>
                <p className="text-lg font-semibold text-success">
                  {formatHours(report.billableMinutes)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface-light/40 p-3">
                <p className="text-xs text-muted">Não faturáveis</p>
                <p className="text-lg font-semibold text-muted-foreground">
                  {formatHours(report.nonBillableMinutes)}
                </p>
              </div>
            </div>

            {report.byClient.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted">
                Nenhum lançamento encontrado para os filtros selecionados.
              </p>
            ) : (
              <div className="max-h-64 overflow-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-surface-light/60 text-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">Cliente</th>
                      <th className="px-3 py-2 font-medium">Lançamentos</th>
                      <th className="px-3 py-2 font-medium">Faturável</th>
                      <th className="px-3 py-2 font-medium">Não faturável</th>
                      <th className="px-3 py-2 font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {report.byClient.map((row) => (
                      <tr key={row.clientId}>
                        <td className="px-3 py-2 font-medium text-foreground">{row.clientName}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.entriesCount}</td>
                        <td className="px-3 py-2">
                          <Badge color="success">{formatHours(row.billableMinutes)}</Badge>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {formatHours(row.nonBillableMinutes)}
                        </td>
                        <td className="px-3 py-2 font-semibold text-foreground">
                          {formatHours(row.totalMinutes)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" type="button" onClick={onClose}>
                Fechar
              </Button>
              <Button
                type="button"
                onClick={exportCsv}
                disabled={report.items.length === 0}
              >
                <Icon name="download" className="h-4 w-4" /> Exportar CSV
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
