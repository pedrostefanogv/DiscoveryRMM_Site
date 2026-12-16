import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Icon } from "@/components/ui";
import { useIsBelowSm } from '@/hooks/useMediaQuery';

import { EmptyState } from './EmptyState';
import { Pagination } from './Pagination';

/**
 * Modo "clamp" do card de hover (opt-in via `hoverCardClamp`): o card nunca é
 * recortado — a altura é limitada ao espaço REAL disponível e o conteúdo rola
 * dentro dele.
 *
 * Os consumidores de `rowHoverCard` (TicketList, AgentPoliciesPanel,
 * AgentScheduledTasksPanel, AgentStartupItemsPanel) não passam a prop e mantêm
 * exatamente o comportamento anterior. (A aba Sensores usava este card de hover
 * e passou a abrir um modal ao clicar na linha.)
 *
 * IMPORTANTE (por que `position: fixed`): o card é renderizado dentro de um
 * contêiner com `overflow: hidden` (a moldura da tabela) e de uma área de
 * rolagem com `overflow: auto` + `maxHeight`. Um card `absolute` fica PRESO a
 * esses dois recortes: por mais que o max-height seja calculado "certo", ele é
 * cortado no fim da área visível da tabela. O card usa `fixed` e é posicionado
 * em coordenadas de viewport, então nunca é recortado pelo ancestral rolável.
 */
const HOVER_CARD_CLAMP_MAX_HEIGHT = 460;
const HOVER_CARD_CLAMP_MIN_HEIGHT = 200;
/**
 * Estimativa do primeiro frame, ANTES de medir o card: o card pode chegar ao
 * teto, então usar o teto é conservador (melhor abrir para o lado que cabe).
 */
const HOVER_CARD_CLAMP_ESTIMATED_HEIGHT = 340;
/** Distância entre a linha e o card. */
const HOVER_CARD_OFFSET = 10;
/** Folga mínima em relação às bordas da viewport. */
const HOVER_CARD_VIEWPORT_PADDING = 12;

interface Column<T> {
  key: string;
  header: string;
  render: (item: T) => React.ReactNode;
  className?: string;
  sortable?: boolean;
  sortKey?: string;
  /**
   * Valor usado na ordenação. Sem ele, o DataTable tenta `item[sortKey ?? key]` —
   * o que falha silenciosamente quando a coluna renderiza um campo com outro
   * nome (ex.: coluna "action" que lê `actionType`). Devolver `null`/`undefined`
   * trata o item como vazio.
   */
  sortValue?: (item: T) => string | number | Date | null | undefined;
  /**
   * Largura CSS da coluna (ex.: '30%'). Só tem efeito com `fixedLayout`, quando
   * a tabela respeita as larguras e trunca o conteúdo em vez de crescer para os
   * lados com valores longos (caminhos de registro, gatilhos etc.).
   */
  width?: string;
  /**
   * Papel semântico da coluna quando a tabela vira cartão no mobile (< 640px).
   * - `'title'`: destaque principal no topo do cartão.
   * - `'badge'`: exibida inline ao lado do título.
   * - `'meta'`: linha rotulada no corpo do cartão (padrão).
   * - `'hidden'`: ocultada no cartão mobile.
   */
  mobileRole?: 'title' | 'badge' | 'meta' | 'hidden';
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  keyExtractor: (item: T) => string;
  onRowClick?: (item: T) => void;
  onRowContextMenu?: (event: MouseEvent<HTMLTableRowElement>, item: T) => void;
  rowHoverCard?: (item: T) => React.ReactNode;
  rowHoverDelayMs?: number;
  onRowHoverCardChange?: (item: T | null) => void;
  emptyMessage?: string;
  emptyIcon?: string;
  pageSize?: number;
  showPagination?: boolean;
  /**
   * Altura máxima da área de rolagem da tabela. Quando informada, a própria
   * tabela passa a rolar nos dois eixos (a barra horizontal fica fixa no
   * rodapé da área), impedindo que a página cresça para exibir o conteúdo.
   */
  maxHeight?: string;
  /**
   * Usa layout fixo (`table-fixed`): as larguras definidas em `Column.width`
   * são respeitadas e o conteúdo longo é truncado/contido, evitando que a
   * tabela estique horizontalmente em telas pequenas.
   */
  fixedLayout?: boolean;
  /**
   * Remove o contêiner arredondado/borda própria da tabela. Use quando ela é
   * embutida num card que já tem barras acima/abaixo (paginação): assim o
   * cabeçalho alinha com as linhas em vez de ficar com os cantos "soltos".
   */
  flush?: boolean;
  /** Ordenação inicial da tabela (o usuário pode trocar clicando no cabeçalho). */
  defaultSort?: { key: string; direction: 'asc' | 'desc' };
  /**
   * Modo "clamp" do card de hover (OPT-IN, padrão desligado).
   *
   * Ligado: a posição considera a altura real do card e também os limites do
   * container (não só a viewport), a altura é limitada ao espaço disponível e o
   * conteúdo passa a rolar dentro do card — em vez de ser recortado no fim da
   * área visível.
   *
   * Desligado: comportamento legado preservado (os cards de hover das outras
   * telas continuam iguais; veja DataTable.test.tsx).
   */
  hoverCardClamp?: boolean;
  /**
   * Modo de exibição em telas pequenas (< 640px).
   * - `'cards'` (padrão): transforma cada linha em cartão empilhado.
   * - `'table'`: mantém tabela com rolagem horizontal.
   */
  mobileMode?: 'cards' | 'table';
}

