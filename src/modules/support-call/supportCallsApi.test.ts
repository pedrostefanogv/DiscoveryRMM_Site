import { afterEach, describe, expect, it, vi } from "vitest";
import { SupportCallApiError, supportCallsApi } from "@/api/support-calls";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const fetchMock = vi.fn();

describe("supportCallsApi", () => {
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  function installFetch() {
    vi.stubGlobal("fetch", fetchMock);
  }

  it("usa os caminhos e verbos do contrato e preserva o JSON de join", async () => {
    installFetch();
    const state = { hasCall: true, call: { id: "call-1", status: "Active" } };
    fetchMock.mockResolvedValueOnce(jsonResponse(state));

    await expect(supportCallsApi.current("session-1")).resolves.toEqual(state);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/support-chat/sessions/session-1/calls/current");
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe("GET");

    fetchMock.mockResolvedValueOnce(jsonResponse({ callId: "call-1" }));
    await supportCallsApi.join("call-1");
    expect(fetchMock.mock.calls[1][0]).toBe("/api/v1/support-chat/calls/call-1/join");
    expect((fetchMock.mock.calls[1][1] as RequestInit).method).toBe("POST");

    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));
    await supportCallsApi.heartbeat("call-1", 7);
    const heartbeatInit = fetchMock.mock.calls[2][1] as RequestInit;
    expect(fetchMock.mock.calls[2][0]).toBe("/api/v1/support-chat/calls/call-1/heartbeat");
    expect(heartbeatInit.body).toBe("{\"generation\":7}");
    expect(new Headers(heartbeatInit.headers).get("Content-Type")).toBe("application/json");
  });

  it("envia convite, aceite por join, saída e encerramento nas rotas certas", async () => {
    installFetch();
    fetchMock.mockImplementation(async () => jsonResponse({}));
    await supportCallsApi.inviteGuest("call-1", "user-2");
    await supportCallsApi.leave("call-1");
    await supportCallsApi.declineInvite("call-1");
    await supportCallsApi.end("call-1");
    await supportCallsApi.start("session-1");
    await supportCallsApi.pendingInvites();

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/v1/support-chat/calls/call-1/participants",
      "/api/v1/support-chat/calls/call-1/leave",
      "/api/v1/support-chat/calls/call-1/decline",
      "/api/v1/support-chat/calls/call-1/end",
      "/api/v1/support-chat/sessions/session-1/calls",
      "/api/v1/support-chat/calls/invites/pending",
    ]);
    expect((fetchMock.mock.calls[0][1] as RequestInit).body).toBe("{\"userId\":\"user-2\"}");
  });

  it("preserva code/status do backend em SupportCallApiError", async () => {
    installFetch();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ code: "stale_generation", error: "Esta janela foi substituída." }, 409),
    );

    const failure = supportCallsApi.heartbeat("call-1", 1);
    await expect(failure).rejects.toMatchObject({
      name: "SupportCallApiError",
      status: 409,
      code: "stale_generation",
      message: "Esta janela foi substituída.",
    });
    await expect(failure).rejects.toBeInstanceOf(SupportCallApiError);
  });

  it("documenta erro sem corpo com code http_<status>", async () => {
    installFetch();
    fetchMock.mockResolvedValueOnce(new Response("", { status: 503, statusText: "Service Unavailable" }));

    await expect(supportCallsApi.start("session-1")).rejects.toMatchObject({
      status: 503,
      code: "http_503",
      message: "Service Unavailable",
    });
  });
});
