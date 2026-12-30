import { describe, expect, it } from "vitest";
import { getThresholdStyles, resolveThresholdTone } from "./thresholdUtils";

describe("thresholdUtils", () => {
  it("resolves asc thresholds (higher is worse)", () => {
    const th = { direction: "asc" as const, warn: 1, critical: 3 };
    expect(resolveThresholdTone(0, th)).toBe("ok");
    expect(resolveThresholdTone(1, th)).toBe("warn");
    expect(resolveThresholdTone(2, th)).toBe("warn");
    expect(resolveThresholdTone(3, th)).toBe("critical");
    expect(resolveThresholdTone(10, th)).toBe("critical");
  });

  it("resolves desc thresholds (lower is worse)", () => {
    const th = { direction: "desc" as const, warn: 90, critical: 80 };
    expect(resolveThresholdTone(95, th)).toBe("ok");
    expect(resolveThresholdTone(90, th)).toBe("warn");
    expect(resolveThresholdTone(85, th)).toBe("warn");
    expect(resolveThresholdTone(80, th)).toBe("critical");
    expect(resolveThresholdTone(50, th)).toBe("critical");
  });

  it("returns neutral when value or thresholds are missing", () => {
    expect(resolveThresholdTone(null, { direction: "asc", warn: 1, critical: 3 })).toBe("neutral");
    expect(resolveThresholdTone(5, null)).toBe("neutral");
  });

  it("applies background colorMode styles cleanly", () => {
    const critBg = getThresholdStyles("critical", "background", true);
    expect(critBg.cardClass).toContain("bg-rose-600");
    expect(critBg.valueClass).toBe("text-white");

    const warnBg = getThresholdStyles("warn", "background", true);
    expect(warnBg.cardClass).toContain("bg-amber-400");
    expect(warnBg.valueClass).toBe("text-slate-950");

    const okVal = getThresholdStyles("ok", "value", true);
    expect(okVal.valueClass).toBe("text-emerald-400");
    expect(okVal.cardClass).toContain("bg-[#0b1220]");
  });
});
