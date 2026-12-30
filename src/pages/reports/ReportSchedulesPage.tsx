import { formatDateTime } from '@/utils/format';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';

import {
  Icon,
  Badge,
  Button,
  Card,
  CardHeader,
  ErrorDisplay,
  Input,
  Loading,
  Select,
  PageHeader,
  ConfirmDialog,
} from '@/components/ui';
import {
  reportSchedulesApi,
  type ReportDeliveryMode,
  type ReportEmailDeliveryMode,
  type ReportSchedule,
  type CreateReportScheduleRequest,
  type UpdateReportScheduleRequest,
} from '@/api/report-schedules';
import { useReportTemplates } from '@/hooks';
import { getReportFormatLabel, normalizeReportFormat } from './reportConstants';

const FREQUENCY_LABELS: Record<number, string> = {
  0: 'Diário',
  1: 'Semanal',
  2: 'Mensal',
};

const WEEKDAYS_QUARTZ: Record<number, string> = {
  1: 'Dom',
  2: 'Seg',
  3: 'Ter',
  4: 'Qua',
  5: 'Qui',
  6: 'Sex',
  7: 'Sáb',
};

const DELIVERY_MODE_LABELS: Record<ReportDeliveryMode, string> = {
  storage: 'Apenas histórico',
  email: 'E-mail',
  webhook: 'Webhook',
};

const EMAIL_DELIVERY_MODE_LABELS: Record<ReportEmailDeliveryMode, string> = {
  default: 'Padrão do servidor',
  attachment: 'Anexo',
  secure_link: 'Link seguro',
  both: 'Anexo + Link seguro',
};

const COMMON_TIME_ZONES = [
  'UTC',
  'America/Sao_Paulo',
  'America/Fortaleza',
  'America/Manaus',
  'America/Cuiaba',
  'America/Belem',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Europe/Lisbon',
  'Europe/London',
  'Europe/Berlin',
];

function getDefaultTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return resolved || 'UTC';
  } catch {
    return 'UTC';
  }
}

function normalizeDeliveryMode(raw: unknown): ReportDeliveryMode {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'email' || s === 'webhook') return s;
  return 'storage';
}

function normalizeEmailDeliveryMode(raw: unknown): ReportEmailDeliveryMode {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'attachment' || s === 'secure_link' || s === 'both') return s;
  return 'default';
}

type FormState = {
  name: string;
  templateId: string;
  frequency: number;
  dayOfWeek: number;
  dayOfMonth: number;
  hourUtc: number;
  minuteUtc: number;
  timeZoneId: string;
  format: number;
  deliveryMode: ReportDeliveryMode;
  emailDeliveryMode: ReportEmailDeliveryMode;
  recipients: string;
  webhookUrl: string;
  retentionDaysOverride: string;
  maxRetainedExecutions: string;
  isActive: boolean;
};

function createDefaultForm(templateId = ''): FormState {
  return {
    name: '',
    templateId,
    frequency: 0,
    dayOfWeek: 2,
    dayOfMonth: 1,
    hourUtc: 8,
    minuteUtc: 0,
    timeZoneId: getDefaultTimeZone(),
    format: 3,
    deliveryMode: 'storage',
    emailDeliveryMode: 'default',
    recipients: '',
    webhookUrl: '',
    retentionDaysOverride: '',
    maxRetainedExecutions: '',
    isActive: true,
  };
}

function utcToLocalHourMinute(hourUtc: number, minuteUtc: number): { hour: number; minute: number } {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc, minuteUtc));
  return { hour: d.getHours(), minute: d.getMinutes() };
}

function localToUtcHourMinute(hourLocal: number, minuteLocal: number): { hourUtc: number; minuteUtc: number } {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hourLocal, minuteLocal);
  return { hourUtc: d.getUTCHours(), minuteUtc: d.getUTCMinutes() };
}

