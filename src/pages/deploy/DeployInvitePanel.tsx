import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Badge, Button, Card, CardHeader, Icon, Input, Select } from '@/components/ui';
import { DetailTabs, type DetailTab } from '@/components/entity/DetailTabs';
import { SendDeployInviteEmailForm } from '@/components/entity/SendDeployInviteEmailForm';
import { formatDateTime } from '@/utils/format';
import { buildLinuxInstallOneLiner } from '@/utils/agentPlatform';
import type { DeployScriptLimits, DeployScriptSettings, DeployToken, DeployTokenDeliveryResponse } from '@/api';
import {
  downloadTextFile,
  hasDeployScriptErrors,
  scriptDownloadName,
  toDeployScriptDraft,
  toDeployScriptSettings,
  validateDeployScriptDraft,
  type DeployScriptDraft,
  type DeployScriptField,
} from './deployInvite';

interface DeployInvitePanelProps {
  token: DeployToken;
  multiUse: boolean;
  delivery: DeployTokenDeliveryResponse;
  defaults: DeployScriptSettings;
  limits: DeployScriptLimits;
  /** Configurações usadas no comando/script atualmente exibidos. */
  appliedSettings: DeployScriptSettings;
  error: string | null;
  isDelivering: boolean;
  isDownloadingInstaller?: boolean;
  onApply: (settings: DeployScriptSettings) => void;
  onDownloadInstaller?: (installerType: DeployScriptSettings['channel']) => void;
  onClose: () => void;
}

type InviteMethodTab = 'windows' | 'linux' | 'email';
type CopyKey = 'windows-cmd' | 'linux-cmd' | 'deep-link' | 'script';

const CHANNEL_LABELS: Record<string, string> = {
  online: 'Online — baixa os pacotes durante a instalação',
  offline: 'Offline — usa o pacote completo',
};

const NUMERIC_FIELDS: Array<{
  field: Exclude<DeployScriptField, 'channel' | 'installDir' | 'verboseLog'>;
  label: string;
  hint: string;
}> = [
  { field: 'downloadTimeoutSec', label: 'Tempo máximo de download (s)', hint: 'Tempo limite para baixar o instalador.' },
  { field: 'installTimeoutSec', label: 'Tempo máximo de instalação (s)', hint: 'Tempo limite para concluir a instalação.' },
  { field: 'retryCount', label: 'Tentativas', hint: 'Quantas vezes o download pode ser repetido.' },
  { field: 'retryIntervalSec', label: 'Intervalo entre tentativas (s)', hint: 'Espera entre uma tentativa e outra.' },
];

function FieldHeader({ id, label, onReset }: { id: string; label: string; onReset: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <label htmlFor={id} className="block text-sm font-medium text-muted-foreground">
        {label}
      </label>
      <button
        type="button"
        onClick={onReset}
        aria-label={`Restaurar padrão de ${label}`}
        title="Restaurar padrão do campo"
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
      >
        <Icon name="restart_alt" className="h-3.5 w-3.5" />
        Padrão
      </button>
    </div>
  );
}

/**
 * Painel do convite recém-gerado. O segredo vive apenas neste estado em memória
 * (nunca em localStorage/sessionStorage); fechar o painel o descarta.
 *
 * Os métodos de entrega são separados em abas (Windows | Linux | E-mail) para
 * reduzir ruído visual. O formulário de e-mail permanece montado (via `hidden`)
 * enquanto o painel está aberto para não perder o texto digitado ao alternar abas.
 */
