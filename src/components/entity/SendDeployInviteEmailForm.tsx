import { useEffect, useMemo, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { ApiError } from '@/api';
import type { DeployScriptSettings, SendDeployTokenEmailResponse } from '@/api';
import { Badge, Button, Icon, Input, TextArea } from '@/components/ui';
import { useSendDeployTokenEmail } from '@/hooks/useDeployTokens';

const MAX_MULTI_RECIPIENTS = 10;
const BASIC_EMAIL_REGEX = /^[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function discardSensitiveEmailMutations(queryClient: QueryClient) {
  const cache = queryClient.getMutationCache();
  for (const mutation of cache.getAll()) {
    const variables = mutation.state.variables;
    if (isRecord(variables) && 'rawToken' in variables) {
      cache.remove(mutation);
    }
  }
}

export function parseRecipientEmails(raw: string): string[] {
  const parts = raw
    .split(/[\n,;]+/)
    .map(item => item.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const email of parts) {
    const key = email.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(email);
    }
  }
  return unique;
}

function describeSendEmailError(error: unknown): string {
  if (error instanceof ApiError) {
    const details = (error.errors ?? [])
      .map(entry => entry.message?.trim())
      .filter((message): message is string => Boolean(message));
    if (details.length > 0) return details.join(' ');
    if (error.message) return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return 'Não foi possível enviar o convite por e-mail.';
}

export interface SendDeployInviteEmailFormProps {
  tokenId: string;
  rawToken: string;
  multiUse: boolean;
  appliedSettings?: DeployScriptSettings | null;
  compact?: boolean;
}

export function SendDeployInviteEmailForm({
  tokenId,
  rawToken,
  multiUse,
  appliedSettings,
  compact = false,
}: SendDeployInviteEmailFormProps) {
  const queryClient = useQueryClient();
  const sendEmail = useSendDeployTokenEmail();

  const [recipientsInput, setRecipientsInput] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [attachDagentFile, setAttachDagentFile] = useState(true);
  const [includeDeepLink, setIncludeDeepLink] = useState(true);
  const [includeInstallCommand, setIncludeInstallCommand] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<SendDeployTokenEmailResponse | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  useEffect(() => () => discardSensitiveEmailMutations(queryClient), [queryClient]);

  const parsedRecipients = useMemo(
    () => parseRecipientEmails(recipientsInput),
    [recipientsInput],
  );

  const showRecipientName = parsedRecipients.length <= 1;

  function validate(): string | null {
    if (parsedRecipients.length === 0) {
      return 'Informe ao menos um endereço de e-mail.';
    }
    if (!multiUse && parsedRecipients.length > 1) {
      return 'Convites de uso único permitem enviar para apenas 1 destinatário por vez.';
    }
    if (multiUse && parsedRecipients.length > MAX_MULTI_RECIPIENTS) {
      return `Informe no máximo ${MAX_MULTI_RECIPIENTS} destinatários por envio.`;
    }
    const invalid = parsedRecipients.find(email => !BASIC_EMAIL_REGEX.test(email));
    if (invalid) {
      return `Endereço de e-mail inválido: ${invalid}`;
    }
    if (!attachDagentFile && !includeDeepLink && !includeInstallCommand) {
      return 'Selecione ao menos uma forma de registro (arquivo .dagent, link/código de registro ou comando PowerShell/Bash).';
    }
    return null;
  }

  function handleSubmit() {
    const error = validate();
    setValidationError(error);
    if (error) return;

    setLastError(null);
    sendEmail.mutate(
      {
        tokenId,
        rawToken,
        recipients: parsedRecipients,
        recipientName: showRecipientName && recipientName.trim() ? recipientName.trim() : null,
        customMessage: customMessage.trim() ? customMessage.trim() : null,
        attachDagentFile,
        includeDeepLink,
        includeInstallCommand,
        settings: includeInstallCommand && appliedSettings ? appliedSettings : undefined,
      },
      {
        onSuccess: response => {
          setLastResult(response);
          setLastError(null);
          if (response.failedCount === 0 && response.filedropCount === 0) {
            toast.success(response.message);
          } else if (response.failedCount === 0 && response.filedropCount > 0) {
            toast(response.message, { icon: 'ℹ️' });
          } else {
            toast.error(response.message);
          }
        },
        onError: err => {
          const message = describeSendEmailError(err);
          setLastError(message);
          setLastResult(null);
          toast.error(message);
        },
        onSettled: () => {
          sendEmail.reset();
          discardSensitiveEmailMutations(queryClient);
        },
      },
    );
  }

  return (
    <div className="space-y-3">
      {multiUse ? (
        <div className="space-y-1.5">
          <TextArea
            label="Destinatários (um por linha ou separados por vírgula)"
            placeholder="tecnico1@empresa.com.br, tecnico2@empresa.com.br"
            value={recipientsInput}
            onChange={event => {
              setRecipientsInput(event.target.value);
              if (validationError) setValidationError(null);
            }}
            rows={compact ? 2 : 3}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>
              Token multiuso: até {MAX_MULTI_RECIPIENTS} destinatários por envio.
            </span>
            {parsedRecipients.length > 0 ? (
              <Badge color={parsedRecipients.length > MAX_MULTI_RECIPIENTS ? 'danger' : 'accent'}>
                {parsedRecipients.length} destinatário(s)
              </Badge>
            ) : null}
          </div>
        </div>
      ) : (
        <Input
          label="E-mail do destinatário"
          type="email"
          placeholder="usuario@empresa.com.br"
          value={recipientsInput}
          onChange={event => {
            setRecipientsInput(event.target.value);
            if (validationError) setValidationError(null);
          }}
        />
      )}

      {showRecipientName ? (
        <Input
          label="Nome do destinatário (opcional)"
          placeholder="Ex.: Carlos Pereira"
          value={recipientName}
          maxLength={120}
          onChange={event => setRecipientName(event.target.value)}
        />
      ) : null}

      <TextArea
        label="Mensagem adicional (opcional)"
        placeholder="Ex.: Instale na estação da recepção e avise quando concluir."
        value={customMessage}
        maxLength={1000}
        onChange={event => setCustomMessage(event.target.value)}
        rows={compact ? 2 : 2}
      />

      <div className="space-y-2 rounded-lg border border-border bg-surface p-3">
        <p className="text-xs font-medium text-foreground">
          O e-mail inclui automaticamente o link de download do instalador do agente e:
        </p>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={attachDagentFile}
            onChange={event => {
              setAttachDagentFile(event.target.checked);
              if (validationError) setValidationError(null);
            }}
            className="rounded border-border bg-surface-light"
          />
          Anexar arquivo <code>discovery-agent.dagent</code> (recomendado)
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={includeDeepLink}
            onChange={event => {
              setIncludeDeepLink(event.target.checked);
              if (validationError) setValidationError(null);
            }}
            className="rounded border-border bg-surface-light"
          />
          Incluir link de registro (<code>discovery-agent://</code>) e chave de inscrição
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={includeInstallCommand}
            onChange={event => {
              setIncludeInstallCommand(event.target.checked);
              if (validationError) setValidationError(null);
            }}
            className="rounded border-border bg-surface-light"
          />
          Incluir comandos PowerShell (Windows) e Bash (Linux) de uma linha (para uso técnico)
        </label>
      </div>

      {validationError ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
        >
          {validationError}
        </div>
      ) : null}

      {lastError ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
        >
          {lastError}
        </div>
      ) : null}

      {lastResult ? (
        <div
          role="status"
          className={`space-y-1.5 rounded-lg border px-3 py-2 text-xs ${
            lastResult.failedCount > 0
              ? 'border-danger/30 bg-danger/10 text-danger'
              : lastResult.filedropCount > 0
                ? 'border-warning/30 bg-warning/10 text-warning'
                : 'border-success/30 bg-success/10 text-success'
          }`}
        >
          <p className="font-medium">{lastResult.message}</p>
          {lastResult.results.length > 1 ? (
            <ul className="space-y-0.5 pl-4 list-disc">
              {lastResult.results.map(item => (
                <li key={item.recipientEmail}>
                  <span className="font-mono">{item.recipientEmail}</span>: {item.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="flex justify-end">
        <Button
          size="sm"
          onClick={handleSubmit}
          loading={sendEmail.isPending}
          disabled={!rawToken}
        >
          <Icon name="send" className="h-4 w-4" />
          Enviar convite por e-mail
        </Button>
      </div>
    </div>
  );
}
