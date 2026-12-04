import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  Button,
  Card,
  CardHeader,
  ErrorDisplay,
  Icon,
  Loading,
  PageHeader,
  Select,
} from "@/components/ui";
import { useAllSites, useClients } from "@/hooks";
import { ApiError } from "@/api/client";
import {
  getClientConfig,
  getClientEffectiveConfig,
  getEntityAudit,
  getRecentAudit,
  getServerConfig,
  getSiteConfig,
  getSiteEffectiveConfig,
  patchClientConfig,
  patchServerConfig,
  patchSiteConfig,
} from "@/services/configurationApi";
import type { ConfigurationAuditEntry } from "@/api/types";
import {
  CIDR_PRESETS,
  EMPTY_POLICY,
  PORT_PRESETS,
  PROXY_MODE_ALLOWLIST,
  PROXY_MODE_OPEN,
  decideSaveAction,
  describeOrigin,
  describeOverwriteState,
  formatPorts,
  parsePolicy,
  parsePorts,
  serializePolicy,
  validatePolicy,
  type RemoteProxyEntry,
  type RemoteProxyPolicy,
} from "@/utils/remoteProxyPolicy";

type ScopeKind = "global" | "client" | "site";

/**
 * Tela de Destinos Permitidos do Proxy (allowlist do acesso remoto).
 *
 * Existe porque a allowlist só vivia no appsettings.json e NENHUMA tela a
 * escrevia: o default vazio bloqueava todo destino, e o operador só via
 * "allowlist vazia: acesso bloqueado para <ip>:<porta>" no console do proxy.
 *
 * Herança: Global → Cliente → Site. O escopo mais específico que definir a
 * política SUBSTITUI a de cima por inteiro (não há merge de listas) — o mesmo
 * contrato de AgentUpdatePolicy/AIIntegration. "Herdar" = não gravar nada neste
 * escopo.
 *
 * O cadastro GLOBAL nasce inerte (flag remoteProxyGlobalEntriesEnabled=false):
 * fica salvo e visível, mas só passa a valer quando liberado aqui.
 */