export function DeployInvitePanel({
  token,
  multiUse,
  delivery,
  defaults,
  limits,
  appliedSettings,
  error,
  isDelivering,
  isDownloadingInstaller = false,
  onApply,
  onDownloadInstaller,
  onClose,
}: DeployInvitePanelProps) {
  const [methodTab, setMethodTab] = useState<InviteMethodTab>('windows');
  const [linuxUseSudo, setLinuxUseSudo] = useState(false);
  const [copiedKey, setCopiedKey] = useState<CopyKey | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  // Ao voltar para esta aba o painel remonta; o rascunho precisa refletir o
  // que ja foi aplicado, nao os defaults, senao a UI finge alteracoes pendentes.
  const [draft, setDraft] = useState<DeployScriptDraft>(() => toDeployScriptDraft(appliedSettings));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [scriptVisible, setScriptVisible] = useState(false);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const defaultsDraft = useMemo(() => toDeployScriptDraft(defaults), [defaults]);
  const errors = useMemo(() => validateDeployScriptDraft(draft, limits), [draft, limits]);
  const invalid = hasDeployScriptErrors(errors);
  const parsed = useMemo(
    () => (invalid ? null : toDeployScriptSettings(draft)),
    [draft, invalid],
  );
  const dirty = parsed ? JSON.stringify(parsed) !== JSON.stringify(appliedSettings) : true;
  const isCustomized = JSON.stringify(appliedSettings) !== JSON.stringify(defaults);

  const linuxOrigin = delivery.serverUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const enrollmentCode = delivery.enrollmentCode?.trim() || '';
  const linuxInstallCommand = enrollmentCode
    ? buildLinuxInstallOneLiner(linuxOrigin, enrollmentCode, { useSudo: linuxUseSudo })
    : '';

  const methodTabs = useMemo<DetailTab<InviteMethodTab>[]>(() => {
    const list: DetailTab<InviteMethodTab>[] = [
      { id: 'windows', label: 'Windows', icon: 'desktop_windows' },
      { id: 'linux', label: 'Linux', icon: 'terminal' },
    ];
    if (token.rawToken) {
      list.push({ id: 'email', label: 'E-mail', icon: 'send' });
    }
    return list;
  }, [token.rawToken]);

  function resetField(field: DeployScriptField) {
    setDraft(current => ({ ...current, [field]: defaultsDraft[field] }));
  }

  function handleApply() {
    if (!parsed) {
      toast.error('Corrija os campos destacados antes de atualizar o comando e o script.');
      return;
    }
    onApply(parsed);
  }

  function handleRestoreDefaults() {
    setDraft(toDeployScriptDraft(defaults));
    onApply(defaults);
  }

  async function copyValue(value: string, label: string, key: CopyKey) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey(current => (current === key ? null : current));
      }, 2000);
      toast.success(`${label} copiado para a área de transferência.`);
    } catch {
      toast.error(`Não foi possível copiar ${label.toLowerCase()}.`);
    }
  }

  function handleDownloadDagent() {
    downloadTextFile(
      delivery.fileName || 'discovery-agent.dagent',
      delivery.fileContent,
      'application/octet-stream',
    );
    toast.success('Download do arquivo .dagent iniciado.');
  }

  function handleDownloadScript() {
    downloadTextFile(
      scriptDownloadName(delivery.fileName),
      delivery.scriptContent,
      'text/plain;charset=utf-8',
    );
    toast.success('Download do script .ps1 iniciado.');
  }

  const channelOptions = limits.channel.values.map(value => ({
    value,
    label: CHANNEL_LABELS[value] ?? value,
  }));

  return (
    <Card>
      <CardHeader
        title="Convite de instalação"
        subtitle={`Criado em ${formatDateTime(token.createdAt)}. Escolha a plataforma ou envie por e-mail.`}
        action={
          <Button variant="ghost" size="sm" onClick={onClose}>
            <Icon name="close" className="h-4 w-4" />
            Fechar painel
          </Button>
        }
      />

      <div className="space-y-4">
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
          <p className="flex items-start gap-2">
            <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Este convite é exibido <strong>uma única vez</strong>. Copie ou baixe agora: ao fechar o
              painel ou recarregar a página ele não pode ser recuperado.
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge color={multiUse ? 'accent' : 'slate'}>
            {multiUse ? 'Multiuso' : 'Uso único'}
          </Badge>
          <Badge color="slate">Prefixo {token.tokenPrefix || '—'}</Badge>
          {token.expiresAt && (
            <Badge color="warning">Expira em {formatDateTime(token.expiresAt)}</Badge>
          )}
          {delivery.serverUrl && (
            <Badge color="success">Servidor {delivery.serverUrl}</Badge>
          )}
        </div>

        <DetailTabs
          tabs={methodTabs}
          active={methodTab}
          onChange={setMethodTab}
          ariaLabel="Método de entrega do convite"
          panelIdPrefix="deploy-invite-method"
        />

        <div
          id="deploy-invite-method-panel"
          role="tabpanel"
          aria-labelledby={`deploy-invite-method-tab-${methodTab}`}
        >
          {/* Aba Windows */}
          <div hidden={methodTab !== 'windows'} className="space-y-4">
            <section className="space-y-2 rounded-xl border border-border bg-surface-light p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-foreground">Comando PowerShell</h4>
                <Button
                  size="sm"
                  onClick={() => void copyValue(delivery.installCommand, 'Comando', 'windows-cmd')}
                  disabled={!delivery.installCommand}
                >
                  <Icon
                    name={copiedKey === 'windows-cmd' ? 'check' : 'content_copy'}
                    className="h-4 w-4"
                  />
                  {copiedKey === 'windows-cmd' ? 'Copiado' : 'Copiar comando'}
                </Button>
              </div>
              <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-black/30 p-3 font-mono text-xs text-foreground">
                {delivery.installCommand}
              </pre>
              <p className="text-xs text-muted">
                Execute em PowerShell como administrador na máquina de destino. O script baixa o
                instalador oficial e registra o agente com este convite.
              </p>
            </section>

            <div className="grid gap-4 lg:grid-cols-2">
              <section className="space-y-2 rounded-xl border border-border bg-surface-light p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-foreground">Arquivo de convite (.dagent)</h4>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={handleDownloadDagent}
                    disabled={!delivery.fileContent}
                  >
                    <Icon name="download" className="h-4 w-4" />
                    Baixar .dagent
                  </Button>
                </div>
                <p className="text-xs text-muted">
                  Arquivo de texto com o mesmo convite (<code>token@servidor</code>). Ao abrir, o
                  agente tenta a inscrição e apaga o arquivo somente após o sucesso.
                </p>
                <p className="break-all font-mono text-xs text-muted">{delivery.fileName}</p>
              </section>

              <section className="space-y-2 rounded-xl border border-border bg-surface-light p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-foreground">Link de convite</h4>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void copyValue(delivery.deepLink, 'Link', 'deep-link')}
                      disabled={!delivery.deepLink}
                    >
                      <Icon
                        name={copiedKey === 'deep-link' ? 'check' : 'content_copy'}
                        className="h-4 w-4"
                      />
                      {copiedKey === 'deep-link' ? 'Copiado' : 'Copiar link'}
                    </Button>
                    {delivery.deepLink ? (
                      <a
                        href={delivery.deepLink}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-light px-3 py-1.5 text-xs font-semibold text-foreground transition-all hover:bg-surface-hover"
                      >
                        <Icon name="open_in_new" className="h-4 w-4" />
                        Abrir link
                      </a>
                    ) : null}
                  </div>
                </div>
                <code className="block break-all rounded-lg bg-black/30 p-2 font-mono text-[11px] text-foreground">
                  {delivery.deepLink || '—'}
                </code>
                <p className="text-xs text-muted">
                  Abre <code>discovery-agent://</code> em máquinas com o agente já instalado. Se já
                  estiver vinculada a outro servidor, o agente recusa antes de qualquer chamada de rede.
                </p>
              </section>
            </div>

            {onDownloadInstaller ? (
              <details className="rounded-xl border border-border bg-surface-light p-3">
                <summary className="cursor-pointer text-sm font-medium text-foreground">
                  Instalador manual (opcional)
                </summary>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted">
                    Baixa um executável com este convite embutido, usando o canal configurado.
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={isDownloadingInstaller}
                    onClick={() => onDownloadInstaller(appliedSettings.channel)}
                  >
                    <Icon name="download" className="h-4 w-4" />
                    Baixar instalador {appliedSettings.channel === 'offline' ? 'offline' : 'online'}
                  </Button>
                </div>
              </details>
            ) : null}

            <section className="rounded-xl border border-border bg-surface-light">
              <button
                type="button"
                aria-expanded={settingsOpen}
                aria-controls="deploy-script-settings"
                onClick={() => setSettingsOpen(open => !open)}
                className="flex w-full items-center justify-between gap-2 p-4 text-left"
              >
                <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                  <Icon name="settings" className="h-4 w-4" />
                  Configurar script
                  {dirty ? (
                    <Badge color="warning">Pendente</Badge>
                  ) : isCustomized ? (
                    <Badge color="accent">Personalizado</Badge>
                  ) : null}
                </span>
                <Icon name={settingsOpen ? 'expand_less' : 'expand_more'} className="h-5 w-5 text-muted" />
              </button>

              {settingsOpen ? (
                <div id="deploy-script-settings" className="space-y-4 border-t border-border p-4">
                  <p className="text-xs text-muted">
                    Ajusta somente a execução deste script de instalação. Token, servidor e política do
                    agente não são alterados; restaurar padrões não desfaz uma instalação já feita.
                  </p>

                  {error ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
                    >
                      {error}
                    </div>
                  ) : null}

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-1">
                      <FieldHeader
                        id="deploy-script-channel"
                        label="Canal de instalação"
                        onReset={() => resetField('channel')}
                      />
                      <Select
                        id="deploy-script-channel"
                        value={draft.channel}
                        onChange={event =>
                          setDraft(current => ({
                            ...current,
                            channel: event.target.value as DeployScriptDraft['channel'],
                          }))
                        }
                        options={channelOptions}
                        error={errors.channel}
                        hint="Online é menor; offline inclui todos os binários."
                      />
                    </div>

                    <div className="space-y-1">
                      <FieldHeader
                        id="deploy-script-install-dir"
                        label="Pasta de instalação (opcional)"
                        onReset={() => resetField('installDir')}
                      />
                      <Input
                        id="deploy-script-install-dir"
                        value={draft.installDir}
                        onChange={event =>
                          setDraft(current => ({ ...current, installDir: event.target.value }))
                        }
                        placeholder="Padrão do instalador (ex.: C:\\Program Files\\Discovery)"
                        error={errors.installDir}
                        hint="Vazio usa a pasta padrão. Válido apenas em instalação nova."
                      />
                    </div>

                    {NUMERIC_FIELDS.map(({ field, label, hint }) => (
                      <div key={field} className="space-y-1">
                        <FieldHeader
                          id={`deploy-script-${field}`}
                          label={label}
                          onReset={() => resetField(field)}
                        />
                        <Input
                          id={`deploy-script-${field}`}
                          type="number"
                          min={limits[field].min}
                          max={limits[field].max}
                          step={1}
                          value={draft[field]}
                          onChange={event =>
                            setDraft(current => ({ ...current, [field]: event.target.value }))
                          }
                          error={errors[field]}
                          hint={`${hint} Entre ${limits[field].min} e ${limits[field].max}.`}
                        />
                      </div>
                    ))}

                    <div className="space-y-1 md:col-span-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2.5">
                        <label htmlFor="deploy-script-verbose" className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                          <input
                            id="deploy-script-verbose"
                            type="checkbox"
                            checked={draft.verboseLog}
                            onChange={event =>
                              setDraft(current => ({ ...current, verboseLog: event.target.checked }))
                            }
                            className="rounded border-border bg-surface-light"
                          />
                          Log detalhado (verbose)
                        </label>
                        <button
                          type="button"
                          onClick={() => resetField('verboseLog')}
                          aria-label="Restaurar padrão de Log detalhado (verbose)"
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
                        >
                          <Icon name="restart_alt" className="h-3.5 w-3.5" />
                          Padrão
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                    <p className="text-xs text-muted" role="status" aria-live="polite">
                      {invalid
                        ? 'Corrija os campos destacados para atualizar.'
                        : dirty
                          ? 'Há alterações ainda não aplicadas ao comando e ao script.'
                          : 'Comando e script estão com as configurações aplicadas.'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={handleRestoreDefaults}
                        loading={isDelivering}
                      >
                        <Icon name="restart_alt" className="h-4 w-4" />
                        Restaurar padrões
                      </Button>
                      <Button
                        size="sm"
                        onClick={handleApply}
                        loading={isDelivering}
                        disabled={invalid || !dirty}
                      >
                        Atualizar comando e script
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>

            <section className="space-y-2 rounded-xl border border-border bg-surface-light p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-sm font-semibold text-foreground">Script de instalação (.ps1)</h4>
                  <p className="break-all text-[11px] text-muted">
                    SHA-256: <span className="font-mono">{delivery.scriptSha256 || '—'}</span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void copyValue(delivery.scriptContent, 'Script', 'script')}
                    disabled={!delivery.scriptContent}
                  >
                    <Icon
                      name={copiedKey === 'script' ? 'check' : 'content_copy'}
                      className="h-4 w-4"
                    />
                    {copiedKey === 'script' ? 'Copiado' : 'Copiar script'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={handleDownloadScript}
                    disabled={!delivery.scriptContent}
                  >
                    <Icon name="download" className="h-4 w-4" />
                    Baixar script (.ps1)
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setScriptVisible(visible => !visible)}
                    aria-expanded={scriptVisible}
                    aria-controls="deploy-invite-script-preview"
                  >
                    {scriptVisible ? 'Ocultar script' : 'Ver script'}
                  </Button>
                </div>
              </div>
              {scriptVisible ? (
                <pre id="deploy-invite-script-preview" className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-black/30 p-3 font-mono text-[11px] text-foreground">
                  {delivery.scriptContent}
                </pre>
              ) : null}
            </section>
          </div>

          {/* Aba Linux */}
          <div hidden={methodTab !== 'linux'} className="space-y-4">
            <section className="space-y-3 rounded-xl border border-border bg-surface-light p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-foreground">
                    Comando Linux (Ubuntu / Debian / Proxmox / RHEL / Rocky)
                  </h4>
                  <p className="text-xs text-muted">
                    Detecta automaticamente arquitetura (<code>amd64</code>/<code>arm64</code>) e formato (<code>.deb</code>/<code>.rpm</code>).
                  </p>
                </div>
                <Button
                  size="sm"
                  disabled={!linuxInstallCommand}
                  onClick={() => {
                    if (linuxInstallCommand) {
                      void copyValue(linuxInstallCommand, 'Comando Linux', 'linux-cmd');
                    }
                  }}
                >
                  <Icon
                    name={copiedKey === 'linux-cmd' ? 'check' : 'content_copy'}
                    className="h-4 w-4"
                  />
                  {copiedKey === 'linux-cmd' ? 'Copiado' : 'Copiar comando Linux'}
                </Button>
              </div>

              <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="group" aria-label="Modo de execução Linux">
                <button
                  type="button"
                  aria-pressed={!linuxUseSudo}
                  onClick={() => setLinuxUseSudo(false)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    !linuxUseSudo
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Como root (sem sudo)
                </button>
                <button
                  type="button"
                  aria-pressed={linuxUseSudo}
                  onClick={() => setLinuxUseSudo(true)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    linuxUseSudo
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Com sudo
                </button>
              </div>

              {linuxInstallCommand ? (
                <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-black/30 p-3 font-mono text-xs text-foreground">
                  {linuxInstallCommand}
                </pre>
              ) : (
                <div className="rounded-lg border border-dashed border-border-strong bg-surface px-3 py-4 text-xs text-muted">
                  Código de inscrição indisponível para este convite.
                </div>
              )}

              <p className="text-xs text-muted">
                {!linuxUseSudo
                  ? 'Recomendado para servidores Proxmox e Debian minimal (onde sudo não vem instalado). Execute conectado como root.'
                  : 'Use quando estiver conectado com um usuário comum que tenha permissão de sudo.'}{' '}
                Requer <code>systemd</code> (<code>systemctl</code>).
              </p>
            </section>
          </div>

          {/* Aba E-mail (mantida montada para preservar o rascunho ao alternar abas) */}
          {token.rawToken ? (
            <div hidden={methodTab !== 'email'}>
              <section className="space-y-3 rounded-xl border border-border bg-surface-light p-4">
                <div>
                  <h4 className="text-sm font-semibold text-foreground">Enviar convite por e-mail</h4>
                  <p className="text-xs text-muted">
                    Envia a URL de download do instalador junto com o arquivo <code>.dagent</code>{' '}
                    e/ou o link de registro usando o SMTP configurado para este site/cliente.
                  </p>
                </div>
                <SendDeployInviteEmailForm
                  tokenId={token.id}
                  rawToken={token.rawToken}
                  multiUse={multiUse}
                  appliedSettings={appliedSettings}
                />
              </section>
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
