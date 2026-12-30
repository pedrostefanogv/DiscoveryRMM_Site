import { describe, expect, it } from "vitest";
import { extractDisplayPairingCode, formatDisplayPairingCode } from "./QrScannerModal";

describe("formatDisplayPairingCode", () => {
  it("aplica máscara XXXX-XXXX ao digitar ou colar", () => {
    expect(formatDisplayPairingCode("ab")).toBe("AB");
    expect(formatDisplayPairingCode("abcd")).toBe("ABCD");
    expect(formatDisplayPairingCode("abcde")).toBe("ABCD-E");
    expect(formatDisplayPairingCode("abcd1234")).toBe("ABCD-1234");
    expect(formatDisplayPairingCode("abcd-1234-extra")).toBe("ABCD-1234");
    expect(formatDisplayPairingCode("a b@c d 1 2 3 4")).toBe("ABCD-1234");
  });
});

describe("extractDisplayPairingCode", () => {
  it("extrai código de URL completa", () => {
    expect(
      extractDisplayPairingCode("https://tupa.pstefano.com.br/reports/displays/pair?code=abcd-1234"),
    ).toBe("ABCD-1234");
  });

  it("extrai código de URL relativa", () => {
    expect(extractDisplayPairingCode("/reports/displays/pair?code=n94v82ye")).toBe("N94V-82YE");
  });

  it("aceita código puro com ou sem hífen", () => {
    expect(extractDisplayPairingCode("abcd-1234")).toBe("ABCD-1234");
    expect(extractDisplayPairingCode("  n94v82ye  ")).toBe("N94V-82YE");
  });

  it("rejeita valores inválidos", () => {
    expect(extractDisplayPairingCode("")).toBeNull();
    expect(extractDisplayPairingCode("https://example.com")).toBeNull();
    expect(extractDisplayPairingCode("1234")).toBeNull();
  });
});
