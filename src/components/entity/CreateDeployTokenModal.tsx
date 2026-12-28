import { formatDateTime } from '@/utils/format';
import { buildLinuxInstallOneLiner } from '@/utils/agentPlatform';
import { useEffect, useRef, useState } from 'react';
import { Icon, Badge, Button, Input, Modal, Select, TextArea } from '@/components/ui';
import { SendDeployInviteEmailForm } from './SendDeployInviteEmailForm';
import { useCreateDeployToken } from '@/hooks/useDeployTokens';
import type { DeployToken } from '@/api';
import toast from 'react-hot-toast';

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
  const [emailFormOpen, setEmailFormOpen] = useState(false);
  const prevOpen = useRef(open);

  useEffect(() => {
    if (open && !prevOpen.current) {
      setSiteId(defaultSiteId ?? (sites.length === 1 ? sites[0].id : ''));
      setDescription('');
      setExpiresInHours(24);
      setMultiUse(false);
      setGeneratedMultiUse(false);
      setEmailFormOpen(false);
      create.reset();
    }
    prevOpen.current = open;
  }, [open, defaultSiteId, sites, create]);

  const generated = create.data ?? null;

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
          setEmailFormOpen(false);
          toast.success('Token de deploy criado com sucesso');
          onCreated?.(token);
        },
        onError: (error) => toast.error(error.message || 'Erro ao criar token de deploy'),
      },
    );
  };

  const handleCopy = async () => {
    const value = generated?.rawToken;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success('Token copiado para a área de transferência');
    } catch {
      toast.error('Não foi possível copiar o token');
    }
  };

  const linuxInstallCommand = generated?.rawToken
    ? buildLinuxInstallOneLiner(
        typeof window !== 'undefined' ? window.location.origin : '',
        generated.rawToken,
      )
    : '';

  const handleCopyLinux = async () => {
    if (!linuxInstallCommand) return;
    try {
      await navigator.clipboard.writeText(linuxInstallCommand);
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
          rows={3}
        />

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

        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={multiUse}
            onChange={(e) => setMultiUse(e.target.checked)}
            className="rounded border-border bg-surface-light"
          />
          Permitir multiuso
        </label>

        {generated && (
          <div className="space-y-3 rounded-lg border border-border bg-black/20 p-3">
            <p className="text-xs uppercase tracking-wide text-muted">Token gerado</p>
            <p className="break-all font-mono text-sm text-foreground">{generated.rawToken ?? ''}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Badge color={generatedMultiUse ? 'accent' : 'slate'}>
                {generatedMultiUse ? 'Multiuso' : 'Uso único'}
              </Badge>
              <Badge color="slate">
                Expira: {generated.expiresAt ? formatDateTime(generated.expiresAt) : 'Sem expiração'}
              </Badge>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {generated.rawToken ? (
                <Button
                  variant="secondary"
                  onClick={() => setEmailFormOpen((prev) => !prev)}
                >
                  <Icon name="send" className="h-4 w-4" />
                  {emailFormOpen ? 'Ocultar envio por e-mail' : 'Enviar por e-mail'}
                </Button>
              ) : null}
              <Button variant="secondary" onClick={handleCopy}>
                <Icon name="content_copy" className="h-4 w-4" /> Copiar Token
              </Button>
            </div>
            {linuxInstallCommand ? (
              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <Icon name="terminal" className="h-3.5 w-3.5 text-accent" />
                    Instalação rápida Linux
                  </span>
                  <Button variant="secondary" size="sm" onClick={() => { void handleCopyLinux(); }}>
                    <Icon name="content_copy" className="h-3.5 w-3.5" />
                    Copiar Linux
                  </Button>
                </div>
                <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-black/30 p-2 font-mono text-[11px] text-foreground">
                  {linuxInstallCommand}
                </pre>
              </div>
            ) : null}
            {emailFormOpen && generated.rawToken ? (
              <div className="border-t border-border pt-3">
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