function buildSchedulePreview(form: FormState): string {
  const local = utcToLocalHourMinute(form.hourUtc, form.minuteUtc);
  const hh = String(local.hour).padStart(2, '0');
  const mm = String(local.minute).padStart(2, '0');
  let when = `${FREQUENCY_LABELS[form.frequency] ?? 'Diário'} às ${hh}:${mm}`;
  if (form.frequency === 1) {
    when += ` (${WEEKDAYS_QUARTZ[form.dayOfWeek] ?? '?'})`;
  } else if (form.frequency === 2) {
    when += ` (dia ${form.dayOfMonth})`;
  }
  const formatLabel = getReportFormatLabel(form.format);
  let delivery = 'salvo no histórico de execuções';
  if (form.deliveryMode === 'email') {
    const count = form.recipients
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean).length;
    const modeLabel = EMAIL_DELIVERY_MODE_LABELS[form.emailDeliveryMode];
    delivery = `enviado por e-mail (${modeLabel})${count > 0 ? ` para ${count} destinatário(s)` : ''}`;
  } else if (form.deliveryMode === 'webhook') {
    delivery = `enviado via webhook${form.webhookUrl.trim() ? ` para ${form.webhookUrl.trim()}` : ''}`;
  }
  return `${when} (${form.timeZoneId || 'UTC'}) · ${formatLabel} · ${delivery}.`;
}

