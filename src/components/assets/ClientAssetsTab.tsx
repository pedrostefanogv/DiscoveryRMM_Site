import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  EmptyState,
  ErrorDisplay,
  Icon,
  Input,
  Loading,
  Modal,
  SearchableSelect,
  Select,
  StatCard,
  type Column,
} from "@/components/ui";
import { useAuthorization } from "@/auth/authorization";
import {
  useAssetCategories,
  useAssets,
  useAssetSummary,
  useAssetUntaggedSummary,
  useCreateAsset,
  useDeleteAsset,
  useRotateAssetQrToken,
  useSyncManagedAssets,
  useUpdateAsset,
} from "@/hooks/useAssets";
import { useClients } from "@/hooks/useClients";
import { useSites } from "@/hooks/useSites";
import { useAgentsByClient } from "@/hooks/useAgents";
import { ensureArray } from "@/utils/ensureArray";
import { formatDate } from "@/utils/format";
import type {
  Asset,
  AssetCategory,
  AssetCategoryRecord,
  AssetOrigin,
  AssetStatus,
  UpsertAssetRequest,
} from "@/api/assets";
import { QrLabelPrintModal } from "./QrLabelPrintModal";
import { AssetCategoriesModal } from "./AssetCategoriesModal";

const CATEGORY_OPTIONS: Array<{ value: AssetCategory; label: string }> = [
  { value: "Monitor", label: "Monitor" },
  { value: "Mobile", label: "Celular / Tablet" },
  { value: "Peripheral", label: "Periférico" },
  { value: "LicenseM365", label: "Licença M365" },
  { value: "LicenseSoftware", label: "Licença Software" },
  { value: "Domain", label: "Domínio" },
  { value: "SslCertificate", label: "Certificado SSL" },
  { value: "IspContract", label: "Link / ISP" },
  { value: "Warranty", label: "Garantia" },
  { value: "NetworkHardware", label: "Hardware de Rede" },
  { value: "Furniture", label: "Mobiliário" },
  { value: "Other", label: "Outro" },
];

const STATUS_OPTIONS: Array<{ value: AssetStatus; label: string }> = [
  { value: "Active", label: "Ativo" },
  { value: "InStock", label: "Estoque" },
  { value: "Maintenance", label: "Manutenção" },
  { value: "Retired", label: "Desativado" },
  { value: "Lost", label: "Extraviado" },
];

const STATUS_COLOR: Record<AssetStatus, "success" | "primary" | "warning" | "slate" | "danger"> = {
  Active: "success",
  InStock: "primary",
  Maintenance: "warning",
  Retired: "slate",
  Lost: "danger",
};

function getExpiryBadge(dateStr?: string | null): { label: string; color: "danger" | "warning" | "success" | "slate" } | null {
  if (!dateStr) return null;
  const days = Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86_400_000);
  if (!Number.isFinite(days)) return null;
  if (days < 0) return { label: `Vencido há ${Math.abs(days)}d`, color: "danger" };
  if (days <= 15) return { label: `Vence em ${days}d`, color: "danger" };
  if (days <= 30) return { label: `Vence em ${days}d`, color: "warning" };
  return { label: formatDate(dateStr), color: "success" };
}

interface ClientAssetsTabProps {
  clientId?: string;
  siteId?: string;
}

