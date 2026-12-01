import type { ScriptParameterType } from '@/api';
import { languageForScriptType, type ScriptLanguageId } from './scriptLanguages';

export function resolveLanguageId(scriptType: unknown): ScriptLanguageId {
  return languageForScriptType(scriptType).id;
}

function toSafeVarName(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_]/g, '_');
  if (!cleaned) return 'valor';
  return /^[0-9]/.test(cleaned) ? `v_${cleaned}` : cleaned;
}

export function snippetReadParam(
  paramName: string,
  paramType: ScriptParameterType,
  languageId: ScriptLanguageId,
): string {
  const safeName = paramName.trim() || 'parametro';
  const envName = `MDZ_PARAM_${safeName.toUpperCase()}`;
  const varName = toSafeVarName(safeName.toLowerCase());

  switch (languageId) {
    case 'powershell':
      if (paramType === 'number') {
        return `$${varName} = if ($env:${envName}) { [double]$env:${envName} } else { 0 }`;
      }
      if (paramType === 'boolean') {
        return `$${varName} = ($env:${envName} -eq 'true')`;
      }
      return `$${varName} = $env:${envName}`;
    case 'python':
      if (paramType === 'number') {
        return `import os\n${varName} = float(os.environ.get("${envName}", "0") or 0)`;
      }
      if (paramType === 'boolean') {
        return `import os\n${varName} = os.environ.get("${envName}", "").lower() == "true"`;
      }
      return `import os\n${varName} = os.environ.get("${envName}", "")`;
    case 'batch':
      return `set "${varName.toUpperCase()}=%${envName}%"`;
    case 'shell':
    case 'custom':
    default:
      return `${varName.toUpperCase()}="\${${envName}:-}"`;
  }
}

export function snippetReadCustomField(fieldName: string, languageId: ScriptLanguageId): string {
  const safeKey = fieldName.trim() || 'campo';
  const varName = toSafeVarName(safeKey);

  switch (languageId) {
    case 'powershell':
      return [
        `$__cf = if ($env:MDZ_CUSTOM_FIELDS) { $env:MDZ_CUSTOM_FIELDS | ConvertFrom-Json } else { $null }`,
        `$${varName} = if ($__cf) { $__cf.'${safeKey}' } else { $null }`,
      ].join('\n');
    case 'python':
      return [
        `import json, os`,
        `__cf = json.loads(os.environ.get("MDZ_CUSTOM_FIELDS", "{}") or "{}")`,
        `${varName} = __cf.get("${safeKey}")`,
      ].join('\n');
    case 'batch':
      return `for /f "delims=" %%v in ('powershell -NoProfile -Command "($env:MDZ_CUSTOM_FIELDS | ConvertFrom-Json).'${safeKey}'" 2^>nul') do set "CF_${varName.toUpperCase()}=%%v"`;
    case 'shell':
    case 'custom':
    default:
      return `# MDZ_CUSTOM_FIELDS JSON disponivel em $MDZ_CUSTOM_FIELDS (chave: ${safeKey})`;
  }
}

export function snippetWriteCustomField(
  fieldName: string,
  dataType: string | number,
  languageId: ScriptLanguageId,
): string {
  const safeKey = fieldName.trim() || 'campo';
  const dt = String(dataType).toLowerCase();
  const isNumeric = dt === 'number' || dt === '1';
  const isBool = dt === 'boolean' || dt === '2';

  switch (languageId) {
    case 'powershell': {
      const sampleVal = isNumeric ? '0' : isBool ? '$true' : '"valor"';
      return `Write-Output ('MDZ_COLLECT: ' + (@{ name = '${safeKey}'; value = ${sampleVal} } | ConvertTo-Json -Compress))`;
    }
    case 'python': {
      const sampleVal = isNumeric ? '0' : isBool ? 'True' : '"valor"';
      return `import json\nprint("MDZ_COLLECT: " + json.dumps({"name": "${safeKey}", "value": ${sampleVal}}))`;
    }
    case 'batch': {
      const sampleJson = isNumeric ? '0' : isBool ? 'true' : '"valor"';
      return `echo MDZ_COLLECT: {"name":"${safeKey}","value":${sampleJson}}`;
    }
    case 'shell':
    case 'custom':
    default: {
      const sampleJson = isNumeric ? '0' : isBool ? 'true' : '"valor"';
      return `printf 'MDZ_COLLECT: {"name":"${safeKey}","value":%s}\\n' '${sampleJson}'`;
    }
  }
}

export function snippetSkipSignal(languageId: ScriptLanguageId): string {
  switch (languageId) {
    case 'powershell':
      return `Write-Output "MDZ_SKIP: nada a fazer neste host"`;
    case 'python':
      return `print("MDZ_SKIP: nada a fazer neste host")`;
    case 'batch':
      return `echo MDZ_SKIP: nada a fazer neste host`;
    case 'shell':
    case 'custom':
    default:
      return `echo "MDZ_SKIP: nada a fazer neste host"`;
  }
}