type SortDirection = 'asc' | 'desc' | null;

interface SortState {
  key: string;
  direction: SortDirection;
}

export function DataTable<T>({
  columns,
  data,
  keyExtractor,
  onRowClick,
  onRowContextMenu,
  rowHoverCard,
  rowHoverDelayMs = 1200,
  onRowHoverCardChange,
  emptyMessage = 'Nenhum registro encontrado',
  pageSize = 20,
  showPagination = true,
  maxHeight,
  fixedLayout = false,
  flush = false,
  defaultSort,
  hoverCardClamp = false,
  mobileMode = 'cards',
}: DataTableProps<T>) {
  const isBelowSm = useIsBelowSm();
  const [sort, setSort] = useState<SortState | null>(() => {
    if (!defaultSort) return null;
    // Aceita tanto a `key` da coluna quanto o `sortKey` resolvido: sem isso, um
    // defaultSort apontando para uma coluna com sortKey diferente era ignorado.
    const col = columns.find(
      (c) => c.key === defaultSort.key || (c.sortKey ?? c.key) === defaultSort.key,
    );
    return {
      key: col ? col.sortKey ?? col.key : defaultSort.key,
      direction: defaultSort.direction,
    };
  });
  const [page, setPage] = useState(1);
  const [activeHover, setActiveHover] = useState<{ key: string; item: T } | null>(null);
  // `maxHeight` só existe no modo clamp (opt-in); no modo legado o card mantém
  // exatamente o estilo de antes.
  const [popoverPosition, setPopoverPosition] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight?: number;
  } | null>(null);
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());

  const sorted = useMemo(() => {
    if (!sort || !sort.key || !sort.direction) return data;
    const col = columns.find(c => (c.sortKey ?? c.key) === sort.key);
    if (!col) return data;

    const valueOf = (item: T): string | number => {
      if (col.sortValue) {
        const raw = col.sortValue(item);
        if (raw === null || raw === undefined) return '';
        if (raw instanceof Date) return raw.getTime();
        return typeof raw === 'number' ? raw : String(raw);
      }
      return String((item as Record<string, unknown>)[col.sortKey ?? col.key] ?? '');
    };

    return [...data].sort((a, b) => {
      const valA = valueOf(a);
      const valB = valueOf(b);
      const cmp =
        typeof valA === 'number' && typeof valB === 'number'
          ? valA - valB
          : String(valA).localeCompare(String(valB), 'pt-BR', { sensitivity: 'base', numeric: true });
      return sort.direction === 'asc' ? cmp : -cmp;
    });
  }, [data, sort, columns]);

  /**
   * Uma coluna só oferece ordenação se conseguir resolver um valor: sem
   * `sortValue`, a chave (`sortKey ?? key`) precisa existir no item. Sem isso,
   * colunas que renderizam valor derivado (ex.: "Ação" lendo `actionType`)
   * ficavam clicáveis e não ordenavam nada.
   */
  const canSortColumn = useCallback(
    (col: Column<T>) => {
      if (col.sortable === false) return false;
      if (col.sortValue) return true;
      const key = col.sortKey ?? col.key;
      return data.some((item) => (item as Record<string, unknown>)[key] !== undefined);
    },
    [data],
  );

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);

  // Quando um filtro reduz a lista, a página corrente pode ficar fora do
  // intervalo: normaliza o estado para não reabrir numa página vazia depois.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const paginated = showPagination ? sorted.slice((safePage - 1) * pageSize, safePage * pageSize) : sorted;

  const clearHoverTimeout = () => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
  };

  const updateHoverPopoverPosition = useCallback(() => {
    if (!rowHoverCard || !activeHover) {
      setPopoverPosition(null);
      return;
    }

    const rowElement = rowRefs.current.get(activeHover.key);
    const containerElement = containerRef.current;
    if (!rowElement || !containerElement) {
      setPopoverPosition(null);
      return;
    }

    const offset = HOVER_CARD_OFFSET;
    const preferredWidth = 460;
    const containerRect = containerElement.getBoundingClientRect();
    const availableWidth = Math.max(260, containerRect.width - 16);
    const width = Math.min(preferredWidth, availableWidth);

    const rowRect = rowElement.getBoundingClientRect();
    const rowTop = rowRect.top - containerRect.top;
    const rowBottom = rowRect.bottom - containerRect.top;
    const viewportPadding = HOVER_CARD_VIEWPORT_PADDING;

    if (hoverCardClamp) {
      // Modo opt-in ("clamp"): o card inteiro nunca é recortado.
      //
      // O card é `position: fixed`, ou seja, NÃO é preso pelo ancestral rolável
      // da tabela (overflow-hidden/auto) — o único limite real é a viewport.
      // Por isso o espaço disponível é medido contra a VIEWPORT, e nunca contra
      // a borda inferior da tabela (era exatamente isso que recortava o card no
      // fim da área visível).
      const measuredHeight = popoverRef.current?.offsetHeight ?? 0;
      const cardHeight = measuredHeight > 0 ? measuredHeight : HOVER_CARD_CLAMP_ESTIMATED_HEIGHT;

      // Altura máxima possível na viewport, descontando as folgas — o card
      // nunca pode passar disso, independentemente do lado em que abrir.
      const viewportSpace = Math.max(
        0,
        window.innerHeight - viewportPadding * 2,
      );
      const maxHeight = Math.max(
        Math.min(HOVER_CARD_CLAMP_MIN_HEIGHT, viewportSpace),
        Math.min(HOVER_CARD_CLAMP_MAX_HEIGHT, viewportSpace),
      );

      const spaceBelow = window.innerHeight - viewportPadding - rowRect.bottom - offset;
      const spaceAbove = rowRect.top - viewportPadding - offset;

      // Abre para o lado em que o card INTEIRO cabe. Quando nenhum dos dois
      // comporta tudo, prefere o lado de baixo desde que ele tenha espaço útil
      // (metade do card ou o mínimo do modo clamp) — o conteúdo rola dentro do
      // card, mas o operador lê na direção natural da leitura. Só sobe para
      // cima quando abaixo não há espaço utilizável.
      const fitsBelow = cardHeight <= spaceBelow;
      const fitsAbove = cardHeight <= spaceAbove;
      const usefulBelow = spaceBelow >= Math.min(cardHeight, HOVER_CARD_CLAMP_MIN_HEIGHT);
      const canShowBelow = fitsBelow || (!fitsAbove && usefulBelow) || (!fitsAbove && spaceBelow >= spaceAbove);

      // Coordenadas de VIEWPORT (position: fixed).
      const top = canShowBelow
        ? rowRect.bottom + offset
        : Math.max(
            viewportPadding,
            rowRect.top - offset - Math.min(cardHeight, Math.max(maxHeight, 0)),
          );

      const left = Math.max(
        viewportPadding,
        Math.min(rowRect.left + 8, window.innerWidth - viewportPadding - width),
      );

      setPopoverPosition({ top, left, width, maxHeight: Math.round(maxHeight) });
      return;
    }

    // ── Modo legado (padrão): comportamento anterior preservado ─────────────
    const estimatedHeight = popoverRef.current?.offsetHeight ?? 220;

    const canShowBelow = rowRect.bottom + offset + estimatedHeight <= window.innerHeight - viewportPadding;
    const top = canShowBelow
      ? rowBottom + offset
      : Math.max(0, rowTop - estimatedHeight - offset);

    const left = Math.max(0, Math.min(rowRect.left - containerRect.left + 8, containerRect.width - width));

    setPopoverPosition({ top, left, width });
  }, [activeHover, rowHoverCard, hoverCardClamp]);

  const closeHoverCard = () => {
    if (!rowHoverCard) return;
    clearHoverTimeout();
    setActiveHover((current) => {
      if (current?.key) {
        onRowHoverCardChange?.(null);
      }
      return null;
    });
    setPopoverPosition(null);
  };

  const handleRowMouseEnter = (item: T, rowKey: string) => {
    if (!rowHoverCard) return;

    clearHoverTimeout();

    setActiveHover((current) => {
      if (current && current.key !== rowKey) {
        onRowHoverCardChange?.(null);
        return null;
      }
      return current;
    });

    hoverTimeoutRef.current = setTimeout(() => {
      setActiveHover({ key: rowKey, item });
      onRowHoverCardChange?.(item);
      updateHoverPopoverPosition();
    }, rowHoverDelayMs);
  };

  const handleBodyMouseLeave = () => {
    clearHoverTimeout();
    closeHoverCard();
  };

  useEffect(() => {
    if (!rowHoverCard || !activeHover) return;

    const stillVisible = paginated.some((item) => keyExtractor(item) === activeHover.key);
    if (!stillVisible) {
      closeHoverCard();
    }
  }, [activeHover, closeHoverCard, keyExtractor, paginated, rowHoverCard]);

  useLayoutEffect(() => {
    if (!rowHoverCard || !activeHover) return;

    updateHoverPopoverPosition();
    const rafId = window.requestAnimationFrame(() => {
      updateHoverPopoverPosition();
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [activeHover, rowHoverCard, updateHoverPopoverPosition]);

  /**
   * (c) Mede a altura REAL do card assim que ele entra no DOM e refaz a posição
   * ANTES da pintura — o primeiro frame usa a estimativa porque o card ainda
   * não existe. Roda a cada commit (sem deps), mas só age no modo opt-in e
   * quando a altura medida MUDOU: sem essa guarda, medir/reposicionar a cada
   * render viraria loop.
   */
  const measuredPopoverRef = useRef<{ key: string; height: number }>({ key: '', height: 0 });
  useLayoutEffect(() => {
    if (!rowHoverCard || !activeHover || !hoverCardClamp) return;
    const popover = popoverRef.current;
    if (!popover) return;

    const measuredHeight = popover.offsetHeight;
    if (measuredHeight <= 0) return;

    const previous = measuredPopoverRef.current;
    // Mesma linha e mesma altura: a posição já está correta. Medir de novo a
    // cada render (inclusive os ticks de relógio do painel) viraria loop.
    if (previous.key === activeHover.key && previous.height === measuredHeight) return;

    measuredPopoverRef.current = { key: activeHover.key, height: measuredHeight };
    updateHoverPopoverPosition();
  });

  useEffect(() => {
    if (!rowHoverCard || !activeHover) return;

    const handleViewportChange = () => {
      updateHoverPopoverPosition();
    };

    window.addEventListener('resize', handleViewportChange);

    // Modo clamp: o card é `fixed`, então a rolagem do documento/tabela não o
    // move sozinho — sem estes listeners ele ficaria "solto" na viewport
    // enquanto a linha rolava por baixo. Rolar reabre/reposiciona o card.
    if (hoverCardClamp) {
      window.addEventListener('scroll', handleViewportChange, { capture: true, passive: true });
      return () => {
        window.removeEventListener('resize', handleViewportChange);
        window.removeEventListener('scroll', handleViewportChange, { capture: true });
      };
    }

    return () => {
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [activeHover, rowHoverCard, hoverCardClamp, updateHoverPopoverPosition]);

  useEffect(() => {
    return () => {
      clearHoverTimeout();
    };
  }, []);

  const handleSort = (col: Column<T>) => {
    const key = col.sortKey ?? col.key;
    setSort(prev => {
      if (prev?.key === key) {
        if (prev.direction === 'asc') return { key, direction: 'desc' };
        if (prev.direction === 'desc') return null;
        return { key, direction: 'asc' };
      }
      return { key, direction: 'asc' };
    });
  };

  const handleRowKeyDown = (event: KeyboardEvent<HTMLElement>, item: T) => {
    if (!onRowClick) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onRowClick(item);
    }
  };

  const sortableColumns = useMemo(
    () => columns.filter((col) => canSortColumn(col)),
    [columns, canSortColumn],
  );

  if (data.length === 0) {
    return <EmptyState title={emptyMessage} />;
  }

  if (isBelowSm && mobileMode === 'cards') {
    const visibleCols = columns.filter((col) => col.mobileRole !== 'hidden');
    const primaryCol =
      visibleCols.find((col) => col.mobileRole === 'title') ?? visibleCols[0];
    const badgeCols = visibleCols.filter(
      (col) => col !== primaryCol && col.mobileRole === 'badge',
    );
    const secondaryCols = visibleCols.filter(
      (col) =>
        col !== primaryCol &&
        col.mobileRole !== 'badge' &&
        col.header.trim().length > 0,
    );
    const actionCols = visibleCols.filter(
      (col) =>
        col !== primaryCol &&
        col.mobileRole !== 'badge' &&
        col.header.trim().length === 0,
    );
    const activeSortKey = sort?.direction ? sort.key : '';

    return (
      <div className="space-y-3">
        {sortableColumns.length > 0 && (
          <div className="flex items-center gap-2">
            <select
              aria-label="Ordenar por"
              value={activeSortKey}
              onChange={(event) => {
                const nextKey = event.target.value;
                if (!nextKey) {
                  setSort(null);
                  return;
                }
                setSort({ key: nextKey, direction: sort?.direction ?? 'asc' });
              }}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground outline-none transition focus:border-primary/50 focus:ring-2 focus:ring-primary/30"
            >
              <option value="">Ordenar por...</option>
              {sortableColumns.map((col) => {
                const colSortKey = col.sortKey ?? col.key;
                return (
                  <option key={col.key} value={colSortKey}>
                    {col.header}
                  </option>
                );
              })}
            </select>
            {activeSortKey && (
              <button
                type="button"
                aria-label={sort?.direction === 'asc' ? 'Ordem crescente (alternar)' : 'Ordem decrescente (alternar)'}
                onClick={() =>
                  setSort((prev) =>
                    prev
                      ? { ...prev, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
                      : null,
                  )
                }
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface px-3 text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
              >
                <Icon
                  name={sort?.direction === 'asc' ? 'arrow_upward' : 'arrow_downward'}
                  className="h-4 w-4"
                />
              </button>
            )}
          </div>
        )}

        <div className="space-y-3" role="list">
          {paginated.map((item) => {
            const rowKey = keyExtractor(item);
            return (
              <div
                key={rowKey}
                role="listitem"
                tabIndex={onRowClick ? 0 : undefined}
                onClick={() => onRowClick?.(item)}
                onContextMenu={(event) =>
                  onRowContextMenu?.(event as unknown as MouseEvent<HTMLTableRowElement>, item)
                }
                onKeyDown={(event) => handleRowKeyDown(event, item)}
                className={`rounded-xl border border-border bg-surface p-3.5 shadow-sm transition-colors ${
                  onRowClick
                    ? 'cursor-pointer hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60'
                    : ''
                }`}
              >
                {(primaryCol || badgeCols.length > 0 || onRowContextMenu) && (
                  <div className="flex items-start justify-between gap-2 border-b border-border/60 pb-2.5">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      {primaryCol && (
                        <div className="min-w-0 break-words text-sm font-medium text-foreground">
                          {primaryCol.render(item)}
                        </div>
                      )}
                      {badgeCols.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {badgeCols.map((col) => (
                            <span key={col.key}>{col.render(item)}</span>
                          ))}
                        </div>
                      )}
                    </div>
                    {onRowContextMenu && (
                      <button
                        type="button"
                        aria-label="Mais ações"
                        onClick={(event) => {
                          event.stopPropagation();
                          const rect = event.currentTarget.getBoundingClientRect();
                          const syntheticEvent = {
                            ...event,
                            clientX: rect.right,
                            clientY: rect.bottom,
                            preventDefault: () => event.preventDefault(),
                            stopPropagation: () => event.stopPropagation(),
                          } as unknown as MouseEvent<HTMLTableRowElement>;
                          onRowContextMenu(syntheticEvent, item);
                        }}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-light hover:text-foreground"
                      >
                        <Icon name="more_vert" className="h-5 w-5" />
                      </button>
                    )}
                  </div>
                )}

                {secondaryCols.length > 0 && (
                  <dl className="divide-y divide-border/40 pt-1">
                    {secondaryCols.map((col) => (
                      <div key={col.key} className="flex items-start justify-between gap-3 py-1.5 text-sm">
                        <dt className="shrink-0 text-xs font-medium text-muted">{col.header}</dt>
                        <dd className="min-w-0 break-words text-right text-foreground">
                          {col.render(item)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}

                {actionCols.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center justify-end gap-2 border-t border-border/60 pt-2.5">
                    {actionCols.map((col) => (
                      <div key={col.key}>{col.render(item)}</div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {showPagination && totalPages > 1 && (
          <Pagination
            page={safePage}
            totalPages={totalPages}
            onPageChange={setPage}
            totalItems={sorted.length}
            pageSize={pageSize}
          />
        )}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative space-y-3">
      <div className={`overflow-hidden bg-surface ${flush ? '' : 'rounded-xl border border-border'}`}>
        <div
          tabIndex={0}
          role="region"
          aria-label="Tabela de dados"
          className="w-full max-w-full overflow-auto overscroll-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          style={maxHeight ? { maxHeight } : undefined}
        >
          <table
            className={`w-full min-w-full text-left text-sm ${fixedLayout ? 'table-fixed' : ''}`}
            role="grid"
          >
            <caption className="sr-only">Tabela de dados</caption>
            <thead className={maxHeight ? 'sticky top-0 z-10' : undefined}>
              <tr className="border-b border-border bg-surface-light">
                {columns.map(col => {
                  const sortable = canSortColumn(col);
                  const active = sortable && !!sort && sort.key === (col.sortKey ?? col.key) && sort.direction !== null;
                  return (
                    <th
                      key={col.key}
                      style={col.width ? { width: col.width } : undefined}
                      aria-sort={active ? (sort?.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                      tabIndex={sortable ? 0 : undefined}
                      onKeyDown={(event) => {
                        if (!sortable) return;
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          handleSort(col);
                        }
                      }}
                      className={`whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted ${fixedLayout ? 'overflow-hidden' : ''} ${col.className ?? ''} ${sortable ? 'cursor-pointer select-none hover:text-foreground transition-colors' : ''}`}
                      onClick={() => sortable && handleSort(col)}
                    >
                      <span className="inline-flex items-center gap-1">
                        {col.header}
                        {active && (sort?.direction === 'asc' ? <Icon name="expand_less" className="h-3.5 w-3.5" /> : <Icon name="expand_more" className="h-3.5 w-3.5" />)}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody onMouseLeave={handleBodyMouseLeave}>
              {paginated.map((item, idx) => {
                const rowKey = keyExtractor(item);
                const isHoverActive = !!rowHoverCard && activeHover?.key === rowKey;

                return (
                  <tr
                    key={rowKey}
                    ref={(node) => {
                      if (node) {
                        rowRefs.current.set(rowKey, node);
                        return;
                      }

                      rowRefs.current.delete(rowKey);
                    }}
                    onClick={() => onRowClick?.(item)}
                    onContextMenu={(event) => onRowContextMenu?.(event, item)}
                    onMouseEnter={() => handleRowMouseEnter(item, rowKey)}
                    onKeyDown={(event) => handleRowKeyDown(event, item)}
                    tabIndex={onRowClick ? 0 : -1}
                    className={`border-b border-border transition-colors last:border-b-0 ${
                      onRowClick ? 'cursor-pointer hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none' : idx % 2 === 1 ? 'bg-surface-light' : ''
                    } ${isHoverActive ? 'bg-surface-hover' : ''}`}
                  >
                    {columns.map(col => (
                      <td
                        key={col.key}
                        className={`px-4 py-3 text-muted-foreground ${fixedLayout ? 'overflow-hidden' : ''} ${col.className ?? ''}`}
                      >
                        {col.render(item)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {rowHoverCard && activeHover && popoverPosition && (
        <div
          ref={popoverRef}
          // Modo legado: pointer-events-none (card só visual) e absolute como
          // sempre foi. Modo clamp: fixed (escapa do recorte do ancestral
          // rolável da tabela), rola por dentro e aceita ponteiro para o
          // operador conseguir ler tudo.
          className={`${hoverCardClamp ? "fixed" : "absolute"} z-50 ${
            hoverCardClamp ? "pointer-events-auto overflow-y-auto overscroll-contain" : "pointer-events-none"
          }`}
          style={{
            top: popoverPosition.top,
            left: popoverPosition.left,
            width: popoverPosition.width,
            // Só o modo clamp define max-height (no legado fica undefined).
            maxHeight: popoverPosition.maxHeight,
          }}
          role="dialog"
          aria-live="polite"
        >
          <div className="rounded-xl border border-border-strong bg-background/95 p-4 shadow-2xl backdrop-blur-sm">
            {rowHoverCard(activeHover.item)}
          </div>
        </div>
      )}

      {showPagination && totalPages > 1 && (
        <Pagination
          page={safePage}
          totalPages={totalPages}
          onPageChange={setPage}
          totalItems={sorted.length}
          pageSize={pageSize}
        />
      )}
    </div>
  );
}

export type { Column };
