import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from "fs";
import { join } from "path";
import { BadRequestException } from "@nestjs/common";
import puppeteer from "puppeteer-core";
import PptxGenJS from "pptxgenjs";
import * as XLSX from "xlsx";

export type DownloadFormat = "csv" | "md" | "html" | "txt" | "xlsx" | "pptx" | "png";

export interface DownloadRequest {
  filename?: string;
  format?: string;
  title?: string;
  content?: string;
  rows?: unknown;
  slides?: unknown;
}

const MIME: Record<DownloadFormat, string> = {
  csv: "text/csv; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  html: "text/html; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  png: "image/png",
};

export const generatedDir = join(process.cwd(), "generated");
const retentionMs = 24 * 60 * 60 * 1000;

/**
 * 删掉超过 1 天的生成文件，并交给调用方清掉对应的下载记录。
 * @param removeRecords 按截止时间删除数据库记录，返回磁盘文件名
 */
export async function purgeExpiredDownloads(removeRecords: (cutoff: Date) => Promise<string[]>) {
  const cutoff = new Date(Date.now() - retentionMs);
  const storedNames = await removeRecords(cutoff);
  for (const name of storedNames) removeFile(name);
  if (!existsSync(generatedDir)) return;
  for (const name of readdirSync(generatedDir)) {
    const path = join(generatedDir, name);
    try {
      const stat = statSync(path);
      if (!stat.isFile() || stat.mtimeMs >= cutoff.getTime()) continue;
      unlinkSync(path);
    } catch {
      // 文件可能刚被删掉，下一轮再试。
    }
  }
}

/**
 * 删除一份生成文件。文件已经不在时忽略。
 * @param name 磁盘文件名
 */
function removeFile(name: string) {
  try {
    unlinkSync(join(generatedDir, name));
  } catch {
    // 记录还在但文件已经不在，继续清下一条。
  }
}

/**
 * 按模型给出的结构生成可下载文件。
 * @param id 文件主键，同时用作磁盘文件名
 * @param request 文件名、格式和正文
 * @returns 展示文件名、MIME 和磁盘上的文件名
 */
export async function writeDownload(id: string, request: DownloadRequest) {
  const format = normalizeFormat(request.format);
  const filename = safeFilename(request.filename || request.title || "报告", format);
  mkdirSync(generatedDir, { recursive: true });
  const storedName = `${id}.${format}`;
  const bytes = await render(format, request, filename);
  writeFileSync(join(generatedDir, storedName), bytes);
  return { filename, mime: MIME[format], storedName };
}

/**
 * 只接受约定的几种格式。
 * @param format 模型给出的格式
 * @returns 规范化后的格式
 */
function normalizeFormat(format: string | undefined): DownloadFormat {
  const value = (format || "md").toLowerCase();
  if (value === "markdown") return "md";
  if (value === "ppt" || value === "powerpoint") return "pptx";
  if (value === "excel") return "xlsx";
  if (value === "image" || value === "png") return "png";
  if (value === "csv" || value === "md" || value === "html" || value === "txt" || value === "xlsx" || value === "pptx") return value;
  throw new BadRequestException("文件格式只支持 csv、md、html、txt、xlsx、pptx、png");
}

/**
 * 去掉路径和危险字符，并补上扩展名。
 * @param name 展示文件名
 * @param format 文件格式
 * @returns 安全的展示文件名
 */
function safeFilename(name: string, format: DownloadFormat) {
  const cleaned = name.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 60) || "报告";
  const stem = cleaned.replace(new RegExp(`\\.${format}$`, "i"), "");
  return `${stem}.${format}`;
}

/**
 * 把不同格式渲染成字节。
 * @param format 文件格式
 * @param request 模型给出的内容
 * @param filename 展示文件名
 * @returns 文件字节
 */
async function render(format: DownloadFormat, request: DownloadRequest, filename: string) {
  const title = (request.title || filename.replace(/\.[^.]+$/, "")).slice(0, 80);
  const content = String(request.content ?? "").slice(0, 100_000);
  if (format === "csv") return Buffer.from(`\uFEFF${content || rowsToCsv(readRows(request.rows))}`, "utf8");
  if (format === "txt" || format === "md") return Buffer.from(content || title, "utf8");
  if (format === "html") {
    const body = content.trim().startsWith("<") ? content : `<pre>${escapeHtml(content || title)}</pre>`;
    return Buffer.from(`<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><title>${escapeHtml(title)}</title><body>${body}</body></html>`, "utf8");
  }
  if (format === "png") return renderPng(title, content);
  if (format === "xlsx") {
    const rows = readRows(request.rows);
    const sheetRows = rows.length ? rows : content.split(/\r?\n/).map((line) => line.split(","));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(sheetRows.length ? sheetRows : [[title]]), "报告");
    return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
  }
  return renderPptx(title, content, request.slides);
}

const chromeCandidates = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/opt/google/chrome/chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter((item): item is string => Boolean(item));

