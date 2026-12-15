import { scriptTypeLabel } from "./automationScriptUtils";

export interface MetadataChange {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface DiffLine {
  type: "unchanged" | "added" | "removed";
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface CodeDiffResult {
  lines: DiffLine[];
  added: number;
  removed: number;
}

export type DiffRenderItem =
  | { kind: "line"; line: DiffLine }
  | { kind: "collapsed"; count: number };

export interface AuditEntryAnalysis {
  oldObj: Record<string, unknown> | null;
  newObj: Record<string, unknown> | null;
  metadataChanges: MetadataChange[];
  codeDiff: CodeDiffResult | null;
  oldContent: string | null;
  newContent: string | null;
  legacyCodeChanged: boolean;
  oldHash: string | null;
  newHash: string | null;
  summaryChips: string[];
}

const IGNORED_FIELDS = new Set([
  "id",
  "createdAt",
  "updatedAt",
  "lastUpdatedAt",
  "content",
  "contentHashSha256",
]);

const FIELD_LABELS: Record<string, string> = {
  name: "Nome",
  summary: "Resumo",
  description: "Descrição",
  version: "Versão",
  scriptType: "Linguagem",
  isActive: "Status",
  clientId: "Cliente",
  siteId: "Site",
  agentId: "Agente",
  scopeType: "Escopo",
  scopeId: "ID do Escopo",
  actionType: "Tipo de Ação",
  logOutputToAgent: "Log na aba Logs do agente",
  writeOutputToNote: "Gravar Nota no agente",
  parameters: "Parâmetros",
  commandPayload: "Comando",
  scheduleCron: "Agendamento (Cron)",
  triggerImmediate: "Gatilho imediato",
  triggerRecurring: "Gatilho recorrente",
  triggerOnUserLogin: "Gatilho no logon",
  triggerOnAgentCheckIn: "Gatilho no check-in",
  requiresApproval: "Prompt ao usuário",
  allowDefer: "Permitir adiar",
  closeProcesses: "Fechar processos",
  includeTags: "Tags incluídas",
  excludeTags: "Tags excluídas",
  executionOrder: "Ordem de execução",
};

export function parseAuditSnapshot(json: string | null | undefined): Record<string, unknown> | null {
  const trimmed = (json ?? "").trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export function formatAuditReason(reason: string | null | undefined): string | null {
  const trimmed = (reason ?? "").trim();
  if (!trimmed) return null;
  switch (trimmed.toLowerCase()) {
    case "created":
      return "Criação inicial";
    case "consume-payload":
      return "Consumo / exportação manual";
    case "restored":
      return "Restauração";
    default:
      return trimmed;
  }
}

export function formatAuditActor(entry: {
  changedBy?: string | null;
  changedByName?: string | null;
  changedByLogin?: string | null;
  changedByEmail?: string | null;
}): { primary: string; secondary?: string } {
  const name = entry.changedByName?.trim();
  const login = entry.changedByLogin?.trim();
  const email = entry.changedByEmail?.trim();
  const raw = entry.changedBy?.trim();

  if (name) {
    const parts = [login ? `@${login}` : null, email || null].filter(Boolean);
    return {
      primary: name,
      secondary: parts.length > 0 ? parts.join(" · ") : undefined,
    };
  }

  if (login) {
    return {
      primary: `@${login}`,
      secondary: email || undefined,
    };
  }

  if (email) {
    return { primary: email };
  }

  if (raw?.toLowerCase() === "system") {
    return { primary: "Sistema" };
  }

  return { primary: raw || "-" };
}

function formatParameterList(params: unknown[]): string {
  if (params.length === 0) return "(nenhum)";
  return params
    .map((item) => {
      if (!item || typeof item !== "object") return String(item);
      const p = item as Record<string, unknown>;
      const name = String(p.name ?? "?");
      const type = String(p.type ?? "string");
      const req = p.required ? "obrigatório" : "opcional";
      return `${name} (${type}, ${req})`;
    })
    .join(", ");
}

function formatFieldValue(field: string, value: unknown): string {
  if (value === null || value === undefined) {
    return field === "clientId" ? "Global" : "-";
  }
  if (field === "scriptType") {
    return scriptTypeLabel(value);
  }
  if (field === "isActive") {
    return value ? "Ativo" : "Inativo";
  }
  if (typeof value === "boolean") {
    return value ? "Sim" : "Não";
  }
  if (field === "parameters" && Array.isArray(value)) {
    return formatParameterList(value);
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? "(vazio)" : value.map(String).join(", ");
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  const str = String(value);
  return str === "" ? "-" : str;
}

export function computeMetadataChanges(
  oldObj: Record<string, unknown> | null,
  newObj: Record<string, unknown> | null,
): MetadataChange[] {
  if (!oldObj && !newObj) return [];

  const keys = new Set<string>([
    ...Object.keys(oldObj ?? {}),
    ...Object.keys(newObj ?? {}),
  ]);

  const changes: MetadataChange[] = [];
  for (const field of keys) {
    if (IGNORED_FIELDS.has(field)) continue;

    const oldVal = oldObj ? oldObj[field] : undefined;
    const newVal = newObj ? newObj[field] : undefined;
    if (JSON.stringify(oldVal ?? null) === JSON.stringify(newVal ?? null)) {
      continue;
    }

    changes.push({
      field,
      label: FIELD_LABELS[field] ?? field,
      before: oldObj ? formatFieldValue(field, oldVal) : "-",
      after: newObj ? formatFieldValue(field, newVal) : "-",
    });
  }

  return changes;
}

export function computeLineDiff(oldText: string, newText: string): CodeDiffResult {
  const oldLines = oldText === "" ? [] : oldText.replace(/\r\n/g, "\n").split("\n");
  const newLines = newText === "" ? [] : newText.replace(/\r\n/g, "\n").split("\n");

  const n = oldLines.length;
  const m = newLines.length;

  // Guarda contra arquivos muito grandes para não travar o browser com matriz O(n*m).
  if (n * m > 250_000) {
    const lines: DiffLine[] = [
      ...oldLines.map((text, idx) => ({ type: "removed" as const, oldLine: idx + 1, text })),
      ...newLines.map((text, idx) => ({ type: "added" as const, newLine: idx + 1, text })),
    ];
    return { lines, added: newLines.length, removed: oldLines.length };
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;

  while (i < n && j < m) {
    if (oldLines[i] === newLines[j]) {
      lines.push({ type: "unchanged", oldLine: i + 1, newLine: j + 1, text: oldLines[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: "removed", oldLine: i + 1, text: oldLines[i] });
      removed += 1;
      i += 1;
    } else {
      lines.push({ type: "added", newLine: j + 1, text: newLines[j] });
      added += 1;
      j += 1;
    }
  }

  while (i < n) {
    lines.push({ type: "removed", oldLine: i + 1, text: oldLines[i] });
    removed += 1;
    i += 1;
  }

  while (j < m) {
    lines.push({ type: "added", newLine: j + 1, text: newLines[j] });
    added += 1;
    j += 1;
  }

  return { lines, added, removed };
}

export function buildContextHunks(lines: DiffLine[], contextLines = 3): DiffRenderItem[] {
  const hasAnyChange = lines.some((l) => l.type !== "unchanged");
  if (!hasAnyChange) {
    return lines.map((line) => ({ kind: "line", line }));
  }

  const keep = new Array<boolean>(lines.length).fill(false);
  for (let idx = 0; idx < lines.length; idx += 1) {
    if (lines[idx].type !== "unchanged") {
      const start = Math.max(0, idx - contextLines);
      const end = Math.min(lines.length - 1, idx + contextLines);
      for (let k = start; k <= end; k += 1) {
        keep[k] = true;
      }
    }
  }

  const result: DiffRenderItem[] = [];
  let collapsedCount = 0;
  for (let idx = 0; idx < lines.length; idx += 1) {
    if (keep[idx]) {
      if (collapsedCount > 0) {
        result.push({ kind: "collapsed", count: collapsedCount });
        collapsedCount = 0;
      }
      result.push({ kind: "line", line: lines[idx] });
    } else {
      collapsedCount += 1;
    }
  }
  if (collapsedCount > 0) {
    result.push({ kind: "collapsed", count: collapsedCount });
  }

  return result;
}

export function analyzeAuditEntry(
  oldValueJson: string | null | undefined,
  newValueJson: string | null | undefined,
): AuditEntryAnalysis {
  const oldObj = parseAuditSnapshot(oldValueJson);
  const newObj = parseAuditSnapshot(newValueJson);

  const oldContent = typeof oldObj?.content === "string" ? oldObj.content : null;
  const newContent = typeof newObj?.content === "string" ? newObj.content : null;
  const oldHash = typeof oldObj?.contentHashSha256 === "string" ? oldObj.contentHashSha256 : null;
  const newHash = typeof newObj?.contentHashSha256 === "string" ? newObj.contentHashSha256 : null;

  const isLegacyUpdate = oldObj !== null && newObj !== null && oldContent === null && newContent === null;
  const legacyCodeChanged = isLegacyUpdate && Boolean(oldHash && newHash && oldHash !== newHash);

  let codeDiff: CodeDiffResult | null = null;
  if ((oldContent !== null || newContent !== null) && oldContent !== newContent) {
    codeDiff = computeLineDiff(oldContent ?? "", newContent ?? "");
  }

  const metadataChanges =
    oldObj && newObj ? computeMetadataChanges(oldObj, newObj) : [];

  const summaryChips: string[] = [];
  if (codeDiff) {
    if (oldContent === null) {
      summaryChips.push(`Código inicial (${codeDiff.added} linha(s))`);
    } else if (newContent === null) {
      summaryChips.push(`Código removido (${codeDiff.removed} linha(s))`);
    } else {
      summaryChips.push(`Código (+${codeDiff.added} / -${codeDiff.removed})`);
    }
  } else if (legacyCodeChanged) {
    summaryChips.push("Código alterado (legado)");
  }

  for (const change of metadataChanges.slice(0, 4)) {
    if (change.field === "version" || change.field === "isActive") {
      summaryChips.push(`${change.label}: ${change.before} → ${change.after}`);
    } else {
      summaryChips.push(`${change.label} alterado`);
    }
  }
  if (metadataChanges.length > 4) {
    summaryChips.push(`+${metadataChanges.length - 4} campo(s)`);
  }

  return {
    oldObj,
    newObj,
    metadataChanges,
    codeDiff,
    oldContent,
    newContent,
    legacyCodeChanged,
    oldHash,
    newHash,
    summaryChips,
  };
}