export function ClientAssetsTab({ clientId, siteId }: ClientAssetsTabProps) {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<"" | AssetStatus>("");
  const [originFilter, setOriginFilter] = useState<"" | AssetOrigin>("");
  const [expiringFilter, setExpiringFilter] = useState<number | undefined>(undefined);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrOverrideAssets, setQrOverrideAssets] = useState<Asset[] | null>(null);
  const [categoriesModalOpen, setCategoriesModalOpen] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Asset | null>(null);
  const [form, setForm] = useState<UpsertAssetRequest>({
    clientId: clientId ?? "",
    siteId: siteId ?? null,
    assetTag: "",
    name: "",
    category: "Monitor",
    status: "Active",
    autoTicketOnExpiry: true,
  });

  const { hasAnyPermission } = useAuthorization();
  const canCreate = hasAnyPermission(["Assets.Create", "assets.*", "admin.*"]);
  const canEdit = hasAnyPermission(["Assets.Edit", "assets.*", "admin.*"]);
  const canDelete = hasAnyPermission(["Assets.Delete", "assets.*", "admin.*"]);

  const assetsQuery = useAssets({
    clientId,
    siteId,
    category: categoryFilter,
    status: statusFilter,
    origin: originFilter,
    search: search.trim() || undefined,
    expiringWithinDays: expiringFilter,
  });
  const summaryQuery = useAssetSummary(clientId, siteId);
  const categoriesQuery = useAssetCategories(clientId);
  const untaggedQuery = useAssetUntaggedSummary(clientId, Boolean(clientId) && canCreate);
  const clientsQuery = useClients();
  const sitesQuery = useSites(clientId || form.clientId || undefined);
  const agentsQuery = useAgentsByClient(clientId || form.clientId || "");

  const createAsset = useCreateAsset();
  const updateAsset = useUpdateAsset();
  const deleteAsset = useDeleteAsset();
  const rotateQr = useRotateAssetQrToken();
  const syncManaged = useSyncManagedAssets();

  const assets = useMemo(() => ensureArray<Asset>(assetsQuery.data), [assetsQuery.data]);
  const categoryOptions = useMemo(() => {
    const apiCats = ensureArray<AssetCategoryRecord>(categoriesQuery.data).filter((c) => c.isActive);
    if (apiCats.length > 0) {
      const byKey = new Map<string, AssetCategoryRecord>();
      for (const cat of apiCats) {
        const existing = byKey.get(cat.key);
        if (!existing || (!existing.clientId && cat.clientId)) {
          byKey.set(cat.key, cat);
        }
      }
      return Array.from(byKey.values()).map((c) => ({
        value: c.key,
        label: `${c.name} (${c.defaultPrefix})`,
      }));
    }
    return CATEGORY_OPTIONS;
  }, [categoriesQuery.data]);
  const clients = useMemo(
    () => ensureArray<{ id: string; name: string }>(clientsQuery.data),
    [clientsQuery.data],
  );
  const sites = useMemo(() => ensureArray<{ id: string; name: string }>(sitesQuery.data), [sitesQuery.data]);
  const clientAgents = useMemo(
    () =>
      ensureArray<{ id: string; hostname: string; displayName?: string | null }>(agentsQuery.data),
    [agentsQuery.data],
  );

  const printableAssets = useMemo(
    () =>
      qrOverrideAssets ??
      (selectedIds.length > 0 ? assets.filter((a) => selectedIds.includes(a.id)) : assets),
    [qrOverrideAssets, assets, selectedIds],
  );

  const untaggedAgents = untaggedQuery.data?.untaggedAgents ?? 0;
  const untaggedNetwork = untaggedQuery.data?.untaggedNetworkDevices ?? 0;

  const handleSyncManaged = async () => {
    if (!clientId) return;
    try {
      const res = await syncManaged.mutateAsync({
        clientId,
        includeAgents: true,
        includeNetworkDevices: true,
      });
      const totalCreated = res.createdAssets?.length ?? res.createdAgents + res.createdNetworkDevices;
      toast.success(
        totalCreated > 0
          ? `${totalCreated} etiqueta(s) gerada(s) com sucesso!`
          : "Todos os agentes e equipamentos já possuem etiqueta.",
      );
      if (res.createdAssets && res.createdAssets.length > 0) {
        setQrOverrideAssets(res.createdAssets);
        setQrModalOpen(true);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar etiquetas faltantes.");
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const openCreate = () => {
    setEditing(null);
    setForm({
      clientId: clientId ?? "",
      siteId: siteId ?? null,
      assetTag: "",
      name: "",
      category: "Monitor",
      status: "Active",
      autoTicketOnExpiry: true,
    });
    setFormOpen(true);
  };

  const openEdit = (asset: Asset) => {
    setEditing(asset);
    setForm({
      clientId: asset.clientId,
      siteId: asset.siteId ?? null,
      assetTag: asset.assetTag,
      name: asset.name,
      category: asset.category,
      status: asset.status,
      manufacturer: asset.manufacturer ?? "",
      model: asset.model ?? "",
      serialNumber: asset.serialNumber ?? "",
      assignedToName: asset.assignedToName ?? "",
      assignedClientUserId: asset.assignedClientUserId ?? null,
      purchaseDate: asset.purchaseDate ?? null,
      purchaseCost: asset.purchaseCost ?? null,
      warrantyExpiresAt: asset.warrantyExpiresAt ? asset.warrantyExpiresAt.slice(0, 10) : "",
      expiresAt: asset.expiresAt ? asset.expiresAt.slice(0, 10) : "",
      alertDaysJson: asset.alertDaysJson ?? null,
      autoTicketOnExpiry: asset.autoTicketOnExpiry,
      agentId: asset.agentId ?? null,
      networkDeviceId: asset.networkDeviceId ?? null,
      notes: asset.notes ?? "",
      metadataJson: asset.metadataJson ?? null,
    });
    setFormOpen(true);
  };

  const handleSave = async () => {
    const resolvedClientId = clientId || form.clientId;
    if (!resolvedClientId) {
      toast.error("Selecione o cliente do ativo.");
      return;
    }
    if (!form.name.trim() || !form.assetTag.trim()) {
      toast.error("Informe o código (Tag) e o nome do ativo.");
      return;
    }
    const payload: UpsertAssetRequest = {
      ...form,
      clientId: resolvedClientId,
      siteId: siteId || form.siteId || null,
      warrantyExpiresAt: form.warrantyExpiresAt || null,
      expiresAt: form.expiresAt || null,
    };
    try {
      if (editing) {
        await updateAsset.mutateAsync({ id: editing.id, body: payload });
        toast.success("Ativo atualizado.");
      } else {
        await createAsset.mutateAsync(payload);
        toast.success("Ativo cadastrado.");
      }
      setFormOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar ativo.");
    }
  };

  const handleDelete = async (asset: Asset) => {
    try {
      await deleteAsset.mutateAsync(asset.id);
      toast.success(`Ativo ${asset.assetTag} removido.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao remover ativo.");
    }
  };

  const handleRotateQr = async (asset: Asset) => {
    try {
      await rotateQr.mutateAsync(asset.id);
      toast.success(`QR Code de ${asset.assetTag} rotacionado.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao rotacionar QR Code.");
    }
  };

  const columns: Column<Asset>[] = [
    {
      key: "select",
      header: "",
      render: (a) => (
        <input
          type="checkbox"
          aria-label={`Selecionar ${a.assetTag}`}
          checked={selectedIds.includes(a.id)}
          onChange={() => toggleSelect(a.id)}
          onClick={(e) => e.stopPropagation()}
        />
      ),
    },
    {
      key: "assetTag",
      header: "Tag / Ativo",
      render: (a) => (
        <div>
          <div className="font-mono text-xs font-semibold text-primary">{a.assetTag}</div>
          <div className="text-sm font-medium text-foreground">{a.name}</div>
          {(a.manufacturer || a.model) && (
            <div className="text-xs text-muted">
              {[a.manufacturer, a.model].filter(Boolean).join(" · ")}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "category",
      header: "Categoria / Origem",
      render: (a) => {
        const origin = a.origin ?? (a.agentId ? "agent" : a.networkDeviceId ? "network" : "manual");
        return (
          <div className="flex flex-wrap items-center gap-1">
            <Badge color="slate">
              {categoryOptions.find((c) => c.value === a.category)?.label ??
                CATEGORY_OPTIONS.find((c) => c.value === a.category)?.label ??
                a.category}
            </Badge>
            <Badge color={origin === "agent" ? "primary" : origin === "network" ? "accent" : "slate"}>
              {origin === "agent" ? "Agente" : origin === "network" ? "Rede" : "Manual"}
            </Badge>
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      render: (a) => (
        <Badge color={STATUS_COLOR[a.status]}>
          {STATUS_OPTIONS.find((s) => s.value === a.status)?.label ?? a.status}
        </Badge>
      ),
    },
    {
      key: "location",
      header: "Local / Responsável",
      render: (a) => (
        <div className="text-xs text-muted">
          <div>{a.siteName ?? "—"}</div>
          <div>{a.assignedToName ?? "—"}</div>
        </div>
      ),
    },
    {
      key: "expiry",
      header: "Vencimento / Garantia",
      render: (a) => {
        const badge = getExpiryBadge(a.expiresAt || a.warrantyExpiresAt);
        return badge ? (
          <Badge color={badge.color}>{badge.label}</Badge>
        ) : (
          <span className="text-xs text-muted">—</span>
        );
      },
    },
    {
      key: "actions",
      header: "",
      className: "text-right",
      render: (a) => (
        <div className="flex flex-wrap justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button
            size="sm"
            variant="ghost"
            title="Imprimir etiqueta QR"
            onClick={() => {
              setQrOverrideAssets(null);
              setSelectedIds([a.id]);
              setQrModalOpen(true);
            }}
          >
            <Icon name="qr_code_2" className="h-4 w-4" />
          </Button>
          {canEdit && (
            <>
              <Button size="sm" variant="ghost" title="Rotacionar QR Token" onClick={() => handleRotateQr(a)}>
                <Icon name="refresh" className="h-4 w-4" />
              </Button>
              <Button size="sm" variant="ghost" title="Editar" onClick={() => openEdit(a)}>
                <Icon name="edit" className="h-4 w-4" />
              </Button>
            </>
          )}
          {canDelete && (
            <Button size="sm" variant="ghost" title="Excluir" onClick={() => handleDelete(a)}>
              <Icon name="delete" className="h-4 w-4 text-danger" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const summary = summaryQuery.data;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Total de Ativos"
          value={summary?.totalAssets ?? assets.length}
          icon="inventory_2"
          onClick={() => setExpiringFilter(undefined)}
          active={expiringFilter === undefined}
        />
        <StatCard
          label="Vencidos"
          value={summary?.expired ?? 0}
          icon="warning"
          tone={(summary?.expired ?? 0) > 0 ? "warning" : "success"}
        />
        <StatCard
          label="Vencem em 7d"
          value={summary?.expiringIn7Days ?? 0}
          icon="schedule"
          tone={(summary?.expiringIn7Days ?? 0) > 0 ? "warning" : "primary"}
          onClick={() => setExpiringFilter(7)}
          active={expiringFilter === 7}
        />
        <StatCard
          label="Vencem em 30d"
          value={summary?.expiringIn30Days ?? 0}
          icon="event"
          tone="accent"
          onClick={() => setExpiringFilter(30)}
          active={expiringFilter === 30}
        />
      </div>

      {canCreate && clientId && (untaggedAgents > 0 || untaggedNetwork > 0) && (
        <Card className="border-primary/40 bg-primary/5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="space-y-0.5">
              <div className="text-sm font-semibold text-foreground">
                Ativos gerenciados sem etiqueta QR
              </div>
              <p className="text-xs text-muted">
                {untaggedAgents} agente(s) e {untaggedNetwork} equipamento(s) de rede ainda não
                possuem etiqueta vinculada neste cliente.
              </p>
            </div>
            <Button
              size="sm"
              variant="primary"
              loading={syncManaged.isPending}
              onClick={() => void handleSyncManaged()}
            >
              <Icon name="qr_code_2" className="h-4 w-4" />
              Gerar etiquetas agora
            </Button>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader
          title="Ativos (CMDB)"
          subtitle="Hardware não-gerenciado, licenças, domínios, SSL e garantias com QR Code."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setCategoriesModalOpen(true)}
              >
                <Icon name="tune" className="h-4 w-4" />
                Tipos de Ativos
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={printableAssets.length === 0}
                onClick={() => {
                  setQrOverrideAssets(null);
                  setQrModalOpen(true);
                }}
              >
                <Icon name="qr_code_2" className="h-4 w-4" />
                Etiquetas QR ({selectedIds.length > 0 ? selectedIds.length : assets.length})
              </Button>
              {canCreate && (
                <Button size="sm" variant="primary" onClick={openCreate}>
                  <Icon name="add" className="h-4 w-4" />
                  Novo Ativo
                </Button>
              )}
            </div>
          }
        />

        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "", label: "Todos" },
              { id: "manual", label: "Manuais" },
              { id: "agent", label: "Agentes" },
              { id: "network", label: "Rede" },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id || "all"}
              type="button"
              onClick={() => setOriginFilter(chip.id)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                originFilter === chip.id
                  ? "bg-primary text-white"
                  : "border border-border bg-surface-light text-muted hover:text-foreground"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <Input
            placeholder="Buscar por tag, nome ou serial..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            options={[{ value: "", label: "Todas as categorias" }, ...categoryOptions]}
          />
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "" | AssetStatus)}
            options={[{ value: "", label: "Todos os status" }, ...STATUS_OPTIONS]}
          />
        </div>

        {assetsQuery.isLoading ? (
          <Loading />
        ) : assetsQuery.isError ? (
          <ErrorDisplay message="Erro ao carregar ativos." onRetry={() => assetsQuery.refetch()} />
        ) : assets.length === 0 ? (
          <EmptyState
            icon="inventory_2"
            title="Nenhum ativo encontrado"
            description="Cadastre monitores, periféricos, licenças M365, domínios e garantias."
            action={canCreate ? { label: "Cadastrar primeiro ativo", onClick: openCreate } : undefined}
          />
        ) : (
          <DataTable data={assets} columns={columns} keyExtractor={(a) => a.id} />
        )}
      </Card>

      <QrLabelPrintModal
        open={qrModalOpen}
        onClose={() => {
          setQrModalOpen(false);
          setQrOverrideAssets(null);
        }}
        assets={printableAssets}
      />

      <AssetCategoriesModal
        open={categoriesModalOpen}
        onClose={() => setCategoriesModalOpen(false)}
        clientId={clientId}
      />

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Editar Ativo: ${editing.assetTag}` : "Novo Ativo (CMDB)"}
        maxWidth="max-w-2xl"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              onClick={handleSave}
              loading={createAsset.isPending || updateAsset.isPending}
            >
              Salvar Ativo
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {!clientId && (
            <Select
              label="Cliente"
              value={form.clientId}
              onChange={(e) => setForm((p) => ({ ...p, clientId: e.target.value, siteId: null }))}
              options={[
                { value: "", label: "Selecione o cliente..." },
                ...clients.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          )}
          <Input
            label="Tag / Patrimônio"
            value={form.assetTag}
            onChange={(e) => setForm((p) => ({ ...p, assetTag: e.target.value }))}
            placeholder="Ex.: MON-0042"
          />
          <Input
            label="Nome do Ativo"
            value={form.name}
            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
            placeholder="Ex.: Monitor Dell P2422H"
          />
          <Select
            label="Categoria"
            value={form.category}
            onChange={(e) => setForm((p) => ({ ...p, category: e.target.value as AssetCategory }))}
            options={categoryOptions}
          />
          <Select
            label="Status"
            value={form.status}
            onChange={(e) => setForm((p) => ({ ...p, status: e.target.value as AssetStatus }))}
            options={STATUS_OPTIONS}
          />
          {!siteId && sites.length > 0 && (
            <Select
              label="Site"
              value={form.siteId ?? ""}
              onChange={(e) => setForm((p) => ({ ...p, siteId: e.target.value || null }))}
              options={[
                { value: "", label: "Sem site específico" },
                ...sites.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          )}
          <Input
            label="Fabricante"
            value={form.manufacturer ?? ""}
            onChange={(e) => setForm((p) => ({ ...p, manufacturer: e.target.value }))}
          />
          <Input
            label="Modelo"
            value={form.model ?? ""}
            onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))}
          />
          <Input
            label="Número de Série"
            value={form.serialNumber ?? ""}
            onChange={(e) => setForm((p) => ({ ...p, serialNumber: e.target.value }))}
          />
          <Input
            label="Responsável"
            value={form.assignedToName ?? ""}
            onChange={(e) => setForm((p) => ({ ...p, assignedToName: e.target.value }))}
          />
          <Input
            label="Vencimento (Domínio/SSL/Licença)"
            type="date"
            value={form.expiresAt ?? ""}
            onChange={(e) => setForm((p) => ({ ...p, expiresAt: e.target.value }))}
          />
          <Input
            label="Garantia até"
            type="date"
            value={form.warrantyExpiresAt ?? ""}
            onChange={(e) => setForm((p) => ({ ...p, warrantyExpiresAt: e.target.value }))}
          />
          {(clientId || form.clientId) && (
            <div className="col-span-full">
              <SearchableSelect
                label="Vincular a Agente RMM (opcional 1:1)"
                placeholder="Sem agente vinculado"
                searchPlaceholder="Buscar por hostname..."
                value={form.agentId ?? ""}
                onChange={(val) => setForm((p) => ({ ...p, agentId: val || null }))}
                options={clientAgents.map((a) => ({
                  value: a.id,
                  label: a.displayName || a.hostname,
                  sublabel: a.hostname,
                }))}
              />
            </div>
          )}
          <label className="col-span-full flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={Boolean(form.autoTicketOnExpiry)}
              onChange={(e) => setForm((p) => ({ ...p, autoTicketOnExpiry: e.target.checked }))}
            />
            <span>Abrir chamado automático nos marcos de vencimento (60/30/15/7 dias)</span>
          </label>
        </div>
      </Modal>
    </div>
  );
}
