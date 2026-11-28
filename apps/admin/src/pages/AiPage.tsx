import { ArrowUpOutlined, DownloadOutlined, ExportOutlined, ImportOutlined, PaperClipOutlined } from "@ant-design/icons";
import { Bubble, Conversations, Prompts, Sender } from "@ant-design/x";
import { XMarkdown } from "@ant-design/x-markdown";
import { App, Button, Card, Flex, Input, InputNumber, Select, Spin, Tag, Typography, Upload } from "antd";
import { useEffect, useRef, useState } from "react";
import { api, downloadFile, loadAiChats, postEventStream, saveAiChats, type CachedChat, type ChatStreamEvent } from "../api";
import "@ant-design/x-markdown/themes/light.css";

interface ToolCall {
  id: string;
  name: string;
  status: string;
  result?: { docNo?: string; error?: string; sku?: string; fileId?: string; filename?: string; lineCount?: number };
}

interface TurnUsage {
  promptTokens: number;
  completionTokens: number;
  costUsd: number | null;
}

interface ChatBubble {
  id: string;
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
  toolCalls?: ToolCall[];
  usage?: TurnUsage;
}

const prompts = [
  { key: "stock", label: "查询 TEE-Black 的库存和再订货点" },
  { key: "explain", label: "解释 TEE-Black 的安全库存是怎么算的" },
  { key: "txns", label: "看一下 TEE-Black 最近的出入库流水" },
  { key: "inbound", label: "给 TEE-Black 入库 30" },
  { key: "outbound", label: "TEE-White 出库 10" },
  { key: "exceptions", label: "今天有哪些需求突变或连续卖不动的物料" },
  { key: "replenish", label: "按供应商列出补货建议，先不要入库" },
  { key: "simulate", label: "如果 TEE-Black 的提前期变成 14 天，再订货点会怎样" },
  { key: "method", label: "比较 TEE-Black 该用哪种预测方法" },
  { key: "audit", label: "检查主数据：缺供应商、需求不足或名称重复" },
];

const toolLabels: Record<string, string> = {
  search_items: "搜索物料",
  get_stock: "查询库存",
  explain_planning: "解释计划",
  list_transactions: "查看出入库",
  get_reorder_suggestions: "补货建议",
  create_inbound: "入库",
  create_outbound: "出库",
  post_stock_batch: "批量出入库",
  adjust_stock: "调整库存",
  create_download: "生成文件",
  list_exceptions: "例外简报",
  suggest_replenishment: "按供应商补货",
  simulate_plan: "情景试算",
  compare_forecast_methods: "比较预测方法",
  audit_master_data: "主数据体检",
};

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
 * 把工具调用结果写成气泡下方的一行说明。
 * @param call 一次工具调用
 */
function toolLine(call: ToolCall) {
  const label = toolLabels[call.name] ?? call.name;
  const status = call.status === "ok" ? "成功" : call.status === "error" ? "失败" : "执行中";
  const docNo = call.result?.docNo ? ` · 单据 ${call.result.docNo}` : "";
  const lines = call.result?.lineCount ? ` · ${call.result.lineCount} 行` : "";
  const error = call.result?.error ? ` · ${call.result.error}` : "";
  return `调用工具：${label} ${status}${docNo}${lines}${error}`;
}

/**
 * 把显示文字相同的工具调用收成一组，下载文件各自保留。
 * @param calls 一轮回复里的工具调用
 * @returns 按出现顺序排列的分组和次数
 */
function groupToolCalls(calls: ToolCall[]) {
  const groups: { key: string; call: ToolCall; count: number }[] = [];
  for (const call of calls) {
    const key = call.result?.fileId ? `file:${call.result.fileId}` : toolLine(call);
    const found = groups.find((group) => group.key === key);
    if (found) found.count += 1;
    else groups.push({ key, call, count: 1 });
  }
  return groups;
}

/**
 * 把本次回复的 token 和估算花费写成一行。
 * @param usage 本次输入、输出和美元花费
 * @returns 气泡下方的用量说明
 */
function usageLine(usage: TurnUsage) {
  const input = usage.promptTokens.toLocaleString("zh-CN");
  const output = usage.completionTokens.toLocaleString("zh-CN");
  const cost = usage.costUsd == null ? "花费未知" : `花费约 ${formatUsd(usage.costUsd)}`;
  return `输入 ${input} · 输出 ${output} · ${cost}`;
}

/**
 * 把很小的美元金额保留到能看清的小数位。
 * @param value 美元
 * @returns 带美元符号的金额
 */
function formatUsd(value: number) {
  const digits = value >= 0.01 ? 4 : 6;
  return `$${value.toFixed(digits).replace(/0+$/, "").replace(/\.$/, "")}`;
}

type StockAction = "入库" | "出库";

interface ItemOption {
  sku: string;
  name: string;
}

