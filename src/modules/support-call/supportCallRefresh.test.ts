import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  requestSupportCallRefresh,
  subscribeSupportCallRefresh,
  SUPPORT_CALL_REFRESH_CHANNEL,
  type SupportCallRefreshHint,
} from "./supportCallRefresh";

class FakeBroadcastChannel extends EventTarget {
  static channels = new Map<string, Set<FakeBroadcastChannel>>();
  closed = false;

  constructor(readonly name: string) {
    super();
    const set = FakeBroadcastChannel.channels.get(name) ?? new Set<FakeBroadcastChannel>();
    set.add(this);
    FakeBroadcastChannel.channels.set(name, set);
  }

  postMessage(data: unknown): void {
    if (this.closed) throw new Error("canal fechado");
    for (const peer of FakeBroadcastChannel.channels.get(this.name) ?? []) {
      if (peer === this || peer.closed) continue;
      const clone = JSON.parse(JSON.stringify(data)) as unknown;
      queueMicrotask(() => {
        if (!peer.closed) peer.dispatchEvent(new MessageEvent("message", { data: clone }));
      });
    }
  }

  close(): void {
    this.closed = true;
    FakeBroadcastChannel.channels.get(this.name)?.delete(this);
  }
}

beforeEach(() => {
  FakeBroadcastChannel.channels = new Map();
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("supportCallRefresh — aviso de chamada para os controllers", () => {
  it("entrega o sessionId/callId pelo BroadcastChannel canônico e para após unsubscribe", async () => {
    const seen: SupportCallRefreshHint[] = [];
    const unsubscribe = subscribeSupportCallRefresh((hint) => seen.push(hint));
    expect(FakeBroadcastChannel.channels.get(SUPPORT_CALL_REFRESH_CHANNEL)?.size).toBe(1);

    requestSupportCallRefresh({
      sessionId: " session-1 ",
      callId: " call-1 ",
      reason: " support_call_requested ",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual([
      { sessionId: "session-1", callId: "call-1", reason: "support_call_requested" },
    ]);

    unsubscribe();
    requestSupportCallRefresh({ sessionId: "session-1", callId: "call-2" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toHaveLength(1);
    expect(FakeBroadcastChannel.channels.get(SUPPORT_CALL_REFRESH_CHANNEL)?.size ?? 0).toBe(0);
  });

  it("ignora mensagens inválidas no canal", async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSupportCallRefresh(listener);
    const imposter = new FakeBroadcastChannel(SUPPORT_CALL_REFRESH_CHANNEL);
    imposter.postMessage({ type: "outro-tipo", hint: { sessionId: "session-1" } });
    imposter.postMessage("nao-e-objeto");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(listener).not.toHaveBeenCalled();
    imposter.close();
    unsubscribe();
  });

  it("usa o CustomEvent local quando o navegador não tem BroadcastChannel", () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    const listener = vi.fn();
    const unsubscribe = subscribeSupportCallRefresh(listener);
    requestSupportCallRefresh({ sessionId: "session-1", callId: "call-1" });
    expect(listener).toHaveBeenCalledWith({ sessionId: "session-1", callId: "call-1" });
    unsubscribe();
    requestSupportCallRefresh({ sessionId: "session-1" });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
