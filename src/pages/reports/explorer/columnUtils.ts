import type { ExplorerColumnMeta } from "@/api/reportExplorers";

const KNOWN_TECHNICAL_ID_FIELDS = new Set([
  "id",
  "clientid",
  "siteid",
  "agentid",
  "ticketid",
  "departmentid",
  "workflowstateid",
  "assignedtouserid",
  "requesteruserid",
  "owneruserid",
  "createdbyuserid",
  "updatedbyuserid",
  "ruleid",
  "runid",
  "sensorid",
  "targetid",
  "parentid",
  "policyid",
  "approvalid",
  "templateid",
  "scheduleid",
  "executionid",
  "sessionid",
  "scriptid",
  "packageid",
  "userid",
  "groupid",
  "roleid",
  "externalid",
  "alertid",
  "eventid",
]);

const GUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Identifica colunas técnicas de ID/GUID (ex.: clientId, siteId, agentId, workflowStateId)
 * para ocultá-las por padrão na visualização e exportação — preservando IDs humanos como kbId.
 */
export function isTechnicalIdColumn(
  col: ExplorerColumnMeta,
  sampleRows: Record<string, unknown>[] = [],
): boolean {
  const colKey = typeof col?.key === "string" ? col.key : "";
  if (!colKey) return true;
  const baseField = colKey.includes(".")
    ? colKey.slice(colKey.lastIndexOf(".") + 1)
    : colKey;
  const lower = baseField.toLowerCase();

  if (lower === "kbid" || lower === "kb_id") return false;
  if (col.type === "guid") return true;
  if (KNOWN_TECHNICAL_ID_FIELDS.has(lower)) return true;

  if (baseField.endsWith("Id") || lower.endsWith("_id")) {
    if (sampleRows.length > 0) {
      const nonEmpty = sampleRows
        .map((r) => r[col.key])
        .filter((v) => v !== null && v !== undefined && String(v).trim() !== "")
        .slice(0, 5)
        .map((v) => String(v).trim());
      if (nonEmpty.length === 0) return true;
      return nonEmpty.every((s) => GUID_REGEX.test(s));
    }
    return true;
  }

  if (sampleRows.length > 0) {
    const nonEmpty = sampleRows
      .map((r) => r[col.key])
      .filter((v) => v !== null && v !== undefined && String(v).trim() !== "")
      .slice(0, 5)
      .map((v) => String(v).trim());
    if (nonEmpty.length > 0 && nonEmpty.every((s) => GUID_REGEX.test(s))) {
      return true;
    }
  }

  return false;
}
