export const queryKeys = {
  users: ["users"] as const,
  metadata: ["metadata"] as const,
  prompts: ["prompts"] as const,
  platformCompanies: ["platformCompanies"] as const,
  platformCompanyMembers: (companyId: string) => ["platformCompanyMembers", companyId] as const,
  platformCompanyDepartments: (companyId: string) => ["platformCompanyDepartments", companyId] as const,
  platformCompanyWarehouses: (companyId: string) => ["platformCompanyWarehouses", companyId] as const,
  platformUnassignedUsers: ["platformUnassignedUsers"] as const,
};