interface ChatAttachment {
  name: string;
  mime: string;
  dataUrl: string;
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

/**
 * 后台库存助手。查询和办理出入库都走同一段流式对话。
 * 多段会话暂存在浏览器，退出登录后清空。
 */
export function AiPage() {
  const { message } = App.useApp();
  const [text, setText] = useState("");
  const [desk, setDesk] = useState(readDesk);
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState<StockAction | null>(null);
  const [catalog, setCatalog] = useState<ItemOption[]>([]);
  const [catalogReady, setCatalogReady] = useState(false);
  const [sku, setSku] = useState<string>();
  const [qty, setQty] = useState<number | null>(null);
  const [note, setNote] = useState("");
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

  useEffect(() => {
    if (!draft || catalogReady) return;
    let cancelled = false;
    void api<ItemOption[]>("/api/items")
      .then((rows) => {
        if (cancelled) return;
        setCatalog(rows);
        setCatalogReady(true);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setCatalogReady(true);
        message.error(error instanceof Error ? error.message : "物料加载失败");
      });
    return () => {
      cancelled = true;
    };
  }, [draft, catalogReady, message]);

  /**
   * 把一条消息发给后台库存助手，并按 SSE 增量追加助手气泡。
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
          { id: assistantId, role: "assistant", content: "", streaming: true, toolCalls: [] },
        ],
        { title: named ? chat?.title : chatTitle(messageText), updatedAt: Date.now() },
      );
      return { ...next, chats: [...next.chats].sort((left, right) => right.updatedAt - left.updatedAt) };
    });
    setLoading(true);
    const abort = new AbortController();
    abortRef.current = abort;
    let failed = false;
    try {
      await postEventStream(
        "/api/ai/chat",
        { message: messageText, channel: "admin", conversationId: serverId, attachments: files },
        abort.signal,
        (event) => applyEvent(assistantId, event),
      );
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      failed = true;
      message.error(error instanceof Error ? error.message : "发送失败");
    } finally {
      if (abortRef.current === abort) {
        abortRef.current = null;
        setLoading(false);
      }
      setDesk((current) =>
        updateBubbles(current, localId, (items) =>
          items.flatMap((bubble) => {
            if (bubble.id !== assistantId) return [bubble];
            if (failed && !bubble.content.trim()) return [];
            return [{ ...bubble, streaming: false }];
          }),
        ),
      );
    }

    /**
     * 把一个 SSE 事件写进当前这轮助手气泡。
     * @param id 助手气泡主键
     * @param event 服务端事件
     */
    function applyEvent(id: string, event: ChatStreamEvent) {
      if (event.type === "conversation") {
        setDesk((current) => updateBubbles(current, localId, (items) => items, { serverId: event.conversationId }));
        if (activeRef.current.id === localId) activeRef.current = { ...activeRef.current, serverId: event.conversationId };
        return;
      }
      if (event.type === "error") {
        failed = true;
        message.error(event.message);
        return;
      }
      if (event.type === "delta") {
        setDesk((current) =>
          updateBubbles(current, localId, (items) => items.map((bubble) => (bubble.id === id ? { ...bubble, content: bubble.content + event.text } : bubble))),
        );
        return;
      }
      if (event.type === "done" && event.usage && (event.usage.promptTokens || event.usage.completionTokens)) {
        setDesk((current) => updateBubbles(current, localId, (items) => items.map((bubble) => (bubble.id === id ? { ...bubble, usage: event.usage } : bubble))));
        return;
      }
      if (event.type === "tool") {
        setDesk((current) =>
          updateBubbles(current, localId, (items) =>
            items.map((bubble) => {
              if (bubble.id !== id) return bubble;
              const calls = bubble.toolCalls ?? [];
              const next = { id: event.id, name: event.name, status: event.status, result: event.result };
              const exists = calls.some((call) => call.id === event.id);
              return {
                ...bubble,
                toolCalls: exists ? calls.map((call) => (call.id === event.id ? { ...call, ...next } : call)) : [...calls, next],
              };
            }),
          ),
        );
      }
    }
  }

  const items = bubbles.map((bubble) => ({
    key: bubble.id,
    role: bubble.role,
    content: bubble.content,
    streaming: bubble.streaming,
    extraInfo: bubble.streaming ? streamingOn : streamingOff,
    footer:
      bubble.toolCalls?.length || bubble.usage ? (
        <div className="flex flex-col gap-1 text-xs text-muted">
          {groupToolCalls(bubble.toolCalls ?? []).map((group) => (
            <span key={group.key}>
              {toolLine(group.call)}
              {group.count > 1 ? ` x${group.count}` : ""}
              {group.call.result?.fileId && group.call.result.filename ? (
                <Button
                  type="link"
                  size="small"
                  icon={<DownloadOutlined />}
                  onClick={() => {
                    void downloadFile(`/api/ai/files/${group.call.result?.fileId}`, group.call.result?.filename || "下载文件").catch((error: unknown) =>
                      message.error(error instanceof Error ? error.message : "下载失败"),
                    );
                  }}
                >
                  {group.call.result.filename}
                </Button>
              ) : null}
            </span>
          ))}
          {bubble.usage ? <span>{usageLine(bubble.usage)}</span> : null}
        </div>
      ) : undefined,
  }));

