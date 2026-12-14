import { AutomationScriptType } from "@/api";

/**
 * Rótulo legível do tipo de script.
 *
 * A API pode devolver o enum numérico (AutomationScriptType) ou a string com o
 * nome do tipo, dependendo da versão/serialização; os dois casos são aceitos.
 */
export function scriptTypeLabel(value: unknown): string {
  if (value === AutomationScriptType.PowerShell || value === "PowerShell") return "PowerShell";
  if (value === AutomationScriptType.Shell || value === "Shell") return "Shell";
  if (value === AutomationScriptType.Python || value === "Python") return "Python";
  if (value === AutomationScriptType.Batch || value === "Batch") return "Batch";
  if (value === AutomationScriptType.Custom || value === "Custom") return "Custom";
  return String(value ?? "-");
}

export function normalizeScriptTypeNumber(value: unknown): AutomationScriptType {
  if (typeof value === "number" && value in AutomationScriptType) {
    return value as AutomationScriptType;
  }
  const text = String(value ?? "").trim();
  const numeric = Number(text);
  if (text !== "" && !Number.isNaN(numeric) && numeric in AutomationScriptType) {
    return numeric as AutomationScriptType;
  }
  const named = Object.entries(AutomationScriptType).find(
    ([name]) => name.toLowerCase() === text.toLowerCase(),
  );
  if (named && typeof named[1] === "number") {
    return named[1] as AutomationScriptType;
  }
  return AutomationScriptType.Custom;
}

/** Rótulo em pt-BR do tipo de evento da auditoria do script. */
export function scriptChangeTypeLabel(value: unknown): string {
  switch (String(value)) {
    case "Created":
      return "Criado";
    case "Updated":
      return "Atualizado";
    case "Deleted":
      return "Excluído";
    case "Consumed":
      return "Consumido";
    case "Activated":
      return "Ativado";
    case "Deactivated":
      return "Desativado";
    default:
      return String(value ?? "-");
  }
}

/** Formata um JSON guardado como texto; devolve o texto original se inválido. */
export function prettyJson(value: string | null | undefined): string {
  const text = (value ?? "").trim();
  if (!text) return "";
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/**
 * Extrai chaves de campos customizados referenciadas no conteúdo do script:
 * - Gravação: `MDZ_COLLECT: {"name":"chave","value":...}` (ou aspas simples / PowerShell)
 * - Leitura: acessos em `MDZ_CUSTOM_FIELDS` ou variáveis derivadas (`$cf["chave"]`, `$cf.chave`, `cf["chave"]`, `cf.get("chave")`)
 */
export function extractCustomFieldKeysFromScript(content: string | null | undefined): {
  readKeys: string[];
  writeKeys: string[];
} {
  if (!content) return { readKeys: [], writeKeys: [] };

  const writeSet = new Set<string>();
  const readSet = new Set<string>();

  try {
    // 1. MDZ_COLLECT: ... "name":"chave" / 'name':'chave'
    const collectRegex = /MDZ_COLLECT[^\r\n]*?["']name["']\s*:\s*["']([a-zA-Z0-9_-]+)["']/gi;
    let m: RegExpExecArray | null;
    while ((m = collectRegex.exec(content)) !== null) {
      if (m[1]) writeSet.add(m[1].toLowerCase());
    }

    // Também suporta ConvertTo-Json / hashtable PS: name = "chave" próximo a MDZ_COLLECT
    const collectBlockRegex = /MDZ_COLLECT[^\r\n]*?\bname\s*=\s*["']([a-zA-Z0-9_-]+)["']/gi;
    while ((m = collectBlockRegex.exec(content)) !== null) {
      if (m[1]) writeSet.add(m[1].toLowerCase());
    }

    // 2. Leituras de MDZ_CUSTOM_FIELDS
    if (content.includes("MDZ_CUSTOM_FIELDS")) {
      const bracketRegex = /(?:\$cf|cf|\$customFields|custom_fields|MDZ_CUSTOM_FIELDS)\s*\[\s*["']([a-zA-Z0-9_-]+)["']\s*\]/gi;
      while ((m = bracketRegex.exec(content)) !== null) {
        if (m[1]) readSet.add(m[1].toLowerCase());
      }

      const dotGetRegex = /(?:\$cf|cf|\$customFields|custom_fields)\.get\(\s*["']([a-zA-Z0-9_-]+)["']/gi;
      while ((m = dotGetRegex.exec(content)) !== null) {
        if (m[1]) readSet.add(m[1].toLowerCase());
      }

      const propRegex = /(?:\$cf|\$customFields)\.([a-zA-Z_][a-zA-Z0-9_-]*)/g;
      while ((m = propRegex.exec(content)) !== null) {
        if (m[1]) readSet.add(m[1].toLowerCase());
      }

      // jq: .chave junto a MDZ_CUSTOM_FIELDS
      const jqRegex = /MDZ_CUSTOM_FIELDS[^\r\n]*?jq\s+[^\r\n]*?\.([a-zA-Z_][a-zA-Z0-9_-]*)/g;
      while ((m = jqRegex.exec(content)) !== null) {
        if (m[1] && m[1] !== "raw") readSet.add(m[1].toLowerCase());
      }
    }
  } catch {
    // Ignora conteúdo malformado sem quebrar a UI.
  }

  return {
    readKeys: Array.from(readSet).sort(),
    writeKeys: Array.from(writeSet).sort(),
  };
}
