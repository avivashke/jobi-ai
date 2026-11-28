import type {
  AuditLogEntry,
  AuthStatus,
  DocType,
  DocumentCreateLink,
  DocumentDetail,
  DocumentDiffResponse,
  DocumentRecord,
  DocumentUpdate,
  KbAchievementCreate,
  KbAchievementUpdate,
  KbConflictResolve,
  KbEducationCreate,
  KbFormAnswerCreate,
  KbFullSnapshot,
  KbLanguageCreate,
  KbProfileUpdate,
  KbRoleCreate,
  KbRoleUpdate,
  KbSkillCreate,
  Language,
  LlmRouterStatusResponse,
  CoachMessage,
  CoachMessageSend,
  CoachSession,
  CoachSessionCreate,
  CoachSuggestion,
  SignedUrlResponse,
  User,
} from "@jobi/shared";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "") ?? "";

export class ApiClientError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
    };
    throw new ApiClientError(
      errBody.error || `Request failed (${res.status})`,
      res.status,
      errBody.code,
    );
  }
  return (await res.json()) as T;
}

export interface UploadResultItem {
  document: DocumentRecord;
  deduplicated: boolean;
  warnings: string[];
  ingestSummary?: {
    rolesAdded: number;
    achievementsAdded: number;
    skillsAdded: number;
    educationAdded: number;
    languagesAdded: number;
    conflictsRaised: number;
  };
}

export interface CoachSessionDetail {
  session: CoachSession;
  messages: CoachMessage[];
  suggestions: CoachSuggestion[];
  openingHint: string;
}

export interface CoachSendResponse {
  userMessage: CoachMessage;
  assistantMessage: CoachMessage;
  followUpQuestions: string[];
  meta: {
    provider: string;
    model: string;
    cached: boolean;
    escalated: boolean;
    repaired: boolean;
    latencyMs: number;
    piiRedactedCount: number;
    localOnly: boolean;
  };
}