  /**
   * 打开对应的快捷出入库表单。再次点击同一个按钮则关闭。
   * @param action 入库或出库
   */
  function toggleDraft(action: StockAction) {
    if (draft === action) {
      setDraft(null);
      return;
    }
    setDraft(action);
    setSku(undefined);
    setQty(null);
    setNote("");
  }

  /**
   * 把表单拼成标准句发给助手。SKU 或数量为空时只提示，不发送。
   */
  function submitDraft() {
    if (!draft || !sku || qty == null || qty === 0) {
      message.warning("请先填写 SKU 和数量");
      return;
    }
    const noteText = note.trim();
    const content = `办理${draft}，SKU：${sku}，数量：${qty}${noteText ? `，备注：${noteText}` : ""}`;
    setDraft(null);
    void send(content);
  }

  const stockReady = Boolean(sku && qty != null && qty !== 0);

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

  const shortcutButtons = (
    <div className="flex flex-wrap items-center gap-2">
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
      <Button size="small" type="link" icon={<DownloadOutlined />} href="/stock-template.csv" download>
        下载出入库模板
      </Button>
      <Button
        size="small"
        type={draft === "入库" ? "primary" : "default"}
        icon={<ImportOutlined />}
        disabled={loading}
        onClick={() => toggleDraft("入库")}
      >
        快捷入库
      </Button>
      <Button
        size="small"
        type={draft === "出库" ? "primary" : "default"}
        icon={<ExportOutlined />}
        disabled={loading}
        onClick={() => toggleDraft("出库")}
      >
        快捷出库
      </Button>
    </div>
  );

  /**
   * 切走当前会话前停掉正在生成的回复，并清空输入。
   */
  function resetComposer() {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setText("");
    setAttachments([]);
    setDraft(null);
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

  return (
    <Card
      title="后台 AI 助手"
      extra="可以查询，也可以办理入库、出库和调整"
      className="[&_.ant-card-extra]:whitespace-nowrap [&_.ant-card-head-wrapper]:flex-wrap [&_.ant-card-head-wrapper]:gap-2"
    >
      <div className="flex min-h-[70dvh] flex-col gap-3 md:h-[calc(100dvh-13rem)] md:min-h-[420px] md:flex-row md:gap-4">
        <aside className="max-h-40 w-full shrink-0 overflow-auto md:max-h-none md:w-[220px]">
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
              <Tag
                key={`${file.name}-${index}`}
                closable
                onClose={() => setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))}
              >
                {file.name}
              </Tag>
            ))}
          </div>
        ) : null}
        {draft ? (
          <div className="flex flex-col gap-2.5 rounded-xl border border-[#d9d9d9] bg-white px-3 py-2.5">
            <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 [&_.ant-typography]:shrink-0 [&_.ant-typography]:whitespace-nowrap">
              <Flex align="center" gap={4}>
                <Typography.Text>办理{draft}，SKU：</Typography.Text>
                <Select
                  key={`${draft}-${catalogReady}`}
                  showSearch
                  autoFocus
                  defaultOpen={catalogReady}
                  loading={!catalogReady}
                  allowClear
                  placeholder="物料编码"
                  className="w-full sm:!w-[220px]"
                  popupMatchSelectWidth={false}
                  value={sku}
                  options={catalog.map((item) => ({ value: item.sku, label: `${item.sku} ${item.name}` }))}
                  optionFilterProp="label"
                  notFoundContent={catalogReady ? undefined : <Spin size="small" />}
                  onChange={setSku}
                />
              </Flex>
              <Flex align="center" gap={4}>
                <Typography.Text>数量：</Typography.Text>
                <InputNumber min={1} precision={0} placeholder="件数" value={qty} onChange={setQty} onPressEnter={submitDraft} />
              </Flex>
              <Flex align="center" gap={4}>
                <Typography.Text>备注：</Typography.Text>
                <Input
                  allowClear
                  placeholder="可选"
                  value={note}
                  className="w-full sm:!w-[140px]"
                  onChange={(event) => setNote(event.target.value)}
                  onPressEnter={submitDraft}
                />
              </Flex>
            </div>
              <Button
                className={stockReady ? "ms-auto shrink-0 shadow-none!" : "ms-auto shrink-0 border-transparent! bg-moss/45! text-white! shadow-none! hover:border-transparent! hover:bg-moss/45! hover:text-white!"}
                type="primary"
                shape="circle"
                icon={<ArrowUpOutlined />}
                aria-label="发送"
                disabled={loading}
                onClick={submitDraft}
              />
            </div>
            {shortcutButtons}
          </div>
        ) : (
          <Sender
            value={text}
            loading={loading}
            placeholder="输入内容，或附加表格、图片后发送"
            onChange={setText}
            onCancel={() => abortRef.current?.abort()}
            onSubmit={(value) => void send(value)}
            suffix={(_, { components }) => {
              const { SendButton, LoadingButton } = components;
              return loading ? <LoadingButton /> : <SendButton disabled={!text.trim() && !attachments.length} />;
            }}
            footer={shortcutButtons}
          />
        )}
        </div>
      </div>
    </Card>
  );
}
