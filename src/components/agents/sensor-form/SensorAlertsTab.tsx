import { Input, Select, TextArea } from "@/components/ui";
import type { AutoTicketImpact, SensorAutoTicketPolicy, SensorSeverity } from "@/api";
import { SENSOR_SEVERITY_OPTIONS } from "@/components/agents/sensorUtils";
import { FormSection, type FormValues } from "./sensorFormTypes";

interface SensorAlertsTabProps {
  values: FormValues;
  setField: <K extends keyof FormValues>(key: K, value: FormValues[K]) => void;
}

export function SensorAlertsTab({ values, setField }: SensorAlertsTabProps) {
  return (
    <div className="space-y-3">
      <FormSection title="Alertas">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Severidade mínima para alertar"
            value={values.minSeverityToAlert}
            options={SENSOR_SEVERITY_OPTIONS}
            onChange={(event) =>
              setField("minSeverityToAlert", event.target.value as SensorSeverity)
            }
          />
          <Select
            label="Severidade quando falha"
            value={values.severityWhenFailing}
            options={SENSOR_SEVERITY_OPTIONS}
            onChange={(event) =>
              setField("severityWhenFailing", event.target.value as SensorSeverity)
            }
          />
        </div>
      </FormSection>

      <FormSection title="Auto-ticket">
        <div className="grid gap-3 sm:grid-cols-3">
          <Select
            label="Este sensor pode abrir chamado?"
            value={values.autoTicketPolicy}
            options={[
              { value: "Never", label: "Nunca (Homologação)" },
              { value: "OnEscalation", label: "Só na abertura/escala" },
              { value: "Always", label: "Sempre que alertar" },
            ]}
            onChange={(event) =>
              setField("autoTicketPolicy", event.target.value as SensorAutoTicketPolicy)
            }
            hint="“Nunca” mantém coleta/alerta sem abrir ticket."
          />
          <Select
            label="Impacto"
            value={values.autoTicketImpact}
            options={[
              { value: "Low", label: "Baixo" },
              { value: "Medium", label: "Médio" },
              { value: "High", label: "Alto" },
              { value: "Critical", label: "Crítico" },
            ]}
            onChange={(event) =>
              setField("autoTicketImpact", event.target.value as AutoTicketImpact)
            }
            hint="Piso da prioridade sugerida pela IA."
          />
          <Input
            label="Duração mínima em falha (s)"
            type="number"
            min={0}
            value={values.autoTicketMinDurationSeconds}
            onChange={(event) =>
              setField("autoTicketMinDurationSeconds", event.target.value)
            }
            hint="Vazio ou 0 = herda a política hierárquica."
          />
        </div>
        <p className="text-xs text-muted">
          O chamado só é aberto se a política do escopo (Global/Cliente/Site) também permitir.
          Novos sensores de Script nascem em <strong>Nunca (Homologação)</strong> por padrão.
        </p>
      </FormSection>

      <FormSection title="Runbook / Ação Recomendada (N1)">
        <TextArea
          label="Instrução rápida para o atendimento (opcional)"
          value={values.runbook}
          rows={2}
          onChange={(event) => setField("runbook", event.target.value)}
          placeholder="Ex.: Verificar se o servidor de arquivos está acessível via VPN e confirmar permissão da conta do host."
        />
      </FormSection>
    </div>
  );
}
