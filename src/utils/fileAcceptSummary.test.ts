import { describe, expect, it } from "vitest";
import { summarizeAcceptedMimeTypes } from "./fileAcceptSummary";

describe("summarizeAcceptedMimeTypes", () => {
  it("groups known MIME types into concise Portuguese categories", () => {
    const summary = summarizeAcceptedMimeTypes([
      "image/jpeg",
      "image/png",
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/zip",
      "application/x-msdownload",
    ]);

    expect(summary.totalCount).toBe(7);
    expect(summary.categories).toEqual([
      "Imagens",
      "PDF",
      "Documentos",
      "Planilhas",
      "Compactados",
      "Executáveis",
    ]);
    expect(summary.groups.find((g) => g.category === "Imagens")?.extensions).toEqual([
      "JPG",
      "PNG",
    ]);
    expect(summary.groups.find((g) => g.category === "Documentos")?.extensions).toEqual(["DOCX"]);
    expect(summary.groups.find((g) => g.category === "Planilhas")?.extensions).toEqual(["XLSX"]);
  });

  it("deduplicates repeated MIME types and extensions", () => {
    const summary = summarizeAcceptedMimeTypes([
      "image/jpeg",
      " IMAGE/JPEG ",
      "application/x-msdownload",
      "application/vnd.microsoft.portable-executable",
    ]);

    expect(summary.totalCount).toBe(3);
    expect(summary.groups.find((g) => g.category === "Executáveis")?.extensions).toEqual(["EXE"]);
  });

  it("falls back to Outros for unknown MIME types", () => {
    const summary = summarizeAcceptedMimeTypes(["application/x-custom-log"]);

    expect(summary.categories).toEqual(["Outros"]);
    expect(summary.groups[0].extensions).toEqual(["CUSTOM-LOG"]);
  });

  it("handles empty list gracefully", () => {
    const summary = summarizeAcceptedMimeTypes([]);

    expect(summary.totalCount).toBe(0);
    expect(summary.categories).toEqual([]);
    expect(summary.groups).toEqual([]);
  });
});
