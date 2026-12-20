import { describe, expect, it } from "vitest";
import {
  SUPPORT_CALL_HANDOFF_VERSION,
  parseSupportCallHandoffMessage,
  supportCallHandoffOfferKey,
  type SupportCallHandoffAvailableMessage,
} from "./supportCallHandoff";

const base = { v: SUPPORT_CALL_HANDOFF_VERSION, from: "window-a" } as const;

function available(overrides: Partial<SupportCallHandoffAvailableMessage> = {}): SupportCallHandoffAvailableMessage {
  return {
    ...base,
    type: "available",
    agentId: "agent-1",
    sessionId: "session-1",
    callId: "call-1",
    participantId: "participant-1",
    role: "Host",
    displayName: "Ana",
    sentAt: 1000,
    ...overrides,
  };
}

describe("supportCallHandoff", () => {
  it("aceita os seis tipos do protocolo e calcula a chave estável da oferta", () => {
    expect(parseSupportCallHandoffMessage(available())).toEqual(available());
    expect(parseSupportCallHandoffMessage(JSON.stringify(available({ to: "window-b", displayName: null })))?.type).toBe(
      "available",
    );
    expect(
      parseSupportCallHandoffMessage({ ...base, type: "probe", agentId: "agent-1" }),
    ).toMatchObject({ type: "probe" });
    expect(
      parseSupportCallHandoffMessage({
        ...base,
        type: "claim",
        to: "window-b",
        requestId: "request-1",
        agentId: "agent-1",
        sessionId: "session-1",
        callId: "call-1",
      }),
    ).toMatchObject({ type: "claim", to: "window-b" });
    for (const type of ["released", "claim-rejected"] as const) {
      expect(
        parseSupportCallHandoffMessage({
          ...base,
          type,
          to: "window-b",
          requestId: "request-1",
          agentId: "agent-1",
          sessionId: "session-1",
          callId: "call-1",
          ...(type === "claim-rejected" ? { reason: "busy" } : {}),
        })?.type,
      ).toBe(type);
    }
    expect(
      parseSupportCallHandoffMessage({
        ...base,
        type: "withdraw",
        agentId: "agent-1",
        sessionId: "session-1",
        callId: "call-1",
      })?.type,
    ).toBe("withdraw");

    expect(
      supportCallHandoffOfferKey(available()),
    ).toBe("window-a|session-1|call-1");
  });

  it("rejeita versão, tipos e campos fora da whitelist", () => {
    expect(parseSupportCallHandoffMessage(null)).toBeNull();
    expect(parseSupportCallHandoffMessage("não-json")).toBeNull();
    expect(parseSupportCallHandoffMessage({ ...available(), v: 2 })).toBeNull();
    expect(parseSupportCallHandoffMessage({ ...available(), type: "token" })).toBeNull();
    expect(parseSupportCallHandoffMessage({ ...available(), type: "claim" })).toBeNull();
    expect(parseSupportCallHandoffMessage({ ...available(), role: "Owner" })).toBeNull();
    expect(parseSupportCallHandoffMessage({ ...available(), sentAt: "agora" })).toBeNull();
    expect(parseSupportCallHandoffMessage({ ...available(), sessionId: "" })).toBeNull();
    expect(parseSupportCallHandoffMessage(available({ displayName: "" }))).toBeNull();
    expect(
      parseSupportCallHandoffMessage({
        ...base,
        type: "claim-rejected",
        to: "window-b",
        requestId: "r",
        agentId: "agent-1",
        sessionId: "s",
        callId: "c",
        reason: "outra-coisa",
      }),
    ).toBeNull();
  });
});
