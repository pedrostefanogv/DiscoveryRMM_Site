export type ThresholdDirection = "asc" | "desc";
export type ThresholdColorMode = "value" | "background";
export type ThresholdTone = "ok" | "warn" | "critical" | "neutral";

export interface ExplorerThresholds {
  direction: ThresholdDirection;
  warn: number;
  critical: number;
}

export interface ThresholdPreset {
  id: string;
  label: string;
  description: string;
  thresholds: ExplorerThresholds;
  unit?: string;
}

export const THRESHOLD_PRESETS: ThresholdPreset[] = [
  {
    id: "noc-offline",
    label: "NOC Offline",
    description: "0 ok • ≥1 alerta • ≥3 crítico",
    thresholds: { direction: "asc", warn: 1, critical: 3 },
  },
  {
    id: "itsm-sla-breach",
    label: "SLA Violado",
    description: "0 ok • ≥1 alerta • ≥2 crítico",
    thresholds: { direction: "asc", warn: 1, critical: 2 },
  },
  {
    id: "patch-compliance",
    label: "Conformidade %",
    description: "<90% alerta • <80% crítico",
    thresholds: { direction: "desc", warn: 90, critical: 80 },
    unit: "%",
  },
  {
    id: "itsm-csat",
    label: "CSAT (0–5)",
    description: "<4.2 alerta • <3.5 crítico",
    thresholds: { direction: "desc", warn: 4.2, critical: 3.5 },
  },
  {
    id: "finops-utilization",
    label: "CPU / Uso %",
    description: "≥75% alerta • ≥90% crítico",
    thresholds: { direction: "asc", warn: 75, critical: 90 },
    unit: "%",
  },
];

export function resolveThresholdTone(
  value: number | null | undefined,
  thresholds?: ExplorerThresholds | null,
): ThresholdTone {
  if (value === null || value === undefined || Number.isNaN(value) || !thresholds) {
    return "neutral";
  }

  const { direction, warn, critical } = thresholds;
  if (direction === "desc") {
    if (value <= critical) return "critical";
    if (value <= warn) return "warn";
    return "ok";
  }

  if (value >= critical) return "critical";
  if (value >= warn) return "warn";
  return "ok";
}

export interface ThresholdStyleClasses {
  tone: ThresholdTone;
  valueClass: string;
  cardClass: string;
  badgeClass: string;
  barColorHex: string;
}

export function getThresholdStyles(
  tone: ThresholdTone,
  colorMode: ThresholdColorMode = "value",
  isDark = false,
): ThresholdStyleClasses {
  if (tone === "critical") {
    return {
      tone,
      valueClass:
        colorMode === "background"
          ? "text-white"
          : isDark
            ? "text-rose-400"
            : "text-rose-600",
      cardClass:
        colorMode === "background"
          ? "border-rose-500 bg-rose-600 text-white"
          : isDark
            ? "border-rose-500/40 bg-[#0b1220] text-slate-100"
            : "border-rose-500/40 bg-white text-slate-900",
      badgeClass:
        colorMode === "background"
          ? "bg-white/20 text-white"
          : "bg-rose-500/15 text-rose-500",
      barColorHex: "#ef4444",
    };
  }

  if (tone === "warn") {
    return {
      tone,
      valueClass:
        colorMode === "background"
          ? "text-slate-950"
          : isDark
            ? "text-amber-400"
            : "text-amber-600",
      cardClass:
        colorMode === "background"
          ? "border-amber-400 bg-amber-400 text-slate-950"
          : isDark
            ? "border-amber-500/40 bg-[#0b1220] text-slate-100"
            : "border-amber-500/40 bg-white text-slate-900",
      badgeClass:
        colorMode === "background"
          ? "bg-black/15 text-slate-950"
          : "bg-amber-500/15 text-amber-500",
      barColorHex: "#f59e0b",
    };
  }

  if (tone === "ok") {
    return {
      tone,
      valueClass:
        colorMode === "background"
          ? "text-white"
          : isDark
            ? "text-emerald-400"
            : "text-emerald-600",
      cardClass:
        colorMode === "background"
          ? "border-emerald-500 bg-emerald-600 text-white"
          : isDark
            ? "border-emerald-500/35 bg-[#0b1220] text-slate-100"
            : "border-emerald-500/35 bg-white text-slate-900",
      badgeClass:
        colorMode === "background"
          ? "bg-white/20 text-white"
          : "bg-emerald-500/15 text-emerald-500",
      barColorHex: "#10b981",
    };
  }

  return {
    tone: "neutral",
    valueClass: isDark ? "text-emerald-400" : "text-primary",
    cardClass: isDark
      ? "border-white/10 bg-[#0b1220] text-slate-100"
      : "border-border bg-surface text-foreground",
    badgeClass: isDark
      ? "bg-white/10 text-slate-300"
      : "bg-surface-light text-muted",
    barColorHex: "#3b82f6",
  };
}
