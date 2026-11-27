import { mkdirSync, unlinkSync, writeFileSync } from "fs";
import { join } from "path";
import { randomUUID } from "crypto";
import { BadRequestException } from "@nestjs/common";

export const uploadDir = join(process.cwd(), "uploads");

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};

/**
 * 把浏览器传来的图片数据写成文件，并返回可访问的地址。
 * @param dataUrl data URL
 * @returns 以 /api/uploads 开头的地址
 */
export function saveDataUrl(dataUrl: string) {
  const matched = dataUrl.match(/^data:(image\/(?:png|jpeg|webp|gif|svg\+xml));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!matched) throw new BadRequestException("请上传 png、jpg、webp、gif 或 svg 图片");
  const buffer = Buffer.from(matched[2].replace(/\s/g, ""), "base64");
  if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
    throw new BadRequestException("单张图片不能超过 2MB");
  }
  mkdirSync(uploadDir, { recursive: true });
  const name = `${randomUUID()}.${EXTENSIONS[matched[1]]}`;
  writeFileSync(join(uploadDir, name), buffer);
  return `/api/uploads/${name}`;
}

/**
 * 删除已经保存的上传文件。地址不是本服务的上传文件时忽略。
 * @param url 图片地址
 */
export function removeUpload(url: string) {
  if (!url.startsWith("/api/uploads/")) return;
  const name = url.slice("/api/uploads/".length);
  if (!name || name.includes("/") || name.includes("..")) return;
  try {
    unlinkSync(join(uploadDir, name));
  } catch {
    // 文件已经不在磁盘上时，数据库记录仍要删掉。
  }
}
