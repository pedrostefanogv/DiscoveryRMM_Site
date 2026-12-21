export * from "./types";
export { api, ApiError, configureApiClient } from "./client";
export { clientsApi } from "./clients";
export { clientSsoApi } from "./client-sso";
export type { ListClientPortalUsersParams } from "./client-sso";
export { sitesApi } from "./sites";
export { agentsApi } from "./agents";
export { patchesApi, patchPolicyApi, patchActionsApi, agentPatchesApi } from "./patches";
export type { PatchScopeParams, PatchInventoryParams } from "./patches";
export { agentAlertsApi } from "./agent-alerts";
export { escalationRulesApi } from "./escalation-rules";
export { ticketAlertRulesApi } from "./ticket-alert-rules";
export { slaCalendarsApi } from "./sla-calendars";
export { ticketSavedViewsApi } from "./ticket-saved-views";
export { ticketKpiApi } from "./ticket-kpi";
export { ticketAutomationLinksApi } from "./ticket-automation-links";
export { ticketCustomFieldsApi } from "./ticket-custom-fields";
export { ticketAnswersApi } from "./ticket-answers";
export type { TicketAnswerItem } from "./ticket-answers";
export { ticketAiApi } from "./ticket-ai";
export { ticketsApi } from "./tickets";
export {
  ticketMacrosApi,
  ticketTemplatesApi,
  notificationChannelsApi,
  departmentMembersApi,
  ticketCsatApi,
} from "./support-productivity";
export type {
  TicketMacroDto,
  TicketMacroRunbookStep,
  UpsertTicketMacroRequest,
  TicketTemplateDto,
  UpsertTicketTemplateRequest,
  NotificationChannelDto,
  UpsertNotificationChannelRequest,
  DepartmentMemberDto,
  TicketCsatGroupDto,
  TicketCsatSummaryDto,
} from "./support-productivity";
export type {
  ReopenTicketRequest,
  RateTicketRequest,
  MergeTicketsRequest,
  TicketRelationKind,
  CreateTicketRelationRequest,
  TicketRelationDto,
} from "./tickets";
export { patchComplianceApi } from "./patchCompliance";
export type { PatchComplianceParams } from "./patchCompliance";
export { serviceBoardApi } from "./serviceBoard";
export type { ServiceBoardParams } from "./serviceBoard";
export { aiCostApi } from "./aiCost";
export type { AiCostCockpitParams } from "./aiCost";
export { runbookApi } from "./runbook";
export type { RunbookExecuteRequest } from "./runbook";
export { logsApi } from "./logs";
export { workflowApi } from "./workflow";
export {
  departmentsApi,
  buildInheritanceOptions,
  buildDepartmentUpdatePayload,
  filterGlobalDepartments,
  isMissingEndpointError,
  normalizeDepartmentEffective,
  normalizeDepartmentList,
  normalizeDepartmentOrigin,
  parseDepartmentValidationErrors,
  DEPARTMENT_OVERRIDE_FIELDS,
} from "./departments";
export type {
  DepartmentEffectiveView,
  DepartmentFieldOrigin,
  DepartmentInheritanceOption,
  DepartmentValidationErrors,
} from "./departments";
export { ticketAssignmentApi } from "./ticket-assignment";
export { backgroundProcessingApi } from "./background-processing";
export { workflowProfilesApi } from "./workflowProfiles";
export { deployTokensApi, genericInstallerUrl } from "./deploy-tokens";
export { apiTokensApi } from "./api-tokens";
export { monitoringEventsApi } from "./monitoring-events";
export { sensorsApi, isSensorOfflineError, describeSensorsError } from "./sensors";
export type {
  SensorSeriesParams,
  SensorEventsParams,
  SensorFleetSummaryParams,
} from "./sensors";
export { backgroundServicesApi } from "./background-services";
export {
  databaseSanitizationApi,
  type SanitizationCheckDescriptor,
  type SanitizationCheckResult,
  type SanitizationReport,
} from "./database-sanitization";
export {
  objectStorageSanitizationApi,
  type ObjectStorageSanitizationCheckDescriptor,
  type ObjectStorageSanitizationCheckResult,
  type ObjectStorageInventoryEntry,
  type ObjectStorageSanitizationReport,
  type ObjectStorageSanitizationRequest,
} from "./object-storage-sanitization";
export {
  databaseMaintenanceApi,
  type DatabaseHealthIssue,
  type DatabaseHealthReport,
  type DatabaseHealthSeverity,
  type DatabaseMaintenanceConfig,
  type DatabaseMaintenanceOperation,
  type DatabaseMaintenanceRun,
  type DatabaseMaintenanceRunDetail,
  type DatabaseMaintenanceSettingsPayload,
  type DatabaseRetentionConfig,
  type DatabaseTableStat,
  type ReindexScope,
  type UpdateDatabaseMaintenanceSettingsPayload,
  type VacuumFullScope,
} from "./database-maintenance";
export { jobsApi } from "./jobs";
export { softwareInventoryApi } from "./software-inventory";
export { appStoreApi } from "./app-store";
export { getAppStoreUpdateIntent } from "./appStoreUpdateIntent";
export type {
  AppMaintenanceWindowInfo,
  AppStoreUpdateIntentItem,
  AppStoreUpdateIntentPage,
  AppStoreUpdateIntentParams,
} from "./appStoreUpdateIntent";
export { AppUpdateOwner } from "./appStoreUpdateIntent";
export { automationApi } from "./automation";
export { notificationsApi } from "./notifications";
export type {
  CatalogParams,
  ApprovalsParams,
  AuditParams,
  EffectiveParams,
} from "./app-store";
export type {
  ListAutomationScriptsParams,
  ListAutomationTasksParams,
} from "./automation";
export type {
  AppNotification,
  AppNotificationSeverity,
  ListNotificationsParams,
  MarkNotificationAsReadParams,
} from "./notifications";
export { notesApi } from "./notes";
export type { NotesPageParams } from "./notes";
export { knowledgeApi } from "./knowledge";
export { reportSchedulesApi } from "./report-schedules";
export { autoTicketRulesApi } from "./auto-ticket-rules";
export { agentUpdatesApi } from "./agent-updates";
export { auditApi } from "./audit";
export { searchApi } from "./search";
export type {
  UniversalSearchResult,
  SearchResultGroup,
  SearchResultItem,
} from "./search";
export { getNatsService, resetNatsService } from "./nats";
export type {
  DashboardEvent,
  NatsConfig,
  NatsCredentialsResponse,
} from "./nats";
export {
  sendAgentCommand,
  getRealtimeStatus,
  getRealtimeStats,
} from "./realtime";
export type {
  AgentCommand,
  AgentHeartbeat,
  RealtimeStatsResponse,
} from "./realtime";
export { dashboardApi, DASHBOARD_WINDOW_HOURS } from "./dashboard";
export { p2pApi } from "./p2p";
export { objectStorageApi } from "./object-storage";
export type { ObjectStorageTelemetryDto, ObjectStorageTrafficDto, ObjectStorageMode } from "./object-storage";
export { remoteSessionsApi } from "./remote-sessions";
export { remoteConsentApi } from "./remote-consent";
export type {
  RemoteConsentEffective,
  RemoteConsentOverride,
  RemoteConsentOverrideRequest,
  RemoteConsentSubjectType,
  RemoteConsentMode,
  RemoteConsentTimeoutAction,
} from "./remote-consent";
export { authApi } from "./auth";
export { iamApi } from "./iam";
export { customFieldsApi } from "./custom-fields";
export type {
  CustomFieldDefinition,
  CreateCustomFieldDefinitionRequest,
  UpdateCustomFieldDefinitionRequest,
  CustomFieldValueItem,
  CustomFieldAccessBinding,
  CustomFieldSchemaItem,
  AgentCustomFieldMap,
  AgentCustomFieldMapDefinition,
  AgentCustomFieldMapValue,
  UpsertCustomFieldValueRequest,
  DepartmentCustomFieldDefinition,
  CreateDepartmentCustomFieldRequest,
  UpdateDepartmentCustomFieldRequest,
  TicketSchemaField,
} from "./custom-fields";
export {
  CustomFieldScopeType,
  CustomFieldDataType,
  CustomFieldRuntimeAccessMode,
  getCustomFieldScopeLabel,
  getCustomFieldDataTypeLabel,
  getCustomFieldRuntimeAccessModeLabel,
  formatCustomFieldValue,
  parseCustomFieldValue,
} from "./custom-fields";
export { departmentCustomFieldsApi } from "./department-custom-fields";
export { customFieldTemplatesApi, normalizeCustomFieldTemplate } from "./custom-field-templates";
export type {
  CustomFieldTemplateDto,
  UpsertCustomFieldTemplateRequest,
} from "./custom-field-templates";
export type {
  LoginRequest,
  LoginResponse,
  CaptchaConfigResponse,
  TokenPair,
  RefreshTokenRequest,
  FirstAccessStatus,
  CompleteFirstAccessRequest,
  BeginFido2Response,
  CompleteFido2AssertionRequest,
  CompleteOtpLoginRequest,
  CompleteFido2RegistrationRequest,
  CompleteFido2RegistrationResponse,
  BeginTotpRegistrationResponse,
  CompleteTotpRegistrationRequest,
  CompleteTotpRegistrationResponse,
  MfaKey,
  RenameMfaKeyRequest,
  ApiMessageResponse,
} from "./auth";
export type {
  ScopeLevel,
  UserDto,
  CreateUserRequest,
  CreateUserResponse,
  CreateUserWithGroupsRequest,
  CreateUserWithGroupsResponse,
  UpdateUserRequest,
  ChangePasswordRequest,
  UserMfaKeyType,
  UserMfaKeyDto,
  MyProfileDto,
  UpdateMyProfileRequest,
  MySecurityKeyDto,
  MySecurityDto,
  ChangeMyPasswordRequest,
  UserGroupDto,
  CreateUserGroupRequest,
  UpdateUserGroupRequest,
  GroupMemberDto,
  AddGroupMemberRequest,
  GroupRoleAssignmentDto,
  AssignGroupRoleRequest,
  RoleDto,
  CreateRoleRequest,
  UpdateRoleRequest,
  PermissionDto,
  AddRolePermissionRequest,
  BulkRolePermissionsRequest,
  BulkAssignRolePermissionsResponse,
  BulkRemoveRolePermissionsResponse,
  UserSecurityStateDto,
  UserSessionSummaryDto,
  UserActivityCategory,
  UserActivityItemDto,
  UserActivityResponseDto,
} from "./iam";
export type {
  DashboardWindow,
  DashboardSummaryDto,
  DashboardScopeDto,
  DashboardPeriodDto,
  DashboardAgentsSummaryDto,
  DashboardCommandsSummaryDto,
  DashboardTicketsSummaryDto,
  DashboardLogsSummaryDto,
  DashboardAutomationSummaryDto,
} from "./dashboard";
export type {
  ReportSchedule,
  CreateReportScheduleRequest,
  UpdateReportScheduleRequest,
  ReportLibraryTemplate,
  ReportScheduleFrequency,
  KbLinkFeedbackRequest,
  ApproveZeroTouchResponse,
} from "./types";
