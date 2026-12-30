import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Modal, Button, Icon, Loading, Badge } from "@/components/ui";
import { fetchReportFileBlob } from "@/api/reports";
import { ReportFormat, type ReportExecution } from "@/api/types";
import { getReportFormatLabel, normalizeReportFormat } from "@/pages/reports/reportConstants";

const MAX_CSV_PREVIEW_ROWS = 500;

interface ReportExecutionViewerModalProps {
  execution: ReportExecution | null;
  templateName?: string;
  fallbackClientId?: string;
  onClose: () => void;
  onDownload: (execution: ReportExecution) => void;
}

function parseCsvRows(text: string): { headers: string[]; rows: string[][]; truncated: boolean } {
  const cleaned = text.replace(/^\uFEFF/, "");
  if (!cleaned.trim()) return { headers: [], rows: [], truncated: false };

  // Detecta delimitador comum (, ou ;) na primeira linha
  const firstLine = cleaned.split(/\r?\n/, 1)[0] ?? "";
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const semicolonCount = (firstLine.match(/;/g) ?? []).length;
  const delimiter = semicolonCount > commaCount ? ";" : ",";

  const parsed: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) {
        parsed.push(row);
      }
      row = [];
      cell = "";
      if (parsed.length > MAX_CSV_PREVIEW_ROWS + 1) break;
    } else if (ch !== "\r") {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((c) => c.trim().length > 0)) {
      parsed.push(row);
    }
  }

  const headers = parsed[0] ?? [];
  const dataRows = parsed.slice(1, MAX_CSV_PREVIEW_ROWS + 1);
  const truncated = parsed.length > MAX_CSV_PREVIEW_ROWS + 1;
  return { headers, rows: dataRows, truncated };
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function ReportExecutionViewerModal({
  execution,
  templateName,
  fallbackClientId,
  onClose,
  onDownload,
}: ReportExecutionViewerModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [showRawMarkdown, setShowRawMarkdown] = useState(false);

  const normalizedFormat = execution
    ? (normalizeReportFormat(execution.format) as ReportFormat)
    : undefined;

  const executionId = execution?.id ?? null;
  const executionClientId = execution?.clientId ?? fallbackClientId;

  useEffect(() => {
    if (!executionId) {
      setBlobUrl(null);
      setTextContent(null);
      setError(null);
      setFileName("");
      setShowRawMarkdown(false);
      return;
    }

    if (normalizedFormat === ReportFormat.Xlsx) {
      setLoading(false);
      setError(null);
      setBlobUrl(null);
      setTextContent(null);
      setFileName("");
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;

    setLoading(true);
    setError(null);
    setBlobUrl(null);
    setTextContent(null);
    setShowRawMarkdown(false);

    fetchReportFileBlob(executionId, undefined, executionClientId)
      .then(async (result) => {
        if (cancelled) return;
        setFileName(result.fileName);

        const isPdf =
          normalizedFormat === ReportFormat.PdfV2 ||
          result.contentType.toLowerCase().includes("pdf") ||
          result.fileName.toLowerCase().endsWith(".pdf");

        if (isPdf) {
          const pdfBlob =
            result.blob.type === "application/pdf"
              ? result.blob
              : new Blob([result.blob], { type: "application/pdf" });
          createdObjectUrl = URL.createObjectURL(pdfBlob);
          setBlobUrl(createdObjectUrl);
        } else {
          const text = await result.blob.text();
          if (!cancelled) {
            setTextContent(text);
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error && err.message
            ? err.message
            : "Não foi possível carregar a visualização do relatório.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [executionId, executionClientId, normalizedFormat]);

  const csvData = useMemo(() => {
    if (normalizedFormat !== ReportFormat.Csv || !textContent) return null;
    return parseCsvRows(textContent);
  }, [normalizedFormat, textContent]);

  if (!execution) return null;

  const title = templateName
    ? `${templateName} — ${getReportFormatLabel(execution.format)}`
    : `Visualizar Relatório — ${getReportFormatLabel(execution.format)}`;

  const footer = (
    <div className="flex flex-wrap items-center justify-between gap-2 w-full">
      <div className="flex items-center gap-2 text-xs text-muted">
        {fileName && <span className="font-mono truncate max-w-xs">{fileName}</span>}
        {execution.rowCount != null && (
          <Badge color="slate">{execution.rowCount.toLocaleString()} linhas</Badge>
        )}
        {execution.resultSizeBytes != null && (
          <Badge color="slate">{formatBytes(execution.resultSizeBytes)}</Badge>
        )}
      </div>
      <div className="flex items-center gap-2">
        {normalizedFormat === ReportFormat.Markdown && textContent && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setShowRawMarkdown((prev) => !prev)}
          >
            <Icon name="code" className="h-4 w-4" />
            {showRawMarkdown ? "Visualização formatada" : "Ver Markdown bruto"}
          </Button>
        )}
        {blobUrl && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => window.open(blobUrl, "_blank", "noopener,noreferrer")}
          >
            <Icon name="open_in_new" className="h-4 w-4" />
            Abrir em nova aba
          </Button>
        )}
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={() => onDownload(execution)}
        >
          <Icon name="download" className="h-4 w-4" />
          Baixar
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Fechar
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      open={Boolean(execution)}
      onClose={onClose}
      title={title}
      maxWidth="max-w-[96vw]"
      heightClassName="h-[92vh]"
      bodyClassName="flex-1 overflow-hidden p-2 sm:p-3 flex flex-col"
      footer={footer}
    >
      {loading ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted">
          <Loading />
          <span>Carregando visualização do relatório...</span>
        </div>
      ) : error ? (
        <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-4 text-sm text-danger">
          {error}
        </div>
      ) : normalizedFormat === ReportFormat.Xlsx ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center px-6">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 text-primary">
            <Icon name="description" className="h-7 w-7" />
          </div>
          <div className="space-y-1 max-w-md">
            <h3 className="text-base font-semibold text-foreground">
              Planilha Excel (.xlsx)
            </h3>
            <p className="text-sm text-muted">
              Arquivos Excel não possuem visualização nativa no navegador. Clique abaixo para baixar e abrir no Excel ou LibreOffice Calc.
            </p>
          </div>
          <Button type="button" variant="primary" onClick={() => onDownload(execution)}>
            <Icon name="download" className="h-4 w-4" />
            Baixar Excel (.xlsx)
          </Button>
        </div>
      ) : blobUrl ? (
        <iframe
          title={title}
          src={blobUrl}
          className="h-full w-full flex-1 rounded-lg border border-border bg-white"
        />
      ) : normalizedFormat === ReportFormat.Markdown && textContent !== null ? (
        <div className="flex-1 overflow-auto rounded-lg border border-border bg-surface-light p-6">
          {showRawMarkdown ? (
            <pre className="whitespace-pre-wrap font-mono text-xs text-foreground">
              {textContent}
            </pre>
          ) : (
            <div className="prose prose-sm dark:prose-invert max-w-none [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-border [&_th]:bg-surface [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_td]:border [&_td]:border-border [&_td]:px-3 [&_td]:py-1.5">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{textContent}</ReactMarkdown>
            </div>
          )}
        </div>
      ) : normalizedFormat === ReportFormat.Csv && csvData ? (
        <div className="flex flex-1 flex-col overflow-hidden gap-2">
          {csvData.truncated && (
            <p className="text-xs text-muted">
              Exibindo as primeiras {MAX_CSV_PREVIEW_ROWS} linhas. Use <strong>Baixar</strong> para abrir o arquivo completo.
            </p>
          )}
          <div className="flex-1 overflow-auto rounded-lg border border-border">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 bg-surface-light">
                <tr>
                  {csvData.headers.map((header, idx) => (
                    <th
                      key={idx}
                      className="border-b border-r border-border px-3 py-2 text-left font-semibold text-foreground whitespace-nowrap"
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {csvData.rows.map((cells, rIdx) => (
                  <tr key={rIdx} className="even:bg-surface-light/40">
                    {csvData.headers.map((_, cIdx) => (
                      <td
                        key={cIdx}
                        className="border-b border-r border-border px-3 py-1.5 text-muted-foreground align-top"
                      >
                        {cells[cIdx] ?? ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm text-muted">
          Nenhum conteúdo disponível para visualização.
        </div>
      )}
    </Modal>
  );
}
