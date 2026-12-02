export const queryKeys = {
  me: ["me"] as const,
  items: {
    all: ["items"] as const,
    list: (q = "") => ["items", "list", q] as const,
    detail: (id: string) => ["items", "detail", id] as const,
  },
};
