import type {
  ServiceListResponse,
  TeamListResponse,
  HealthResponse,
  StatsResponse,
  ServiceSyncIssuesResponse,
  SyncIssueListResponse,
  SyncStatusResponse,
  ServiceDocListResponse,
  ServiceDoc,
  TechDocsIndexResponse,
  JenkinsHealthResponse,
  JenkinsConfigResponse,
  JenkinsConfigRequest,
  JenkinsTestResponse,
  LokiConfigRequest,
  LokiConfigResponse,
  LokiTestResponse,
  CreateServiceRequest,
  CreateTeamRequest,
  Service,
  MeResponse,
  UploadServiceDocRequest,
  UploadServiceDocResponse,
  UpdateServiceRequest,
  UpdateTeamRequest,
  UpdateServiceDocRequest,
  TeamWithStats,
  ServiceLogListResponse,
  TeamMember,
  TeamMemberListResponse,
  ServiceScorecardResponse,
  ScorecardSummaryResponse,
  ScorecardChangesResponse,
  ScorecardTrendResponse,
  RepositoryCandidateListResponse,
  ImportRepositoriesRequest,
  ImportRepositoriesResponse,
  IgnoreRepositoriesRequest,
  IgnoreRepositoriesResponse,
  AssistantQueryRequest,
  AssistantQueryResponse,
} from '@daleelex/shared';

const BASE = '/api/v1';

type ApiErrorPayload = {
  error?: string | { code?: string; message?: string };
  message?: string;
};

/** An API failure; `code` is the envelope's stable `error.code` when the API sent one. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw await toApiError(res);
  return res.json() as Promise<T>;
}

async function del(path: string, token?: string): Promise<void> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'DELETE',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw await toApiError(res);
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw await toApiError(res);
  }
  return res.json() as Promise<T>;
}

async function getWithAuth<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw await toApiError(res);
  return res.json() as Promise<T>;
}

async function postWithAuth<T>(path: string, body: unknown, token: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await toApiError(res);
  return res.json() as Promise<T>;
}

/** PUT or DELETE that answers with a JSON body (unlike `del`, which expects 204). */
async function sendWithAuth<T>(
  method: 'PUT' | 'DELETE',
  path: string,
  token: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw await toApiError(res);
  return res.json() as Promise<T>;
}

async function patch<T>(path: string, body: unknown, token?: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'PATCH',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await toApiError(res);
  return res.json() as Promise<T>;
}

async function toApiError(res: Response) {
  const body = (await res.json().catch(() => ({}))) as ApiErrorPayload;
  // Fastify's default error body puts the status phrase ("Conflict") in `error`
  // and the useful text in `message` — prefer the message.
  const message =
    (typeof body.error === 'object' ? body.error?.message : undefined) ??
    body.message ??
    (typeof body.error === 'string' ? body.error : undefined) ??
    `${res.status} ${res.statusText}`;
  const code = typeof body.error === 'object' ? (body.error?.code ?? null) : null;

  return new ApiError(message, res.status, code);
}

export interface ServiceLogsQuery {
  start: string;
  end: string;
  search?: string;
  cursor?: string;
  limit?: number;
}

function serviceLogsPath(serviceId: string, query: ServiceLogsQuery) {
  const params = new URLSearchParams({ start: query.start, end: query.end });
  if (query.search) params.set('search', query.search);
  if (query.cursor) params.set('cursor', query.cursor);
  if (query.limit) params.set('limit', String(query.limit));
  return `/services/${encodeURIComponent(serviceId)}/logs?${params.toString()}`;
}

