export const queryKeys = {
  items: {
    all: ["items"] as const,
    list: (q = "") => ["items", "list", q] as const,
    detail: (id: string) => ["items", "detail", id] as const,
  },
  groups: (type: string) => ["groups", type] as const,
  documents: ["documents"] as const,
  dashboard: ["dashboard"] as const,
  users: ["users"] as const,
  metadata: ["metadata"] as const,
  prompts: ["prompts"] as const,
};
