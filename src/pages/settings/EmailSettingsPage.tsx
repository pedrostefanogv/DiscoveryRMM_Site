import { Link } from "react-router-dom";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import {
  EmailSettingsCard,
  type PartialEmailScalars,
} from "@/components/configuration/EmailSettingsCard";
import {
  buildServerEmailPayload,
  parseEmailSettings,
  type ServerConfigurationPayload,
} from "@/services/configurationApi";
import { usePatchServerConfig, useServerConfig } from "@/hooks/useConfigurationApi";

/**
 * E-mail / SMTP (escopo servidor).
 *
 * Página dedicada: o card também aparece embutido em Configurações → Servidor,
 * mas esta rota é o atalho direto do sidebar (e o lugar onde a caixa de saída e
 * os testes de conexão ficam a um clique).
 *
 * Os campos escalares (EmailEnabled, EmailTestModeEnabled, ...) vivem em
 * colunas próprias; o restante vai no blob emailSettingsJson.
 */
export default function EmailSettingsPage() {
  const serverQuery = useServerConfig();
  const patchMutation = usePatchServerConfig();

  const config = serverQuery.data as unknown as Record<string, unknown> | undefined;
  // As colunas de e-mail ainda não estão no tipo do DTO (chegam com M309/M5).
  const settings = parseEmailSettings(
    typeof config?.emailSettingsJson === "string" ? config.emailSettingsJson : null,
  );

  const scalars = {
    enabled: typeof config?.emailEnabled === "boolean" ? config.emailEnabled : false,
    testModeEnabled:
      typeof config?.emailTestModeEnabled === "boolean" ? config.emailTestModeEnabled : true,
    testRecipients:
      typeof config?.emailTestRecipients === "string" ? config.emailTestRecipients : "",
    defaultFromAddress:
      typeof config?.emailDefaultFromAddress === "string" ? config.emailDefaultFromAddress : "",
    rateLimitPerMinute:
      typeof config?.emailRateLimitPerMinute === "number" ? config.emailRateLimitPerMinute : 30,
    allowInsecureTransport:
      typeof config?.emailAllowInsecureTransport === "boolean"
        ? config.emailAllowInsecureTransport
        : false,
  };

  async function handleSave(payload: {
    emailSettingsJson: string;
    scalars?: PartialEmailScalars;
  }) {
    const partial = payload.scalars ?? {};
    const merged: ServerConfigurationPayload = buildServerEmailPayload({
      emailSettingsJson: payload.emailSettingsJson,
      EmailEnabled: partial.enabled ?? scalars.enabled,
      EmailTestModeEnabled: partial.testModeEnabled ?? scalars.testModeEnabled,
      EmailTestRecipients: partial.testRecipients ?? scalars.testRecipients,
      EmailDefaultFromAddress: partial.defaultFromAddress ?? scalars.defaultFromAddress,
      EmailRateLimitPerMinute: partial.rateLimitPerMinute ?? scalars.rateLimitPerMinute,
      EmailAllowInsecureTransport:
        partial.allowInsecureTransport ?? scalars.allowInsecureTransport,
    });

    await patchMutation.mutateAsync(merged);
    await serverQuery.refetch();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="E-mail / SMTP"
        description="Servidor de saída usado pelos chamados, alertas e notificações. Configuração herdável por cliente e site."
        breadcrumb={
          <Link to="/settings" className="transition-colors hover:text-foreground">
            Configurações
          </Link>
        }
      />

      {serverQuery.isLoading && (
        <Card>
          <CardHeader title="Carregando configuração..." />
        </Card>
      )}

      {serverQuery.isError && (
        <Card>
          <CardHeader
            title="Não foi possível carregar a configuração"
            subtitle="Verifique a conexão com a API e tente novamente."
          />
        </Card>
      )}

      {!serverQuery.isLoading && !serverQuery.isError && (
        <EmailSettingsCard
          mode="server"
          origin="Server"
          settings={settings}
          scalars={scalars}
          passwordConfigured={Boolean(config?.emailPasswordConfigured)}
          usernameConfigured={Boolean(config?.emailUsernameConfigured)}
          saving={patchMutation.isPending}
          onSave={handleSave}
        />
      )}

      <Card>
        <CardHeader
          title="Herança por cliente e site"
          subtitle="Os níveis Cliente e Site sobrescrevem apenas o que precisam; o resto herda desta tela."
        />
        <p className="text-xs text-muted">
          Use{" "}
          <Link to="/settings/scope" className="text-primary hover:underline">
            Configurações → Escopo (Cliente / Site)
          </Link>{" "}
          para ajustar host, credenciais e modo de teste por cliente ou site. Campo deixado como
          "Herdar" grava null e continua usando o valor do nível acima.
        </p>
      </Card>
    </div>
  );
}
