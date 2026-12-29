import { Button, Input, Select, TextArea } from "@/components/ui";
import { AppApprovalScopeType } from "@/api/types";
import type { SensorChannelCatalog, SensorChannelCatalogEntry, SensorTargetOs, SensorType } from "@/api";
import {
  SENSOR_TARGET_OS_OPTIONS,
  WINDOWS_ONLY_SENSOR_TYPES,
  sensorGuideExamples,
  sensorThresholdHint,
  SENSOR_TYPE_GUIDE,
  sensorTargetOsLabel,
} from "@/components/agents/sensorUtils";
import { FormSection, type FormErrors, type FormValues } from "./sensorFormTypes";

interface SensorGeneralTabProps {
  values: FormValues;
  errors: FormErrors;
  isScript: boolean;
  scopeNeedsClient: boolean;
  scopeOptions: Array<{ value: string; label: string }>;
  clientOptions: Array<{ value: string; label: string }>;
  siteOptions: Array<{ value: string; label: string }>;
  availableSensorTypeOptions: Array<{ value: SensorType; label: string; group?: string }>;
  catalog: SensorChannelCatalog | null | undefined;
  catalogChannels: SensorChannelCatalogEntry[];
  catalogLoading: boolean;
  catalogError: boolean;
  metricHint: string;
  metricNotice: string | null;
  setField: <K extends keyof FormValues>(key: K, value: FormValues[K]) => void;
  handleTypeChange: (sensorType: SensorType) => void;
  handleMetricChange: (channelKey: string) => void;
  onRetryCatalog: () => void;
}

