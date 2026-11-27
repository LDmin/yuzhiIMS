import { BadRequestException } from "@nestjs/common";
import * as XLSX from "xlsx";

export interface IncomingAttachment {
  name: string;
  mime: string;
  dataUrl: string;
}

export interface PreparedAttachments {
  prompt: string;
  images: string[];
}

const TEXT_EXTENSIONS = new Set(["csv", "txt", "json", "md"]);
const SHEET_EXTENSIONS = new Set(["xlsx", "xls"]);
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);

/**
 * 把对话附件整理成模型可读的文本，图片则保留成 data URL。
 * @param message 用户输入，可以为空
 * @param attachments 图片或表格
 * @returns 写入会话的提示词，以及要随消息发送的图片
 */
export function prepareAttachments(message: string, attachments: IncomingAttachment[] = []): PreparedAttachments {
  if (attachments.length > 4) throw new BadRequestException("一次最多附加 4 个文件");
  const images: string[] = [];
  const sections: string[] = [];
  for (const file of attachments) {
    const name = file.name.trim().slice(0, 80) || "附件";
    const ext = extensionOf(name, file.mime);
    const bytes = decodeDataUrl(file.dataUrl);
    if (IMAGE_EXTENSIONS.has(ext)) {
      images.push(file.dataUrl);
      sections.push(`图片：${name}`);
      continue;
    }
    if (SHEET_EXTENSIONS.has(ext)) {
      sections.push(`表格 ${name}：\n${sheetText(bytes, name)}`);
      continue;
    }
    if (TEXT_EXTENSIONS.has(ext) || file.mime.startsWith("text/")) {
      sections.push(`文件 ${name}：\n${decodeText(bytes).slice(0, 12_000)}`);
      continue;
    }
    throw new BadRequestException(`暂不支持这个附件：${name}。请使用图片、CSV、TXT 或 Excel。`);
  }
  const text = message.trim() || (attachments.length ? "请根据附件处理。" : "");
  if (!text) throw new BadRequestException("请输入内容或添加附件");
  const prompt = [text, ...sections].join("\n\n").slice(0, 20_000);
  return { prompt, images };
}

/**
 * 从文件名或 MIME 推断扩展名。
 * @param name 原始文件名
 * @param mime 浏览器给出的类型
 * @returns 小写扩展名
 */
function extensionOf(name: string, mime: string) {
  const fromName = name.split(".").pop()?.toLowerCase() ?? "";
  if (fromName && fromName !== name.toLowerCase()) return fromName;
  if (mime === "text/csv") return "csv";
  if (mime === "text/plain") return "txt";
  if (mime === "application/json") return "json";
  if (mime.includes("spreadsheet") || mime === "application/vnd.ms-excel") return "xlsx";
  if (mime === "image/jpeg") return "jpg";
  if (mime.startsWith("image/")) return mime.slice("image/".length);
  return fromName;
}

/**
 * 解码 data URL，并限制单文件 2MB。
 * @param dataUrl 浏览器读取的 data URL
 * @returns 文件字节
 */
function decodeDataUrl(dataUrl: string) {
  const matched = /^data:([^;,]+)?;base64,([a-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!matched) throw new BadRequestException("附件内容无法读取");
  const bytes = Buffer.from(matched[2].replace(/\s/g, ""), "base64");
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) throw new BadRequestException("单个附件不能超过 2MB");
  return bytes;
}

/**
 * 把 Excel 的每个工作表转成 CSV 文本。
 * @param bytes 工作簿内容
 * @param name 文件名，用于错误提示
 * @returns 供模型阅读的表格文本
 */
function sheetText(bytes: Buffer, name: string) {
  try {
    const book = XLSX.read(bytes, { type: "buffer" });
    return book.SheetNames.map((sheet) => `# ${sheet}\n${XLSX.utils.sheet_to_csv(book.Sheets[sheet])}`).join("\n\n").slice(0, 12_000);
  } catch {
    throw new BadRequestException(`无法读取表格：${name}`);
  }
}

/**
 * 按 UTF-8 读取文本，并去掉 Excel 导出的 BOM。
 * @param bytes 文件字节
 * @returns 文本
 */
function decodeText(bytes: Buffer) {
  return bytes.toString("utf8").replace(/^\uFEFF/, "");
}
