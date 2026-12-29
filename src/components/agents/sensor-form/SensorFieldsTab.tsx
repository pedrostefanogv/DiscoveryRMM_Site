import { Button, Icon, Input, Select, TextArea } from "@/components/ui";
import type { SensorChannelUnit, SensorFieldDataType } from "@/api";
import {
  SENSOR_DATA_TYPE_OPTIONS,
  SENSOR_UNIT_OPTIONS,
  type SensorChannelRow,
} from "@/components/agents/sensorUtils";
import { SCRIPT_EXIT_PRESETS } from "@/utils/sensorScriptValidation";
import { FormSection, type FormErrors, type FormValues } from "./sensorFormTypes";

interface SensorFieldsTabProps {
  values: FormValues;
  errors: FormErrors;
  channelRows: SensorChannelRow[];
  addChannelRow: () => void;
  removeChannelRow: (index: number) => void;
  updateChannelRow: <K extends keyof SensorChannelRow>(
    index: number,
    key: K,
    value: SensorChannelRow[K],
  ) => void;
  markPrimaryChannelRow: (index: number) => void;
  setField: <K extends keyof FormValues>(key: K, value: FormValues[K]) => void;
}

export function SensorFieldsTab({
  values,
  errors,
  channelRows,
  addChannelRow,
  removeChannelRow,
  updateChannelRow,
  markPrimaryChannelRow,
  setField,
}: SensorFieldsTabProps) {
  return (
    <div className="space-y-3">
      <FormSection title="Esquema de Campos Coletados">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <p className="text-xs text-muted-foreground">
              Somente os campos marcados com <strong>Gravar</strong> serão persistidos.
              Campos <strong>Texto/Data/Enum</strong> vão para <code>meta_json</code> (sem rollup).
            </p>
            <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={values.storeSamples}
                onChange={(event) => setField("storeSamples", event.target.checked)}
                className="h-3.5 w-3.5 rounded border-border accent-primary"
              />
              Armazenar histórico de amostras (desmarcar economiza disco/CPU)
            </label>
          </div>
          <Button type="button" size="sm" variant="secondary" onClick={addChannelRow}>
            <Icon name="add" className="h-4 w-4" />
            Adicionar campo
          </Button>
        </div>

        {channelRows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted">
            Nenhum campo declarado — adicione ao menos um campo ou escolha um template na aba Scripts.
          </p>
        ) : (
          <div className="space-y-2">
            <div className="hidden grid-cols-[1fr_1fr_0.9fr_1fr_auto_auto_auto_auto] gap-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-muted sm:grid">
              <span>Chave</span>
              <span>Rótulo</span>
              <span>Tipo</span>
              <span>Unidade</span>
              <span>Gravar</span>
              <span>Rollup</span>
              <span>Padrão</span>
              <span />
            </div>
            {channelRows.map((row, index) => {
              const isNumericOrBool = row.dataType === "Number" || row.dataType === "Boolean";
              return (
                <div
                  key={index}
                  className="grid items-center gap-2 rounded-lg border border-border bg-surface p-2 sm:grid-cols-[1fr_1fr_0.9fr_1fr_auto_auto_auto_auto] sm:border-0 sm:bg-transparent sm:p-0"
                >
                  <Input
                    aria-label={`Chave do canal ${index + 1}`}
                    placeholder="ex.: pasta_ok"
                    value={row.key}
                    onChange={(event) => updateChannelRow(index, "key", event.target.value)}
                  />
                  <Input
                    aria-label={`Rótulo do canal ${index + 1}`}
                    placeholder="ex.: Pasta acessível"
                    value={row.label}
                    onChange={(event) => updateChannelRow(index, "label", event.target.value)}
                  />
                  <Select
                    aria-label={`Tipo de dado do canal ${index + 1}`}
                    value={row.dataType}
                    options={SENSOR_DATA_TYPE_OPTIONS}
                    onChange={(event) => {
                      const nextType = event.target.value as SensorFieldDataType;
                      updateChannelRow(index, "dataType", nextType);
                      if (nextType !== "Number" && nextType !== "Boolean") {
                        updateChannelRow(index, "rollup", false);
                        if (row.isPrimary) updateChannelRow(index, "isPrimary", false);
                      }
                    }}
                  />
                  <Select
                    aria-label={`Unidade do canal ${index + 1}`}
                    value={row.unit}
                    disabled={!isNumericOrBool}
                    options={SENSOR_UNIT_OPTIONS}
                    onChange={(event) =>
                      updateChannelRow(index, "unit", event.target.value as SensorChannelUnit)
                    }
                  />
                  <label className="flex items-center justify-center gap-1 text-xs text-muted-foreground" title="Gravar este campo">
                    <input
                      type="checkbox"
                      checked={row.store}
                      aria-label={`Gravar campo ${index + 1}`}
                      onChange={(event) => updateChannelRow(index, "store", event.target.checked)}
                      className="h-4 w-4 rounded border-border accent-primary"
                    />
                    <span className="sm:hidden">Gravar</span>
                  </label>
                  <label className="flex items-center justify-center gap-1 text-xs text-muted-foreground" title="Agregar no rollup de 400 dias">
                    <input
                      type="checkbox"
                      checked={isNumericOrBool && row.rollup}
                      disabled={!isNumericOrBool || !row.store}
                      aria-label={`Rollup do campo ${index + 1}`}
                      onChange={(event) => updateChannelRow(index, "rollup", event.target.checked)}
                      className="h-4 w-4 rounded border-border accent-primary"
                    />
                    <span className="sm:hidden">Rollup</span>
                  </label>
                  <label className="flex items-center justify-center gap-1 text-xs text-muted-foreground" title="Campo alvo padrão (primário)">
                    <input
                      type="radio"
                      name="sensor-primary-channel"
                      checked={row.isPrimary}
                      disabled={!isNumericOrBool}
                      aria-label={`Canal ${index + 1} é o primário`}
                      onChange={() => markPrimaryChannelRow(index)}
                      className="h-4 w-4 accent-primary"
                    />
                    <span className="sm:hidden">Padrão</span>
                  </label>
                  <button
                    type="button"
                    aria-label={`Remover canal ${index + 1}`}
                    title="Remover campo"
                    onClick={() => removeChannelRow(index)}
                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-surface-hover hover:text-danger"
                  >
                    <Icon name="delete" className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {errors.channels ? (
          <p role="alert" className="text-xs text-danger">
            {errors.channels}
          </p>
        ) : null}
      </FormSection>

      <details
        className="rounded-lg border border-border bg-surface-light/40 px-3 py-2"
        open={Boolean(errors.extractorsJson || errors.exitCodeMapJson)}
      >
        <summary className="cursor-pointer select-none text-xs font-medium text-muted-foreground hover:text-foreground">
          Avançado / JSON (Extratores e mapa de exit codes)
        </summary>
        <div className="mt-3 space-y-3 border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted">Presets de exit code:</span>
            {SCRIPT_EXIT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setField("exitCodeMapJson", preset.json)}
                className="rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground hover:border-primary hover:text-foreground"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <TextArea
            label="Extratores (JSON)"
            value={values.extractorsJson}
            rows={4}
            onChange={(event) => setField("extractorsJson", event.target.value)}
            error={errors.extractorsJson}
            hint="Opcional quando o script emite MDZ_METRIC / MDZ_META."
          />
          <TextArea
            label="Mapa de exit codes (JSON)"
            value={values.exitCodeMapJson}
            rows={3}
            onChange={(event) => setField("exitCodeMapJson", event.target.value)}
            error={errors.exitCodeMapJson}
          />
        </div>
      </details>
    </div>
  );
}