export function SensorGeneralTab({
  values,
  errors,
  isScript,
  scopeNeedsClient,
  scopeOptions,
  clientOptions,
  siteOptions,
  availableSensorTypeOptions,
  catalog,
  catalogChannels,
  catalogLoading,
  catalogError,
  metricHint,
  metricNotice,
  setField,
  handleTypeChange,
  handleMetricChange,
  onRetryCatalog,
}: SensorGeneralTabProps) {
  const guide = SENSOR_TYPE_GUIDE[values.sensorType];
  const guideExamples = sensorGuideExamples(values.sensorType);
  const thresholdHint = sensorThresholdHint(values.sensorType);

  return (
    <div className="space-y-3">
      <FormSection title="Identificação">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Nome"
            value={values.name}
            onChange={(event) => setField("name", event.target.value)}
            error={errors.name}
            autoFocus
          />
          <Input
            label="Chave (opcional)"
            value={values.key}
            onChange={(event) => setField("key", event.target.value)}
            error={errors.key}
            hint="Gerada do nome quando vazia. Minúsculas, números, - e _."
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <TextArea
            label="Descrição (opcional)"
            value={values.description}
            rows={1}
            onChange={(event) => setField("description", event.target.value)}
          />
          <label className="flex h-10 items-center gap-2 whitespace-nowrap text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={values.isActive}
              onChange={(event) => setField("isActive", event.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            Sensor ativo
          </label>
        </div>
      </FormSection>

      <FormSection title="Escopo e Tipo">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Escopo"
            value={String(values.scopeType)}
            options={scopeOptions}
            onChange={(event) =>
              setField("scopeType", Number(event.target.value) as AppApprovalScopeType)
            }
            error={errors.scope}
          />
          <Select
            label="Tipo"
            value={values.sensorType}
            options={availableSensorTypeOptions}
            onChange={(event) => handleTypeChange(event.target.value as SensorType)}
            error={errors.sensorType}
          />
          {scopeNeedsClient ? (
            <Select
              label="Cliente"
              value={values.clientId}
              options={clientOptions}
              onChange={(event) => {
                setField("clientId", event.target.value);
                setField("siteId", "");
              }}
              error={errors.scope}
            />
          ) : null}
          {values.scopeType === AppApprovalScopeType.Site ? (
            <Select
              label="Site"
              value={values.siteId}
              options={siteOptions}
              onChange={(event) => setField("siteId", event.target.value)}
            />
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {!isScript ? (
            <Select
              label="Sistema Operacional Alvo"
              value={values.targetOs}
              options={[...SENSOR_TARGET_OS_OPTIONS]}
              onChange={(event) => {
                const nextOs = event.target.value as SensorTargetOs;
                setField("targetOs", nextOs);
                if (nextOs === "Linux" && WINDOWS_ONLY_SENSOR_TYPES.has(values.sensorType)) {
                  handleTypeChange("DiskSpace");
                }
              }}
            />
          ) : (
            <div className="space-y-1">
              <span className="block text-sm font-medium text-muted-foreground">
                Sistema Operacional Alvo
              </span>
              <p className="rounded-xl border border-border bg-surface-light px-3 py-2 text-xs text-foreground">
                {sensorTargetOsLabel(values.targetOs)} — configurável na aba <strong>Scripts</strong>
              </p>
            </div>
          )}

          <Input
            label={isScript ? "Alvo global (MDZ_TARGET opcional)" : "Alvo"}
            value={values.target}
            onChange={(event) => setField("target", event.target.value)}
            hint={isScript ? "Pode ser sobrescrito por SO na aba Scripts." : guide.targetHint}
          />
        </div>

        {!isScript ? (
          <div>
            {catalog ? (
              catalogChannels.length > 0 ? (
                <Select
                  label="Métrica monitorada"
                  value={values.monitoredChannel}
                  options={catalogChannels.map((channel) => ({
                    value: channel.key,
                    label: channel.label,
                  }))}
                  onChange={(event) => handleMetricChange(event.target.value)}
                  error={errors.monitoredChannel}
                  hint={metricHint}
                />
              ) : (
                <p className="rounded-lg border border-border bg-surface-light/60 px-3 py-2 text-xs text-muted">
                  Este tipo não tem métricas com limiar configurável: o valor exibido vem do coletor.
                </p>
              )
            ) : (
                  <div className="space-y-2">
                    <Select
                      label="Métrica monitorada"
                      value=""
                      options={[
                        {
                          value: "",
                          label: catalogLoading
                            ? "Carregando métricas..."
                            : "Catálogo de métricas indisponível",
                        },
                      ]}
                      disabled
                      error={errors.monitoredChannel}
                    />
                    {catalogLoading ? (
                      <p role="status" className="text-xs text-muted">
                        Carregando métricas disponíveis…
                      </p>
                    ) : catalogError ? (
                      <div
                        role="alert"
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 p-2 text-xs text-danger"
                      >
                        <span className="min-w-0 flex-1">
                          Não foi possível carregar as métricas monitoradas. O salvamento fica bloqueado até carregar o catálogo.
                        </span>
                        <Button type="button" size="sm" variant="secondary" onClick={onRetryCatalog}>
                          Tentar novamente
                        </Button>
                      </div>
                    ) : null}
                  </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted">
            Em sensores de Script, os scripts por SO ficam na aba <strong>Scripts</strong> e o esquema
            de campos (incluindo o campo padrão) na aba <strong>Campos</strong>.
          </p>
        )}

        <details
          className="rounded-lg border border-border bg-surface-light/60 px-3 py-2"
          data-testid="sensor-type-guide"
        >
          <summary className="cursor-pointer select-none text-xs font-medium text-muted-foreground hover:text-foreground">
            Guia rápido e exemplos de alvo ({guideExamples.length})
          </summary>
          <div className="mt-2.5 space-y-2 border-t border-border pt-2.5 text-xs">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                Alvo esperado
              </p>
              <p className="mt-0.5 text-muted-foreground">{guide.targetHint}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                Campos relacionados
              </p>
              <ul className="mt-1 flex flex-wrap gap-1">
                {guide.relatedFields.map((field) => (
                  <li
                    key={field}
                    className="rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground"
                  >
                    {field}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[11px] text-muted">{thresholdHint}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                Exemplos — clique para preencher o alvo
              </p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {guideExamples.map((example) => (
                  <button
                    key={example || "__padrao__"}
                    type="button"
                    onClick={() => setField("target", example)}
                    className="rounded-md border border-border bg-surface px-2 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
                    aria-label={`Usar exemplo de alvo ${example || "padrão"}`}
                  >
                    {example || "(vazio = padrão)"}
                  </button>
                ))}
              </div>
            </div>
            {guide.optionsExample ? (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                  Opções (optionsJson)
                </p>
                <code className="mt-0.5 block overflow-x-auto rounded border border-border bg-surface px-2 py-1 text-[11px] text-muted-foreground">
                  {guide.optionsExample}
                </code>
              </div>
            ) : null}
          </div>
        </details>

        {metricNotice ? (
          <p
            role="status"
            aria-live="polite"
            className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning"
          >
            {metricNotice}
          </p>
        ) : null}
      </FormSection>
    </div>
  );
}