export default function RemoteProxyPolicySettings({ embedded = false }: { embedded?: boolean } = {}) {
  const clientsQuery = useClients();
  const sitesQuery = useAllSites();

  const [scope, setScope] = useState<ScopeKind>("global");
  const [clientId, setClientId] = useState("");
  const [siteId, setSiteId] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [policy, setPolicy] = useState<RemoteProxyPolicy>({ ...EMPTY_POLICY, entries: [] });
  const [globalEnabled, setGlobalEnabled] = useState(false);
  /** null = este escopo não define política (herda do nível acima). */
  const [ownsPolicy, setOwnsPolicy] = useState(true);
  /** True quando o escopo JÁ tinha política gravada (para evitar escrita inútil). */
  const [hasOwnPolicy, setHasOwnPolicy] = useState(false);
  /**
   * JSON da política como foi CARREGADA. Comparar com o estado atual é o que
   * distingue "não mexeu em nada" de "editou e quer gravar" — sem isso, mudar
   * só as opções avançadas num escopo que herda era descartado em silêncio.
   */
  const [loadedJson, setLoadedJson] = useState("");
  /**
   * Origem EFETIVA da política que está valendo neste escopo, vinda do
   * /effective (inheritance["RemoteProxyPolicyJson"]). É o que responde à
   * pergunta do operador: “este cliente está herdando ou sobrescrevendo?”.
   * null = ainda não carregado / endpoint indisponível.
   */
  const [effectiveSource, setEffectiveSource] = useState<number | null>(null);

  const [auditEntries, setAuditEntries] = useState<ConfigurationAuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const clientOptions = useMemo(
    () => [
      { value: "", label: "Selecione um cliente" },
      ...((clientsQuery.data ?? []).map((c) => ({ value: c.id, label: c.name }))),
    ],
    [clientsQuery.data],
  );

  const siteOptions = useMemo(() => {
    const all = sitesQuery.data ?? [];
    const filtered = clientId ? all.filter((s) => s.clientId === clientId) : all;
    return [
      { value: "", label: "Selecione um site" },
      ...filtered.map((s) => ({ value: s.id, label: s.name })),
    ];
  }, [sitesQuery.data, clientId]);

  const scopeReady =
    scope === "global" || (scope === "client" && !!clientId) || (scope === "site" && !!siteId);

  /**
   * Guarda de sequência das cargas.
   *
   * Trocar de cliente/site dispara uma nova carga enquanto a anterior pode
   * ainda estar em voo (são 2 requisições: config + effective). Sem esta
   * guarda, a resposta ANTIGA que chega por último sobrescreve o estado do
   * escopo NOVO — a tela passa a exibir a origem e o estado de herança de
   * OUTRO cliente, que é pior do que não exibir nada.
   */
  const loadSeqRef = useRef(0);

  /** Busca a origem efetiva (Global/Cliente/Site) para o escopo atual. */
  const fetchEffectiveSource = useCallback(
    async (kind: "client" | "site", id: string): Promise<number | null> => {
      try {
        const effective =
          kind === "client"
            ? await getClientEffectiveConfig(id)
            : await getSiteEffectiveConfig(id);
        return effective.inheritance?.remoteProxyPolicyJson ?? null;
      } catch {
        // Informativo: sem o /effective a tela ainda mostra o estado local.
        // Devolver null faz o selo dizer "origem não informada" em vez de
        // afirmar uma origem que não foi verificada.
        return null;
      }
    },
    [],
  );

  const loadPolicy = useCallback(async () => {
    // Zera a origem ANTES de qualquer await: enquanto a nova carga não chega,
    // o selo não pode continuar exibindo a origem do escopo anterior.
    setEffectiveSource(null);

    if (!scopeReady) {
      setLoading(false);
      return;
    }

    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      if (scope === "global") {
        const server = await getServerConfig();
        if (seq !== loadSeqRef.current) return;
        setPolicy(parsePolicy(server.remoteProxyPolicyJson));
        setGlobalEnabled(server.remoteProxyGlobalEntriesEnabled === true);
        // O escopo global é a raiz da cascata: a política em vigor é a dele.
        setEffectiveSource(2);
        setOwnsPolicy(true);
        setHasOwnPolicy(true);
        setLoadedJson(serializePolicy(parsePolicy(server.remoteProxyPolicyJson)));
      } else {
        const config =
          scope === "client"
            ? await getClientConfig(clientId)
            : await getSiteConfig(siteId);
        if (seq !== loadSeqRef.current) return;

        const raw = config.remoteProxyPolicyJson ?? null;
        const owns = raw !== null && raw !== undefined && raw !== "";
        setOwnsPolicy(owns);
        setHasOwnPolicy(owns);
        setLoadedJson(owns ? serializePolicy(parsePolicy(raw)) : "");
        setPolicy(raw ? parsePolicy(raw) : { ...EMPTY_POLICY, entries: [] });

        const source = await fetchEffectiveSource(scope, scope === "client" ? clientId : siteId);
        if (seq !== loadSeqRef.current) return;
        setEffectiveSource(source);
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return;

      // 404 = este cliente/site ainda NÃO tem linha de configuração própria.
      // Isso é o estado NORMAL de quem nunca foi configurado (tudo herda do
      // nível acima), não um erro: sem este tratamento a tela morria em
      // "Client config for <guid> not found" ao abrir um cliente novo.
      if (err instanceof ApiError && err.status === 404 && scope !== "global") {
        setOwnsPolicy(false);
        setHasOwnPolicy(false);
        setLoadedJson("");
        setPolicy({ ...EMPTY_POLICY, entries: [] });

        // Sem linha própria = herda. O /effective ainda diz se essa herança
        // vem do CLIENTE ou do GLOBAL — sem isso o operador não sabe de onde
        // a política realmente vem.
        const source = await fetchEffectiveSource(scope, scope === "client" ? clientId : siteId);
        if (seq !== loadSeqRef.current) return;
        setEffectiveSource(source);
      } else {
        setError(err instanceof Error ? err.message : "Falha ao carregar a política de proxy.");
      }
    } finally {
      // Só a carga mais recente pode encerrar o "carregando": uma resposta
      // antiga não pode esconder o spinner da carga que ainda está em curso.
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [scope, scopeReady, clientId, siteId, fetchEffectiveSource]);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  const loadAudit = useCallback(async () => {
    if (!scopeReady) return;
    setAuditLoading(true);
    try {
      const entityType = scope === "global" ? "Server" : scope === "client" ? "Client" : "Site";
      const entityId = scope === "global" ? "" : scope === "client" ? clientId : siteId;
      const entries = entityId
        ? await getEntityAudit(entityType, entityId, 50)
        : await getRecentAudit(30, 200);
      // O backend grava o fieldName EXATAMENTE como veio no corpo do PATCH, e o
      // cliente envia camelCase (raw Dictionary<string, object> no controller).
      // Comparar só com PascalCase deixaria o histórico vazio.
      const relevant = new Set([
        "remoteproxypolicyjson",
        "remoteproxyglobalentriesenabled",
      ]);
      setAuditEntries(
        entries.filter((entry) => relevant.has((entry.fieldName ?? "").toLowerCase())),
      );
    } catch {
      // Auditoria é informativa: falha aqui não deve quebrar a tela.
      setAuditEntries([]);
    } finally {
      setAuditLoading(false);
    }
  }, [scope, scopeReady, clientId, siteId]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const updateEntry = (index: number, patch: Partial<RemoteProxyEntry>) => {
    setPolicy((current) => ({
      ...current,
      entries: current.entries.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)),
    }));
  };

  const addEntry = (cidr = "", note = "") => {
    setPolicy((current) => ({
      ...current,
      entries: [...current.entries, { cidr, ports: [], note }],
    }));
  };

  const removeEntry = (index: number) => {
    setPolicy((current) => ({
      ...current,
      entries: current.entries.filter((_, i) => i !== index),
    }));
  };

  const handleSave = async () => {
    const issues = validatePolicy(policy);
    if (issues.length) {
      toast.error(issues[0].message);
      return;
    }

    setSaving(true);
    try {
      const json = serializePolicy(policy);

      if (scope === "global") {
        await patchServerConfig({
          remoteProxyPolicyJson: json,
          remoteProxyGlobalEntriesEnabled: globalEnabled,
        });
      } else {
        const action = decideSaveAction({ ownsPolicy, hasOwnPolicy, isPolicyDirty });

        if (action === "skip") {
          // Herdava, mantém "herdar" e nada foi editado: gravar criaria uma
          // linha vazia + auditoria de uma mudança que não muda nada.
          toast.success("Nada a salvar: este nível continua herdando.");
          return;
        }

        // "persist" grava a política; "clear" grava null (volta a herdar).
        const payload = { remoteProxyPolicyJson: action === "persist" ? json : null };

        if (scope === "client") {
          await patchClientConfig(clientId, payload);
        } else {
          await patchSiteConfig(siteId, payload);
        }

        // Gravar implica passar a definir a política neste nível.
        if (action === "persist") {
          setOwnsPolicy(true);
          setHasOwnPolicy(true);
        }
      }

      toast.success("Destinos do proxy salvos.");
      await loadPolicy();
      await loadAudit();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao salvar.");
    } finally {
      setSaving(false);
    }
  };

  const isOpen = policy.mode === PROXY_MODE_OPEN;

  /**
   * Houve edição real em relação ao que foi carregado?
   *
   * Compara o JSON normalizado (não o objeto): o serialize ordena portas e omite
   * campos vazios, então uma simples troca de ordem não conta como edição.
   */
  const isPolicyDirty = useMemo(
    () => serializePolicy(policy) !== loadedJson,
    [policy, loadedJson],
  );

  /** Origem efetiva da política (Global → Cliente → Site) para o selo de herança. */
  const origin = useMemo(() => describeOrigin(effectiveSource), [effectiveSource]);

  /**
   * Estado de sobrescrita x herança DESTE escopo. No global não há nível acima,
   * então o conceito não se aplica e o card nem é renderizado.
   */
  const overwriteState = useMemo(
    () => describeOverwriteState({ ownsPolicy, hasOwnPolicy, isDirty: isPolicyDirty }),
    [ownsPolicy, hasOwnPolicy, isPolicyDirty],
  );

  return (
    <div className="space-y-6">
      {!embedded && (
        <PageHeader
          title="Destinos Permitidos do Proxy"
          description="Controla quais endereços o túnel TCP/HTTP do acesso remoto pode alcançar. Herança: Global → Cliente → Site."
        />
      )}

      <Card>
        <CardHeader
          title="Escopo"
          subtitle="A política do escopo mais específico substitui a do nível acima por inteiro."
        />
        <div className="grid gap-4 p-4 sm:grid-cols-3">
          <Select
            label="Nível"
            value={scope}
            onChange={(e) => setScope(e.target.value as ScopeKind)}
            options={[
              { value: "global", label: "Global (toda a frota)" },
              { value: "client", label: "Cliente" },
              { value: "site", label: "Site" },
            ]}
          />
          {scope === "client" && (
            <Select
              label="Cliente"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              options={clientOptions}
            />
          )}
          {scope === "site" && (
            <>
              <Select
                label="Cliente"
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value);
                  setSiteId("");
                }}
                options={clientOptions}
              />
              <Select
                label="Site"
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
                options={siteOptions}
              />
            </>
          )}
        </div>
      </Card>

      {loading && <Loading />}
      {error && <ErrorDisplay message={error} />}

      {!loading && !error && !scopeReady && (
        <Card>
          <p className="p-4 text-sm text-muted-foreground">
            Selecione o {scope === "client" ? "cliente" : "site"} para editar a política.
          </p>
        </Card>
      )}

      {!loading && !error && scopeReady && (
        <>
          <Card>
            <CardHeader
              title="Modo"
              subtitle="Somente destinos pré-aprovados é o padrão seguro."
            />
            <div className="space-y-3 p-4">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="radio"
                  className="mt-1"
                  checked={!isOpen}
                  onChange={() =>
                    setPolicy((c) => ({ ...c, mode: PROXY_MODE_ALLOWLIST }))
                  }
                />
                <span>
                  <span className="block text-sm font-medium">Somente destinos pré-aprovados</span>
                  <span className="block text-xs text-muted-foreground">
                    O agent recusa qualquer destino fora da lista. Recomendado.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="radio"
                  className="mt-1"
                  checked={isOpen}
                  onChange={() => setPolicy((c) => ({ ...c, mode: PROXY_MODE_OPEN }))}
                />
                <span>
                  <span className="block text-sm font-medium">Liberar acesso geral</span>
                  <span className="block text-xs text-muted-foreground">
                    Qualquer IP roteável passa a ser alcançável a partir do endpoint.
                  </span>
                </span>
              </label>

              {isOpen && (
                <div className="rounded border border-danger/40 bg-danger/10 p-3 text-xs text-danger">
                  <strong>Atenção:</strong> este proxy executa DENTRO do computador do
                  cliente. Liberar o acesso geral transforma o RMM num caminho para a rede
                  interna de todos os clientes. Continuam bloqueados, sempre, os endereços
                  de link-local, multicast e metadados de nuvem (169.254.x.x / IMDS).
                </div>
              )}
            </div>
          </Card>

          {scope === "global" && (
            <Card>
              <CardHeader
                title="Destinos globais"
                subtitle="Nasce desligado: o cadastro global fica pronto, mas inerte, até ser liberado."
              />
              <label className="flex cursor-pointer items-start gap-3 p-4">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={globalEnabled}
                  onChange={(e) => setGlobalEnabled(e.target.checked)}
                />
                <span>
                  <span className="block text-sm font-medium">
                    Usar os destinos globais desta tela
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Desligado, os destinos abaixo ficam salvos mas são ignorados. Destinos
                    cadastrados em cliente e site continuam valendo normalmente.
                  </span>
                </span>
              </label>
            </Card>
          )}

          {scope !== "global" && (
            <Card>
              <CardHeader
                title="Herança"
                subtitle="Definir aqui substitui a política do nível acima por inteiro."
              />

              {/*
                Selo de origem efetiva. O checkbox sozinho não respondia à
                pergunta que o operador realmente faz ao abrir a tela — "este
                cliente está herdando ou sobrescrevendo, e herdando DE QUEM?" —
                porque ele mostra apenas a intenção local, não o que a cascata
                Global → Cliente → Site resolveu de fato.
              */}
              <div className="mx-4 mt-4 rounded border border-border bg-surface p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      overwriteState.overwriting
                        ? "bg-warning/15 text-warning"
                        : "bg-info/15 text-info"
                    }`}
                  >
                    <Icon
                      name={overwriteState.overwriting ? "edit" : "arrow_downward"}
                      className="h-3.5 w-3.5"
                      aria-hidden="true"
                    />
                    {overwriteState.label}
                  </span>
                </div>

                <p className="mt-2 text-xs text-muted-foreground">
                  {overwriteState.detail}
                </p>

                <dl className="mt-3 grid gap-1 text-xs sm:grid-cols-[auto_1fr] sm:gap-x-3">
                  <dt className="text-muted-foreground">Origem em vigor</dt>
                  <dd className="font-medium">{origin.label}</dd>
                </dl>

                <p className="mt-1 text-xs text-muted-foreground">{origin.detail}</p>
              </div>

              <label className="flex cursor-pointer items-start gap-3 p-4">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={ownsPolicy}
                  onChange={(e) => setOwnsPolicy(e.target.checked)}
                />
                <span>
                  <span className="block text-sm font-medium">Definir política neste nível</span>
                  <span className="block text-xs text-muted-foreground">
                    Desmarcado, este {scope === "client" ? "cliente" : "site"} herda a
                    política do nível superior. Marcado, ele passa a sobrescrever —
                    e os destinos cadastrados acima deixam de valer aqui.
                  </span>
                </span>
              </label>
            </Card>
          )}

          <Card>
            <CardHeader
              title="Destinos pré-aprovados"
              subtitle="CIDR ou IP avulso."
            />
            <div className="mx-4 mb-3 rounded border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
              As portas são aplicadas à <strong>sessão inteira</strong>, não só ao destino em
              que foram digitadas: o agent mantém um único conjunto de portas. Se você
              declarar <code>8006</code> em qualquer destino, <em>somente</em> 8006 será
              permitida em todos eles. Deixar todas as portas vazias libera qualquer porta.
            </div>
            <div className="space-y-3 p-4">
              {policy.entries.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  Nenhum destino cadastrado. Com o modo "somente pré-aprovados", nenhum
                  acesso é permitido.
                </p>
              )}

              {policy.entries.map((entry, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-[2fr_1fr_2fr_auto]">
                  <input
                    className="rounded border border-border bg-surface px-2 py-1.5 text-sm"
                    placeholder="192.168.10.0/24"
                    value={entry.cidr}
                    onChange={(e) => updateEntry(index, { cidr: e.target.value })}
                  />
                  <input
                    className="rounded border border-border bg-surface px-2 py-1.5 text-sm"
                    placeholder="8006, 22"
                    value={formatPorts(entry.ports)}
                    onChange={(e) => {
                      const { ports } = parsePorts(e.target.value);
                      updateEntry(index, { ports });
                    }}
                  />
                  <input
                    className="rounded border border-border bg-surface px-2 py-1.5 text-sm"
                    placeholder="Observação (opcional)"
                    value={entry.note ?? ""}
                    onChange={(e) => updateEntry(index, { note: e.target.value })}
                  />
                  <Button variant="ghost" onClick={() => removeEntry(index)} title="Remover">
                    <Icon name="delete" />
                  </Button>
                </div>
              ))}

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Button variant="secondary" onClick={() => addEntry()}>
                  Adicionar destino
                </Button>
                <span className="text-xs text-muted-foreground">Atalhos:</span>
                {CIDR_PRESETS.map((preset) => (
                  <Button
                    key={preset.cidr}
                    variant="ghost"
                    onClick={() => addEntry(preset.cidr, preset.note)}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Opções avançadas"
              subtitle="Portas globais, loopback e certificado TLS."
            />
            <div className="space-y-4 p-4">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={policy.insecureSkipVerify}
                  onChange={(e) =>
                    setPolicy((c) => ({ ...c, insecureSkipVerify: e.target.checked }))
                  }
                />
                <span>
                  <span className="block text-sm font-medium">
                    Aceitar certificado autoassinado (HTTPS)
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Necessário para Proxmox, iDRAC/iLO, switches e impressoras que servem
                    HTTPS com certificado próprio. Sem isto, o proxy falha com
                    "certificate signed by unknown authority".
                  </span>
                </span>
              </label>

              {policy.insecureSkipVerify && (
                <div className="rounded border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
                  <strong>Atenção:</strong> a validação do certificado é desligada nas
                  conexões deste proxy. O tráfego continua cifrado, mas deixa de ser
                  possível detectar interceptação na rede local. Prefira instalar o
                  certificado da autoridade interna no endpoint quando for viável.
                </div>
              )}

              <div>
                <label className="block text-sm font-medium">Portas permitidas (todas as sessões)</label>
                <input
                  className="mt-1 w-full rounded border border-border bg-surface px-2 py-1.5 text-sm"
                  placeholder="Vazio = todas as portas"
                  value={formatPorts(policy.allowedPorts)}
                  onChange={(e) => {
                    const { ports } = parsePorts(e.target.value);
                    setPolicy((c) => ({ ...c, allowedPorts: ports }));
                  }}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Somadas às portas declaradas nos destinos acima. Vazio em ambos = qualquer
                  porta.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {PORT_PRESETS.map((preset) => (
                    <Button
                      key={preset.port}
                      variant="ghost"
                      onClick={() =>
                        setPolicy((c) => ({
                          ...c,
                          allowedPorts: [...new Set([...c.allowedPorts, preset.port])].sort(
                            (a, b) => a - b,
                          ),
                        }))
                      }
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={policy.allowLoopback}
                  onChange={(e) =>
                    setPolicy((c) => ({ ...c, allowLoopback: e.target.checked }))
                  }
                />
                <span>
                  <span className="block text-sm font-medium">Permitir loopback</span>
                  <span className="block text-xs text-muted-foreground">
                    Necessário para alcançar 127.0.0.1/localhost no próprio endpoint — e
                    mesmo assim o endereço precisa constar na lista acima.
                  </span>
                </span>
              </label>
            </div>
          </Card>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => void loadPolicy()} disabled={saving}>
              Descartar alterações
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving ? "Salvando…" : "Salvar"}
            </Button>
          </div>

          <Card>
            <CardHeader
              title="Histórico de alterações"
              subtitle="Quem alterou a política, quando e de que valor para qual."
            />
            <div className="p-4">
              {auditLoading && <Loading />}
              {!auditLoading && auditEntries.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  Nenhuma alteração registrada para este escopo.
                </p>
              )}
              {!auditLoading && auditEntries.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-muted-foreground">
                        <th className="py-1 pr-3">Quando</th>
                        <th className="py-1 pr-3">Campo</th>
                        <th className="py-1 pr-3">Por</th>
                        <th className="py-1">Novo valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditEntries.map((entry) => (
                        <tr key={entry.id} className="border-t border-border">
                          <td className="py-1 pr-3">
                            {new Date(entry.changedAt).toLocaleString()}
                          </td>
                          <td className="py-1 pr-3">{entry.fieldName}</td>
                          <td className="py-1 pr-3">{entry.changedBy ?? "—"}</td>
                          <td className="max-w-md truncate py-1 font-mono">
                            {entry.newValue ?? "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
