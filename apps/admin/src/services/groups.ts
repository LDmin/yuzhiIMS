import { api } from "../api";

export interface GroupRow {
  id: string;
  code: string;
  name: string;
  type: string;
  memberCount: number;
}

/**
 * 按分组类型读取分组。分类页用 seasonal。
 */
export function listGroups(type: string) {
  return api<GroupRow[]>(`/api/groups?type=${encodeURIComponent(type)}`);
}

/**
 * 新建一个分组。
 */
export function createGroup(body: { code: string; name: string; type: string }) {
  return api("/api/groups", { method: "POST", body: JSON.stringify(body) });
}

/**
 * 修改分组编号和名称。
 */
export function updateGroup(id: string, body: { code: string; name: string }) {
  return api(`/api/groups/${id}`, { method: "PATCH", body: JSON.stringify(body) });
}

/**
 * 删除一个分组。
 */
export function deleteGroup(id: string) {
  return api(`/api/groups/${id}`, { method: "DELETE" });
}
