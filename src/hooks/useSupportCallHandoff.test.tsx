import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SUPPORT_CALL_HANDOFF_CHANNEL,
  type SupportCallHandoffAvailability,
} from "@/modules/support-call/supportCallHandoff";
import {
  useSupportCallHandoffAnnouncer,
  useSupportCallHandoffOffers,
  type SupportCallHandoffGrant,
} from "./useSupportCallHandoff";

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

function availability(overrides: Partial<SupportCallHandoffAvailability> = {}): SupportCallHandoffAvailability {
  return {
    agentId: "agent-1",
    sessionId: "session-1",
    callId: "call-1",
    participantId: "participant-1",
    role: "Host",
    displayName: "Ana",
    ...overrides,
  };
}

beforeEach(() => {
  FakeBroadcastChannel.channels = new Map();
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("handoff BroadcastChannel — chat → remote", () => {
  it("anuncia para o mesmo agent, só entrega a posse após onRelease e remove a oferta", async () => {
    const onRelease = vi.fn(async () => undefined);
    const donor = renderHook(
      ({ available }: { available: SupportCallHandoffAvailability | null }) =>
        useSupportCallHandoffAnnouncer({
          agentId: "agent-1",
          availability: available,
          onRelease,
          windowId: "window-chat",
          announceIntervalMs: 50_000,
        }),
      { initialProps: { available: availability() as SupportCallHandoffAvailability | null } },
    );
    const receiver = renderHook(() =>
      useSupportCallHandoffOffers({
        agentId: "agent-1",
        windowId: "window-remote",
        probeIntervalMs: 50_000,
        claimTimeoutMs: 500,
      }),
    );

    await waitFor(() => expect(receiver.result.current.offers).toHaveLength(1));
    const offer = receiver.result.current.offers[0];
    expect(offer).toMatchObject({
      from: "window-chat",
      agentId: "agent-1",
      sessionId: "session-1",
      callId: "call-1",
      displayName: "Ana",
    });

    const captured: { grant: SupportCallHandoffGrant | null } = { grant: null };
    await act(async () => {
      captured.grant = await receiver.result.current.claim(offer);
    });
    expect(onRelease).toHaveBeenCalledTimes(1);
    expect(captured.grant).toMatchObject({
      from: "window-chat",
      sessionId: "session-1",
      callId: "call-1",
      agentId: "agent-1",
    });
    expect(captured.grant?.requestId).toBeTruthy();
    await waitFor(() => expect(receiver.result.current.offers).toHaveLength(0));
    expect(receiver.result.current.claimingKey).toBeNull();
    expect(receiver.result.current.error).toBeNull();

    // O pai real (chat) chama suspendLocalParticipation e fica sem disponibilidade.
    donor.rerender({ available: null });
    await waitFor(() => expect(donor.result.current.releasing).toBe(false));
    expect(FakeBroadcastChannel.channels.get(SUPPORT_CALL_HANDOFF_CHANNEL)?.size).toBe(2);
    donor.unmount();
    receiver.unmount();
  });

  it("solta apenas depois de onRelease resolver e mantém claimingKey enquanto o claim está pendente", async () => {
    let releaseDeferred: (() => void) | null = null;
    const onRelease = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseDeferred = resolve;
        }),
    );
    renderHook(() =>
      useSupportCallHandoffAnnouncer({
        agentId: "agent-1",
        availability: availability(),
        onRelease,
        windowId: "window-chat",
        announceIntervalMs: 50_000,
      }),
    );
    const receiver = renderHook(() =>
      useSupportCallHandoffOffers({
        agentId: "agent-1",
        windowId: "window-remote",
        probeIntervalMs: 50_000,
        claimTimeoutMs: 1_000,
      }),
    );
    await waitFor(() => expect(receiver.result.current.offers).toHaveLength(1));
    const offer = receiver.result.current.offers[0];
    let claimPromise!: Promise<SupportCallHandoffGrant | null>;
    act(() => {
      claimPromise = receiver.result.current.claim(offer);
    });
    await waitFor(() => expect(onRelease).toHaveBeenCalledTimes(1));
    expect(receiver.result.current.claimingKey).toBe("window-chat|session-1|call-1");

    let settled = false;
    void claimPromise.then(() => {
      settled = true;
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(settled).toBe(false);

    const captured: { grant: SupportCallHandoffGrant | null } = { grant: null };
    await act(async () => {
      releaseDeferred?.();
      captured.grant = await claimPromise;
    });
    expect(captured.grant?.callId).toBe("call-1");
    await waitFor(() => expect(receiver.result.current.claimingKey).toBeNull());
    receiver.unmount();
  });

  it("não oferece chamada de outro agent e retira a oferta no withdraw", async () => {
    const donor = renderHook(
      ({ available }: { available: SupportCallHandoffAvailability | null }) =>
        useSupportCallHandoffAnnouncer({
          agentId: "agent-1",
          availability: available,
          onRelease: async () => undefined,
          windowId: "window-chat",
          announceIntervalMs: 50_000,
        }),
      { initialProps: { available: availability() as SupportCallHandoffAvailability | null } },
    );
    const otherAgent = renderHook(() =>
      useSupportCallHandoffOffers({
        agentId: "agent-2",
        windowId: "window-other-agent",
        probeIntervalMs: 50_000,
      }),
    );
    const sameAgent = renderHook(() =>
      useSupportCallHandoffOffers({
        agentId: "agent-1",
        windowId: "window-remote",
        probeIntervalMs: 50_000,
      }),
    );
    await waitFor(() => expect(sameAgent.result.current.offers).toHaveLength(1));
    expect(otherAgent.result.current.offers).toEqual([]);

    donor.rerender({ available: null });
    await waitFor(() => expect(sameAgent.result.current.offers).toHaveLength(0));
    donor.unmount();
    sameAgent.unmount();
    otherAgent.unmount();
  });

  it("não reemite offers quando heartbeat available não altera campos e memoiza clearError", async () => {
    const donorChannel = new FakeBroadcastChannel(SUPPORT_CALL_HANDOFF_CHANNEL);
    const receiver = renderHook(() =>
      useSupportCallHandoffOffers({
        agentId: "agent-1",
        windowId: "window-remote",
        probeIntervalMs: 50_000,
      }),
    );
    const firstClearError = receiver.result.current.clearError;

    const payload = {
      v: 1,
      type: "available",
      from: "window-chat",
      sentAt: Date.now(),
      ...availability(),
    };
    act(() => {
      donorChannel.postMessage(payload);
    });
    await waitFor(() => expect(receiver.result.current.offers).toHaveLength(1));
    const initialOffersRef = receiver.result.current.offers;

    // Heartbeat idêntico (apenas sentAt diferente) não deve gerar novo array de offers.
    act(() => {
      donorChannel.postMessage({ ...payload, sentAt: Date.now() + 2500 });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(receiver.result.current.offers).toBe(initialOffersRef);
    expect(receiver.result.current.clearError).toBe(firstClearError);

    donorChannel.close();
    receiver.unmount();
  });
});
