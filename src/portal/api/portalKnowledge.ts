import { portalApi } from "./portalClient";

const BASE = "/api/v1/portal/knowledge";

export interface PortalKnowledgeSummary {
  id: string;
  title: string;
  category: string | null;
  tags: string[];
  excerpt: string;
  updatedAt: string;
}

export interface PortalKnowledgePageItem {
  id: string;
  parentPageId: string | null;
  title: string;
  content: string;
  sortOrder: number;
}

export interface PortalKnowledgeArticle {
  id: string;
  title: string;
  content: string;
  category: string | null;
  tags: string[];
  updatedAt: string;
  pages: PortalKnowledgePageItem[];
}

export const portalKnowledgeApi = {
  list: (params?: { q?: string; category?: string; limit?: number }) =>
    portalApi.get<PortalKnowledgeSummary[]>(BASE, params as Record<string, unknown>),

  getById: (articleId: string) =>
    portalApi.get<PortalKnowledgeArticle>(`${BASE}/${articleId}`),

  recordDeflection: (articleId: string, resolved: boolean, query?: string) =>
    portalApi.post<{ recorded: boolean; articleId: string; resolved: boolean }>(
      `${BASE}/${articleId}/deflection`,
      { resolved, query: query || null },
    ),
};