export const api = {
  // Auth
  getAuthStatus: () => requestJson<AuthStatus>("/api/auth/status"),
  register: (payload: {
    email: string;
    password: string;
    displayName?: string;
    preferredLocale?: Language;
  }) =>
    requestJson<{
      authenticated: boolean;
      user: User;
      emailVerification?: { delivery: string; emailVerified: boolean };
      devVerifyUrl?: string;
    }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  passwordLogin: (email: string, password: string) =>
    requestJson<{ authenticated: boolean; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  changePassword: (currentPassword: string, newPassword: string) =>
    requestJson<{ ok: boolean }>("/api/auth/password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  requestPasswordReset: (email: string) =>
    requestJson<{ ok: boolean; devResetUrl?: string }>("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token: string, password: string) =>
    requestJson<{ ok: boolean; email: string }>("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, password }),
    }),
  verifyEmail: (token: string) =>
    requestJson<{ ok: boolean; email: string; emailVerified: boolean }>(
      "/api/auth/verify-email",
      { method: "POST", body: JSON.stringify({ token }) },
    ),
  resendVerification: () =>
    requestJson<{ sent: boolean; delivery: string; devVerifyUrl?: string }>(
      "/api/auth/resend-verification",
      { method: "POST" },
    ),
  requestMagicLink: (email: string) =>
    requestJson<{
      sent: boolean;
      delivery?: string;
      expiresAt: string;
      devToken?: string;
      devMagicUrl?: string;
    }>(
      "/api/auth/magic-link",
      { method: "POST", body: JSON.stringify({ email }) },
    ),
  verifyMagicLink: (token: string) =>
    requestJson<{ authenticated: boolean; user: User }>("/api/auth/verify", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  devLogin: (email?: string, displayName?: string) =>
    requestJson<{ authenticated: boolean; user: User }>("/api/auth/dev-login", {
      method: "POST",
      body: JSON.stringify({ email, displayName }),
    }),
  logout: () => requestJson<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  updatePreferences: (payload: { displayName?: string; preferredLocale?: Language }) =>
    requestJson<{ user: User }>("/api/auth/me", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  // Health
  getHealth: () =>
    requestJson<{
      status: string;
      app: string;
      env: string;
      phase: number;
      bindings: { d1: boolean; r2: boolean; kv: boolean; ai: boolean };
    }>("/api/health"),

  // Documents & Upload Center
  listDocuments: (docType?: DocType) =>
    requestJson<{ documents: DocumentRecord[] }>(
      docType ? `/api/documents?docType=${encodeURIComponent(docType)}` : "/api/documents",
    ),
  getDocument: (id: string) =>
    requestJson<{ document: DocumentDetail }>(`/api/documents/${encodeURIComponent(id)}`),
  uploadFiles: (params: {
    files: File[];
    docType: Exclude<DocType, "link">;
    versionLabel?: string;
    targetRole?: string;
    language?: Language;
    isMaster?: boolean;
    localOnlyProcessing?: boolean;
    attachEnabled?: boolean;
    relevanceTags?: string[];
  }) => {
    const fd = new FormData();
    for (const f of params.files) {
      fd.append("files", f);
    }
    fd.append("docType", params.docType);
    if (params.versionLabel) fd.append("versionLabel", params.versionLabel);
    if (params.targetRole) fd.append("targetRole", params.targetRole);
    if (params.language) fd.append("language", params.language);
    fd.append("isMaster", String(Boolean(params.isMaster)));
    fd.append("localOnlyProcessing", String(Boolean(params.localOnlyProcessing)));
    fd.append("attachEnabled", String(Boolean(params.attachEnabled)));
    if (params.relevanceTags?.length) {
      fd.append("relevanceTags", params.relevanceTags.join(","));
    }
    return requestJson<{ uploaded: UploadResultItem[] }>("/api/documents/upload", {
      method: "POST",
      body: fd,
    });
  },
  addLink: (payload: DocumentCreateLink) =>
    requestJson<{ document: DocumentRecord }>("/api/documents/link", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateDocument: (id: string, payload: DocumentUpdate) =>
    requestJson<{ document: DocumentRecord }>(`/api/documents/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  reparseDocument: (id: string, overrideText?: string) =>
    requestJson<{
      document: DocumentDetail;
      warnings: string[];
      ingestSummary?: UploadResultItem["ingestSummary"];
    }>(`/api/documents/${encodeURIComponent(id)}/reparse`, {
      method: "POST",
      body: JSON.stringify({ overrideText }),
    }),
  getSignedDownloadUrl: (id: string) =>
    requestJson<SignedUrlResponse>(`/api/documents/${encodeURIComponent(id)}/signed-url`, {
      method: "POST",
    }),
  deleteDocument: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/documents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  diffDocuments: (a: string, b: string) =>
    requestJson<DocumentDiffResponse>(
      `/api/documents/diff?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`,
    ),

  // Knowledge Base
  getKb: () => requestJson<KbFullSnapshot>("/api/kb"),
  updateProfile: (payload: KbProfileUpdate) =>
    requestJson<{ profile: KbFullSnapshot["profile"] }>("/api/kb/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  createRole: (payload: KbRoleCreate) =>
    requestJson<{ role: KbFullSnapshot["roles"][number] }>("/api/kb/roles", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateRole: (id: string, payload: KbRoleUpdate) =>
    requestJson<{ ok: boolean }>(`/api/kb/roles/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteRole: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/kb/roles/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  createAchievement: (payload: KbAchievementCreate) =>
    requestJson<{ id: string }>("/api/kb/achievements", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateAchievement: (id: string, payload: KbAchievementUpdate) =>
    requestJson<{ ok: boolean }>(`/api/kb/achievements/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteAchievement: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/kb/achievements/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  createSkill: (payload: KbSkillCreate) =>
    requestJson<{ ok: boolean }>("/api/kb/skills", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateSkill: (id: string, payload: Partial<KbSkillCreate>) =>
    requestJson<{ ok: boolean }>(`/api/kb/skills/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteSkill: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/kb/skills/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  createEducation: (payload: KbEducationCreate) =>
    requestJson<{ id: string }>("/api/kb/education", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateEducation: (id: string, payload: Partial<KbEducationCreate>) =>
    requestJson<{ ok: boolean }>(`/api/kb/education/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteEducation: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/kb/education/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  createLanguage: (payload: KbLanguageCreate) =>
    requestJson<{ ok: boolean }>("/api/kb/languages", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteLanguage: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/kb/languages/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  createFormAnswer: (payload: KbFormAnswerCreate) =>
    requestJson<{ ok: boolean }>("/api/kb/form-answers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteFormAnswer: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/kb/form-answers/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  resolveConflict: (id: string, payload: KbConflictResolve) =>
    requestJson<{ ok: boolean; status: string; resolvedValue: string | null }>(
      `/api/kb/conflicts/${encodeURIComponent(id)}/resolve`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  // Career Coach (Phase 2)
  getCoachStatus: () => requestJson<LlmRouterStatusResponse>("/api/coach/status"),
  testAiConnection: (localOnly = false) =>
    requestJson<{
      ok: boolean;
      provider: string;
      model: string;
      latencyMs: number;
      replyPreview: string;
    }>("/api/coach/test-ai", {
      method: "POST",
      body: JSON.stringify({ localOnly }),
    }),
  listCoachSessions: () =>
    requestJson<{ sessions: CoachSession[] }>("/api/coach/sessions"),
  createCoachSession: (payload: CoachSessionCreate) =>
    requestJson<{ session: CoachSession; openingHint: string }>("/api/coach/sessions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getCoachSession: (id: string) =>
    requestJson<CoachSessionDetail>(`/api/coach/sessions/${encodeURIComponent(id)}`),
  deleteCoachSession: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/coach/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  sendCoachMessage: (id: string, payload: CoachMessageSend) =>
    requestJson<CoachSendResponse>(
      `/api/coach/sessions/${encodeURIComponent(id)}/messages`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  acceptCoachSuggestion: (id: string) =>
    requestJson<{ ok: boolean; status: string; appliedEntityId: string | null }>(
      `/api/coach/suggestions/${encodeURIComponent(id)}/accept`,
      { method: "POST", body: JSON.stringify({}) },
    ),
  dismissCoachSuggestion: (id: string) =>
    requestJson<{ ok: boolean; status: string; appliedEntityId: string | null }>(
      `/api/coach/suggestions/${encodeURIComponent(id)}/dismiss`,
      { method: "POST", body: JSON.stringify({}) },
    ),

  // Account & Audit
  getAuditLogs: () => requestJson<{ logs: AuditLogEntry[] }>("/api/account/audit-logs"),
  getExportUrl: () => `${API_BASE}/api/account/export`,
  deleteAllData: () =>
    requestJson<{ deleted: boolean }>("/api/account/data", {
      method: "DELETE",
      body: JSON.stringify({ confirm: "DELETE_ALL_MY_DATA" }),
    }),
};
