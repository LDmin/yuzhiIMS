import { DownloadOutlined } from "@ant-design/icons";
import { Bubble, Conversations, Prompts, Sender } from "@ant-design/x";
import { XMarkdown } from "@ant-design/x-markdown";
import { App, Button, Card, ConfigProvider } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import { downloadFile, loadAiChats, postEventStream, saveAiChats, type CachedChat, type ChatStreamEvent } from "../api";
import { useI18n } from "../i18n";
import "@ant-design/x-markdown/themes/light.css";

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
function blankChat(title: string): CachedChat<ChatBubble> {
  return { id: newId(), title, updatedAt: Date.now(), bubbles: [] };
}

/**
 * 从浏览器缓存恢复会话。没有记录时给一段空白对话。
 */
function readDesk(newChatTitle: string): Desk {
  const chats = loadAiChats<ChatBubble>()
    .map((chat) => ({ ...chat, bubbles: chat.bubbles.map((bubble) => ({ ...bubble, streaming: false })) }))
    .sort((left, right) => right.updatedAt - left.updatedAt);
  const ready = chats.length ? chats : [blankChat(newChatTitle)];
  return { chats: ready, activeId: ready[0].id };
}

/**
 * 用用户第一句话做会话标题。
 * @param text 用户消息
 * @param fallback 空消息时的默认标题
 */
