import { Link } from "react-router-dom";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import {
  EmailSettingsCard,
  type PartialEmailScalars,
} from "@/components/configuration/EmailSettingsCard";
import { TicketEmailEvolutionCard } from "@/components/configuration/TicketEmailEvolutionCard";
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
    secrets?: { password?: string };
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
    if (payload.secrets?.password) {
      (merged as Record<string, unknown>).EmailPasswordEncrypted = payload.secrets.password;
    }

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
        <>
          <EmailSettingsCard
            mode="server"
            origin="Server"
            hideHeader
            settings={settings}
            scalars={scalars}
            passwordConfigured={Boolean(config?.emailPasswordConfigured)}
            usernameConfigured={Boolean(config?.emailUsernameConfigured)}
            saving={patchMutation.isPending}
            onSave={handleSave}
          />
          <TicketEmailEvolutionCard />
        </>
      )}

      <p className="text-xs text-muted">
        Os níveis Cliente e Site herdam esta configuração e sobrescrevem apenas o que precisam em{" "}
        <Link to="/settings/scope" className="text-primary hover:underline">
          Configurações → Escopo (Cliente / Site)
        </Link>
        .
      </p>
    </div>
  );
}
