import { useState } from "react";
import toast from "react-hot-toast";
import { Icon } from "@/components/ui";

interface SamplesListProps {
  samples: string[];
  initialLimit?: number;
}

/** Lista de amostras com expansão opcional e cópia rápida para área de transferência. */
export function SamplesList({ samples, initialLimit = 6 }: SamplesListProps) {
  const [expanded, setExpanded] = useState(false);

  if (samples.length === 0) return null;

  const visible = expanded ? samples : samples.slice(0, initialLimit);
  const remaining = samples.length - initialLimit;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(samples.join("\n"));
      toast.success("Amostras copiadas para a área de transferência.");
    } catch {
      toast.error("Não foi possível copiar as amostras.");
    }
  };

  return (
    <div className="mt-2 space-y-1.5">
      <ul className="space-y-0.5 rounded-md bg-surface-light/60 p-2 font-mono text-[11px] text-muted">
        {visible.map((sample, index) => (
          <li key={index} className="break-all">
            {sample}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3 text-[11px]">
        {remaining > 0 && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            <Icon name={expanded ? "expand_less" : "expand_more"} className="h-3.5 w-3.5" />
            {expanded ? "Mostrar menos" : `Ver todas (+${remaining})`}
          </button>
        )}
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 font-medium text-muted hover:text-foreground"
        >
          <Icon name="content_copy" className="h-3 w-3" />
          Copiar amostras ({samples.length})
        </button>
      </div>
    </div>
  );
}
