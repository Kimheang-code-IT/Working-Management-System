/** Application constants: name, routes and limits. */

export const APP_NAME = "Work Management";
export const APP_TAGLINE = "Projects, people and documents in one place";

export const ROUTES = {
  root: "/",
  login: "/login",
  forgotPassword: "/forgot-password",
  dashboard: "/dashboard",
  projects: "/projects",
  project: (id: string) => `/projects/${id}`,
  tasks: "/tasks",
  employees: "/employees",
  employee: (id: string) => `/employees/${id}`,
  departments: "/departments",
  attendance: "/attendance",
  requests: "/requests",
  documents: "/documents",
  documentDetail: (id: string) => `/documents/${id}`,
  meetings: "/meetings",
  meeting: (id: string) => `/meetings/${id}`,
  reports: "/reports",
  users: "/users",
  settings: "/settings",
  help: "/help",
} as const;

/** Shown to people and checked before sending; the API checks everything again. */
export const UPLOAD_LIMITS = { maxFileBytes: 20 * 1024 * 1024, maxFilesPerBatch: 10 } as const;

export const DOCUMENT_EXTENSIONS: readonly string[] = [
  "pdf", "png", "jpg", "jpeg", "webp", "gif", "xlsx", "xls", "csv", "docx", "doc", "pptx", "ppt", "txt", "md", "mp4", "mp3",
];
