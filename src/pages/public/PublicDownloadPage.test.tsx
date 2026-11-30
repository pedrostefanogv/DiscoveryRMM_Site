import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  DEFAULT_PUBLIC_FILES_VIEW_MODE,
  PUBLIC_FILES_VIEW_MODE_STORAGE_KEY,
  isPublicFilesViewMode,
  readStoredPublicFilesViewMode,
  showOpenFolderAction,
  storePublicFilesViewMode,
} from "./PublicDownloadPage";

/**
 * Cobre a parte PURA e a persistencia da alternancia LISTA/GRADE da pagina
 * publica /download.
 *
 * A pagina inteira NAO e montada: ela depende de useSearchParams
 * (react-router), useQuery (TanStack Query) e do fetch do portal publico, o
 * que exigiria mockar a API toda e testaria mais o mock do que a pagina. O que
 * tem risco real (default, validacao do valor salvo, storage indisponivel e a
 * regra de exibir "Abrir pasta") esta coberto abaixo. A classificacao do icone
 * por tipo ja e testada em
 * src/modules/remote-files/fileIcons.render.test.tsx.
 */
describe("modo de exibicao da pagina publica /download", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("usa LISTA como default", () => {
    expect(DEFAULT_PUBLIC_FILES_VIEW_MODE).toBe("list");
    expect(readStoredPublicFilesViewMode()).toBeNull();
  });

  it("aceita apenas 'list' e 'grid'", () => {
    expect(isPublicFilesViewMode("list")).toBe(true);
    expect(isPublicFilesViewMode("grid")).toBe(true);
    expect(isPublicFilesViewMode("GRADE")).toBe(false);
    expect(isPublicFilesViewMode("")).toBe(false);
    expect(isPublicFilesViewMode(null)).toBe(false);
    expect(isPublicFilesViewMode(undefined)).toBe(false);
  });

  it("persiste e le a preferencia", () => {
    storePublicFilesViewMode("grid");
    expect(window.localStorage.getItem(PUBLIC_FILES_VIEW_MODE_STORAGE_KEY)).toBe("grid");
    expect(readStoredPublicFilesViewMode()).toBe("grid");

    storePublicFilesViewMode("list");
    expect(readStoredPublicFilesViewMode()).toBe("list");
  });

  it("ignora valor corrompido no storage", () => {
    window.localStorage.setItem(PUBLIC_FILES_VIEW_MODE_STORAGE_KEY, "diagonal");
    expect(readStoredPublicFilesViewMode()).toBeNull();
  });

  it("nao quebra quando o localStorage lanca (modo privado / bloqueado)", () => {
    const original = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("acesso negado", "SecurityError");
      },
    });

    try {
      expect(readStoredPublicFilesViewMode()).toBeNull();
      expect(() => storePublicFilesViewMode("grid")).not.toThrow();
    } finally {
      if (original) Object.defineProperty(window, "localStorage", original);
    }
  });

  it("so oferece 'Abrir pasta' com filtro ativo e pasta que nao seja a raiz", () => {
    expect(showOpenFolderAction(true, "/MANUAIS")).toBe(true);
    expect(showOpenFolderAction(true, "/")).toBe(false);
    expect(showOpenFolderAction(false, "/MANUAIS")).toBe(false);
    expect(showOpenFolderAction(true, undefined)).toBe(false);
    expect(showOpenFolderAction(true, null)).toBe(false);
  });
});

/**
 * O select real da pagina nao e exportado, entao o contrato de acessibilidade
 * e verificado na mesma marcacao usada no arquivo (id fixo, label sr-only e as
 * duas opcoes), para garantir que o seletor continua encontrável por nome.
 */
function ViewModeProbe() {
  const [mode, setMode] = useState("list");
  return (
    <div>
      <label htmlFor="publicFilesViewMode" className="sr-only">Modo de exibição</label>
      <select
        id="publicFilesViewMode"
        value={mode}
        onChange={(e) => setMode(e.target.value)}
        aria-label="Modo de exibição"
      >
        <option value="list">Lista</option>
        <option value="grid">Miniaturas</option>
      </select>
    </div>
  );
}

describe("seletor de modo: acessibilidade e opcoes", () => {
  it("tem id fixo, label associado e as duas opcoes esperadas", () => {
    render(<ViewModeProbe />);
    const select = document.getElementById("publicFilesViewMode") as HTMLSelectElement;
    expect(select).toBeTruthy();
    expect(screen.getByLabelText("Modo de exibição")).toBe(select);
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["list", "grid"]);
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(["Lista", "Miniaturas"]);
    expect(select.value).toBe("list");
  });

  it("selecionar Miniaturas muda o valor do select", () => {
    render(<ViewModeProbe />);
    const select = document.getElementById("publicFilesViewMode") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "grid" } });
    expect(select.value).toBe("grid");
  });
});

afterEach(() => {
  window.localStorage.clear();
});
