import { formatDateTime } from '@/utils/format';
import { buildLinuxInstallOneLiner } from '@/utils/agentPlatform';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, Badge, Button, Input, Modal, Select, TextArea } from '@/components/ui';
import { DetailTabs, type DetailTab } from '@/components/entity/DetailTabs';
import { SendDeployInviteEmailForm } from './SendDeployInviteEmailForm';
import { useCreateDeployToken } from '@/hooks/useDeployTokens';
import type { DeployToken } from '@/api';
import toast from 'react-hot-toast';

type GeneratedTab = 'token' | 'linux' | 'email';

interface CreateDeployTokenModalProps {
  open: boolean;
  onClose: () => void;
  clientId: string;
  /** Sites elegíveis (normalmente apenas os ativos). */
  sites: { id: string; name: string }[];
  defaultSiteId?: string;
  onCreated?: (token: DeployToken) => void;
}

/**
 * Modal compartilhado de criação de deploy token (usado no detalhe do cliente
 * e na página /deploy). Exibe o token cru apenas aqui — a listagem não o expõe.
 */
export function CreateDeployTokenModal({
  open,
  onClose,
  clientId,
  sites,
  defaultSiteId,
  onCreated,
}: CreateDeployTokenModalProps) {
  const create = useCreateDeployToken();

  const [siteId, setSiteId] = useState('');
  const [description, setDescription] = useState('');
  const [expiresInHours, setExpiresInHours] = useState<number | null>(24);
  const [multiUse, setMultiUse] = useState(false);
  const [generatedMultiUse, setGeneratedMultiUse] = useState(false);
  const [generatedTab, setGeneratedTab] = useState<GeneratedTab>('token');
  const [linuxUseSudo, setLinuxUseSudo] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'token' | 'linux' | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const prevOpen = useRef(open);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  useEffect(() => {
    if (open && !prevOpen.current) {
      setSiteId(defaultSiteId ?? (sites.length === 1 ? sites[0].id : ''));
      setDescription('');
      setExpiresInHours(24);
      setMultiUse(false);
      setGeneratedMultiUse(false);
      setGeneratedTab('token');
      setLinuxUseSudo(false);
      setCopiedKey(null);
      create.reset();
    }
    prevOpen.current = open;
  }, [open, defaultSiteId, sites, create]);

  const generated = create.data ?? null;

  const generatedTabs = useMemo<DetailTab<GeneratedTab>[]>(() => {
    const list: DetailTab<GeneratedTab>[] = [
      { id: 'token', label: 'Token', icon: 'key' },
      { id: 'linux', label: 'Linux', icon: 'terminal' },
    ];
    if (generated?.rawToken) {
      list.push({ id: 'email', label: 'E-mail', icon: 'send' });
    }
    return list;
  }, [generated?.rawToken]);

  const handleCreate = () => {
    if (!clientId) {
      toast.error('Selecione o cliente');
      return;
    }
    if (!siteId) {
      toast.error('Selecione o site');
      return;
    }

    const requestedMultiUse = multiUse;
    create.mutate(
      {
        clientId,
        siteId,
        description: description.trim() ? description.trim() : null,
        expiresInHours,
        multiUse: requestedMultiUse,
      },
      {
        onSuccess: (token) => {
          setGeneratedMultiUse(requestedMultiUse);
          setGeneratedTab('token');
          toast.success('Token de deploy criado com sucesso');
          onCreated?.(token);
        },
        onError: (error) => toast.error(error.message || 'Erro ao criar token de deploy'),
      },
    );
  };

  const markCopied = (key: 'token' | 'linux') => {
    setCopiedKey(key);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey(current => (current === key ? null : current));
    }, 2000);
  };

  const handleCopy = async () => {
    const value = generated?.rawToken;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      markCopied('token');
      toast.success('Token copiado para a área de transferência');
    } catch {
      toast.error('Não foi possível copiar o token');
    }
  };

  const linuxInstallCommand = generated?.rawToken
    ? buildLinuxInstallOneLiner(
        typeof window !== 'undefined' ? window.location.origin : '',
        generated.rawToken,
        { useSudo: linuxUseSudo },
      )
    : '';

  const handleCopyLinux = async () => {
    if (!linuxInstallCommand) return;
    try {
      await navigator.clipboard.writeText(linuxInstallCommand);
      markCopied('linux');
      toast.success('Comando Linux copiado para a área de transferência');
    } catch {
      toast.error('Não foi possível copiar o comando Linux');
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Criar Token de Deploy">
      <div className="space-y-4">
        <Select
          label="Site"
          value={siteId}
          onChange={(e) => setSiteId(e.target.value)}
          options={[
            { value: '', label: sites.length === 0 ? 'Nenhum site ativo' : 'Selecione um site' },
            ...sites.map((site) => ({ value: site.id, label: site.name })),
          ]}
          disabled={sites.length === 0}
        />

        <TextArea
          label="Descrição"
          placeholder="Ex: onboarding de novo agente"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Expira em (horas)"
            type="number"
            min={1}
            value={expiresInHours ?? ''}
            onChange={(e) => {
              const raw = e.target.value;
              setExpiresInHours(raw === '' ? null : Number(raw));
            }}
          />

          <label className="flex cursor-pointer items-center gap-2 self-end rounded-xl border border-border bg-surface-light px-3 py-2.5 text-sm text-muted-foreground hover:text-foreground">
            <input
              type="checkbox"
              checked={multiUse}
              onChange={(e) => setMultiUse(e.target.checked)}
              className="rounded border-border bg-surface-light"
            />
            Permitir multiuso
          </label>
        </div>

        {generated && (
          <div className="space-y-3 rounded-xl border border-border bg-black/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge color={generatedMultiUse ? 'accent' : 'slate'}>
                  {generatedMultiUse ? 'Multiuso' : 'Uso único'}
                </Badge>
                <Badge color="slate">
                  Expira: {generated.expiresAt ? formatDateTime(generated.expiresAt) : 'Sem expiração'}
                </Badge>
              </div>
              <span className="text-[11px] text-warning">Exibido uma única vez</span>
            </div>

            <DetailTabs
              tabs={generatedTabs}
              active={generatedTab}
              onChange={setGeneratedTab}
              ariaLabel="Formas de usar o token gerado"
              panelIdPrefix="create-deploy-token-result"
            />

            <div
              id="create-deploy-token-result-panel"
              role="tabpanel"
              aria-labelledby={`create-deploy-token-result-tab-${generatedTab}`}
            >
              <div hidden={generatedTab !== 'token'} className="space-y-3">
                <p className="break-all rounded-lg bg-black/30 p-2.5 font-mono text-sm text-foreground">
                  {generated.rawToken ?? ''}
                </p>
                <div className="flex justify-end">
                  <Button variant="secondary" size="sm" onClick={() => { void handleCopy(); }}>
                    <Icon name={copiedKey === 'token' ? 'check' : 'content_copy'} className="h-4 w-4" />
                    {copiedKey === 'token' ? 'Copiado' : 'Copiar Token'}
                  </Button>
                </div>
              </div>

              <div hidden={generatedTab !== 'linux'} className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="group" aria-label="Modo de execução Linux">
                    <button
                      type="button"
                      aria-pressed={!linuxUseSudo}
                      onClick={() => setLinuxUseSudo(false)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        !linuxUseSudo
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Como root
                    </button>
                    <button
                      type="button"
                      aria-pressed={linuxUseSudo}
                      onClick={() => setLinuxUseSudo(true)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        linuxUseSudo
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Com sudo
                    </button>
                  </div>
                  <Button variant="secondary" size="sm" disabled={!linuxInstallCommand} onClick={() => { void handleCopyLinux(); }}>
                    <Icon name={copiedKey === 'linux' ? 'check' : 'content_copy'} className="h-3.5 w-3.5" />
                    {copiedKey === 'linux' ? 'Copiado' : 'Copiar Linux'}
                  </Button>
                </div>
                <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-black/30 p-2.5 font-mono text-[11px] text-foreground">
                  {linuxInstallCommand}
                </pre>
                <p className="text-[11px] text-muted">
                  {!linuxUseSudo
                    ? 'Execute como root (compatível com Proxmox e Debian minimal sem sudo).'
                    : 'Execute com um usuário que possua permissão de sudo.'}
                </p>
              </div>

              {generated.rawToken ? (
                <div hidden={generatedTab !== 'email'}>
                  <SendDeployInviteEmailForm
                    key={generated.id}
                    tokenId={generated.id}
                    rawToken={generated.rawToken}
                    multiUse={generatedMultiUse}
                    compact
                  />
                </div>
              ) : null}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={handleCreate} loading={create.isPending} disabled={sites.length === 0}>
            <Icon name="key" className="h-4 w-4" /> Gerar Token
          </Button>
        </div>
      </div>
    </Modal>
  );
}
