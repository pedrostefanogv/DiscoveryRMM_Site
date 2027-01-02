import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Badge, Button, Icon, Input, Loading, Modal } from "@/components/ui";
import { useAuthorization } from "@/auth/authorization";
import {
  useAssetCategories,
  useCreateAssetCategory,
  useDeleteAssetCategory,
  useUpdateAssetCategory,
} from "@/hooks/useAssets";
import type { AssetCategoryRecord } from "@/api/assets";
import { ensureArray } from "@/utils/ensureArray";

interface AssetCategoriesModalProps {
  open: boolean;
  onClose: () => void;
  clientId?: string;
}

export function AssetCategoriesModal({ open, onClose, clientId }: AssetCategoriesModalProps) {
  const [editing, setEditing] = useState<AssetCategoryRecord | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [prefixInput, setPrefixInput] = useState("");
  const [iconInput, setIconInput] = useState("inventory_2");

  const { hasAnyPermission } = useAuthorization();
  const canEdit = hasAnyPermission(["Assets.Edit", "assets.*", "admin.*"]);
  const canDelete = hasAnyPermission(["Assets.Delete", "assets.*", "admin.*"]);

  const categoriesQuery = useAssetCategories(clientId, { enabled: open });
  const createCategory = useCreateAssetCategory();
  const updateCategory = useUpdateAssetCategory();
  const deleteCategory = useDeleteAssetCategory();

  const categories = useMemo(
    () =>
      [...ensureArray<AssetCategoryRecord>(categoriesQuery.data)].sort(
        (a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name),
      ),
    [categoriesQuery.data],
  );

  const resetForm = () => {
    setEditing(null);
    setKeyInput("");
    setNameInput("");
    setPrefixInput("");
    setIconInput("inventory_2");
  };

  const startEdit = (cat: AssetCategoryRecord) => {
    setEditing(cat);
    setKeyInput(cat.key);
    setNameInput(cat.name);
    setPrefixInput(cat.defaultPrefix);
    setIconInput(cat.icon || "inventory_2");
  };

  const handleSave = async () => {
    const cleanPrefix = prefixInput.trim().toUpperCase();
    if (!keyInput.trim() || !nameInput.trim() || !cleanPrefix) {
      toast.error("Preencha chave, nome e prefixo da etiqueta.");
      return;
    }
    if (!/^[A-Z0-9_-]{1,12}$/.test(cleanPrefix)) {
      toast.error("Prefixo deve conter 1–12 caracteres (A–Z, 0–9, _ ou -).");
      return;
    }
    try {
      if (editing) {
        await updateCategory.mutateAsync({
          id: editing.id,
          body: {
            clientId: editing.clientId ?? clientId ?? null,
            key: keyInput.trim(),
            name: nameInput.trim(),
            defaultPrefix: cleanPrefix,
            icon: iconInput.trim() || "inventory_2",
            isActive: editing.isActive,
            displayOrder: editing.displayOrder,
          },
        });
        toast.success(`Tipo "${nameInput.trim()}" atualizado.`);
      } else {
        await createCategory.mutateAsync({
          clientId: clientId ?? null,
          key: keyInput.trim(),
          name: nameInput.trim(),
          defaultPrefix: cleanPrefix,
          icon: iconInput.trim() || "inventory_2",
          isActive: true,
        });
        toast.success(`Tipo "${nameInput.trim()}" criado.`);
      }
      resetForm();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar tipo de ativo.");
    }
  };

  const handleToggleActive = async (cat: AssetCategoryRecord) => {
    try {
      await updateCategory.mutateAsync({
        id: cat.id,
        body: {
          clientId: cat.clientId ?? null,
          key: cat.key,
          name: cat.name,
          defaultPrefix: cat.defaultPrefix,
          icon: cat.icon ?? "inventory_2",
          isActive: !cat.isActive,
          displayOrder: cat.displayOrder,
        },
      });
      toast.success(cat.isActive ? "Tipo desativado." : "Tipo reativado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar status.");
    }
  };

  const handleDelete = async (cat: AssetCategoryRecord) => {
    if (cat.isSystem) {
      toast.error("Categorias padrão do sistema não podem ser excluídas (apenas desativadas).");
      return;
    }
    try {
      await deleteCategory.mutateAsync(cat.id);
      toast.success(`Tipo "${cat.name}" excluído.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir tipo.");
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        resetForm();
        onClose();
      }}
      title="Tipos de Ativos e Prefixos de Etiqueta"
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        {canEdit && (
          <div className="rounded-xl border border-border bg-surface-light/40 p-3 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-muted">
              {editing ? `Editar: ${editing.name}` : "Novo tipo customizado"}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <Input
                label="Chave"
                disabled={Boolean(editing?.isSystem)}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="Ex.: BALANCA"
              />
              <Input
                label="Nome"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Ex.: Balança Digital"
              />
              <Input
                label="Prefixo"
                value={prefixInput}
                onChange={(e) => setPrefixInput(e.target.value.toUpperCase())}
                placeholder="Ex.: BAL"
              />
              <Input
                label="Ícone"
                value={iconInput}
                onChange={(e) => setIconInput(e.target.value)}
                placeholder="inventory_2"
              />
            </div>
            <div className="flex justify-end gap-2">
              {editing && (
                <Button size="sm" variant="ghost" onClick={resetForm}>
                  Cancelar edição
                </Button>
              )}
              <Button
                size="sm"
                variant="primary"
                loading={createCategory.isPending || updateCategory.isPending}
                onClick={() => void handleSave()}
              >
                {editing ? "Salvar alterações" : "Adicionar tipo"}
              </Button>
            </div>
          </div>
        )}

        {categoriesQuery.isLoading ? (
          <Loading size="sm" message="Carregando categorias..." />
        ) : (
          <div className="max-h-80 overflow-y-auto divide-y divide-border rounded-xl border border-border">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Badge color="primary">
                    <span className="font-mono">{cat.defaultPrefix}</span>
                  </Badge>
                  <div className="min-w-0">
                    <div className="truncate font-medium text-foreground">{cat.name}</div>
                    <div className="font-mono text-[10px] text-muted">{cat.key}</div>
                  </div>
                  {cat.isSystem && <Badge color="slate">Padrão</Badge>}
                  {cat.clientId && <Badge color="accent">Custom</Badge>}
                  {!cat.isActive && <Badge color="warning">Inativo</Badge>}
                </div>

                {canEdit && (
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" title="Editar" onClick={() => startEdit(cat)}>
                      <Icon name="edit" className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      title={cat.isActive ? "Desativar" : "Reativar"}
                      onClick={() => void handleToggleActive(cat)}
                    >
                      <Icon name={cat.isActive ? "visibility" : "check_circle"} className="h-3.5 w-3.5" />
                    </Button>
                    {canDelete && !cat.isSystem && (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Excluir"
                        onClick={() => void handleDelete(cat)}
                      >
                        <Icon name="delete" className="h-3.5 w-3.5 text-danger" />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
