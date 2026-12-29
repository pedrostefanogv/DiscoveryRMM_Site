import type { SensorChannelRow } from "@/components/agents/sensorUtils";

export interface SensorScriptTemplate {
  id: string;
  label: string;
  description: string;
  windowsTarget: string;
  windowsShell: string;
  windowsContent: string;
  linuxTarget: string;
  linuxShell: string;
  linuxContent: string;
  exitCodeMapJson: string;
  channels: SensorChannelRow[];
}

const DEFAULT_EXIT_MAP = JSON.stringify(
  [
    { codes: [0], status: "Passing" },
    { codes: [1], status: "Warning", severity: "Warning" },
    { codes: [2], status: "Failing", severity: "Critical" },
    { codes: [3], status: "Unknown" },
  ],
  null,
  2,
);

export const SENSOR_SCRIPT_TEMPLATES: readonly SensorScriptTemplate[] = [
  {
    id: "network-folder",
    label: "Pasta de rede",
    description: "Verifica se o share/mount existe e mede o tempo de resposta.",
    windowsTarget: "\\\\servidor\\pasta",
    windowsShell: "powershell",
    windowsContent: `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$target = if ($env:MDZ_TARGET) { $env:MDZ_TARGET } else { "\\\\servidor\\pasta" }
$sw = [System.Diagnostics.Stopwatch]::StartNew()
$ok = Test-Path -LiteralPath $target -PathType Container -ErrorAction SilentlyContinue
$sw.Stop()
$ms = [math]::Round($sw.Elapsed.TotalMilliseconds, 1)
Write-Output "MDZ_METRIC:pasta_ok=$([int]$ok),tempo_ms=$ms"
Write-Output "MDZ_META:caminho_verificado=$target"
if ($ok) {
  Write-Output "MDZ_STATUS:OK"
  Write-Output "MDZ_MESSAGE:Pasta acessível ($ms ms)"
  exit 0
} else {
  Write-Output "MDZ_STATUS:CRITICAL"
  Write-Output "MDZ_MESSAGE:Pasta inacessível ou sem permissão (verifique acesso da conta SYSTEM/HOST$)"
  exit 2
}`,
    linuxTarget: "/mnt/pasta",
    linuxShell: "bash",
    linuxContent: `#!/usr/bin/env bash
set -uo pipefail
TARGET="\${MDZ_TARGET:-/mnt/pasta}"
START_NS=$(date +%s%N)
if mountpoint -q "$TARGET" 2>/dev/null || [ -d "$TARGET" ]; then
  if timeout 5 ls -1 "$TARGET" >/dev/null 2>&1; then
    END_NS=$(date +%s%N)
    MS=$(( (END_NS - START_NS) / 1000000 ))
    echo "MDZ_METRIC:pasta_ok=1,tempo_ms=$MS"
    echo "MDZ_META:caminho_verificado=$TARGET"
    echo "MDZ_STATUS:OK"
    echo "MDZ_MESSAGE:Pasta acessível (\${MS} ms)"
    exit 0
  fi
fi
END_NS=$(date +%s%N)
MS=$(( (END_NS - START_NS) / 1000000 ))
echo "MDZ_METRIC:pasta_ok=0,tempo_ms=$MS"
echo "MDZ_META:caminho_verificado=$TARGET"
echo "MDZ_STATUS:CRITICAL"
echo "MDZ_MESSAGE:Pasta inacessível ou desmontada: $TARGET"
exit 2`,
    exitCodeMapJson: DEFAULT_EXIT_MAP,
    channels: [
      {
        key: "pasta_ok",
        label: "Pasta acessível",
        unit: "Boolean",
        dataType: "Boolean",
        store: true,
        rollup: true,
        isPrimary: true,
      },
      {
        key: "tempo_ms",
        label: "Tempo de resposta",
        unit: "Milliseconds",
        dataType: "Number",
        store: true,
        rollup: false,
        isPrimary: false,
      },
      {
        key: "caminho_verificado",
        label: "Caminho verificado",
        unit: "Count",
        dataType: "String",
        store: true,
        rollup: false,
        isPrimary: false,
      },
    ],
  },
  {
    id: "file-freshness",
    label: "Arquivo atualizado",
    description: "Checa existência e idade (em minutos) de um arquivo de backup/log.",
    windowsTarget: "C:\\Backups\\ultimo.bak",
    windowsShell: "powershell",
    windowsContent: `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$target = if ($env:MDZ_TARGET) { $env:MDZ_TARGET } else { "C:\\Backups\\ultimo.bak" }
if (-not (Test-Path -LiteralPath $target -PathType Leaf)) {
  Write-Output "MDZ_METRIC:existe=0,idade_min=0"
  Write-Output "MDZ_STATUS:CRITICAL"
  Write-Output "MDZ_MESSAGE:Arquivo não encontrado: $target"
  exit 2
}
$info = Get-Item -LiteralPath $target
$age = [math]::Round(((Get-Date) - $info.LastWriteTime).TotalMinutes, 1)
Write-Output "MDZ_METRIC:existe=1,idade_min=$age"
Write-Output "MDZ_STATUS:OK"
Write-Output "MDZ_MESSAGE:Idade: $age min"
exit 0`,
    linuxTarget: "/var/backups/ultimo.tar.gz",
    linuxShell: "bash",
    linuxContent: `#!/usr/bin/env bash
set -uo pipefail
TARGET="\${MDZ_TARGET:-/var/backups/ultimo.tar.gz}"
if [ ! -f "$TARGET" ]; then
  echo "MDZ_METRIC:existe=0,idade_min=0"
  echo "MDZ_STATUS:CRITICAL"
  echo "MDZ_MESSAGE:Arquivo não encontrado: $TARGET"
  exit 2
fi
NOW=$(date +%s)
MTIME=$(stat -c %Y "$TARGET")
AGE=$(( (NOW - MTIME) / 60 ))
echo "MDZ_METRIC:existe=1,idade_min=$AGE"
echo "MDZ_STATUS:OK"
echo "MDZ_MESSAGE:Idade: \${AGE} min"
exit 0`,
    exitCodeMapJson: DEFAULT_EXIT_MAP,
    channels: [
      {
        key: "idade_min",
        label: "Idade (min)",
        unit: "Count",
        dataType: "Number",
        store: true,
        rollup: true,
        isPrimary: true,
      },
      {
        key: "existe",
        label: "Arquivo existe",
        unit: "Boolean",
        dataType: "Boolean",
        store: true,
        rollup: false,
        isPrimary: false,
      },
    ],
  },
  {
    id: "service-daemon",
    label: "Serviço / Daemon",
    description: "Verifica serviço Windows ou unit systemd no Linux.",
    windowsTarget: "Spooler",
    windowsShell: "powershell",
    windowsContent: `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$target = if ($env:MDZ_TARGET) { $env:MDZ_TARGET } else { "Spooler" }
$svc = Get-Service -Name $target -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -eq "Running") {
  Write-Output "MDZ_METRIC:ativo=1"
  Write-Output "MDZ_STATUS:OK"
  Write-Output "MDZ_MESSAGE:Serviço $target em execução"
  exit 0
}
Write-Output "MDZ_METRIC:ativo=0"
Write-Output "MDZ_STATUS:CRITICAL"
Write-Output "MDZ_MESSAGE:Serviço $target parado ou ausente"
exit 2`,
    linuxTarget: "sshd",
    linuxShell: "bash",
    linuxContent: `#!/usr/bin/env bash
set -uo pipefail
TARGET="\${MDZ_TARGET:-sshd}"
if systemctl is-active --quiet "$TARGET"; then
  echo "MDZ_METRIC:ativo=1"
  echo "MDZ_STATUS:OK"
  echo "MDZ_MESSAGE:Serviço $TARGET ativo"
  exit 0
fi
echo "MDZ_METRIC:ativo=0"
echo "MDZ_STATUS:CRITICAL"
echo "MDZ_MESSAGE:Serviço $TARGET inativo"
exit 2`,
    exitCodeMapJson: DEFAULT_EXIT_MAP,
    channels: [
      {
        key: "ativo",
        label: "Ativo",
        unit: "Boolean",
        dataType: "Boolean",
        store: true,
        rollup: true,
        isPrimary: true,
      },
    ],
  },
];
