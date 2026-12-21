import { describe, expect, it } from "vitest";
import {
  parseSupportCallWireMessage,
  supportCallParticipantKey,
  supportCallSenderKeyFromSubject,
} from "./supportCallWire";

const PATTERN = "tenant.c.site.s.agent.a.supportcall.00112233445566778899aabbccddeeff.*.out";
const SUBJECT_A =
  "tenant.c.site.s.agent.a.supportcall.00112233445566778899aabbccddeeff.11111111111111111111111111111111.out";

describe("envelope de sinalização da chamada", () => {
  it("preserva o sinal e o destinatário; aceita JSON textual", () => {
    expect(
      parseSupportCallWireMessage({
        v: 1,
        type: "signal",
        to: "22222222-2222-2222-2222-222222222222",
        signal: { kind: "candidate", generation: 3, candidate: { candidate: "candidate:x" } },
      }),
    ).toEqual({
      v: 1,
      type: "signal",
      to: "22222222-2222-2222-2222-222222222222",
      signal: { kind: "candidate", generation: 3, candidate: { candidate: "candidate:x" } },
    });

    expect(parseSupportCallWireMessage(JSON.stringify({ v: 1, type: "ready", to: "*" }))).toEqual({
      v: 1,
      type: "ready",
      to: "*",
    });

    expect(
      parseSupportCallWireMessage(
        JSON.stringify({ v: 1, type: "ready", to: "*", instanceId: "mesh-inst-1" }),
      ),
    ).toEqual({
      v: 1,
      type: "ready",
      to: "*",
      instanceId: "mesh-inst-1",
    });
  });

  it("rejeita versão errada, alvo vazio, signal curinga e sinal inválido", () => {
    expect(parseSupportCallWireMessage({ v: 2, type: "ready", to: "*" })).toBeNull();
    expect(parseSupportCallWireMessage({ v: 1, type: "ready", to: "" })).toBeNull();
    expect(
      parseSupportCallWireMessage({
        v: 1,
        type: "signal",
        to: "*",
        signal: { kind: "restart-request", generation: 1 },
      }),
    ).toBeNull();
    expect(
      parseSupportCallWireMessage({ v: 1, type: "signal", to: "x", signal: { kind: "offer", generation: 0 } }),
    ).toBeNull();
    expect(parseSupportCallWireMessage("not-json")).toBeNull();
    expect(parseSupportCallWireMessage(null)).toBeNull();
  });

  it("extrai o remetente do subject efetivo, não do corpo, e normaliza a chave", () => {
    expect(supportCallSenderKeyFromSubject(PATTERN, SUBJECT_A)).toBe(
      "11111111111111111111111111111111",
    );
    expect(supportCallParticipantKey("00112233-4455-6677-8899-AABBCCDDEEFF")).toBe(
      "00112233445566778899aabbccddeeff",
    );
    expect(supportCallSenderKeyFromSubject(PATTERN, SUBJECT_A.replace("supportcall", "supportchat"))).toBeNull();
    expect(supportCallSenderKeyFromSubject(PATTERN, SUBJECT_A.replace(/\.out$/, ".in"))).toBeNull();
    expect(supportCallSenderKeyFromSubject(PATTERN, SUBJECT_A + ".extra")).toBeNull();
    expect(supportCallSenderKeyFromSubject(PATTERN, "")).toBeNull();
  });
});
