export interface AcceptedMimeGroup {
  category: string;
  extensions: string[];
}

export interface AcceptedMimeSummary {
  categories: string[];
  groups: AcceptedMimeGroup[];
  totalCount: number;
}

const MIME_MAP: Record<string, { category: string; ext: string }> = {
  // Imagens
  "image/jpeg": { category: "Imagens", ext: "JPG" },
  "image/jpg": { category: "Imagens", ext: "JPG" },
  "image/png": { category: "Imagens", ext: "PNG" },
  "image/webp": { category: "Imagens", ext: "WEBP" },
  "image/gif": { category: "Imagens", ext: "GIF" },
  "image/bmp": { category: "Imagens", ext: "BMP" },
  "image/tiff": { category: "Imagens", ext: "TIFF" },
  "image/svg+xml": { category: "Imagens", ext: "SVG" },
  "image/heic": { category: "Imagens", ext: "HEIC" },
  "image/avif": { category: "Imagens", ext: "AVIF" },

  // PDF
  "application/pdf": { category: "PDF", ext: "PDF" },

  // Documentos
  "application/msword": { category: "Documentos", ext: "DOC" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
    category: "Documentos",
    ext: "DOCX",
  },
  "application/vnd.oasis.opendocument.text": { category: "Documentos", ext: "ODT" },
  "application/rtf": { category: "Documentos", ext: "RTF" },

  // Planilhas
  "application/vnd.ms-excel": { category: "Planilhas", ext: "XLS" },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
    category: "Planilhas",
    ext: "XLSX",
  },
  "application/vnd.oasis.opendocument.spreadsheet": { category: "Planilhas", ext: "ODS" },

  // Apresentações
  "application/vnd.ms-powerpoint": { category: "Apresentações", ext: "PPT" },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": {
    category: "Apresentações",
    ext: "PPTX",
  },
  "application/vnd.oasis.opendocument.presentation": {
    category: "Apresentações",
    ext: "ODP",
  },

  // Texto e Dados
  "text/plain": { category: "Texto e Dados", ext: "TXT" },
  "text/csv": { category: "Texto e Dados", ext: "CSV" },
  "text/markdown": { category: "Texto e Dados", ext: "MD" },
  "application/json": { category: "Texto e Dados", ext: "JSON" },
  "application/xml": { category: "Texto e Dados", ext: "XML" },
  "text/xml": { category: "Texto e Dados", ext: "XML" },

  // Compactados
  "application/zip": { category: "Compactados", ext: "ZIP" },
  "application/x-7z-compressed": { category: "Compactados", ext: "7Z" },
  "application/x-rar-compressed": { category: "Compactados", ext: "RAR" },
  "application/x-tar": { category: "Compactados", ext: "TAR" },
  "application/gzip": { category: "Compactados", ext: "GZ" },
  "application/x-bzip2": { category: "Compactados", ext: "BZ2" },
  "application/x-xz": { category: "Compactados", ext: "XZ" },

  // Executáveis
  "application/octet-stream": { category: "Executáveis", ext: "BIN" },
  "application/x-msdownload": { category: "Executáveis", ext: "EXE" },
  "application/vnd.microsoft.portable-executable": { category: "Executáveis", ext: "EXE" },
  "application/x-msi": { category: "Executáveis", ext: "MSI" },
};

function fallbackEntry(mime: string): { category: string; ext: string } {
  const [, rawSub = mime] = mime.split("/");
  const cleaned = rawSub.replace(/^(x-|vnd\.)/i, "").split("+")[0];
  return { category: "Outros", ext: cleaned.toUpperCase() };
}

export function summarizeAcceptedMimeTypes(mimeTypes: string[]): AcceptedMimeSummary {
  const grouped = new Map<string, Set<string>>();
  const seenMimes = new Set<string>();

  for (const raw of mimeTypes) {
    const normalized = raw.trim().toLowerCase();
    if (!normalized || seenMimes.has(normalized)) continue;
    seenMimes.add(normalized);

    const mapped = MIME_MAP[normalized] ?? fallbackEntry(normalized);
    let set = grouped.get(mapped.category);
    if (!set) {
      set = new Set<string>();
      grouped.set(mapped.category, set);
    }
    set.add(mapped.ext);
  }

  const groups: AcceptedMimeGroup[] = Array.from(grouped.entries()).map(([category, exts]) => ({
    category,
    extensions: Array.from(exts),
  }));

  return {
    categories: groups.map((g) => g.category),
    groups,
    totalCount: seenMimes.size,
  };
}
