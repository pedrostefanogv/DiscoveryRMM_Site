import { Input, Select, TextArea } from "@/components/ui";
import type { SensorChannelUnit, SensorComparison } from "@/api";
import {
  DEFAULT_SUSTAIN_SAMPLES,
  MAX_SUSTAIN_SAMPLES,
  MIN_SUSTAIN_SAMPLES,
  SENSOR_COMPARISON_OPTIONS,
  SENSOR_UNIT_LABELS,
  SENSOR_UNIT_OPTIONS,
  describeSustainSamples,
} from "@/components/agents/sensorUtils";
import {
  FormSection,
  MIN_FAILS_BEFORE_ALERT,
  MAX_FAILS_BEFORE_ALERT,
  MIN_TIMEOUT_SECONDS,
  MAX_TIMEOUT_SECONDS,
  type FormErrors,
  type FormValues,
} from "./sensorFormTypes";

interface SensorThresholdsTabProps {
  values: FormValues;
  errors: FormErrors;
  isScript: boolean;
  catalogLoaded: boolean;
  thresholdsAvailable: boolean;
  effectiveThresholdUnit: SensorChannelUnit;
  setField: <K extends keyof FormValues>(key: K, value: FormValues[K]) => void;
}

export function SensorThresholdsTab({
  values,
  errors,
  isScript,
  catalogLoaded,
  thresholdsAvailable,
  effectiveThresholdUnit,
  setField,
}: SensorThresholdsTabProps) {
  return (
    <div className="space-y-3">
      <FormSection title="Limiares">
        {!thresholdsAvailable ? (
          <p className="text-xs text-muted">
            {catalogLoaded
              ? "Este tipo não tem métrica com limiar configurável: o status vem do estado coletado (ex.: serviço em execução)."
              : "Carregando o catálogo de métricas para definir os limiares..."}
          </p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-4">
              <Select
                label="Direção"
                value={values.comparison}
                options={SENSOR_COMPARISON_OPTIONS}
                onChange={(event) =>
                  setField("comparison", event.target.value as SensorComparison)
                }
              />
              <Input
                label="Atenção"
                type="number"
                step="any"
                value={values.warningThreshold}
                onChange={(event) => setField("warningThreshold", event.target.value)}
                error={errors.warningThreshold}
              />
              <Input
                label="Crítico"
                type="number"
                step="any"
                value={values.criticalThreshold}
                onChange={(event) => setField("criticalThreshold", event.target.value)}
                error={errors.criticalThreshold}
              />
              {isScript ? (
                <Select
                  label="Unidade dos limiares"
                  value={values.thresholdUnit}
                  options={SENSOR_UNIT_OPTIONS}
                  onChange={(event) =>
                    setField("thresholdUnit", event.target.value as SensorChannelUnit)
                  }
                />
              ) : (
                <div className="space-y-1">
                  <span className="block text-sm font-medium text-muted-foreground">Unidade</span>
                  <p
                    aria-label="Unidade dos limiares"
                    data-testid="threshold-unit"
                    className="rounded-xl border border-border bg-surface-light px-3 py-2 text-sm text-foreground"
                  >
                    {SENSOR_UNIT_LABELS[effectiveThresholdUnit]}
                  </p>
                </div>
              )}
            </div>
            <p className="text-xs text-muted">
              {values.comparison === "LowerIsWorse"
                ? "Quanto menor, pior: atenção deve ser MAIOR que o crítico (espaço livre, uptime)."
                : "Quanto maior, pior: atenção deve ser MENOR que o crítico (CPU, latência)."}
            </p>
          </>
        )}
      </FormSection>

      <FormSection title="Coleta e Estabilidade">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Intervalo (segundos)"
            type="number"
            min={0}
            value={values.intervalSeconds}
            onChange={(event) => setField("intervalSeconds", event.target.value)}
            error={errors.intervalSeconds}
            hint="0 = herdar o intervalo padrão do agente."
          />
          <Input
            label="Timeout (segundos)"
            type="number"
            min={MIN_TIMEOUT_SECONDS}
            max={MAX_TIMEOUT_SECONDS}
            value={values.timeoutSeconds}
            onChange={(event) => setField("timeoutSeconds", event.target.value)}
            error={errors.timeoutSeconds}
          />
          <Input
            label="Falhas antes de alertar"
            type="number"
            min={MIN_FAILS_BEFORE_ALERT}
            max={MAX_FAILS_BEFORE_ALERT}
            value={values.failsBeforeAlert}
            onChange={(event) => setField("failsBeforeAlert", event.target.value)}
            error={errors.failsBeforeAlert}
            hint="Amostras consecutivas falhando antes de abrir alerta."
          />
          <Input
            label="Amostras para agravar (histerese)"
            type="number"
            min={MIN_SUSTAIN_SAMPLES}
            max={MAX_SUSTAIN_SAMPLES}
            value={values.sustainSamples}
            onChange={(event) => setField("sustainSamples", event.target.value)}
            error={errors.sustainSamples}
            hint={describeSustainSamples(
              Number(values.sustainSamples.trim() || DEFAULT_SUSTAIN_SAMPLES),
            )}
          />
        </div>

        {!isScript ? (
          <label className="inline-flex items-center gap-2 pt-1 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={values.storeSamples}
              onChange={(event) => setField("storeSamples", event.target.checked)}
              className="h-3.5 w-3.5 rounded border-border accent-primary"
            />
            Armazenar histórico de amostras (7 dias raw / 400 dias rollup)
          </label>
        ) : null}

        {values.sensorType === "Service" ? (
          <div className="space-y-1 border-t border-border pt-2">
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={values.restartIfStopped}
                onChange={(event) => setField("restartIfStopped", event.target.checked)}
                className="h-4 w-4 rounded border-border accent-primary"
              />
              Reiniciar se parado
            </label>
            <p className="pl-6 text-[11px] text-muted">
              Tenta reiniciar o serviço automaticamente quando estiver parado.
            </p>
          </div>
        ) : null}

        {values.sensorType === "HttpProbe" ? (
          <div className="space-y-2 border-t border-border pt-2">
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={values.httpInsecureSkipVerify}
                  onChange={(event) =>
                    setField("httpInsecureSkipVerify", event.target.checked)
                  }
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                Ignorar erros TLS
              </label>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={values.httpFollowRedirects}
                  onChange={(event) =>
                    setField("httpFollowRedirects", event.target.checked)
                  }
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                Seguir redirecionamentos
              </label>
            </div>
            <Input
              label="Texto esperado no corpo (opcional)"
              value={values.httpExpectedBodyContains}
              onChange={(event) =>
                setField("httpExpectedBodyContains", event.target.value)
              }
              placeholder="Ex.: ok"
            />
            <TextArea
              label="Cabeçalhos HTTP (JSON opcional)"
              value={values.httpHeadersJson}
              onChange={(event) => setField("httpHeadersJson", event.target.value)}
              error={errors.httpHeadersJson}
              placeholder={'{"Authorization": "Bearer ..."}'}
              rows={2}
            />
          </div>
        ) : null}
      </FormSection>
    </div>
  );
}