function chatTitle(text: string, fallback: string) {
  const line = text.split("\n")[0].trim();
  if (!line) return fallback;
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

const promptKeys = [
  "web.ai.prompt.stock",
  "web.ai.prompt.reorder",
  "web.ai.prompt.explain",
  "web.ai.prompt.compare",
  "web.ai.prompt.exceptions",
  "web.ai.prompt.simulate",
  "web.ai.prompt.audit",
  "web.ai.prompt.report",
  "web.ai.prompt.leadTime",
  "web.ai.prompt.eoq",
] as const;

const streamingOn = { streaming: true };
const streamingOff = { streaming: false };

/**
 * 前台库存问答。只能查询，不能办理出入库。
 */
/**
 * AI 页单独挂 Ant Design X（其余前台仍用 Polaris）。
 */
export function AiPage() {
  return (
    <ConfigProvider>
      <App>
        <AiPageInner />
      </App>
    </ConfigProvider>
  );
}

function AiPageInner() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const newChatLabel = t("common.ai.newChat");
  const [text, setText] = useState("");
  const [desk, setDesk] = useState(() => readDesk(newChatLabel));
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const active = desk.chats.find((chat) => chat.id === desk.activeId) ?? desk.chats[0];
  const bubbles = active.bubbles;
  const activeRef = useRef(active);
  activeRef.current = active;

  const prompts = useMemo(
    () => promptKeys.map((key) => ({ key, label: t(key) })),
    [t],
  );

  const roles = useMemo(
    () => ({
      user: { placement: "end" as const, variant: "filled" as const },
      assistant: {
        placement: "start" as const,
        variant: "outlined" as const,
        contentRender: (content: unknown, info?: { extraInfo?: { streaming?: boolean } }) => {
          const value = typeof content === "string" ? content : "";
          const streaming = Boolean(info?.extraInfo?.streaming);
          if (!value.trim()) return streaming ? <span className="text-muted">{t("web.ai.streaming")}</span> : null;
          return (
            <XMarkdown
              className="x-markdown-light overflow-x-auto [&_h1]:mt-0 [&_h2]:mt-0 [&_h3]:mt-0 [&_table]:mb-2 [&_table]:w-max [&_table]:min-w-full [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap"
              content={value}
              streaming={streaming ? { hasNextChunk: true, incompleteMarkdown: "complete", incremental: true, tail: true } : false}
            />
          );
        },
      },
    }),
    [t],
  );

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
    const messageText = raw.trim();
    if (!messageText || loading) return;
    const localId = activeRef.current.id;
    const serverId = activeRef.current.serverId;
    const assistantId = newId();
    setText("");
    setDesk((current) => {
      const chat = current.chats.find((item) => item.id === localId);
      const named = chat?.bubbles.some((bubble) => bubble.role === "user");
      const next = updateBubbles(
        current,
        localId,
        (items) => [
          ...items,
          { id: newId(), role: "user", content: messageText },
          { id: assistantId, role: "assistant", content: "", streaming: true, files: [] },
        ],
        { title: named ? chat?.title : chatTitle(messageText, newChatLabel), updatedAt: Date.now() },
      );
      return { ...next, chats: [...next.chats].sort((left, right) => right.updatedAt - left.updatedAt) };
    });
    setLoading(true);
    const abort = new AbortController();
    abortRef.current = abort;
    try {
      await postEventStream(
        "/api/ai/chat",
        { message: messageText, channel: "portal", conversationId: serverId },
        abort.signal,
        (event) => applyEvent(assistantId, event),
      );
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        message.error(error instanceof Error ? error.message : t("common.sendFailed"));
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
      const chat = blankChat(newChatLabel);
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
      const ready = chats.length ? chats : [blankChat(newChatLabel)];
      return { chats: ready, activeId: current.activeId === id ? ready[0].id : current.activeId };
    });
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
              void downloadFile(`/api/ai/files/${file.fileId}`, file.filename || t("common.downloadFile")).catch((error: unknown) =>
                message.error(error instanceof Error ? error.message : t("common.downloadFailed")),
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
      className="flex h-[calc(100dvh-12.5rem)] flex-col overflow-hidden md:h-[calc(100dvh-8.5rem)] [&_.ant-card-body]:flex [&_.ant-card-body]:min-h-0 [&_.ant-card-body]:flex-1 [&_.ant-card-body]:flex-col [&_.ant-card-body]:overflow-hidden [&_.ant-card-extra]:whitespace-nowrap [&_.ant-card-head-wrapper]:flex-wrap [&_.ant-card-head-wrapper]:gap-2"
      title={t("web.ai.title")}
      extra={t("web.ai.extra")}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden md:flex-row md:gap-4">
        <aside className="max-h-40 w-full shrink-0 overflow-auto md:h-full md:max-h-none md:min-h-0 md:w-[200px]">
          <Conversations
            items={desk.chats.map((chat) => ({ key: chat.id, label: chat.title }))}
            activeKey={active.id}
            onActiveChange={(key) => openChat(String(key))}
            creation={{ label: newChatLabel, onClick: createChat }}
            menu={(conversation) => ({
              items: [{ key: "delete", label: t("common.delete"), danger: true }],
              onClick: (info) => {
                info.domEvent.stopPropagation();
                removeChat(String(conversation.key));
              },
            })}
          />
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-hidden [&_.ant-bubble-start]:pe-0">
        {bubbles.length === 0 ? (
          <div className="grid min-h-0 flex-1 place-items-center overflow-auto">
            <Prompts
              title={t("web.ai.promptsTitle")}
              items={prompts}
              wrap
              onItemClick={({ data }) => {
                if (typeof data.label === "string") void send(data.label);
              }}
            />
          </div>
        ) : (
          <Bubble.List autoScroll items={items} role={roles} style={{ flex: 1, minHeight: 0, height: "100%", overflow: "hidden" }} />
        )}
        <Sender
          value={text}
          loading={loading}
          placeholder={t("web.ai.placeholder")}
          onChange={setText}
          onCancel={() => abortRef.current?.abort()}
          onSubmit={(value) => void send(value)}
          onPasteFile={() => message.warning(t("web.ai.textOnly"))}
          suffix={(_, { components }) => {
            const { SendButton, LoadingButton } = components;
            return loading ? <LoadingButton /> : <SendButton disabled={!text.trim()} />;
          }}
        />
        </div>
      </div>
    </Card>
  );
}
