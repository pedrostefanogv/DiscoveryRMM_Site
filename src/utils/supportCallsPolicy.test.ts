import { describe, expect, it } from "vitest";
import {
  buildInheritedState,
  clientEditableFields,
  serverEditableFields,
  siteEditableFields,
} from "./configurationEditors";

function field(fields: typeof serverEditableFields, key: string) {
  return fields.find((item) => item.key === key);
}

describe("política herdável de chamadas de suporte", () => {
  it("aparece em Servidor, Cliente e Site com o mesmo default desligado", () => {
    for (const fields of [serverEditableFields, clientEditableFields, siteEditableFields]) {
      const calls = field(fields, "supportCallsEnabled");
      expect(calls).toBeDefined();
      expect(calls?.kind).toBe("boolean");
      expect(calls?.group).toBe("features");
      expect(calls?.defaultValue).toBe("false");
    }
  });

  it("só o Servidor oferece a contenção emergencial global", () => {
    expect(field(serverEditableFields, "supportCallsEmergencyDisabled")).toBeDefined();
    expect(field(clientEditableFields, "supportCallsEmergencyDisabled")).toBeUndefined();
    expect(field(siteEditableFields, "supportCallsEmergencyDisabled")).toBeUndefined();
  });

  it("distingue herdar de um override booleano explícito", () => {
    const calls = field(clientEditableFields, "supportCallsEnabled")!;
    expect(buildInheritedState({ supportCallsEnabled: null }, [calls])).toEqual({
      supportCallsEnabled: true,
    });
    expect(buildInheritedState({}, [calls])).toEqual({ supportCallsEnabled: true });
    expect(buildInheritedState({ supportCallsEnabled: false }, [calls])).toEqual({
      supportCallsEnabled: false,
    });
    expect(buildInheritedState({ supportCallsEnabled: true }, [calls])).toEqual({
      supportCallsEnabled: false,
    });
  });

  it("descreve a precedência e o bloqueio emergencial para o operador", () => {
    expect(field(serverEditableFields, "supportCallsEnabled")?.description).toContain("padrão global");
    expect(field(clientEditableFields, "supportCallsEnabled")?.description).toContain("Site ainda pode sobrescrever");
    expect(field(siteEditableFields, "supportCallsEnabled")?.description).toContain("sobrescreve o Cliente");
    expect(field(serverEditableFields, "supportCallsEmergencyDisabled")?.description).toContain("prevalece sobre qualquer override");
  });
});
