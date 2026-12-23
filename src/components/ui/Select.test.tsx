import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Select, groupSelectOptions } from "./Input";

afterEach(() => cleanup());

describe("Select com optgroup", () => {
  it("renderiza opções do mesmo grupo juntas em <optgroup> e preserva as soltas", () => {
    render(
      <Select
        label="Tipo"
        value="disk"
        onChange={() => {}}
        options={[
          { value: "outside-1", label: "Fora (antes)" },
          { value: "disk", label: "Espaço em disco", group: "Armazenamento (HD/SSD)" },
          { value: "cpu", label: "CPU" },
          { value: "smart", label: "SMART", group: "Armazenamento (HD/SSD)" },
          { value: "outside-2", label: "Fora (depois)" },
        ]}
      />,
    );

    const select = screen.getByLabelText("Tipo") as HTMLSelectElement;
    const groups = Array.from(select.querySelectorAll("optgroup"));
    expect(groups).toHaveLength(1);
    expect(groups[0].getAttribute("label")).toBe("Armazenamento (HD/SSD)");
    expect(Array.from(groups[0].querySelectorAll("option")).map((option) => option.value)).toEqual([
      "disk",
      "smart",
    ]);

    // As opções sem grupo seguem soltas, na ordem original.
    const soltas = Array.from(select.children)
      .filter((element) => element.tagName === "OPTION")
      .map((option) => (option as HTMLOptionElement).value);
    expect(soltas).toEqual(["outside-1", "cpu", "outside-2"]);

    // O select e o label continuam acessíveis e o valor controlado vale.
    expect(select.value).toBe("disk");
  });

  it("agrupa opções intercaladas do mesmo grupo na posição da primeira ocorrência", () => {
    const chunks = groupSelectOptions([
      { value: "a", label: "A", group: "G" },
      { value: "b", label: "B" },
      { value: "c", label: "C", group: "G" },
      { value: "d", label: "D", group: "H" },
    ]);
    expect(chunks.map((chunk) => ({ group: chunk.group, values: chunk.options.map((o) => o.value) }))).toEqual([
      { group: "G", values: ["a", "c"] },
      { group: undefined, values: ["b"] },
      { group: "H", values: ["d"] },
    ]);
  });

  it("mostra erro/hint com aria-describedby e mantém opções desabilitadas", () => {
    render(
      <Select
        label="Tipo"
        value=""
        onChange={() => {}}
        error="Escolha um tipo."
        options={[{ value: "", label: "Selecione...", disabled: true }]}
      />,
    );
    const select = screen.getByLabelText("Tipo") as HTMLSelectElement;
    expect(select.getAttribute("aria-invalid")).toBe("true");
    expect(select.options[0].disabled).toBe(true);
    const helpId = select.getAttribute("aria-describedby");
    expect(helpId).toBeTruthy();
    expect(document.getElementById(helpId as string)?.textContent).toBe("Escolha um tipo.");
  });
});
