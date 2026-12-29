import type { SensorTargetOs } from "@/api/types";

const DRAFT_KEY = "discovery:sensor-script-editor-draft:v1";

export interface SensorScriptDraft {
  returnPath: string;
  targetOs: SensorTargetOs;
  scriptId: string;
  linuxScriptId: string;
  windowsScriptMode: "catalog" | "inline";
  windowsInlineShell: string;
  windowsInlineContent: string;
  linuxScriptMode: "catalog" | "inline";
  linuxInlineShell: string;
  linuxInlineContent: string;
  extractorsJson: string;
  exitCodeMapJson: string;
  channelsCsv: string;
  /** True quando o usuário clicou em "Usar estes valores" no editor completo. */
  applied?: boolean;
}

export function saveSensorScriptDraft(draft: SensorScriptDraft): void {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // sessionStorage indisponível (modo privado/quota) — fallback silencioso.
  }
}

export function loadSensorScriptDraft(): SensorScriptDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SensorScriptDraft;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function clearSensorScriptDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignora
  }
}
