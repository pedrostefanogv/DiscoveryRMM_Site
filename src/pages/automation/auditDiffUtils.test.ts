import { describe, expect, it } from "vitest";
import {
  analyzeAuditEntry,
  buildContextHunks,
  computeLineDiff,
  computeMetadataChanges,
  formatAuditActor,
  formatAuditReason,
} from "./auditDiffUtils";

describe("auditDiffUtils", () => {
  it("formata ator com nome, login e e-mail e fallback para Sistema", () => {
    expect(
      formatAuditActor({
        changedBy: "user:123",
        changedByName: "Pedro Stefano",
        changedByLogin: "pedro",
        changedByEmail: "pedro@empresa.com",
      }),
    ).toEqual({
      primary: "Pedro Stefano",
      secondary: "@pedro · pedro@empresa.com",
    });

    expect(formatAuditActor({ changedBy: "system" })).toEqual({ primary: "Sistema" });
  });

  it("traduz motivos internos técnicos", () => {
    expect(formatAuditReason("created")).toBe("Criação inicial");
    expect(formatAuditReason("consume-payload")).toBe("Consumo / exportação manual");
    expect(formatAuditReason("restored")).toBe("Restauração");
    expect(formatAuditReason("  Corrigido bug  ")).toBe("Corrigido bug");
    expect(formatAuditReason("   ")).toBeNull();
  });

  it("ignora ruído de timestamps e formata campos alterados", () => {
    const changes = computeMetadataChanges(
      {
        id: "1",
        updatedAt: "2026-01-01",
        scriptType: 0,
        isActive: true,
        version: "1.0.0",
        clientId: null,
      },
      {
        id: "1",
        updatedAt: "2026-01-02",
        scriptType: 1,
        isActive: false,
        version: "1.1.0",
        clientId: null,
      },
    );

    expect(changes).toEqual([
      { field: "scriptType", label: "Linguagem", before: "PowerShell", after: "Shell" },
      { field: "isActive", label: "Status", before: "Ativo", after: "Inativo" },
      { field: "version", label: "Versão", before: "1.0.0", after: "1.1.0" },
    ]);
  });

  it("calcula diff linha a linha e colapsa contexto longo", () => {
    const oldLines = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`);
    const newLines = [...oldLines];
    newLines[1] = "line 2 edited";

    const diff = computeLineDiff(oldLines.join("\n"), newLines.join("\n"));
    expect(diff.added).toBe(1);
    expect(diff.removed).toBe(1);

    const hunks = buildContextHunks(diff.lines, 2);
    expect(hunks.some((item) => item.kind === "collapsed")).toBe(true);
  });

  it("detecta alteração de código legado quando não há content mas o hash mudou", () => {
    const analysis = analyzeAuditEntry(
      JSON.stringify({ version: "1.0.0", contentHashSha256: "aaa" }),
      JSON.stringify({ version: "1.0.0", contentHashSha256: "bbb" }),
    );

    expect(analysis.codeDiff).toBeNull();
    expect(analysis.legacyCodeChanged).toBe(true);
    expect(analysis.summaryChips).toContain("Código alterado (legado)");
  });

  it("exibe chip de código removido quando newValueJson é nulo (Deleted)", () => {
    const analysis = analyzeAuditEntry(
      JSON.stringify({ version: "1.0.0", content: "line 1\nline 2" }),
      null,
    );

    expect(analysis.codeDiff).not.toBeNull();
    expect(analysis.summaryChips).toContain("Código removido (2 linha(s))");
  });
});
