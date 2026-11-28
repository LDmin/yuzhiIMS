import { DownloadOutlined, PaperClipOutlined } from "@ant-design/icons";
import { Bubble, Conversations, Prompts, Sender } from "@ant-design/x";
import { XMarkdown } from "@ant-design/x-markdown";
import { App, Button, Card, Tag, Upload } from "antd";
import { useEffect, useRef, useState } from "react";
import { downloadFile, loadAiChats, postEventStream, saveAiChats, type CachedChat, type ChatStreamEvent } from "../api";
import "@ant-design/x-markdown/themes/light.css";

interface ChatAttachment {
  name: string;
  mime: string;
  dataUrl: string;
}

interface ChatFile {
  id: string;
  fileId?: string;
  filename?: string;
}

interface ChatBubble {
  id: string;
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
  files?: ChatFile[];
}

interface Desk {
  chats: CachedChat<ChatBubble>[];
  activeId: string;
}

/**
 * 生成会话和消息编号。页面走 HTTP 时浏览器没有 randomUUID。
 */
function newId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * 建一段还没说话的会话。
 */
function blankChat(): CachedChat<ChatBubble> {
  return { id: newId(), title: "新对话", updatedAt: Date.now(), bubbles: [] };
}

/**
 * 从浏览器缓存恢复会话。没有记录时给一段空白对话。
 */
function readDesk(): Desk {
  const chats = loadAiChats<ChatBubble>()
    .map((chat) => ({ ...chat, bubbles: chat.bubbles.map((bubble) => ({ ...bubble, streaming: false })) }))
    .sort((left, right) => right.updatedAt - left.updatedAt);
  const ready = chats.length ? chats : [blankChat()];
  return { chats: ready, activeId: ready[0].id };
}

/**
 * 用用户第一句话做会话标题。
 * @param text 用户消息
 */
function chatTitle(text: string) {
  const line = text.split("\n")[0].trim();
  if (!line) return "新对话";
  return line.length > 18 ? `${line.slice(0, 18)}…` : line;
}

/**
 * 改某一段会话里的气泡，其它会话保持不动。
 * @param desk 当前会话台
 * @param localId 要修改的会话
 * @param recipe 由旧气泡得到新气泡
 * @param patch 一并写入的标题或服务端会话号
 */
function updateBubbles(
  desk: Desk,
  localId: string,
  recipe: (bubbles: ChatBubble[]) => ChatBubble[],
  patch?: Partial<CachedChat<ChatBubble>>,
): Desk {
  return {
    ...desk,
    chats: desk.chats.map((chat) => (chat.id === localId ? { ...chat, ...patch, bubbles: recipe(chat.bubbles) } : chat)),
  };
}

const prompts = [
  { key: "stock", label: "TEE-Black 现在还能发多少" },
  { key: "why", label: "为什么 TEE-Black 低于再订货点" },
  { key: "explain", label: "解释 TEE-White 的安全库存和订货量" },
  { key: "reorder", label: "哪些物料该补货" },
  { key: "supplier", label: "按供应商整理一份补货建议" },
  { key: "exceptions", label: "最近有没有需求突然变大或连续没卖动的物料" },
  { key: "simulate", label: "如果 TEE-Black 的需求高 20%，再订货点会怎样" },
  { key: "method", label: "比较 TEE-Black 六种预测方法哪个误差更小" },
  { key: "audit", label: "有没有缺供应商或长期没跑预测的物料" },
  { key: "report", label: "把低于再订货点的物料做成一张表" },
];

const streamingOn = { streaming: true };
const streamingOff = { streaming: false };

/**
 * 把助手回复里的 Markdown 渲染成标题、表格和加粗。流式输出时补全未写完的语法。
 * @param content 目前已经收到的原文
 * @param info 气泡上的流式标记
 */
function renderAssistant(content: unknown, info?: { extraInfo?: { streaming?: boolean } }) {
  const text = typeof content === "string" ? content : "";
  const streaming = Boolean(info?.extraInfo?.streaming);
  if (!text.trim()) return streaming ? <span className="text-muted">正在查询…</span> : null;
  return (
    <XMarkdown
      className="x-markdown-light overflow-x-auto [&_h1]:mt-0 [&_h2]:mt-0 [&_h3]:mt-0 [&_table]:mb-2 [&_table]:w-max [&_table]:min-w-full [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap"
      content={text}
      streaming={streaming ? { hasNextChunk: true, incompleteMarkdown: "complete", incremental: true, tail: true } : false}
    />
  );
}

