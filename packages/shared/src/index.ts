export type ServiceType = 'api' | 'db' | 'web' | 'ml' | 'tool';
export type ServiceLifecycle = 'production' | 'beta' | 'deprecated';
export type ServiceTier = 1 | 2 | 3;
export type ManagementSource = 'portal' | 'repository';

export interface Team {
  id: string;
  name: string;
  slackChannel: string | null;
  onCallSchedule: string | null;
  managementSource: ManagementSource;
}

export interface ServiceLink {
  id: number;
  url: string;
  title: string | null;
  type: 'runbook' | 'dashboard' | 'docs' | 'other';
}

export interface Service {
  id: string;
  name: string;
  description: string | null;
  type: ServiceType;
  tier: ServiceTier;
  lifecycle: ServiceLifecycle;
  ownerTeamId: string | null;
  owner: Team | null;
  language: string | null;
  repository: string | null;
  sloTarget: string | null;
  sloWindow: string | null;
  tags: string[];
  links: ServiceLink[];
  /** Upstream service ids this service declares in its catalog-info.yaml. */
  dependencies: string[];
  createdAt: string;
  updatedAt: string;
  managementSource: ManagementSource;
  /**
   * When it was imported from GitHub; null for any other service. An imported
   * service that is still portal-managed can be handed to its repository.
   */
  importedAt: string | null;
}

export interface ServiceListResponse {
  data: Service[];
  total: number;
}

export type ScorecardStatus = 'pass' | 'fail' | 'skip';
export type ScorecardCategory = 'basics' | 'observability' | 'security' | 'reliability';

export interface ScorecardCheckResult {
  checkId: string;
  label: string;
  category: ScorecardCategory;
  weight: number;
  status: ScorecardStatus;
  message: string | null;
  /** When this outcome was first recorded; unchanged results are not rewritten. */
  since: string;
}

export interface ServiceScorecardResponse {
  serviceId: string;
  /** Weighted share of applicable checks passing, 0-100. Null when none apply or none have run. */
  score: number | null;
  results: ScorecardCheckResult[];
}

export interface ScorecardSummaryCheck {
  checkId: string;
  label: string;
  category: ScorecardCategory;
  weight: number;
  passCount: number;
  failCount: number;
  /** Services the check does not apply to; they count neither way in the pass rate. */
  skipCount: number;
}

export interface ScorecardSummaryService {
  serviceId: string;
  serviceName: string;
  tier: ServiceTier;
  owner: { id: string; name: string } | null;
  /** Null when no check applies or none has run. */
  score: number | null;
  failingCheckIds: string[];
}

export interface ScorecardSummaryResponse {
  /** Mean of the scored services' scores, 0-100. Null when nothing is scored. */
  averageScore: number | null;
  serviceCount: number;
  scoredServiceCount: number;
  /** Enabled checks only, heaviest first. */
  checks: ScorecardSummaryCheck[];
  /** Lowest score first; unscored services last. */
  services: ScorecardSummaryService[];
}

/** A check whose outcome now differs from the start of the period. */
export interface ScorecardChange {
  serviceId: string;
  serviceName: string;
  tier: ServiceTier;
  owner: { id: string; name: string } | null;
  checkId: string;
  checkLabel: string;
  message: string | null;
  changedAt: string;
}

export interface ScorecardChangesResponse {
  /** Start of the period the current outcomes are compared with. */
  since: string;
  /** Passing then, failing now. Newest first. */
  worse: ScorecardChange[];
  /** Failing then, passing now. Newest first. */
  better: ScorecardChange[];
}

export interface ScorecardTrendPoint {
  at: string;
  /** Null before any service had a score. */
  averageScore: number | null;
  scoredServiceCount: number;
}

export interface ScorecardTrendResponse {
  /** One point a day, oldest first; the last is now. */
  points: ScorecardTrendPoint[];
}

export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error';

export interface ServiceLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  message: string;
  labels: Record<string, string>;
}

export interface ServiceLogListResponse {
  data: ServiceLogEntry[];
  /** True when no log backend is connected and these lines are made up. */
  sample: boolean;
  next_cursor: string | null;
}

export interface ServiceDocSummary {
  id: number;
  path: string;
  title: string;
}

export interface ServiceDoc extends ServiceDocSummary {
  contentMd: string;
  sourceRepository: string | null;
  sourceSha: string | null;
  uploadedByUserId: string | null;
  updatedByUserId: string | null;
  fetchedAt: string;
}

export interface ServiceDocListResponse {
  data: ServiceDocSummary[];
}

export interface TechDocsIndexEntry {
  service: { id: string; name: string; type: ServiceType; tier: ServiceTier };
  docs: ServiceDocSummary[];
}

export interface TechDocsIndexResponse {
  data: TechDocsIndexEntry[];
}

export interface UploadServiceDocRequest {
  filename: string;
  contentMd: string;
  overwrite: boolean;
}

