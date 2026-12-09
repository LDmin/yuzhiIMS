import { api } from "../api";

export type MetadataTarget = "item" | "warehouse" | "supplier";
export type MetadataFieldType = "text" | "number" | "date" | "boolean" | "select";

export interface MetadataField {
  id: string;
  target: MetadataTarget;
  code: string;
  label: string;
  fieldType: MetadataFieldType;
  required: boolean;
  options: string[];
  sortOrder: number;
  enabled: boolean;
  description: string | null;
}

export interface MetadataFieldInput {
  target: MetadataTarget;
  fieldType: MetadataFieldType;
  code: string;
  label: string;
  description: string | null;
  options: string[];
  sortOrder: number;
  required: boolean;
  enabled: boolean;
}

/**
 * 读取全部自定义字段。
 */
export function listMetadataFields() {
  return api<MetadataField[]>("/api/metadata/fields");
}

/**
 * 新建一个自定义字段。
 */
export function createMetadataField(body: MetadataFieldInput) {
  return api("/api/metadata/fields", { method: "POST", body: JSON.stringify(body) });
}

/**
 * 修改自定义字段。只传启用开关时也可以。
 */
export function updateMetadataField(id: string, body: Partial<MetadataFieldInput>) {
  return api(`/api/metadata/fields/${id}`, { method: "PATCH", body: JSON.stringify(body) });
}

/**
 * 删除一个自定义字段。
 */
export function deleteMetadataField(id: string) {
  return api(`/api/metadata/fields/${id}`, { method: "DELETE" });
}