/**
 * 用本机 Chrome 把 HTML 画成 PNG。模型只提供版式，不提供图片字节。
 * @param title 图片标题
 * @param content 完整 HTML 或片段
 * @returns PNG 字节
 */
async function renderPng(title: string, content: string) {
  const html = pngDocument(title, content);
  const executablePath = chromeCandidates.find((item) => existsSync(item));
  if (!executablePath) throw new BadRequestException("没有找到 Chrome，暂时不能把 HTML 渲染成 PNG");
  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ["--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setViewport({ width: 1200, height: 1800, deviceScaleFactor: 2 });
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const url = request.url();
      if (url.startsWith("data:") || url.startsWith("about:")) void request.continue();
      else void request.abort();
    });
    await page.setContent(html, { waitUntil: "domcontentloaded", timeout: 15_000 });
    const target = await page.evaluateHandle(() => {
      const node = [...document.body.children].find((item) => item.tagName !== "SCRIPT" && item.tagName !== "STYLE");
      return node ?? document.body;
    });
    const element = target.asElement();
    if (!element) throw new BadRequestException("图片生成失败");
    const output = await element.screenshot({ type: "png" });
    await target.dispose();
    return Buffer.from(output);
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException(error instanceof Error ? error.message : "图片生成失败");
  } finally {
    await browser.close();
  }
}

/**
 * 把模型给出的 HTML 补成可打开的文档。已经是完整页面时原样使用。
 * @param title 图片标题
 * @param content 模型给出的 HTML
 * @returns 完整 HTML
 */
function pngDocument(title: string, content: string) {
  const trimmed = content.trim();
  if (!trimmed) throw new BadRequestException("生成图片时需要提供 HTML");
  if (/<html[\s>]/i.test(trimmed)) return trimmed;
  const body = trimmed.startsWith("<") ? trimmed : `<pre>${escapeHtml(trimmed)}</pre>`;
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>html,body{margin:0;background:#fff}</style></head><body>${body}</body></html>`;
}

/**
 * 生成一份简单的演示文稿。没有幻灯片结构时，按空行拆成几页。
 * @param title 封面标题
 * @param content 纯文本正文
 * @param slides 模型给出的分页
 * @returns pptx 字节
 */
async function renderPptx(title: string, content: string, slides: unknown) {
  const pages = readSlides(slides, title, content);
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "库存管理系统";
  pptx.title = title;
  for (const page of pages.slice(0, 20)) {
    const slide = pptx.addSlide();
    slide.addText(page.title, { x: 0.6, y: 0.4, w: 12, h: 0.7, fontSize: 28, bold: true, color: "16352C" });
    slide.addText(
      page.bullets.map((item) => ({ text: item, options: { bullet: true, breakLine: true } })),
      { x: 0.8, y: 1.4, w: 11.4, h: 5, fontSize: 18, color: "1C2430" },
    );
  }
  const output = await pptx.write({ outputType: "nodebuffer" });
  if (Buffer.isBuffer(output)) return output;
  if (output instanceof Uint8Array) return Buffer.from(output);
  if (output instanceof ArrayBuffer) return Buffer.from(output);
  throw new BadRequestException("演示文稿生成失败");
}

/**
 * 读取二维表。单元格一律转成字符串。
 * @param value 模型给出的 rows
 * @returns 表格
 */
function readRows(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 200).map((row) => (Array.isArray(row) ? row.slice(0, 20).map((cell) => String(cell ?? "")) : [String(row)]));
}

/**
 * 把表格转成 CSV。
 * @param rows 二维表
 * @returns CSV 文本
 */
function rowsToCsv(rows: string[][]) {
  return rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\n");
}

/**
 * 读取幻灯片。缺省时用正文的空行分页。
 * @param value 模型给出的 slides
 * @param title 封面标题
 * @param content 纯文本正文
 * @returns 标题和要点
 */
function readSlides(value: unknown, title: string, content: string) {
  if (Array.isArray(value) && value.length) {
    return value.slice(0, 20).map((slide, index) => {
      const row = slide && typeof slide === "object" ? (slide as { title?: unknown; bullets?: unknown }) : {};
      const bullets = Array.isArray(row.bullets) ? row.bullets.map((item) => String(item)).slice(0, 12) : [];
      return { title: String(row.title || `第 ${index + 1} 页`), bullets: bullets.length ? bullets : ["（本页没有要点）"] };
    });
  }
  const chunks = content.split(/\n{2,}/).map((chunk) => chunk.trim()).filter(Boolean);
  if (!chunks.length) return [{ title, bullets: ["（没有正文）"] }];
  return chunks.slice(0, 12).map((chunk, index) => ({
    title: index === 0 ? title : `第 ${index + 1} 页`,
    bullets: chunk.split(/\n/).map((line) => line.replace(/^[-*]\s*/, "")).filter(Boolean).slice(0, 12),
  }));
}

/**
 * 转义放进 HTML 的文本。
 * @param value 原文
 * @returns 可安全插入 HTML 的文本
 */
function escapeHtml(value: string) {
  return value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] ?? char);
}
