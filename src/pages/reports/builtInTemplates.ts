/**
 * Utilitarios de navegacao de templates de relatorio.
 *
 * Os antigos UUIDs fixos (seed no banco) foram removidos: o catalogo de
 * Modelos Iniciais (Starters) agora vive 100% em memoria e nada e gravado no
 * banco ate que o usuario salve o template no editor.
 */
export function resolveBuiltInTemplateId(_slug: string | null | undefined): string | null {
  return null;
}

export function buildRunReportPath(templateId: string, clientId?: string): string {
  const params = new URLSearchParams();
  params.set("templateId", templateId);
  if (clientId) params.set("clientId", clientId);

  const query = params.toString();
  return query.length > 0 ? `/reports/run?${query}` : "/reports/run";
}
