import { describe, expect, it } from "vitest";
import { formatExpirationPolicy, resolveDisplayPresence } from "./displayStatus";

const NOW = new Date("2026-12-30T18:00:00Z").getTime();

describe("resolveDisplayPresence", () => {
  it("marca revogada, revogada por offline e expirada diretamente", () => {
    expect(
      resolveDisplayPresence({ status: "revoked", lastSeenAt: null, refreshIntervalSeconds: 60 }, NOW).label,
    ).toBe("Revogada");
    expect(
      resolveDisplayPresence(
        {
          status: "revoked",
          revokeReason: "offline_timeout",
          offlineRevokeMinutes: 1440,
          lastSeenAt: null,
          refreshIntervalSeconds: 60,
        },
        NOW,
      ).label,
    ).toBe("Revogada (offline)");
    expect(
      resolveDisplayPresence({ status: "expired", lastSeenAt: null, refreshIntervalSeconds: 60 }, NOW).state,
    ).toBe("expired");
  });

  it("respeita janela dinâmica de refresh * 2.5 para refresh longo (300s -> 12.5 min)", () => {
    const tenMinutesAgo = new Date(NOW - 10 * 60 * 1000).toISOString();
    expect(
      resolveDisplayPresence({ status: "active", lastSeenAt: tenMinutesAgo, refreshIntervalSeconds: 300 }, NOW).state,
    ).toBe("online");
    expect(
      resolveDisplayPresence({ status: "active", lastSeenAt: tenMinutesAgo, refreshIntervalSeconds: 60 }, NOW).state,
    ).toBe("indeterminate");
  });

  it("retorna indeterminado sem check-in e offline após janela máxima", () => {
    expect(
      resolveDisplayPresence({ status: "active", lastSeenAt: null, refreshIntervalSeconds: 60 }, NOW).state,
    ).toBe("indeterminate");

    const twentyMinutesAgo = new Date(NOW - 20 * 60 * 1000).toISOString();
    expect(
      resolveDisplayPresence({ status: "active", lastSeenAt: twentyMinutesAgo, refreshIntervalSeconds: 60 }, NOW).state,
    ).toBe("offline");
  });

  it("formata política fixed_days e offline_timeout", () => {
    expect(
      formatExpirationPolicy(
        {
          expirationMode: "offline_timeout",
          offlineRevokeMinutes: 1440,
          expiresAt: new Date(NOW + 10 * 86400000).toISOString(),
        },
        NOW,
      ).text,
    ).toBe("Offline > 1 dia(s)");

    expect(
      formatExpirationPolicy(
        {
          expirationMode: "fixed_days",
          expiresAt: new Date(NOW + 3 * 86400000).toISOString(),
        },
        NOW,
      ),
    ).toEqual({ text: "3 dia(s) restante(s)", isExpiringSoon: true });
  });
});
