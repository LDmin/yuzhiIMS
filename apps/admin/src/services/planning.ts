import { api } from "../api";

/**
 * 重算一条物料的补货计划。
 */
export function runItemPlanning(id: string) {
  return api(`/api/planning/run/${id}`, { method: "POST" });
}

/**
 * 重算全部物料的补货计划。
 */
export function runAllPlanning() {
  return api("/api/planning/run-all", { method: "POST" });
}
