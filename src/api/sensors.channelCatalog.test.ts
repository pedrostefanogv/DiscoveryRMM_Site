import { beforeEach, describe, expect, it, vi } from "vitest";

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));

vi.mock("./client", () => ({
  ApiError: class ApiError extends Error {
    status = 0;
  },
  api: {
    get: getMock,
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    del: vi.fn(),
  },
}));

import { normalizeSensorChannelCatalog, sensorsApi } from "./sensors";

const OFICIAL = [
  {
    sensorType: "DiskSpace",
    channels: [
      {
        key: "free_percent",
        label: "Livre (%)",
        unit: "Percent",
        display: "chart",
        isPrimary: true,
        thresholdable: true,
        defaultComparison: "LowerIsWorse",
      },
      {
        key: "total_bytes",
        label: "Total (bytes)",
        unit: "Bytes",
        display: "chart",
        isPrimary: false,
        thresholdable: false,
        defaultComparison: "HigherIsWorse",
      },
    ],
  },
  {
    sensorType: "Service",
    channels: [
      {
        key: "running",
        label: "Em execução",
        unit: "Boolean",
        display: "chart",
        isPrimary: true,
        thresholdable: false,
        defaultComparison: "HigherIsWorse",
      },
    ],
  },
];

beforeEach(() => {
  getMock.mockReset();
});

describe("normalizeSensorChannelCatalog", () => {
  it("normaliza o array oficial [{ sensorType, channels }] do endpoint", () => {
    const catalog = normalizeSensorChannelCatalog(OFICIAL);

    expect(Object.keys(catalog).sort()).toEqual(["DiskSpace", "Service"]);
    expect(catalog.DiskSpace?.map((canal) => canal.key)).toEqual(["free_percent", "total_bytes"]);
    expect(catalog.DiskSpace?.[0]).toEqual({
      key: "free_percent",
      label: "Livre (%)",
      unit: "Percent",
      isPrimary: true,
      thresholdable: true,
      defaultComparison: "LowerIsWorse",
    });
    expect(catalog.DiskSpace?.[1].thresholdable).toBe(false);
    expect(catalog.Service?.[0].unit).toBe("Boolean");
  });

  it("tolera o catálogo como mapa por tipo e envelopes { items }/{ catalog }", () => {
    const mapa = normalizeSensorChannelCatalog({
      DiskSpace: OFICIAL[0].channels,
    });
    expect(mapa.DiskSpace?.map((canal) => canal.key)).toEqual(["free_percent", "total_bytes"]);

    const envelope = normalizeSensorChannelCatalog({ items: OFICIAL });
    expect(envelope.Service?.[0].key).toBe("running");

    const comCatalog = normalizeSensorChannelCatalog({ catalog: { Cpu: OFICIAL[0].channels } });
    expect(comCatalog.Cpu?.length).toBe(2);
  });

  it("aceita lista plana de canais com sensorType por item", () => {
    const catalog = normalizeSensorChannelCatalog([
      { sensorType: "Cpu", ...OFICIAL[0].channels[0] },
    ]);
    expect(catalog.Cpu?.map((canal) => canal.key)).toEqual(["free_percent"]);
  });

  it("ignora chaves vazias/duplicadas, tipos desconhecidos e lixo", () => {
    const catalog = normalizeSensorChannelCatalog({
      Desconhecido: [{ key: "x", label: "X", unit: "Count", isPrimary: true, thresholdable: true, defaultComparison: null }],
      DiskSpace: [
        { key: "", label: "sem chave", unit: "Percent" },
        { key: "free_percent", label: "Livre", unit: "Percent", isPrimary: true, thresholdable: true, defaultComparison: "LowerIsWorse" },
        { key: "free_percent", label: "Duplicado", unit: "Percent" },
      ],
    });
    expect(Object.keys(catalog)).toEqual(["DiskSpace"]);
    expect(catalog.DiskSpace).toHaveLength(1);
    expect(normalizeSensorChannelCatalog(null)).toEqual({});
    expect(normalizeSensorChannelCatalog("não é catálogo")).toEqual({});
    expect(normalizeSensorChannelCatalog([1, "x", null])).toEqual({});
  });

  it("fail closed: thresholdable ausente vira false; defaultComparison aceita índice numérico", () => {
    const catalog = normalizeSensorChannelCatalog([
      {
        sensorType: "Memory",
        channels: [
          { key: "used_percent", label: "Uso", unit: 0, isPrimary: "true" },
          {
            key: "available_bytes",
            label: "Disponível",
            unit: "Bytes",
            isPrimary: false,
            thresholdable: false,
            defaultComparison: 1,
          },
        ],
      },
    ]);
    expect(catalog.Memory?.[0].unit).toBe("Percent");
    expect(catalog.Memory?.[0].isPrimary).toBe(true);
    // Fail closed: campo omitido NÃO pode expor o canal como alertável.
    expect(catalog.Memory?.[0].thresholdable).toBe(false);
    expect(catalog.Memory?.[0].defaultComparison).toBeNull();
    expect(catalog.Memory?.[1].defaultComparison).toBe("HigherIsWorse");
  });
});

describe("sensorsApi — contrato de canal monitorado", () => {
  it("consulta GET /api/v1/sensors/channel-catalog e normaliza a resposta", async () => {
    getMock.mockResolvedValue(OFICIAL);
    const catalog = await sensorsApi.channelCatalog();

    expect(getMock).toHaveBeenCalledWith("/api/v1/sensors/channel-catalog");
    expect(catalog.DiskSpace?.[0].key).toBe("free_percent");
    expect(catalog.DiskSpace?.[0].thresholdable).toBe(true);
  });

  it("normaliza monitoredChannel na definição (string ou null quando ausente)", async () => {
    getMock.mockResolvedValue([
      {
        id: "s1",
        name: "Disco usado",
        sensorType: "DiskSpace",
        monitoredChannel: "used_percent",
        thresholdUnit: "Percent",
        comparison: "HigherIsWorse",
      },
      { id: "s2", name: "Disco legado", sensorType: "DiskSpace" },
    ]);

    const definitions = await sensorsApi.listDefinitions();
    expect(definitions[0].monitoredChannel).toBe("used_percent");
    expect(definitions[1].monitoredChannel).toBeNull();
  });

  it("normaliza monitoredChannel e metadados dos canais no item da aba", async () => {
    getMock.mockResolvedValue({
      agentId: "a1",
      items: [
        {
          sensorId: "s1",
          name: "Disco usado",
          sensorType: "DiskSpace",
          monitoredChannel: "used_percent",
          primaryChannel: "used_percent",
          primaryValue: 72,
          channels: [
            {
              key: "used_percent",
              label: "Usado (%)",
              unit: "Percent",
              display: "chart",
              isPrimary: true,
              thresholdable: true,
              defaultComparison: "HigherIsWorse",
            },
          ],
        },
      ],
    });

    const payload = await sensorsApi.agentSensors("a1");
    expect(payload.items[0].monitoredChannel).toBe("used_percent");
    expect(payload.items[0].primaryChannel).toBe("used_percent");
    expect(payload.items[0].channels[0].thresholdable).toBe(true);
    expect(payload.items[0].channels[0].defaultComparison).toBe("HigherIsWorse");
  });
});