const roles = {
  user: { placement: "end" as const, variant: "filled" as const },
  assistant: {
    placement: "start" as const,
    variant: "outlined" as const,
    contentRender: renderAssistant,
  },
};

/**
 * 前台库存问答。只能查询，不能办理出入库。
 */
export function AiPage() {
  const { message } = App.useApp();
  const [text, setText] = useState("");
  const [desk, setDesk] = useState(readDesk);
  const [loading, setLoading] = useState(false);
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const active = desk.chats.find((chat) => chat.id === desk.activeId) ?? desk.chats[0];
  const bubbles = active.bubbles;
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    saveAiChats(
      desk.chats.map((chat) => ({
        ...chat,
        bubbles: chat.bubbles.map((bubble) => ({ ...bubble, streaming: false })),
      })),
    );
  }, [desk.chats]);

  useEffect(() => () => abortRef.current?.abort(), []);

  /**
   * 把一条问题发给前台查询助手，并按 SSE 增量追加回复。
   * @param raw 用户输入或快捷问题
   */
  async function send(raw: string) {
    const content = raw.trim();
    const files = attachments;
    if ((!content && !files.length) || loading) return;
    const messageText = content || "请根据附件处理。";
    const localId = activeRef.current.id;
    const serverId = activeRef.current.serverId;
    const assistantId = newId();
    const userText = files.length ? `${messageText}\n附件：${files.map((file) => file.name).join("、")}` : messageText;
    setText("");
    setAttachments([]);
    setDesk((current) => {
      const chat = current.chats.find((item) => item.id === localId);
      const named = chat?.bubbles.some((bubble) => bubble.role === "user");
      const next = updateBubbles(
        current,
        localId,
        (items) => [
          ...items,
          { id: newId(), role: "user", content: userText },
          { id: assistantId, role: "assistant", content: "", streaming: true, files: [] },
        ],
        { title: named ? chat?.title : chatTitle(messageText), updatedAt: Date.now() },
      );
      return { ...next, chats: [...next.chats].sort((left, right) => right.updatedAt - left.updatedAt) };
    });
    setLoading(true);
    const abort = new AbortController();
    abortRef.current = abort;
    try {
      await postEventStream(
        "/api/ai/chat",
        { message: messageText, channel: "portal", conversationId: serverId, attachments: files },
        abort.signal,
        (event) => applyEvent(assistantId, event),
      );
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        message.error(error instanceof Error ? error.message : "发送失败");
      }
    } finally {
      if (abortRef.current === abort) {
        abortRef.current = null;
        setLoading(false);
      }
      setDesk((current) =>
        updateBubbles(current, localId, (items) => items.map((bubble) => (bubble.id === assistantId ? { ...bubble, streaming: false } : bubble))),
      );
    }

    /**
     * 把流式事件写进当前助手气泡，并记下可下载文件。
     * @param id 助手气泡主键
     * @param event 服务端事件
     */
    function applyEvent(id: string, event: ChatStreamEvent) {
      if (event.type === "conversation") {
        setDesk((current) => updateBubbles(current, localId, (items) => items, { serverId: event.conversationId }));
        if (activeRef.current.id === localId) activeRef.current = { ...activeRef.current, serverId: event.conversationId };
      }
      if (event.type === "delta") {
        setDesk((current) =>
          updateBubbles(current, localId, (items) => items.map((bubble) => (bubble.id === id ? { ...bubble, content: bubble.content + event.text } : bubble))),
        );
      }
      if (event.type === "error") message.error(event.message);
      if (event.type === "tool" && event.result?.fileId && event.result.filename) {
        const file = { id: event.id, fileId: event.result.fileId, filename: event.result.filename };
        setDesk((current) =>
          updateBubbles(current, localId, (items) =>
            items.map((bubble) => (bubble.id === id ? { ...bubble, files: [...(bubble.files ?? []), file] } : bubble)),
          ),
        );
      }
    }
  }

  /**
   * 切走当前会话前停掉正在生成的回复，并清空输入。
   */
  function resetComposer() {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setText("");
    setAttachments([]);
  }

  /**
   * 打开已有会话。
   * @param id 本地会话主键
   */
  function openChat(id: string) {
    if (id === desk.activeId) return;
    resetComposer();
    setDesk((current) => ({ ...current, activeId: id }));
  }

  /**
   * 另起一段对话。当前这段还是空白时不重复创建。
   */
  function createChat() {
    const selected = desk.chats.find((chat) => chat.id === desk.activeId);
    if (selected && selected.bubbles.length === 0) return;
    resetComposer();
    setDesk((current) => {
      const chat = blankChat();
      return { activeId: chat.id, chats: [chat, ...current.chats].slice(0, 20) };
    });
  }

  /**
   * 删掉一段会话。删光后留一段空白对话。
   * @param id 本地会话主键
   */
  function removeChat(id: string) {
    if (id === desk.activeId) resetComposer();
    setDesk((current) => {
      const chats = current.chats.filter((chat) => chat.id !== id);
      const ready = chats.length ? chats : [blankChat()];
      return { chats: ready, activeId: current.activeId === id ? ready[0].id : current.activeId };
    });
  }

  /**
   * 读取一个本地附件。超过 2MB 或超过 4 个时只提示。
   * @param file 选择的文件
   */
  async function addAttachment(file: File) {
    if (attachments.length >= 4) {
      message.warning("一次最多附加 4 个文件");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      message.error("单个附件不能超过 2MB");
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    setAttachments((current) => [...current, { name: file.name, mime: file.type || "application/octet-stream", dataUrl }]);
  }

  const items = bubbles.map((bubble) => ({
    key: bubble.id,
    role: bubble.role,
    content: bubble.content,
    extraInfo: bubble.streaming ? streamingOn : streamingOff,
    footer: bubble.files?.length ? (
      <div className="flex flex-col gap-1 text-xs text-muted">
        {bubble.files.map((file) => (
          <Button
            key={file.id}
            type="link"
            size="small"
            icon={<DownloadOutlined />}
            onClick={() => {
              void downloadFile(`/api/ai/files/${file.fileId}`, file.filename || "下载文件").catch((error: unknown) =>
                message.error(error instanceof Error ? error.message : "下载失败"),
              );
            }}
          >
            {file.filename}
          </Button>
        ))}
      </div>
    ) : undefined,
  }));

  return (
    <Card
      className="flex min-h-[calc(100dvh-8.5rem)] flex-1 flex-col [&_.ant-card-body]:flex [&_.ant-card-body]:min-h-0 [&_.ant-card-body]:flex-1 [&_.ant-card-body]:flex-col [&_.ant-card-extra]:whitespace-nowrap [&_.ant-card-head-wrapper]:flex-wrap [&_.ant-card-head-wrapper]:gap-2"
      title="问库存"
      extra="可以上传附件并生成报告，不能办理出入库"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row md:gap-4">
        <aside className="max-h-40 w-full shrink-0 overflow-auto md:max-h-none md:w-[200px]">
          <Conversations
            items={desk.chats.map((chat) => ({ key: chat.id, label: chat.title }))}
            activeKey={active.id}
            onActiveChange={(key) => openChat(String(key))}
            creation={{ label: "新对话", onClick: createChat }}
            menu={(conversation) => ({
              items: [{ key: "delete", label: "删除", danger: true }],
              onClick: (info) => {
                info.domEvent.stopPropagation();
                removeChat(String(conversation.key));
              },
            })}
          />
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 [&_.ant-bubble-start]:pe-0">
        {bubbles.length === 0 ? (
          <div className="grid flex-1 place-items-center">
            <Prompts
              title="可以这样问"
              items={prompts}
              wrap
              onItemClick={({ data }) => {
                if (typeof data.label === "string") void send(data.label);
              }}
            />
          </div>
        ) : (
          <Bubble.List autoScroll items={items} role={roles} style={{ flex: 1, minHeight: 0 }} />
        )}
        {attachments.length ? (
          <div className="flex flex-wrap gap-2">
            {attachments.map((file, index) => (
              <Tag key={`${file.name}-${index}`} closable onClose={() => setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))}>
                {file.name}
              </Tag>
            ))}
          </div>
        ) : null}
        <Sender
          value={text}
          loading={loading}
          placeholder="可以提问，或附加表格、图片后让助手分析"
          onChange={setText}
          onCancel={() => abortRef.current?.abort()}
          onSubmit={(value) => void send(value)}
          suffix={(_, { components }) => {
            const { SendButton, LoadingButton } = components;
            return loading ? <LoadingButton /> : <SendButton disabled={!text.trim() && !attachments.length} />;
          }}
          footer={
            <Upload
              multiple
              showUploadList={false}
              accept="image/png,image/jpeg,image/webp,image/gif,.csv,.txt,.xlsx,.xls,.json"
              beforeUpload={(file) => {
                void addAttachment(file).catch(() => message.error("附件读取失败"));
                return false;
              }}
            >
              <Button size="small" icon={<PaperClipOutlined />} disabled={loading}>
                附件
              </Button>
            </Upload>
          }
        />
        </div>
      </div>
    </Card>
  );
}
