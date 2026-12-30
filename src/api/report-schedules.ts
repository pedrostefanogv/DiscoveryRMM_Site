import { api } from "./client";
import type {
  ReportSchedule,
  CreateReportScheduleRequest,
  UpdateReportScheduleRequest,
  ReportDeliveryMode,
  ReportEmailDeliveryMode,
} from "./types";

export type {
  ReportSchedule,
  CreateReportScheduleRequest,
  UpdateReportScheduleRequest,
  ReportDeliveryMode,
  ReportEmailDeliveryMode,
};

const BASE = "/api/v1/reports/schedules";

export const reportSchedulesApi = {
  list: () => api.get<ReportSchedule[]>(BASE),

  get: (id: string) => api.get<ReportSchedule>(`${BASE}/${id}`),

  create: (data: CreateReportScheduleRequest) =>
    api.post<ReportSchedule>(BASE, data),

  update: (id: string, data: UpdateReportScheduleRequest) =>
    api.put<ReportSchedule>(`${BASE}/${id}`, data),

  delete: (id: string) => api.del<void>(`${BASE}/${id}`),
};
