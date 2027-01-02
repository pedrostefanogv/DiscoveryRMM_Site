import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AssetCategoriesModal } from "./AssetCategoriesModal";

const createMock = vi.fn().mockResolvedValue({});
const updateMock = vi.fn().mockResolvedValue({});
const deleteMock = vi.fn().mockResolvedValue({});

vi.mock("@/auth/authorization", () => ({
  useAuthorization: () => ({ hasAnyPermission: () => true }),
}));

vi.mock("@/hooks/useAssets", () => ({
  useAssetCategories: () => ({
    data: [
      {
        id: "cat-sys",
        key: "Monitor",
        name: "Monitor",
        defaultPrefix: "MON",
        isSystem: true,
        isActive: true,
        displayOrder: 1,
      },
      {
        id: "cat-custom",
        clientId: "c1",
        key: "BALANCA",
        name: "Balança Digital",
        defaultPrefix: "BAL",
        isSystem: false,
        isActive: true,
        displayOrder: 50,
      },
    ],
    isLoading: false,
  }),
  useCreateAssetCategory: () => ({ mutateAsync: createMock, isPending: false }),
  useUpdateAssetCategory: () => ({ mutateAsync: updateMock, isPending: false }),
  useDeleteAssetCategory: () => ({ mutateAsync: deleteMock, isPending: false }),
}));

describe("AssetCategoriesModal", () => {
  it("lists global & custom categories and protects system categories from delete", () => {
    render(<AssetCategoriesModal open onClose={vi.fn()} clientId="c1" />);

    expect(screen.getAllByText("Monitor").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("MON")).toBeTruthy();
    expect(screen.getByText("Balança Digital")).toBeTruthy();
    expect(screen.getByText("BAL")).toBeTruthy();
    // Only 1 delete button (for non-system custom category)
    expect(screen.getAllByTitle("Excluir")).toHaveLength(1);

    fireEvent.click(screen.getByTitle("Excluir"));
    expect(deleteMock).toHaveBeenCalledWith("cat-custom");
  });
});
