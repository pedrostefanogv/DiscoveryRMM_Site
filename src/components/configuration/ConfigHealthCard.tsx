import { useState } from "react";
import { Icon, Button, Card, CardHeader } from "@/components/ui";
import type { ServerConfiguration } from "@/api";
import {
  parseTicketAttachmentSettings,
  type NatsTestResult,
  type ObjectStorageTestResult,
  type StoredAiKeyTestResult,
} from "@/services/configurationApi";
import {
  useTestNatsServer,
  useTestObjectStorage,
  useTestStoredAiKey,
} from "@/hooks/useConfigurationApi";
import { statusSurface } from "@/theme/statusStyles";
import { emailApi, type EmailConnectionTestResult } from "@/api/email";

type HealthStatus = "ok" | "warn" | "error" | "unknown";

interface HealthItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  status: HealthStatus;
  detail: string;
}

const STATUS_CLASSES: Record<HealthStatus, string> = {
  ok: statusSurface.success,
  warn: statusSurface.warning,
  error: statusSurface.danger,
  unknown: statusSurface.neutral,
};

/** Limite em MB (conversas) — arredonda para o inteiro mais próximo. */
function formatConversationLimit(bytes: number): string {
  const mb = Math.max(1, Math.round(bytes / (1024 * 1024)));
  return `${mb} MB`;
}

/** Limite em GB (repositório/aba Anexos) — 1 casa decimal, sem ".0". */
function formatLargeLimit(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  return `${Number.isInteger(gb) ? gb.toFixed(0) : gb.toFixed(1)} GB`;
}

function statusIcon(status: HealthStatus) {
  if (status === "ok") return <Icon name="check_circle" className="h-4 w-4 shrink-0" />;
  if (status === "error") return <Icon name="cancel" className="h-4 w-4 shrink-0" />;
  return <Icon name="monitoring" className="h-4 w-4 shrink-0" />;
}