export default function ReportSchedulesPage() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const preselectedTemplateId = searchParams.get('templateId') || '';
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(Boolean(preselectedTemplateId));
  const [form, setForm] = useState<FormState>(() => createDefaultForm(preselectedTemplateId));

  const templatesQuery = useReportTemplates({ isActive: true });
  const templateOptions = useMemo(
    () => [
      { value: '', label: 'Selecione um template...' },
      ...(templatesQuery.data ?? []).map((t) => ({ value: t.id, label: t.name })),
    ],
    [templatesQuery.data],
  );
  const templateNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of templatesQuery.data ?? []) map.set(t.id, t.name);
    return map;
  }, [templatesQuery.data]);

  const timeZoneOptions = useMemo(() => {
    const set = new Set<string>(COMMON_TIME_ZONES);
    const localTz = getDefaultTimeZone();
    if (localTz) set.add(localTz);
    if (form.timeZoneId) set.add(form.timeZoneId);
    return Array.from(set).sort().map((tz) => ({ value: tz, label: tz }));
  }, [form.timeZoneId]);

  useEffect(() => {
    if (preselectedTemplateId && !editingId) {
      setShowCreate(true);
      setForm((prev) => ({ ...prev, templateId: preselectedTemplateId }));
    }
  }, [preselectedTemplateId, editingId]);

  const { data: schedules = [], isLoading, error, refetch } = useQuery({
    queryKey: ['report-schedules'],
    queryFn: () => reportSchedulesApi.list(),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => reportSchedulesApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['report-schedules'] });
      toast.success('Agendamento excluído');
    },
    onError: () => toast.error('Erro ao excluir'),
  });

  const saveMutation = useMutation({
    mutationFn: (data: CreateReportScheduleRequest | UpdateReportScheduleRequest) =>
      editingId
        ? reportSchedulesApi.update(editingId, data as UpdateReportScheduleRequest)
        : reportSchedulesApi.create(data as CreateReportScheduleRequest),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['report-schedules'] });
      toast.success(editingId ? 'Agendamento atualizado' : 'Agendamento criado');
      resetForm();
    },
    onError: (err) => toast.error(err instanceof Error && err.message ? err.message : 'Erro ao salvar'),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      reportSchedulesApi.update(id, { isActive }),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['report-schedules'] });
      toast.success(vars.isActive ? 'Agendamento ativado' : 'Agendamento pausado');
    },
    onError: () => toast.error('Erro ao alterar status do agendamento'),
  });

  const resetForm = () => {
    setEditingId(null);
    setShowCreate(false);
    setForm(createDefaultForm());
  };

  const handleSave = () => {
    if (!form.templateId.trim()) {
      toast.error('Selecione um template de relatório');
      return;
    }
    if (!form.name.trim()) {
      toast.error('Informe um nome para o agendamento');
      return;
    }

    const recipientsList = form.recipients
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (form.deliveryMode === 'email' && recipientsList.length === 0) {
      toast.error('Informe ao menos um destinatário de e-mail');
      return;
    }

    if (form.deliveryMode === 'webhook') {
      const url = form.webhookUrl.trim();
      if (!url || !/^https?:\/\//i.test(url)) {
        toast.error('Informe uma URL de webhook válida (http:// ou https://)');
        return;
      }
    }

    const retentionDays = form.retentionDaysOverride.trim()
      ? Number(form.retentionDaysOverride)
      : null;
    const maxRetained = form.maxRetainedExecutions.trim()
      ? Number(form.maxRetainedExecutions)
      : null;

    if (retentionDays !== null && (!Number.isInteger(retentionDays) || retentionDays < 1)) {
      toast.error('Dias de retenção deve ser um número inteiro positivo');
      return;
    }
    if (maxRetained !== null && (!Number.isInteger(maxRetained) || maxRetained < 1)) {
      toast.error('Máximo de execuções retidas deve ser um número inteiro positivo');
      return;
    }

    const payload: CreateReportScheduleRequest = {
      name: form.name.trim(),
      templateId: form.templateId,
      frequency: form.frequency,
      hourUtc: form.hourUtc,
      minuteUtc: form.minuteUtc,
      timeZoneId: form.timeZoneId.trim() || 'UTC',
      format: normalizeReportFormat(form.format),
      dayOfWeek: form.frequency === 1 ? form.dayOfWeek : undefined,
      dayOfMonth: form.frequency === 2 ? form.dayOfMonth : undefined,
      deliveryMode: form.deliveryMode,
      emailDeliveryMode: form.deliveryMode === 'email' ? form.emailDeliveryMode : 'default',
      recipients: form.deliveryMode === 'email' ? recipientsList : null,
      webhookUrl: form.deliveryMode === 'webhook' ? form.webhookUrl.trim() : null,
      retentionDaysOverride: retentionDays,
      maxRetainedExecutions: maxRetained,
      isActive: form.isActive,
    };
    saveMutation.mutate(payload);
  };

  const formatSchedule = (schedule: ReportSchedule) => {
    const local = utcToLocalHourMinute(schedule.hourUtc, schedule.minuteUtc);
    const hour = String(local.hour).padStart(2, '0');
    const min = String(local.minute).padStart(2, '0');
    let desc = `${FREQUENCY_LABELS[schedule.frequency] ?? '?'} às ${hour}:${min}`;
    if (schedule.frequency === 1 && schedule.dayOfWeek != null) {
      desc += ` (${WEEKDAYS_QUARTZ[schedule.dayOfWeek] ?? '?'})`;
    } else if (schedule.frequency === 2 && schedule.dayOfMonth != null) {
      desc += ` (dia ${schedule.dayOfMonth})`;
    }
    if (schedule.timeZoneId) {
      desc += ` · ${schedule.timeZoneId}`;
    }
    return desc;
  };

  if (isLoading) return <Loading message="Carregando agendamentos..." />;
  if (error) return <ErrorDisplay message={error.message} onRetry={() => refetch()} />;

  const localTime = utcToLocalHourMinute(form.hourUtc, form.minuteUtc);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agendamentos de Relatórios"
        description="Configure a geração automática e o modo de entrega de relatórios em intervalos programados"
      >
        <Button onClick={() => setShowCreate(true)} disabled={showCreate || !!editingId}>
          <Icon name="add" className="w-4 h-4 mr-2" />
          Novo Agendamento
        </Button>
      </PageHeader>

      {(showCreate || editingId) && (
        <Card>
          <CardHeader title={editingId ? 'Editar Agendamento' : 'Novo Agendamento'} />
          <div className="p-4 space-y-4">
            <Input
              label="Nome"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Ex: Resumo Executivo Semanal"
            />
            <Select
              label="Template de Relatório"
              value={form.templateId}
              disabled={Boolean(editingId)}
              onChange={(e) => {
                const nextId = e.target.value;
                const matched = (templatesQuery.data ?? []).find((t) => t.id === nextId);
                setForm({
                  ...form,
                  templateId: nextId,
                  name: form.name || matched?.name || '',
                });
              }}
              options={templateOptions}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <Select
                label="Frequência"
                value={String(form.frequency)}
                onChange={(e) =>
                  setForm({ ...form, frequency: Number(e.target.value) })
                }
                options={[
                  { value: '0', label: 'Diário' },
                  { value: '1', label: 'Semanal' },
                  { value: '2', label: 'Mensal' },
                ]}
              />
              <Select
                label="Formato"
                value={String(form.format)}
                onChange={(e) => setForm({ ...form, format: Number(e.target.value) })}
                options={[
                  { value: '3', label: 'Markdown' },
                  { value: '0', label: 'Excel (XLSX)' },
                  { value: '2', label: 'CSV' },
                  { value: '4', label: 'PDF (Servidor)' },
                ]}
              />
              <Select
                label="Fuso horário"
                value={form.timeZoneId}
                onChange={(e) => setForm({ ...form, timeZoneId: e.target.value })}
                options={timeZoneOptions}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Hora (Local)"
                type="number"
                min={0}
                max={23}
                value={String(localTime.hour)}
                onChange={(e) => {
                  const { hourUtc, minuteUtc } = localToUtcHourMinute(Number(e.target.value), localTime.minute);
                  setForm({ ...form, hourUtc, minuteUtc });
                }}
                hint={`Equivalente em UTC: ${String(form.hourUtc).padStart(2, '0')}:${String(form.minuteUtc).padStart(2, '0')} UTC`}
              />
              <Input
                label="Minuto (Local)"
                type="number"
                min={0}
                max={59}
                value={String(localTime.minute)}
                onChange={(e) => {
                  const { hourUtc, minuteUtc } = localToUtcHourMinute(localTime.hour, Number(e.target.value));
                  setForm({ ...form, hourUtc, minuteUtc });
                }}
              />
            </div>
            {form.frequency === 1 && (
              <Select
                label="Dia da Semana"
                value={String(form.dayOfWeek)}
                onChange={(e) =>
                  setForm({ ...form, dayOfWeek: Number(e.target.value) })
                }
                options={[
                  { value: '1', label: 'Domingo' },
                  { value: '2', label: 'Segunda-feira' },
                  { value: '3', label: 'Terça-feira' },
                  { value: '4', label: 'Quarta-feira' },
                  { value: '5', label: 'Quinta-feira' },
                  { value: '6', label: 'Sexta-feira' },
                  { value: '7', label: 'Sábado' },
                ]}
              />
            )}
            {form.frequency === 2 && (
              <Input
                label="Dia do Mês"
                type="number"
                min={1}
                max={31}
                value={String(form.dayOfMonth)}
                onChange={(e) =>
                  setForm({ ...form, dayOfMonth: Number(e.target.value) })
                }
              />
            )}

            <div className="rounded-xl border border-border bg-surface-light/50 p-4 space-y-4">
              <h4 className="text-sm font-semibold text-foreground">Entrega</h4>
              <div className="grid gap-4 sm:grid-cols-2">
                <Select
                  label="Modo de Entrega"
                  value={form.deliveryMode}
                  onChange={(e) =>
                    setForm({ ...form, deliveryMode: normalizeDeliveryMode(e.target.value) })
                  }
                  options={[
                    { value: 'storage', label: 'Apenas histórico (Storage)' },
                    { value: 'email', label: 'E-mail' },
                    { value: 'webhook', label: 'Webhook (HTTP POST)' },
                  ]}
                />
                {form.deliveryMode === 'email' && (
                  <Select
                    label="Formato de Entrega do E-mail"
                    value={form.emailDeliveryMode}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        emailDeliveryMode: normalizeEmailDeliveryMode(e.target.value),
                      })
                    }
                    options={[
                      { value: 'default', label: 'Padrão do servidor' },
                      { value: 'attachment', label: 'Anexo' },
                      { value: 'secure_link', label: 'Link seguro expirável' },
                      { value: 'both', label: 'Anexo + Link seguro' },
                    ]}
                  />
                )}
              </div>

              {form.deliveryMode === 'email' && (
                <Input
                  label="Destinatários (separados por vírgula)"
                  value={form.recipients}
                  onChange={(e) => setForm({ ...form, recipients: e.target.value })}
                  placeholder="gestor@empresa.com, operacoes@empresa.com"
                />
              )}

              {form.deliveryMode === 'webhook' && (
                <Input
                  label="URL do Webhook"
                  type="url"
                  value={form.webhookUrl}
                  onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })}
                  placeholder="https://hooks.exemplo.com/relatorios"
                  hint="As requisições incluem assinatura HMAC em X-Discovery-Signature."
                />
              )}
            </div>

            <div className="rounded-xl border border-border bg-surface-light/50 p-4 space-y-3">
              <h4 className="text-sm font-semibold text-foreground">Retenção (opcional)</h4>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Dias de retenção"
                  type="number"
                  min={1}
                  placeholder="Padrão do servidor"
                  value={form.retentionDaysOverride}
                  onChange={(e) => setForm({ ...form, retentionDaysOverride: e.target.value })}
                />
                <Input
                  label="Máximo de execuções retidas"
                  type="number"
                  min={1}
                  placeholder="Padrão do servidor"
                  value={form.maxRetainedExecutions}
                  onChange={(e) => setForm({ ...form, maxRetainedExecutions: e.target.value })}
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="rounded border-border bg-surface-light"
              />
              Agendamento ativo
            </label>

            <div className="rounded-lg border border-border bg-surface-light px-3 py-2 text-xs text-muted">
              <span className="font-semibold text-foreground">Prévia: </span>
              {buildSchedulePreview(form)}
            </div>

            <div className="flex gap-2">
              <Button onClick={handleSave} disabled={saveMutation.isPending}>
                {saveMutation.isPending ? 'Salvando...' : 'Salvar'}
              </Button>
              <Button variant="secondary" onClick={resetForm}>
                Cancelar
              </Button>
            </div>
          </div>
        </Card>
      )}

      {schedules.length === 0 ? (
        <Card>
          <div className="p-8 text-center text-muted-foreground">
            <Icon name="event" className="w-12 h-12 mx-auto mb-4 opacity-50" />
            <p>Nenhum agendamento configurado</p>
            <p className="text-sm">Crie agendamentos para gerar relatórios automaticamente</p>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4">
          {schedules.map((schedule) => {
            const deliveryMode = normalizeDeliveryMode(schedule.deliveryMode);
            const emailMode = normalizeEmailDeliveryMode(schedule.emailDeliveryMode);
            return (
              <Card key={schedule.id}>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold">{schedule.name}</h3>
                        <Badge color={schedule.isActive ? 'success' : 'slate'}>
                          {schedule.isActive ? 'Ativo' : 'Pausado'}
                        </Badge>
                        <Badge color="primary">
                          {DELIVERY_MODE_LABELS[deliveryMode]}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted mt-0.5">
                        Template: {templateNameById.get(schedule.templateId) ?? schedule.templateId}
                      </p>
                      <div className="flex flex-wrap gap-3 mt-2 text-sm text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Icon name="schedule" className="w-3.5 h-3.5" />
                          {formatSchedule(schedule)}
                        </span>
                        <span className="flex items-center gap-1">
                          <Icon name="description" className="w-3.5 h-3.5" />
                          {getReportFormatLabel(schedule.format)}
                        </span>
                        {deliveryMode === 'email' && (
                          <span className="flex items-center gap-1">
                            <Icon name="notifications" className="w-3.5 h-3.5" />
                            {EMAIL_DELIVERY_MODE_LABELS[emailMode]}
                            {schedule.recipients?.length ? ` (${schedule.recipients.length})` : ''}
                          </span>
                        )}
                        {deliveryMode === 'webhook' && schedule.webhookUrl && (
                          <span className="flex items-center gap-1 truncate max-w-xs">
                            <Icon name="link" className="w-3.5 h-3.5 shrink-0" />
                            {schedule.webhookUrl}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-4 text-xs text-muted-foreground">
                        {schedule.nextRunAt && (
                          <span>Próxima execução: {formatDateTime(schedule.nextRunAt)}</span>
                        )}
                        {schedule.lastRunAt && (
                          <span>Última execução: {formatDateTime(schedule.lastRunAt)}</span>
                        )}
                        {(schedule.retentionDaysOverride || schedule.maxRetainedExecutions) && (
                          <span>
                            Retenção:
                            {schedule.retentionDaysOverride ? ` ${schedule.retentionDaysOverride}d` : ''}
                            {schedule.maxRetainedExecutions ? ` / máx ${schedule.maxRetainedExecutions} execuções` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={schedule.isActive ? `Pausar agendamento ${schedule.name}` : `Ativar agendamento ${schedule.name}`}
                        title={schedule.isActive ? 'Pausar' : 'Ativar'}
                        disabled={toggleActiveMutation.isPending}
                        onClick={() => toggleActiveMutation.mutate({ id: schedule.id, isActive: !schedule.isActive })}
                      >
                        <Icon name={schedule.isActive ? 'cancel' : 'play_arrow'} className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Editar agendamento ${schedule.name}`}
                        onClick={() => {
                          setForm({
                            name: schedule.name,
                            templateId: schedule.templateId,
                            frequency: schedule.frequency,
                            dayOfWeek: schedule.dayOfWeek ?? 1,
                            dayOfMonth: schedule.dayOfMonth ?? 1,
                            hourUtc: schedule.hourUtc,
                            minuteUtc: schedule.minuteUtc,
                            timeZoneId: schedule.timeZoneId || getDefaultTimeZone(),
                            format: normalizeReportFormat(schedule.format),
                            deliveryMode: normalizeDeliveryMode(schedule.deliveryMode),
                            emailDeliveryMode: normalizeEmailDeliveryMode(schedule.emailDeliveryMode),
                            recipients: schedule.recipients?.join(', ') ?? '',
                            webhookUrl: schedule.webhookUrl ?? '',
                            retentionDaysOverride: schedule.retentionDaysOverride != null ? String(schedule.retentionDaysOverride) : '',
                            maxRetainedExecutions: schedule.maxRetainedExecutions != null ? String(schedule.maxRetainedExecutions) : '',
                            isActive: schedule.isActive,
                          });
                          setEditingId(schedule.id);
                          setShowCreate(false);
                        }}
                        title="Editar"
                      >
                        <Icon name="edit" className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Excluir agendamento ${schedule.name}`}
                        onClick={() => setDeleteTargetId(schedule.id)}
                        title="Excluir"
                      >
                        <Icon name="delete" className="w-4 h-4 text-danger" />
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        title="Excluir agendamento"
        message="Excluir este agendamento?"
        confirmLabel="Excluir"
        tone="danger"
        isLoading={deleteMutation.isPending}
        onConfirm={() => {
          if (!deleteTargetId) return;
          deleteMutation.mutate(deleteTargetId, {
            onSuccess: () => setDeleteTargetId(null),
          });
        }}
        onClose={() => setDeleteTargetId(null)}
      />
    </div>
  );
}
