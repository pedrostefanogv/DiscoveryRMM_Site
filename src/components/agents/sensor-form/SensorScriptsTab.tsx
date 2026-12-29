import { useState } from "react";
import { Button, Icon, Input, Select, TextArea } from "@/components/ui";
import type { SensorTargetOs } from "@/api";
import { SENSOR_SCRIPT_TEMPLATES, type SensorScriptTemplate } from "./sensorTemplates";
import { FormSection, type CaptureOutputMode, type FormErrors, type FormValues } from "./sensorFormTypes";

interface SensorScriptsTabProps {
  values: FormValues;
  errors: FormErrors;
  canUseInlineScript: boolean;
  windowsScriptOptions: Array<{ value: string; label: string }>;
  linuxScriptOptions: Array<{ value: string; label: string }>;
  isSharedPythonScript: boolean;
  setField: <K extends keyof FormValues>(key: K, value: FormValues[K]) => void;
  onApplyTemplate: (template: SensorScriptTemplate) => void;
  onOpenFullEditor: () => void;
}

export function SensorScriptsTab({
  values,
  errors,
  canUseInlineScript,
  windowsScriptOptions,
  linuxScriptOptions,
  isSharedPythonScript,
  setField,
  onApplyTemplate,
  onOpenFullEditor,
}: SensorScriptsTabProps) {
  const [osTab, setOsTab] = useState<"Windows" | "Linux">(
    values.targetOs === "Linux" ? "Linux" : "Windows",
  );

  const showWindows = values.targetOs === "Windows" || values.targetOs === "All";
  const showLinux = values.targetOs === "Linux" || values.targetOs === "All";
  const activeOs: "Windows" | "Linux" =
    values.targetOs === "Windows"
      ? "Windows"
      : values.targetOs === "Linux"
        ? "Linux"
        : osTab;

  const winReady =
    values.windowsScriptMode === "inline"
      ? Boolean(values.windowsInlineContent.trim())
      : Boolean(values.scriptId.trim());
  const linReady =
    values.linuxScriptMode === "inline"
      ? Boolean(values.linuxInlineContent.trim())
      : Boolean(values.linuxScriptId.trim()) ||
        (values.targetOs === "All" && values.windowsScriptMode === "catalog" && isSharedPythonScript);

  const handleOsChange = (nextOs: SensorTargetOs) => {
    setField("targetOs", nextOs);
    if (nextOs === "Windows") setOsTab("Windows");
    if (nextOs === "Linux") setOsTab("Linux");
  };

  return (
    <div className="space-y-3">
      <FormSection title="Sistemas e Templates">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="group" aria-label="Sistema operacional alvo">
            {(
              [
                { value: "Windows", label: "Windows" },
                { value: "Linux", label: "Linux" },
                { value: "All", label: "Ambos" },
              ] as const
            ).map((option) => {
              const selected = values.targetOs === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => handleOsChange(option.value)}
                  className={[
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    selected
                      ? "bg-primary text-white"
                      : "text-muted-foreground hover:text-foreground",
                  ].join(" ")}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted">Templates:</span>
            {SENSOR_SCRIPT_TEMPLATES.map((template) => (
              <button
                key={template.id}
                type="button"
                title={template.description}
                onClick={() => onApplyTemplate(template)}
                className="rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
              >
                {template.label}
              </button>
            ))}
          </div>
        </div>
        {!canUseInlineScript ? (
          <p className="rounded-lg border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[11px] text-warning">
            Scripts inline são restritos a Administradores/Gerentes. Utilize scripts do catálogo ou templates homologados.
          </p>
        ) : null}
      </FormSection>

      {values.targetOs === "All" ? (
        <div className="flex gap-1 border-b border-border" role="tablist" aria-label="Script por sistema operacional">
          {(["Windows", "Linux"] as const).map((os) => {
            const ready = os === "Windows" ? winReady : linReady;
            const hasErr =
              os === "Windows"
                ? Boolean(errors.scriptId || errors.windowsInlineContent)
                : Boolean(errors.linuxScriptId || errors.linuxInlineContent);
            const isSelected = activeOs === os;
            return (
              <button
                key={os}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setOsTab(os)}
                className={[
                  "relative inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium transition-colors",
                  isSelected
                    ? "text-primary after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary"
                    : "text-text-secondary hover:text-text-primary",
                ].join(" ")}
              >
                <span>{os}</span>
                <span
                  aria-label={ready ? "Configurado" : "Pendente"}
                  className={hasErr ? "text-danger" : ready ? "text-success" : "text-warning"}
                >
                  {ready && !hasErr ? "✓" : "⚠"}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {showWindows && activeOs === "Windows" ? (
        <FormSection title="Script Windows">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1">
              <Button
                type="button"
                size="sm"
                variant={values.windowsScriptMode === "catalog" ? "primary" : "ghost"}
                onClick={() => setField("windowsScriptMode", "catalog")}
              >
                Catálogo
              </Button>
              <Button
                type="button"
                size="sm"
                variant={values.windowsScriptMode === "inline" ? "primary" : "ghost"}
                disabled={!canUseInlineScript}
                title={!canUseInlineScript ? "Restrito a Admin/Manager" : undefined}
                onClick={() => setField("windowsScriptMode", "inline")}
              >
                Inline
              </Button>
            </div>
            <Input
              aria-label="Alvo específico Windows"
              placeholder="Alvo Win (ex.: \\\\srv\\pasta)"
              value={values.windowsTarget}
              onChange={(event) => setField("windowsTarget", event.target.value)}
            />
          </div>

          {values.windowsScriptMode === "catalog" ? (
            <Select
              label="Script Windows do catálogo"
              value={values.scriptId}
              options={windowsScriptOptions}
              onChange={(event) => setField("scriptId", event.target.value)}
              error={errors.scriptId}
              hint="Recebe MDZ_TARGET, MDZ_OS, MDZ_SENSOR_KEY e MDZ_TIMEOUT_SEC."
            />
          ) : (
            <div className="space-y-2">
              <Select
                label="Interpretador"
                value={values.windowsInlineShell}
                options={[
                  { value: "powershell", label: "PowerShell (.ps1 -File)" },
                  { value: "cmd", label: "CMD / Batch" },
                  { value: "python", label: "Python" },
                ]}
                onChange={(event) => setField("windowsInlineShell", event.target.value)}
              />
              <TextArea
                label="Conteúdo do script Windows"
                value={values.windowsInlineContent}
                rows={5}
                onChange={(event) => setField("windowsInlineContent", event.target.value)}
                error={errors.windowsInlineContent}
                placeholder='Write-Output "MDZ_METRIC:valor=42"'
              />
            </div>
          )}

          <details className="rounded-lg border border-border bg-surface-light/60 px-3 py-1.5">
            <summary className="cursor-pointer text-[11px] font-medium text-muted-foreground">
              Argumentos e variáveis de ambiente Windows (opcional)
            </summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <TextArea
                label="Argumentos (1 por linha)"
                value={values.windowsArguments}
                rows={2}
                onChange={(event) => setField("windowsArguments", event.target.value)}
              />
              <TextArea
                label="EnvVars CHAVE=valor (1 por linha)"
                value={values.windowsEnvVars}
                rows={2}
                onChange={(event) => setField("windowsEnvVars", event.target.value)}
              />
            </div>
          </details>
        </FormSection>
      ) : null}

      {showLinux && activeOs === "Linux" ? (
        <FormSection title="Script Linux">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1">
              <Button
                type="button"
                size="sm"
                variant={values.linuxScriptMode === "catalog" ? "primary" : "ghost"}
                onClick={() => setField("linuxScriptMode", "catalog")}
              >
                Catálogo
              </Button>
              <Button
                type="button"
                size="sm"
                variant={values.linuxScriptMode === "inline" ? "primary" : "ghost"}
                disabled={!canUseInlineScript}
                title={!canUseInlineScript ? "Restrito a Admin/Manager" : undefined}
                onClick={() => setField("linuxScriptMode", "inline")}
              >
                Inline
              </Button>
            </div>
            <Input
              aria-label="Alvo específico Linux"
              placeholder="Alvo Linux (ex.: /mnt/pasta)"
              value={values.linuxTarget}
              onChange={(event) => setField("linuxTarget", event.target.value)}
            />
          </div>

          {values.linuxScriptMode === "catalog" ? (
            <Select
              label="Script Linux do catálogo"
              value={values.linuxScriptId}
              options={linuxScriptOptions}
              onChange={(event) => setField("linuxScriptId", event.target.value)}
              error={errors.linuxScriptId}
              hint="Shell (bash/sh) ou Python. Recebe MDZ_TARGET, MDZ_OS, MDZ_SENSOR_KEY."
            />
          ) : (
            <div className="space-y-2">
              <Select
                label="Interpretador"
                value={values.linuxInlineShell}
                options={[
                  { value: "bash", label: "Bash" },
                  { value: "sh", label: "POSIX sh" },
                  { value: "python3", label: "Python 3" },
                ]}
                onChange={(event) => setField("linuxInlineShell", event.target.value)}
              />
              <TextArea
                label="Conteúdo do script Linux"
                value={values.linuxInlineContent}
                rows={5}
                onChange={(event) => setField("linuxInlineContent", event.target.value)}
                error={errors.linuxInlineContent}
                placeholder='echo "MDZ_METRIC:valor=42"'
              />
            </div>
          )}

          <details className="rounded-lg border border-border bg-surface-light/60 px-3 py-1.5">
            <summary className="cursor-pointer text-[11px] font-medium text-muted-foreground">
              Argumentos e variáveis de ambiente Linux (opcional)
            </summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <TextArea
                label="Argumentos (1 por linha)"
                value={values.linuxArguments}
                rows={2}
                onChange={(event) => setField("linuxArguments", event.target.value)}
              />
              <TextArea
                label="EnvVars CHAVE=valor (1 por linha)"
                value={values.linuxEnvVars}
                rows={2}
                onChange={(event) => setField("linuxEnvVars", event.target.value)}
              />
            </div>
          </details>
        </FormSection>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-light/40 px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Captura de saída:</span>
          <Select
            aria-label="Política de captura de saída"
            fullWidth={false}
            value={values.captureOutput}
            options={[
              { value: "onFailure", label: "Só em falha (padrão)" },
              { value: "always", label: "Sempre" },
              { value: "none", label: "Nunca (economia)" },
            ]}
            onChange={(event) =>
              setField("captureOutput", event.target.value as CaptureOutputMode)
            }
          />
        </div>
        <Button type="button" size="sm" variant="secondary" onClick={onOpenFullEditor}>
          <Icon name="open_in_new" className="h-4 w-4" />
          Editor completo
        </Button>
      </div>
    </div>
  );
}
