/**
 * Status dos links de download (share) e de upload, num lugar só.
 *
 * ANTES: a mesma expressão condicional estava copiada em 4 pontos
 * (`FilesHubPage.tsx` ~1823/~1892 e `ScopedFilesTab.tsx` ~930/~1005):
 *
 *     {l.isRevoked ? "Revogado" : l.isExpired ? "Expirado" : "Ativo"}
 *
 * e o status era TEXTO PURO, sem cor — diferente das badges de visibilidade,
 * que já tinham visual próprio.
 *
 * Espelha o formato de `statusBadge` do `DeployTokens.tsx:180`, que é o mesmo
 * domínio (token/link com validade e revogação) e devolve `{ label, color }`
 * pronto para o componente `Badge` de `src/components/ui`.
 */

/** Os 4 estados possíveis de um link. Não inclui o "Todos" do filtro. */
export type LinkStatus = 'active' | 'expired' | 'revoked' | 'disabled';

/** O filtro da UI: "Todos" mais cada estado. */
export type LinkStatusFilter = 'all' | LinkStatus;

/** As cores que o componente `Badge` aceita (subconjunto usado aqui). */
export type LinkStatusColor = 'success' | 'warning' | 'slate' | 'danger';

/**
 * Flags que descrevem um link. `disabled` é OPCIONAL de propósito:
 *
 * A task-31 (backend) está adicionando o estado "desativado" AGORA. Enquanto o
 * campo não existir, ele chega `undefined` e isso é tratado como "não
 * desativado" — a lista abaixo funciona antes e depois do backend, sem
 * precisar de dois caminhos de código na UI.
 *
 * Também aceita os nomes em PascalCase (`IsRevoked`) porque o backend .NET
 * serializa assim em alguns endpoints; `normalizeShareLink` (api/files.ts) já
 * converte, mas os testes e telas legadas passam o payload cru.
 */
export interface LinkStatusFlags {
  isRevoked?: boolean | null;
  isExpired?: boolean | null;
  /** Campo novo (task-31). Ausente = não desativado. */
  isDisabled?: boolean | null;
  /** Alias de `isDisabled` usado por alguns endpoints/DTOs. */
  disabled?: boolean | null;
  /** Alias de `isDisabled` (PascalCase do payload cru do .NET). */
  IsDisabled?: boolean | null;
}

function truthy(...values: Array<boolean | null | undefined>): boolean {
  return values.some((value) => value === true);
}

/**
 * Calcula o status de um link a partir dos flags do DTO.
 *
 * PRECEDÊNCIA (decision de produto — a ordem importa quando os flags conflitam):
 *
 *     1. revoked    (mais forte)
 *     2. disabled
 *     3. expired
 *     4. active     (padrão)
 *
 * POR QUE REVOGAÇÃO VENCE EXPIRADO: revogar é uma ação DELIBERADA de um
 * operador — o link foi cortado de propósito e não volta. "Expirado" é
 * consequência do relógio, e um link revogado que também passou da validade
 * continua sendo, antes de tudo, um link que alguém revogou. Mostrar
 * "Expirado" ali esconderia a ação do operador e sugeriria (falsamente) que
 * bastaria renovar a validade para o link voltar a funcionar.
 *
 * POR QUE DESATIVADO VENCE EXPIRADO: mesma lógica — desativar é ato do
 * operador; expirar é passivo. Além disso a AÇÃO de correção é diferente:
 * "Expirado" se resolve estendendo a validade, "Desativado" se resolve
 * reativando. Se um link desativado e expirado fosse rotulado "Expirado", o
 * operador estenderia a validade e nada mudaria — beco sem saída.
 *
 * POR QUE REVOGAÇÃO VENCE DESATIVADO: revogação é terminal e irreversível no
 * produto (não há "des-revogar" na UI); desativação é um botão liga/desliga.
 * O estado terminal tem que ganhar, senão o operador acharia que dá para
 * reativar um link que na verdade está morto.
 *
 * O que NÃO é afetado: um link ativo com validade futura continua "active"
 * independentemente de qualquer flag ausente.
 */
export function linkStatusOf(flags: LinkStatusFlags | null | undefined): LinkStatus {
  if (!flags) return 'active';

  const revoked = truthy(flags.isRevoked);
  const disabled = truthy(flags.isDisabled, flags.disabled, flags.IsDisabled);
  const expired = truthy(flags.isExpired);

  if (revoked) return 'revoked';
  if (disabled) return 'disabled';
  if (expired) return 'expired';
  return 'active';
}

/** Label pt-BR + cor do `Badge` para cada estado. */
const LINK_STATUS_VISUALS: Record<LinkStatus, { label: string; color: LinkStatusColor }> = {
  active: { label: 'Ativo', color: 'success' },
  expired: { label: 'Expirado', color: 'warning' },
  revoked: { label: 'Revogado', color: 'danger' },
  disabled: { label: 'Desativado', color: 'slate' },
};

/**
 * Devolve `{ label, color }` do estado, no mesmo formato do `statusBadge` do
 * DeployTokens, pronto para `<Badge color={...}>{label}</Badge>`.
 *
 * DIFERENÇA CONSCIENTE em relação ao DeployTokens: lá "Expirado" é `slate`;
 * aqui é `warning` (âmbar). Em DeployTokens a lista é curta e o expirado é
 * ruído de fundo; nas abas de links o operador PRECISA enxergar o que expirou
 * para renovar. `slate` some no meio dos "Ativo" (que já é `success`) e não
 * pede ação; `warning` pede. "Desativado" ficou com o `slate` (neutro, sem
 * alarme) porque é um estado escolhido, não um problema.
 */
export function linkStatusBadge(status: LinkStatus): { label: string; color: LinkStatusColor } {
  return LINK_STATUS_VISUALS[status] ?? LINK_STATUS_VISUALS.active;
}

/**
 * Opções de filtro para a UI, na ordem em que devem aparecer: "Todos" primeiro
 * e os estados na ordem de severidade (o que mais pede ação por último, perto
 * do olho de quem varre a tabela).
 */
export const LINK_STATUS_FILTERS: ReadonlyArray<{ value: LinkStatusFilter; label: string }> = [
  { value: 'all', label: 'Todos' },
  { value: 'active', label: 'Ativos' },
  { value: 'expired', label: 'Expirados' },
  { value: 'revoked', label: 'Revogados' },
  { value: 'disabled', label: 'Desativados' },
];

/**
 * Diz se um link passa pelo filtro escolhido. "all" aceita tudo.
 * Existe para a UI não repetir `status === filter || filter === "all"`.
 */
export function matchesLinkStatusFilter(
  status: LinkStatus,
  filter: LinkStatusFilter,
): boolean {
  return filter === 'all' || status === filter;
}

/** Lista dos 4 estados, na ordem de precedência — útil para testes e iteração. */
export const LINK_STATUSES: ReadonlyArray<LinkStatus> = ['revoked', 'disabled', 'expired', 'active'];

/** Conta quantos links há em cada estado (para os chips com contador). */
export function countLinksByStatus<
  T extends LinkStatusFlags,
>(
  items: ReadonlyArray<T> | null | undefined,
): Record<LinkStatus, number> {
  const counts: Record<LinkStatus, number> = { active: 0, expired: 0, revoked: 0, disabled: 0 };
  for (const item of items || []) {
    counts[linkStatusOf(item)] += 1;
  }
  return counts;
}

