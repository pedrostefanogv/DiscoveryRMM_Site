import type {
  AiExplorerProposal,
  ExplorerQueryDefinition,
  ExplorerWidgetSpec,
} from "@/api/reportExplorers";

export const MAX_TIMELINE_VERSIONS = 12;

export interface AiTimelineSnapshot {
  queryDefinition: ExplorerQueryDefinition;
  widgets: ExplorerWidgetSpec[];
}

export interface AiTimelineVersion {
  id: string;
  versionNumber: number;
  prompt: string;
  explanation: string;
  changes: string[];
  proposal: AiExplorerProposal;
  snapshotBefore: AiTimelineSnapshot;
  snapshotAfter: AiTimelineSnapshot;
  status: "pending" | "applied" | "reverted";
  createdAt: string;
  meta?: {
    model?: string | null;
    tokensUsed?: number;
    latencyMs?: number;
  };
}

/**
 * Calcula um diff determinístico e legível entre dois estados do Explorer/Wizard
 * (ex.: "+ Fonte: 26", "~ Gráfico 'Por cliente': bar → line", "+ KPI: Críticos").
 * Garante clareza na timeline mesmo se o LLM omitir `changeSummary`.
 */
export function computeLayoutDiff(
  beforeQuery: ExplorerQueryDefinition,
  beforeWidgets: ExplorerWidgetSpec[],
  afterQuery: ExplorerQueryDefinition,
  afterWidgets: ExplorerWidgetSpec[],
): string[] {
  const changes: string[] = [];

  const beforeSources = new Set(
    (beforeQuery.dataSources ?? []).map((s) => String(s.datasetType)),
  );
  const afterSources = new Set(
    (afterQuery.dataSources ?? []).map((s) => String(s.datasetType)),
  );

  for (const s of afterSources) {
    if (!beforeSources.has(s)) changes.push(`+ Fonte: ${s}`);
  }
  for (const s of beforeSources) {
    if (!afterSources.has(s)) changes.push(`- Fonte: ${s}`);
  }

  if (beforeQuery.dateWindow?.preset !== afterQuery.dateWindow?.preset && afterQuery.dateWindow?.preset) {
    changes.push(`~ Janela: ${afterQuery.dateWindow.preset}`);
  }

  const beforeById = new Map(beforeWidgets.map((w) => [w.id, w]));
  const afterById = new Map(afterWidgets.map((w) => [w.id, w]));

  for (const w of afterWidgets) {
    const prev = beforeById.get(w.id);
    if (!prev) {
      changes.push(`+ ${w.type.toUpperCase()}: ${w.title}`);
      continue;
    }
    if (prev.type !== w.type) {
      changes.push(`~ "${w.title}": ${prev.type} → ${w.type}`);
    } else if (prev.groupByField !== w.groupByField && w.groupByField) {
      changes.push(`~ "${w.title}": agrupar por ${w.groupByField}`);
    } else if (prev.aggregation !== w.aggregation || prev.metricField !== w.metricField) {
      changes.push(`~ "${w.title}": ${w.aggregation ?? "count"}(${w.metricField ?? "*"})`);
    }
  }

  for (const prev of beforeWidgets) {
    if (!afterById.has(prev.id)) {
      changes.push(`- ${prev.type.toUpperCase()}: ${prev.title}`);
    }
  }

  return changes.slice(0, 8);
}

function getStorageKey(sessionKey: string): string {
  return `discovery:ai-timeline:${sessionKey}`;
}

export function loadTimelineFromSession(sessionKey?: string): AiTimelineVersion[] {
  if (!sessionKey) return [];
  try {
    const raw = window.sessionStorage.getItem(getStorageKey(sessionKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(-MAX_TIMELINE_VERSIONS) as AiTimelineVersion[];
  } catch {
    return [];
  }
}

export function saveTimelineToSession(
  sessionKey: string | undefined,
  versions: AiTimelineVersion[],
): void {
  if (!sessionKey) return;
  try {
    window.sessionStorage.setItem(
      getStorageKey(sessionKey),
      JSON.stringify(versions.slice(-MAX_TIMELINE_VERSIONS)),
    );
  } catch {
    // ignora quota cheia / indisponibilidade de sessionStorage
  }
}

export function clearTimelineFromSession(sessionKey?: string): void {
  if (!sessionKey) return;
  try {
    window.sessionStorage.removeItem(getStorageKey(sessionKey));
  } catch {
    // ignore
  }
}