export interface UploadServiceDocResponse {
  data: ServiceDoc;
  operation: 'created' | 'updated';
}

export interface TeamWithStats extends Team {
  serviceCount: number;
  tier1Count: number;
  tier2Count: number;
  tier3Count: number;
  averageScorecardHealth: number | null;
  scoredServiceCount: number;
  openOwnershipGaps: {
    serviceId: string;
    serviceName: string;
    message: string | null;
  }[];
  services: {
    id: string;
    name: string;
    type: ServiceType;
    tier: ServiceTier;
    scorecardHealth: number | null;
    hasOwnershipGap: boolean;
  }[];
}

export interface TeamListResponse {
  data: TeamWithStats[];
  total: number;
  unownedServiceCount: number;
}

export interface CreateServiceRequest {
  id: string;
  name: string;
  type: ServiceType;
  tier: ServiceTier;
  lifecycle: ServiceLifecycle;
  ownerTeamId?: string;
  description?: string;
  language?: string;
  repository?: string;
}

export interface CreateTeamRequest {
  id: string;
  name: string;
  slackChannel?: string | null;
  onCallSchedule?: string | null;
}

export interface UpdateServiceRequest {
  name: string;
  type: ServiceType;
  tier: ServiceTier;
  lifecycle: ServiceLifecycle;
  ownerTeamId: string | null;
  description: string | null;
  language: string | null;
  repository: string | null;
  sloTarget: string | null;
  sloWindow: string | null;
  tags: string[];
}

export interface TeamMember {
  userId: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  addedAt: string;
}

export interface TeamMemberListResponse {
  data: TeamMember[];
  total: number;
}

export interface AddTeamMemberRequest {
  /** Email of a user who has signed in to DaleelEx at least once. */
  email: string;
}

export interface UpdateTeamRequest {
  name: string;
  slackChannel: string | null;
  onCallSchedule: string | null;
}

export interface UpdateServiceDocRequest {
  filename: string;
  contentMd: string;
  /** fetchedAt of the revision the client loaded; a mismatch means someone
   * else saved in between and the edit is rejected with document_modified. */
  baseFetchedAt: string;
}

export interface HealthResponse {
  status: 'ok';
  version: string;
}

export interface StatsResponse {
  teamCount: number;
  serviceCount: number;
  docCount: number;
}

export interface MeResponse {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
}

export interface JenkinsHealthResponse {
  provider: 'jenkins';
  configured: boolean;
  reachable: boolean;
  authenticated: boolean;
  baseUrl: string | null;
  mode: 'anonymous' | 'basic_auth' | 'not_configured';
  status: 'ok' | 'auth_required' | 'unreachable' | 'not_configured';
  version: string | null;
  message: string;
  checkedAt: string;
}

export interface JenkinsConfigResponse {
  baseUrl: string | null;
  username: string | null;
  tokenSet: boolean;
  source: 'db' | 'env' | 'none';
}

export interface JenkinsConfigRequest {
  baseUrl: string;
  username?: string;
  token?: string;
}

export interface JenkinsTestResponse {
  ok: boolean;
  message: string;
  version: string | null;
}

export interface LokiConfigResponse {
  baseUrl: string | null;
  /** The stream label that carries the catalog service ID. */
  serviceLabel: string;
  /** Where the active config comes from; `none` means the Logs tab serves mock lines. */
  source: 'db' | 'env' | 'none';
}

export interface LokiConfigRequest {
  baseUrl: string;
  serviceLabel?: string;
}

export interface LokiTestResponse {
  ok: boolean;
  message: string;
  /** Whether Loki currently has streams carrying the service label; null if unknown. */
  labelFound: boolean | null;
}

export interface AssistantQueryRequest {
  /** 1-500 characters; the API answers 422 `validation_failed` otherwise. */
  question: string;
}

/**
 * A catalogue record or document the answer was built from. `asOf` is that
 * source's freshness: the catalogue record's last update, the scorecard run,
 * or when the document was fetched. Null when unknown, and for `list`, which is read
 * live from the catalogue.
 */
export type AssistantCitation =
  | { kind: 'service'; serviceId: string; serviceName: string; asOf: string | null }
  | { kind: 'team'; teamId: string; teamName: string; asOf: string | null }
  | { kind: 'list'; list: 'teams' | 'services'; asOf: null }
  | {
      kind: 'doc';
      serviceId: string;
      serviceName: string;
      docId: number;
      title: string;
      path: string;
      asOf: string | null;
    };

export interface AssistantQueryResponse {
  answer: string;
  /** False when DaleelEx had too little matching data and the answer is the fixed decline. */
  grounded: boolean;
  citations: AssistantCitation[];
}

/** Stable `error.code` values the assistant endpoint can return besides auth and validation. */
export type AssistantErrorCode =
  | 'assistant_not_configured'
  | 'assistant_unavailable'
  | 'assistant_timeout'
  | 'assistant_overloaded';