export function ConfigHealthCard({ config }: { config: ServerConfiguration | undefined }) {
  const storageTest = useTestObjectStorage();
  const natsTest = useTestNatsServer();
  const aiTest = useTestStoredAiKey();

  const [storageResult, setStorageResult] = useState<ObjectStorageTestResult | null>(null);
  const [natsResult, setNatsResult] = useState<NatsTestResult | null>(null);
  const [aiResult, setAiResult] = useState<StoredAiKeyTestResult | null>(null);
  const [emailResult, setEmailResult] = useState<EmailConnectionTestResult | null>(null);
  const [emailTesting, setEmailTesting] = useState(false);
  const [lastRunAt, setLastRunAt] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const attachments = parseTicketAttachmentSettings(config?.ticketAttachmentSettingsJson);
  const storageConfigured = Boolean(config?.objectStorageEndpoint?.trim()) && Boolean(config?.objectStorageBucketName?.trim());
  const natsEnabled = config?.natsEnabled === true;
  const natsHost = (config?.natsServerHostExternal || config?.natsServerHostInternal || "").trim();
  const aiConfigured = Boolean(config?.aiApiKeyConfigured);
  const emailEnabled = (config as Record<string, unknown> | undefined)?.emailEnabled === true;

  const runStorage = async () => {
    try {
      const result = await storageTest.mutateAsync();
      setStorageResult(result);
    } catch (error) {
      setStorageResult({
        success: false,
        configurationValid: false,
        bucketReachable: false,
        errors: [error instanceof Error ? error.message : "Falha no teste de storage"],
        latencyMs: 0,
      });
    }
  };

  const runNats = async () => {
    if (!natsHost) {
      setNatsResult({ ok: false, errors: ["Informe o host externo ou interno do NATS."] });
      return;
    }
    try {
      const result = await natsTest.mutateAsync({ url: natsHost });
      setNatsResult(result);
    } catch (error) {
      setNatsResult({ ok: false, errors: [error instanceof Error ? error.message : "Falha no teste do NATS"] });
    }
  };

  const runAi = async () => {
    try {
      const result = await aiTest.mutateAsync();
      setAiResult(result);
    } catch (error) {
      setAiResult({ ok: false, error: error instanceof Error ? error.message : "Falha ao testar a IA" });
    }
  };

  const runEmail = async () => {
    setEmailTesting(true);
    try {
      const result = await emailApi.testServerConnection();
      setEmailResult(result);
    } catch (error) {
      setEmailResult({
        ok: false,
        transport: null,
        server: null,
        auth: null,
        error: error instanceof Error ? error.message : "Falha ao testar SMTP",
      });
    } finally {
      setEmailTesting(false);
    }
  };

  const runAll = async () => {
    setRunning(true);
    try {
      await Promise.allSettled([runStorage(), runNats(), runAi(), runEmail()]);
      setLastRunAt(new Date().toLocaleString());
    } finally {
      setRunning(false);
    }
  };

  const items: HealthItem[] = [
    {
      key: "storage",
      label: "Object Storage (S3/MinIO)",
      icon: <Icon name="cloud" className="h-4 w-4" />,
      status: storageResult
        ? storageResult.success
          ? "ok"
          : "error"
        : storageConfigured
          ? "unknown"
          : "warn",
      detail: storageResult
        ? storageResult.success
          ? `Conectado — ${storageResult.latencyMs}ms`
          : storageResult.errors.join(" · ") || "Falha na conexão"
        : storageConfigured
          ? "Configurado — clique em testar"
          : "Endpoint/bucket não configurados",
    },
    {
      key: "nats",
      label: "NATS (realtime)",
      icon: <Icon name="wifi" className="h-4 w-4" />,
      status: natsResult ? (natsResult.ok ? "ok" : "error") : natsEnabled ? "unknown" : "warn",
      detail: natsResult
        ? natsResult.ok
          ? `Conectado${typeof natsResult.latencyMs === "number" ? ` — ${natsResult.latencyMs}ms` : ""}`
          : (natsResult.errors ?? []).join(" · ") || "Falha na conexão"
        : natsEnabled
          ? natsHost
            ? `Host: ${natsHost} — clique em testar`
            : "Host não informado"
          : "NATS desabilitado",
    },
    {
      key: "ai",
      label: "Inteligência Artificial",
      icon: <Icon name="smart_toy" className="h-4 w-4" />,
      status: aiResult
        ? !aiResult.ok
          ? "error"
          : aiResult.embeddingOk === false
            ? "warn"
            : "ok"
        : aiConfigured
          ? "unknown"
          : "warn",
      detail: aiResult
        ? aiResult.ok
          ? (() => {
              const parts: string[] = [];
              if (aiResult.chatOk) {
                const target = [aiResult.provider ?? "provider", aiResult.model].filter(Boolean).join(" · ");
                const latency = typeof aiResult.latencyMs === "number" ? ` · ${aiResult.latencyMs}ms` : "";
                parts.push(`Chat OK (${target}${latency})`);
              } else {
                parts.push(`API key válida (${aiResult.provider ?? "provider"})`);
              }
              if (aiResult.embeddingOk === true) parts.push("Embeddings OK");
              if (aiResult.embeddingOk === false) {
                parts.push(`Embeddings falhou: ${aiResult.embeddingError ?? "erro"}`);
              }
              return parts.join(" · ");
            })()
          : aiResult.error ?? "Falha no teste de IA"
        : aiConfigured
          ? "API key configurada — clique em testar"
          : "Nenhuma API key configurada",
    },
    {
      key: "email",
      label: "E-mail / SMTP",
      icon: <Icon name="send" className="h-4 w-4" />,
      status: emailResult
        ? emailResult.ok
          ? emailResult.auth === false
            ? "warn"
            : "ok"
          : "error"
        : emailEnabled
          ? "unknown"
          : "warn",
      detail: emailResult
        ? emailResult.ok
          ? `Conectado (${emailResult.server ?? emailResult.transport ?? "SMTP"})${
              emailResult.auth === true
                ? " · Autenticação OK"
                : emailResult.auth === false
                  ? " · Sem credencial"
                  : ""
            }`
          : emailResult.error ?? "Falha na conexão SMTP"
        : emailEnabled
          ? "Habilitado — clique em testar"
          : "Envio de e-mail desabilitado",
    },
    {
      key: "attachments",
      label: "Anexos de tickets",
      icon: <Icon name="layers" className="h-4 w-4" />,
      status: attachments.enabled ? (storageConfigured ? "ok" : "warn") : "warn",
      detail: attachments.enabled
        ? storageConfigured
          ? `Habilitado — conversas até ${formatConversationLimit(attachments.maxFileSizeBytes)} · anexos grandes até ${formatLargeLimit(attachments.maxLargeFileSizeBytes)}`
          : "Habilitado, mas sem Object Storage configurado"
        : "Desabilitado",
    },
  ];

  const isBusy = running || storageTest.isPending || natsTest.isPending || aiTest.isPending || emailTesting;

  return (
    <Card>
      <CardHeader
        title="Saúde da configuração"
        subtitle="Testa as integrações configuradas neste servidor"
        action={
          <Button size="sm" variant="secondary" onClick={runAll} loading={isBusy} disabled={isBusy}>
            <Icon name="refresh" className="h-3.5 w-3.5" />
            Testar tudo
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2" aria-live="polite">
        {items.map((item) => (
          <div
            key={item.key}
            className={`flex items-start gap-3 rounded-xl border p-4 ${STATUS_CLASSES[item.status]}`}
          >
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-background/70 dark:bg-black/10">
              {isBusy && item.status === "unknown" ? (
                <Icon name="progress_activity" className="h-4 w-4 animate-spin" />
              ) : (
                item.icon
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                {statusIcon(item.status)}
                <p className="text-sm font-medium text-foreground">{item.label}</p>
              </div>
              <p className="mt-0.5 break-words text-xs">{item.detail}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">
          {lastRunAt ? `Último teste: ${lastRunAt}` : "Testes individuais disponíveis pelos cards de NATS e Object Storage."}
        </p>
        <p className="text-xs text-muted">
          Os testes usam a configuração salva; segredos nunca são exibidos.
        </p>
      </div>
    </Card>
  );
}
