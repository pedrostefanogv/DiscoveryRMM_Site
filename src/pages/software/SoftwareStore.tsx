import { useState } from 'react';
import { Icon, Button, Card, PageHeader } from '@/components/ui';
import { CatalogTab } from './tabs/CatalogTab';
import { ApprovalsTab } from './tabs/ApprovalsTab';
import { AuditTab } from './tabs/AuditTab';

type StoreTab = 'catalog' | 'approvals' | 'audit';

export default function SoftwareStore() {
  const [tab, setTab] = useState<StoreTab>('catalog');

  return (
    <div className="space-y-4">
      <PageHeader
        title="Loja de Softwares"
        description="Catálogo de apps com aprovação por escopo e trilha de auditoria."
      />

      <div className="flex items-start gap-2 rounded-lg border border-border bg-surface-light px-3 py-2 text-xs text-muted-foreground">
        <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>
          As políticas e o catálogo da Loja (Winget / Chocolatey / pacotes Custom Windows) aplicam-se exclusivamente a endpoints Windows e não são entregues a agentes Linux.
        </span>
      </div>

      <Card>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={tab === 'catalog' ? 'primary' : 'ghost'}
            onClick={() => setTab('catalog')}
          >
            <Icon name="inventory_2" className="h-4 w-4" /> Catálogo
          </Button>
          <Button
            variant={tab === 'approvals' ? 'primary' : 'ghost'}
            onClick={() => setTab('approvals')}
          >
            <Icon name="verified_user" className="h-4 w-4" /> Aprovações
          </Button>
          <Button
            variant={tab === 'audit' ? 'primary' : 'ghost'}
            onClick={() => setTab('audit')}
          >
            <Icon name="assignment" className="h-4 w-4" /> Auditoria
          </Button>
        </div>
      </Card>

      {tab === 'catalog' && <CatalogTab />}
      {tab === 'approvals' && <ApprovalsTab />}
      {tab === 'audit' && <AuditTab />}
    </div>
  );
}