/** A GitHub repository that is not in the catalogue yet. Nothing here is confirmed. */
export interface RepositoryCandidate {
  /** "owner/repo" */
  repository: string;
  description: string | null;
  language: string | null;
  topics: string[];
  fork: boolean;
  private: boolean;
  pushedAt: string | null;
  suggestedId: string;
  suggestedName: string;
  /**
   * From CODEOWNERS, likeliest first. `teamName` is null when the portal has no
   * team with that ID yet.
   */
  suggestedOwners: { teamId: string; teamName: string | null }[];
  /** An admin has said this is not a service. */
  ignored: boolean;
}

export interface RepositoryCandidateListResponse {
  data: RepositoryCandidate[];
  total: number;
  /** When the ingestor last saw any of these; null when there are none. */
  scannedAt: string | null;
}

/** One repository to turn into a service. Everything else comes from the stored candidate. */
export interface ImportRepositoryItem {
  repository: string;
  id: string;
  name: string;
  type: ServiceType;
  tier: ServiceTier;
  lifecycle: ServiceLifecycle;
  ownerTeamId: string | null;
  /** Creates the owner team under this name if the portal does not have it yet. */
  newTeamName?: string;
}

export interface ImportRepositoriesRequest {
  items: ImportRepositoryItem[];
}

export type ImportFailureCode =
  | 'candidate_not_found'
  | 'repository_already_registered'
  | 'service_id_conflict'
  | 'team_not_found'
  | 'import_failed';

/** Repositories are imported independently, so one response can hold both outcomes. */
export interface ImportRepositoriesResponse {
  imported: { repository: string; serviceId: string }[];
  failed: { repository: string; code: ImportFailureCode; message: string }[];
}

export interface IgnoreRepositoriesRequest {
  repositories: string[];
  /** False puts them back on the waiting list. */
  ignored: boolean;
}

export interface IgnoreRepositoriesResponse {
  updated: number;
}

export type SyncStepId = 'catalog' | 'docs' | 'scorecards';

/** `off` means the step is not configured, which is a choice rather than a failure. */
export type SyncStepStatus = 'ok' | 'problems' | 'failed' | 'off';

/** Why a step is not `ok`. Stable codes: the ingestor records them and the web app words the advice. */
export type SyncReason =
  | 'no_token'
  | 'no_org'
  | 'token_rejected'
  | 'access_denied'
  | 'rate_limited'
  | 'not_found'
  | 'github_error'
  | 'unreachable'
  | 'nothing_found'
  | 'invalid_files'
  | 'file_warnings'
  | 'unknown';

export interface SyncStepResult {
  step: SyncStepId;
  status: SyncStepStatus;
  /** The first cause met; null when `ok`. */
  reason: SyncReason | null;
  /** The underlying message, for whoever has to dig. Can name private repositories. */
  detail: string | null;
  /** Services synced or checked. */
  done: number;
  /** Repositories, services or checks that could not be read or run. */
  failed: number;
  /** catalog-info.yaml files that were read but could not be used. */
  invalid: number;
}

export interface SyncRun {
  startedAt: string;
  finishedAt: string;
  steps: SyncStepResult[];
}

export interface SyncStatusResponse {
  /**
   * `never`: no run is recorded. `overdue`: a scheduled run should have started
   * by now. `stalled`: the newest run started long ago and never finished.
   */
  health: 'never' | 'current' | 'overdue' | 'stalled';
  /** When the newest run started, if it has not finished. */
  unfinishedSince: string | null;
  /** Minutes between runs; null when runs are started by hand. */
  intervalMinutes: number | null;
  /** The newest run that finished. */
  lastRun: SyncRun | null;
}

/** Something wrong with one repository or service, still true when it was last checked. */
export interface SyncIssue {
  id: number;
  step: SyncStepId;
  /** `file_warnings` did not stop anything syncing; every other reason did. */
  reason: SyncReason;
  /** "owner/repo", when there is one. */
  repository: string | null;
  service: { id: string; name: string } | null;
  messages: string[];
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface SyncIssueListResponse {
  /** What stopped something syncing first, then longest-standing first. */
  data: SyncIssue[];
  total: number;
}

/** A sync problem as everyone signed in sees it on the service's own page. */
export type ServiceSyncIssue = Pick<
  SyncIssue,
  'id' | 'step' | 'reason' | 'repository' | 'firstSeenAt'
> & {
  /** Only what is wrong with the service's own file. Raw errors are for administrators. */
  messages: string[];
};

export interface ServiceSyncIssuesResponse {
  data: ServiceSyncIssue[];
  /** Steps the last run could not do for any service, so this one's data may be old. */
  interrupted: Extract<SyncStepId, 'docs' | 'scorecards'>[];
}
