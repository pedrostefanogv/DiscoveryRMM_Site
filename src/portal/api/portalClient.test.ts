import { afterEach, describe, expect, it, vi } from "vitest";
import { parsePortalErrorBody, portalApi, PortalApiError, resetPortalApiClient } from "./portalClient";

const originalFetch = globalThis.fetch;

describe("portalClient — parsePortalErrorBody", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
    resetPortalApiClient();
    vi.restoreAllMocks();
  });

  it("extrai fieldName e errorMessage de respostas de validação do ClientPortalTicketsController", async () => {
    const res = new Response(
      JSON.stringify({
        errors: [
          { fieldName: "title", errorMessage: "Informe um título válido." },
          { fieldName: "customFieldValues", errorMessage: "Campo obrigatório ausente." },
        ],
      }),
      {
        status: 400,
        headers: { "Content-Type": "application/json" },
      },
    );

    const parsed = await parsePortalErrorBody(res);
    expect(parsed.message).toBe(
      "title: Informe um título válido.; customFieldValues: Campo obrigatório ausente.",
    );
    expect(parsed.errors).toEqual([
      { field: "title", message: "Informe um título válido.", code: undefined },
      { field: "customFieldValues", message: "Campo obrigatório ausente.", code: undefined },
    ]);
  });

  it("mantém compatibilidade com field e message e propaga PortalApiError em portalApi.post", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            code: "validation_failed",
            errors: [{ field: "description", message: "Descrição muito curta.", code: "min_len" }],
          }),
          {
            status: 400,
            headers: { "Content-Type": "application/json" },
          },
        ),
      ),
    );

    let caught: unknown;
    try {
      await portalApi.post("/api/v1/portal/tickets", { title: "abc" });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(PortalApiError);
    const apiErr = caught as PortalApiError;
    expect(apiErr.status).toBe(400);
    expect(apiErr.code).toBe("validation_failed");
    expect(apiErr.message).toBe("description: Descrição muito curta.");
    expect(apiErr.errors).toEqual([
      { field: "description", message: "Descrição muito curta.", code: "min_len" },
    ]);
  });
});