export const api = {
  health: () => get<HealthResponse>('/health'),
  stats: (token: string) => getWithAuth<StatsResponse>('/stats', token),
  services: (token: string) => getWithAuth<ServiceListResponse>('/services', token),
  teams: (token: string) => getWithAuth<TeamListResponse>('/teams', token),
  serviceScorecard: (serviceId: string, token: string) =>
    getWithAuth<ServiceScorecardResponse>(
      `/services/${encodeURIComponent(serviceId)}/scorecard`,
      token,
    ),
  scorecardSummary: (token: string) =>
    getWithAuth<ScorecardSummaryResponse>('/scorecards/summary', token),
  scorecardChanges: (days: number, token: string) =>
    getWithAuth<ScorecardChangesResponse>(`/scorecards/changes?days=${days}`, token),
  scorecardTrend: (days: number, token: string) =>
    getWithAuth<ScorecardTrendResponse>(`/scorecards/trend?days=${days}`, token),
  repositoryCandidates: (token: string) =>
    getWithAuth<RepositoryCandidateListResponse>('/import/repositories', token),
  importRepositories: (body: ImportRepositoriesRequest, token: string) =>
    postWithAuth<ImportRepositoriesResponse>('/import/repositories', body, token),
  ignoreRepositories: (body: IgnoreRepositoriesRequest, token: string) =>
    postWithAuth<IgnoreRepositoriesResponse>('/import/repositories/ignore', body, token),
  serviceSyncIssues: (serviceId: string, token: string) =>
    getWithAuth<ServiceSyncIssuesResponse>(
      `/services/${encodeURIComponent(serviceId)}/sync-issues`,
      token,
    ),
  syncStatus: (token: string) => getWithAuth<SyncStatusResponse>('/sync/status', token),
  syncIssues: (token: string) => getWithAuth<SyncIssueListResponse>('/sync/issues', token),
  techDocsIndex: (token: string) => getWithAuth<TechDocsIndexResponse>('/docs', token),
  serviceDocs: (serviceId: string, token: string) =>
    getWithAuth<ServiceDocListResponse>(`/services/${serviceId}/docs`, token),
  serviceDoc: (serviceId: string, docId: number, token: string) =>
    getWithAuth<ServiceDoc>(`/services/${serviceId}/docs/${docId}`, token),
  serviceLogs: (serviceId: string, query: ServiceLogsQuery, token: string) =>
    getWithAuth<ServiceLogListResponse>(serviceLogsPath(serviceId, query), token),
  uploadServiceDoc: (serviceId: string, body: UploadServiceDocRequest, token: string) =>
    postWithAuth<UploadServiceDocResponse>(`/services/${serviceId}/docs`, body, token),
  updateServiceDoc: (
    serviceId: string,
    docId: number,
    body: UpdateServiceDocRequest,
    token: string,
  ) => patch<ServiceDoc>(`/services/${serviceId}/docs/${docId}`, body, token),
  jenkinsHealth: (token: string) =>
    getWithAuth<JenkinsHealthResponse>('/integrations/jenkins/health', token),
  jenkinsConfig: (token: string) =>
    getWithAuth<JenkinsConfigResponse>('/integrations/jenkins', token),
  saveJenkinsConfig: (body: JenkinsConfigRequest, token: string) =>
    sendWithAuth<JenkinsConfigResponse>('PUT', '/integrations/jenkins', token, body),
  testJenkinsConnection: (body: JenkinsConfigRequest, token: string) =>
    postWithAuth<JenkinsTestResponse>('/integrations/jenkins/test', body, token),
  lokiConfig: (token: string) => getWithAuth<LokiConfigResponse>('/integrations/loki', token),
  saveLokiConfig: (body: LokiConfigRequest, token: string) =>
    sendWithAuth<LokiConfigResponse>('PUT', '/integrations/loki', token, body),
  deleteLokiConfig: (token: string) =>
    sendWithAuth<LokiConfigResponse>('DELETE', '/integrations/loki', token),
  testLokiConnection: (body: LokiConfigRequest, token: string) =>
    postWithAuth<LokiTestResponse>('/integrations/loki/test', body, token),
  createService: (body: CreateServiceRequest, token?: string) =>
    token ? postWithAuth<Service>('/services', body, token) : post<Service>('/services', body),
  createTeam: (body: CreateTeamRequest, token: string) =>
    postWithAuth<TeamWithStats>('/teams', body, token),
  updateService: (id: string, body: UpdateServiceRequest, token?: string) =>
    patch<Service>(`/services/${id}`, body, token),
  updateTeam: (id: string, body: UpdateTeamRequest, token?: string) =>
    patch<TeamWithStats>(`/teams/${id}`, body, token),
  teamMembers: (teamId: string, token: string) =>
    getWithAuth<TeamMemberListResponse>(`/teams/${encodeURIComponent(teamId)}/members`, token),
  addTeamMember: (teamId: string, email: string, token: string) =>
    postWithAuth<TeamMember>(`/teams/${encodeURIComponent(teamId)}/members`, { email }, token),
  removeTeamMember: (teamId: string, userId: string, token: string) =>
    del(`/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`, token),
  deleteService: (id: string, token?: string) => del(`/services/${id}`, token),
  deleteTeam: (id: string, token?: string) => del(`/teams/${encodeURIComponent(id)}`, token),
  me: (token: string) => getWithAuth<MeResponse>('/me', token),
  askAssistant: (body: AssistantQueryRequest, token: string) =>
    postWithAuth<AssistantQueryResponse>('/assistant/query', body, token),
};
