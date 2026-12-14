import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { Icon } from "@/components/ui";

export type ClientContextAction =
  | "open"
  | "maintenance-enable"
  | "maintenance-disable";

interface ClientContextMenuProps {
  position: { x: number; y: number };
  canManageMaintenance?: boolean;
  onAction: (action: ClientContextAction) => void;
  onClose: () => void;
}

export default function ClientContextMenu({
  position,
  canManageMaintenance = true,
  onAction,
  onClose,
}: ClientContextMenuProps) {
  const items: ContextMenuItem[] = [
    {
      key: "open",
      label: "Abrir cliente",
      icon: <Icon name="open_in_new" className="h-4 w-4" />,
      onClick: () => onAction("open"),
    },
    ...(canManageMaintenance
      ? [
          {
            key: "maintenance",
            label: "Modo de manutenção",
            icon: <Icon name="build" className="h-4 w-4" />,
            separatorBefore: true,
            children: [
              {
                key: "maintenance-enable",
                label: "Ativar para todos os agentes",
                icon: <Icon name="block" className="h-4 w-4" />,
                onClick: () => onAction("maintenance-enable"),
              },
              {
                key: "maintenance-disable",
                label: "Desativar para todos os agentes",
                icon: <Icon name="play_circle" className="h-4 w-4" />,
                onClick: () => onAction("maintenance-disable"),
              },
            ],
          } satisfies ContextMenuItem,
        ]
      : []),
  ];

  return <ContextMenu position={position} items={items} onClose={onClose} />;
}
