import { afterEach, describe, expect, it, vi } from "vitest";

const { getMock, postMock, delMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn(),
  delMock: vi.fn(),
}));

vi.mock("@/api/client", () => ({
  api: { get: getMock, post: postMock, del: delMock },
}));

import {
  deleteBrandingAsset,
  getPublicBranding,
  getServerMetadata,
  parseTicketAttachmentSettings,
  uploadBrandingAsset,
} from "./configurationApi";

describe("configurationApi - metadata de configuração", () => {
  it("publica agentHomeTabOptions vindos do servidor (fonte de verdade)", async () => {
    getMock.mockResolvedValueOnce({
      fields: {
        agentHomeTab: { sourceType: 2, canEditAtClient: true, canEditAtSite: true },
      },
      blockedFields: ["SupportEnabled"],
      agentHomeTabOptions: ["status", "chat", ""],
    });

    const metadata = await getServerMetadata();

    expect(getMock).toHaveBeenCalledWith(
      "/api/v1/configurations/server/metadata",
    );
    // Entradas vazias são descartadas na normalização.
    expect(metadata.agentHomeTabOptions).toEqual(["status", "chat"]);
    expect(metadata.blockedFields).toEqual(["SupportEnabled"]);
    expect(Object.keys(metadata.fields)).toContain("agentHomeTab");
  });

  it("omite agentHomeTabOptions quando o servidor não publica a lista", async () => {
    getMock.mockResolvedValueOnce({ fields: {} });

    const metadata = await getServerMetadata();

    expect(metadata.agentHomeTabOptions).toBeUndefined();
  });
});

describe("parseTicketAttachmentSettings", () => {
  it("usa maxLargeFileSizeBytes padrão de 2 GB quando o valor está ausente", () => {
    const parsed = parseTicketAttachmentSettings(undefined);
    expect(parsed.maxLargeFileSizeBytes).toBe(2147483648);
    expect(parsed.maxFileSizeBytes).toBe(10485760);
    expect(parsed.allowedContentTypes).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
    ]);
  });

  it("mantém o default de 2 GB para JSON legado sem o campo", () => {
    const parsed = parseTicketAttachmentSettings(
      JSON.stringify({
        enabled: true,
        maxFileSizeBytes: 5242880,
        allowedContentTypes: ["image/png"],
        presignedUploadUrlTtlMinutes: 30,
      }),
    );

    expect(parsed.maxFileSizeBytes).toBe(5242880);
    expect(parsed.maxLargeFileSizeBytes).toBe(2147483648);
    expect(parsed.allowedContentTypes).toEqual(["image/png"]);
  });

  it("respeita maxLargeFileSizeBytes quando vier no JSON", () => {
    const parsed = parseTicketAttachmentSettings({
      enabled: false,
      maxFileSizeBytes: 10485760,
      maxLargeFileSizeBytes: 5368709120,
      allowedContentTypes: ["application/pdf"],
      presignedUploadUrlTtlMinutes: 15,
    });

    expect(parsed.enabled).toBe(false);
    expect(parsed.maxLargeFileSizeBytes).toBe(5368709120);
  });

  it("cai nos defaults quando o JSON é inválido", () => {
    const parsed = parseTicketAttachmentSettings("{not-json");
    expect(parsed.maxLargeFileSizeBytes).toBe(2147483648);
  });
});

describe("configurationApi - branding público e ativos", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: originalFetch,
    });
  });

  it("getPublicBranding usa fetch sem auth e sem header manual If-None-Match", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        applicationName: "Discovery Corp",
        primaryColor: "#6366f1",
        secondaryColor: "#ec4899",
      }),
    });
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: fetchMock,
    });

    const result = await getPublicBranding();

    expect(result.applicationName).toBe("Discovery Corp");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/public/branding");
    const headers = new Headers(init?.headers);
    expect(headers.has("If-None-Match")).toBe(false);
    expect(headers.has("Authorization")).toBe(false);
  });

  it("getPublicBranding lança erro quando a resposta HTTP não é ok", async () => {
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 503,
      }),
    });

    await expect(getPublicBranding()).rejects.toThrow("Erro HTTP 503");
  });

  it("uploadBrandingAsset envia FormData via POST para o slot informado", async () => {
    const file = new File([new Uint8Array([137, 80, 78, 71])], "logo.png", {
      type: "image/png",
    });
    postMock.mockResolvedValueOnce({
      slot: "logo-light",
      url: "/api/v1/public/branding/assets/logo-light?v=abc",
      contentType: "image/png",
      sizeBytes: 4,
      sha256: "abc",
      settings: { logoLightUrl: "/api/v1/public/branding/assets/logo-light?v=abc" },
    });

    const response = await uploadBrandingAsset("logo-light", file);

    expect(response.slot).toBe("logo-light");
    expect(postMock).toHaveBeenCalledTimes(1);
    const [url, body] = postMock.mock.calls[0] as [string, FormData];
    expect(url).toBe("/api/v1/configurations/server/branding/assets/logo-light");
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("file")).toBe(file);
  });

  it("deleteBrandingAsset envia DELETE para o slot informado", async () => {
    delMock.mockResolvedValueOnce({
      slot: "favicon",
      settings: { faviconUrl: null },
    });

    const response = await deleteBrandingAsset("favicon");

    expect(response.slot).toBe("favicon");
    expect(delMock).toHaveBeenCalledWith(
      "/api/v1/configurations/server/branding/assets/favicon",
    );
  });
});
