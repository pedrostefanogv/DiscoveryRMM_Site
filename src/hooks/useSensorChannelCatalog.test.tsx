import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SensorChannelCatalog } from "@/api";

const { channelCatalogMock } = vi.hoisted(() => ({ channelCatalogMock: vi.fn() }));

vi.mock("@/api/sensors", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/sensors")>();
  return {
    ...actual,
    sensorsApi: { ...actual.sensorsApi, channelCatalog: channelCatalogMock },
  };
});

import { SENSOR_KEYS, useSensorChannelCatalog } from "./useSensors";

const CATALOG: SensorChannelCatalog = {
  DiskSpace: [
    {
      key: "free_percent",
      label: "Livre (%)",
      unit: "Percent",
      isPrimary: true,
      thresholdable: true,
      defaultComparison: "LowerIsWorse",
    },
  ],
};

function setup() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, wrapper };
}

beforeEach(() => {
  channelCatalogMock.mockReset();
  channelCatalogMock.mockResolvedValue(CATALOG);
});

describe("useSensorChannelCatalog", () => {
  it("busca o catálogo uma vez e reutiliza o cache ao remontar", async () => {
    const { queryClient, wrapper } = setup();

    const first = renderHook(() => useSensorChannelCatalog(true), { wrapper });
    await waitFor(() => expect(first.result.current.data).toEqual(CATALOG));
    expect(channelCatalogMock).toHaveBeenCalledTimes(1);
    first.unmount();

    const second = renderHook(() => useSensorChannelCatalog(true), { wrapper });
    // O cache hidrata na hora: nenhuma nova chamada ao endpoint.
    expect(second.result.current.data).toEqual(CATALOG);
    await waitFor(() => expect(second.result.current.isFetching).toBe(false));
    expect(channelCatalogMock).toHaveBeenCalledTimes(1);

    // O catálogo tem chave própria (fora de SENSOR_KEYS.all): mutações de
    // sensor não o invalidam.
    expect(SENSOR_KEYS.channelCatalog()).toEqual(["sensor-channel-catalog"]);
    expect(SENSOR_KEYS.all).not.toContain("sensor-channel-catalog");
    expect(queryClient.getQueryData(SENSOR_KEYS.channelCatalog())).toEqual(CATALOG);
  });

  it("não busca enquanto desabilitado e busca ao habilitar", async () => {
    const { wrapper } = setup();
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => useSensorChannelCatalog(enabled),
      { wrapper, initialProps: { enabled: false } },
    );

    expect(channelCatalogMock).not.toHaveBeenCalled();
    expect(result.current.data).toBeUndefined();

    rerender({ enabled: true });
    await waitFor(() => expect(result.current.data).toEqual(CATALOG));
    expect(channelCatalogMock).toHaveBeenCalledTimes(1);
  });

  it("propaga erro do catálogo para o formulário (isError)", async () => {
    channelCatalogMock.mockRejectedValue(new Error("falha ao listar canais"));
    const { wrapper } = setup();
    const { result } = renderHook(() => useSensorChannelCatalog(true), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});
