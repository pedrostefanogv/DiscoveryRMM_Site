import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { wsconnectMock, tokenAuthenticatorMock, credsAuthenticatorMock } = vi.hoisted(() => ({
  wsconnectMock: vi.fn(),
  tokenAuthenticatorMock: vi.fn(),
  credsAuthenticatorMock: vi.fn(),
}));

vi.mock("@nats-io/nats-core", () => ({
  wsconnect: wsconnectMock,
  tokenAuthenticator: tokenAuthenticatorMock,
  credsAuthenticator: credsAuthenticatorMock,
}));

import type { SupportCallSignalCredentialsDto } from "@/api/support-calls";
import { createBrowserSupportCallTransport } from "./supportCallTransport";

const INBOUND = "tenant.c.site.s.agent.a.supportcall.call-1.*.out";
const OUTBOUND = "tenant.c.site.s.agent.a.supportcall.call-1.11111111111111111111111111111111.out";
const ACTUAL_SUBJECT = "tenant.c.site.s.agent.a.supportcall.call-1.22222222222222222222222222222222.out";

function credentials(): SupportCallSignalCredentialsDto {
  return {
    jwt: "support-call-jwt",
    nkeySeed: "SUPPORT-CALL-SEED",
    publicKey: "SUPPORT-CALL-PUBLIC",
    expiresAtUtc: new Date(Date.now() + 600_000).toISOString(),
    publishSubjects: [OUTBOUND],
    subscribeSubjects: [INBOUND],
    outboundSubject: OUTBOUND,
    inboundSubject: INBOUND,
  };
}

function fakeConnection() {
  const payload = new TextEncoder().encode("mensagem-da-chamada");
  const subscription = {
    unsubscribe: vi.fn(),
    async *[Symbol.asyncIterator]() {
      yield { subject: ACTUAL_SUBJECT, data: payload };
      await new Promise(() => undefined);
    },
  };
  const connection = {
    close: vi.fn().mockResolvedValue(undefined),
    closed: vi.fn().mockReturnValue(new Promise(() => undefined)),
    isClosed: vi.fn().mockReturnValue(false),
    publish: vi.fn(),
    subscribe: vi.fn().mockReturnValue(subscription),
  };
  return { connection, subscription, payload };
}

describe("createBrowserSupportCallTransport", () => {
  beforeEach(() => {
    wsconnectMock.mockReset();
    tokenAuthenticatorMock.mockReset().mockReturnValue(vi.fn());
    credsAuthenticatorMock.mockReset().mockReturnValue(vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("conecta com JWT escopado via auth_callout, entrega subject efetivo e publica bytes", async () => {
    const { connection, payload } = fakeConnection();
    wsconnectMock.mockResolvedValue(connection);
    const states: string[] = [];
    const received: { subject: string; data: Uint8Array }[] = [];
    const refresh = vi.fn(async () => credentials());

    const transport = createBrowserSupportCallTransport({
      url: "wss://nats.example/nats/",
      initialCredentials: credentials(),
      refreshCredentials: refresh,
      onStateChange: (state) => states.push(state),
    });

    await transport.connect();
    expect(wsconnectMock.mock.calls[0][0].servers).toEqual(["wss://nats.example/nats/"]);
    expect(tokenAuthenticatorMock).toHaveBeenCalledWith("support-call-jwt");
    expect(credsAuthenticatorMock).not.toHaveBeenCalled();
    expect(connection.subscribe).not.toHaveBeenCalled();

    await transport.subscribe(INBOUND, (message) => received.push(message));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(connection.subscribe).toHaveBeenCalledWith(INBOUND);
    expect(received).toHaveLength(1);
    expect(received[0].subject).toBe(ACTUAL_SUBJECT);
    expect(received[0].data).toEqual(payload);

    await transport.publish(OUTBOUND, "sinal");
    expect(connection.publish).toHaveBeenCalledWith(OUTBOUND, new TextEncoder().encode("sinal"));
    expect(states).toContain("connected");
    expect(states).not.toContain("auth_error");

    await transport.close();
    expect(connection.close).toHaveBeenCalledTimes(1);
  });

  it("falha de conexão vira SupportCallTransportError e o URL vazio é recusado antes do wsconnect", async () => {
    wsconnectMock.mockRejectedValueOnce(Object.assign(new Error("Authorization Violation"), { name: "AuthorizationError" }));

    const transport = createBrowserSupportCallTransport({
      url: "wss://nats.example/nats/",
      initialCredentials: credentials(),
      refreshCredentials: vi.fn(async () => credentials()),
    });
    await expect(transport.connect()).rejects.toMatchObject({ code: "nats_connect_failed" });
    await transport.close();

    expect(() =>
      createBrowserSupportCallTransport({
        url: "  ",
        initialCredentials: credentials(),
        refreshCredentials: vi.fn(async () => credentials()),
      }),
    ).toThrowError(expect.objectContaining({ code: "nats_url_missing" }));
  });
});
