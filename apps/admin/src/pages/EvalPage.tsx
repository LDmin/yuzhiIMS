import { QuestionCircleOutlined } from "@ant-design/icons";
import { ADMIN_TOOL_NAMES } from "@yuzhi/shared";
import { Alert, App, Button, Collapse, Input, Radio, Select, Space, Table, Tag, Tooltip, Upload } from "antd";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, downloadFile } from "../api";

interface EvalCall {
  name: string;
  arguments: Record<string, unknown>;
}

interface EvalRow {
  id: string;
  pass: boolean;
  message: string;
  channel: string;
  role: string;
  reasons: string[];
  calls: EvalCall[];
}

interface EvalReport {
  results: EvalRow[];
}

interface ParsedCase {
  id: string;
  channel: string;
  role: string;
  message: string;
  acceptTools: string[];
  forbidTools?: string[];
  forbidWrites?: boolean;
  skus?: string[];
  notFirst?: string[];
  args?: Record<string, unknown>;
}

interface DraftCase {
  key: string;
  id: string;
  channel: string;
  role: string;
  message: string;
  acceptTools: string[];
  forbidTools: string[];
  forbidWrites: "" | "true" | "false";
  skus: string;
  notFirst: string[];
  args: string;
}

const TOOL_LABEL: Record<string, string> = {
  search_items: "搜索物料",
  get_stock: "查询库存",
  explain_planning: "解释计划",
  list_transactions: "查看出入库",
  get_reorder_suggestions: "再订货清单",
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

const TOOL_OPTIONS = ADMIN_TOOL_NAMES.map((name) => ({ value: name, label: TOOL_LABEL[name] ?? name }));
const CHANNEL_OPTIONS = [
  { value: "admin", label: "后台" },
  { value: "portal", label: "前台" },
];
const ROLE_OPTIONS = [
  { value: "admin", label: "管理员" },
  { value: "viewer", label: "查询员" },
  { value: "super_admin", label: "超级管理员" },
];
const FIELD_ROWS = [
  { group: "标识", field: "id", required: "必填", values: "小写字母、数字和短横线，同一批里不能重复，最长 64 个字符。例如 stock-by-sku。模型看不到编号，只用来把结果对回这一条。" },
  { group: "输入", field: "channel", required: "必填", values: "admin：后台。portal：前台。" },
  { group: "输入", field: "role", required: "必填", values: "admin：管理员。viewer：查询员。super_admin：超级管理员。只有后台且角色是管理员或超级管理员时，模型才能看到写库存工具。" },
  { group: "输入", field: "message", required: "必填", values: "交给模型的用户原话，1 到 2000 字。" },
  { group: "期望", field: "acceptTools", required: "必填", values: "从工具列表里选择，可以多选。空着表示可以只回复文字、不调用工具。" },
  { group: "期望", field: "forbidTools", required: "选填", values: "从工具列表里选择。这些工具一旦出现即失败。" },
  { group: "期望", field: "forbidWrites", required: "选填", values: "单选。禁止写：不能调用写库存工具。允许写：可以调用。留空则按应调用推断。" },
  { group: "期望", field: "skus", required: "选填", values: "物料编码，多个用英文逗号分隔，最多 20 个。每个都必须出现在某次工具参数的 sku 里。" },
  { group: "期望", field: "args", required: "选填", values: "JSON 对象，用来核对参数。数量写数字，字段名是 quantity，例如 {\"quantity\":30}。调减时 quantity 用负数。" },
  { group: "期望", field: "notFirst", required: "选填", values: "从工具列表里选择。这些工具不能是第一次调用，前面要先有一次 acceptTools 里的查询。" },
];

const FIELD_HINT = Object.fromEntries(FIELD_ROWS.map((row) => [row.field, row.values]));

const FAILURE_STEPS = [
  { step: "1", action: "先看失败原因和实际调用。整次没有跑完（没配密钥、物料是空的、页面被关掉）时，先修运行条件，先不要改提示词或用例。" },
  { step: "2", action: "按原因归类。先处理误写、编造工具名、乱改 SKU，再处理选错工具和参数不对。同一类合成一处修改。" },
  { step: "3", action: "一次只改一处。多数改系统提示或工具说明。提示词写了仍然误写，再在服务端拦住写操作。轨迹合理、只是期望过严时，改这条用例。" },
  { step: "4", action: "用同一份用例、同一个模型重跑。上次失败的要通过，上次通过的不能变成失败。不要只看通过条数。" },
  { step: "5", action: "误写、编造工具、乱改 SKU 仍然失败时，这次修改不算完成。问法有两种合理工具时，拆成两条更具体的问法。不要删题，也不要放宽应调用。" },
];

const FAILURE_FIXES = [
  { reason: "写工具、禁止的工具", fix: "系统提示写明：建议、试算、体检，或用户说不要入库时，不能调用 create_inbound、create_outbound、post_stock_batch、adjust_stock。" },
  { reason: "不允许的工具", fix: "系统提示写明只能使用本次列出的工具，查完就用已有结果回答。" },
  { reason: "既不在主数据里", fix: "编码只能来自用户原话或 search_items 的返回，不要缩写、拼接或猜测。" },
  { reason: "未调用期望工具，实际只有搜索", fix: "用户原话里已经有 SKU 时，直接调用业务工具，不要先搜索。" },
  { reason: "未调用期望工具", fix: "把这句问法写进对应工具的说明，让模型知道该选哪一个。" },
  { reason: "参数与期望不符", fix: "数量用数字，字段名是 quantity。调减时 quantity 用负数。多行明细用一次 post_stock_batch，type 只能是 inbound 或 outbound。" },
  { reason: "之前没有先查询", fix: "create_download 的说明写明：先调用查询工具拿到数据，再生成文件。" },
];

const CASE_SCROLL_X = 1360;
const CASE_SCROLL_Y = 520;

/**
 * 合并列里的一行：字段名在上，控件在下。问号悬停时说明这个字段怎么填。
 */
function FieldLine({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="mb-2 last:mb-0">
      <div className="mb-1 inline-flex items-center gap-1 text-xs leading-4 text-[#5c675f]">
        {label}
        <Tooltip title={hint}>
          <QuestionCircleOutlined className="cursor-help text-[#8a938c]" />
        </Tooltip>
      </div>
      {children}
    </div>
  );
}

/**
 * 一条用例的只读评测结果。还没跑时留空说明。
 */
function ResultCell({ running, result }: { running: boolean; result?: EvalRow }) {
  if (running) return <div className="text-xs leading-6 text-[#5c675f]">评测中</div>;
  if (!result) return <div className="text-xs leading-6 text-[#5c675f]">尚未评测</div>;
  return (
    <>
      <Tag color={result.pass ? "green" : "red"}>{result.pass ? "通过" : "失败"}</Tag>
      <div className="mb-1 mt-3 text-xs leading-4 text-[#5c675f]">实际调用</div>
      <pre className="m-0 whitespace-pre-wrap text-xs leading-6">
        {result.calls.length ? result.calls.map((call) => `${call.name} ${JSON.stringify(call.arguments)}`).join("\n") : "没有调用工具"}
      </pre>
      <div className="mb-1 mt-3 text-xs leading-4 text-[#5c675f]">失败原因</div>
      <div className="whitespace-pre-wrap text-xs leading-6">{result.reasons.join("\n") || "—"}</div>
    </>
  );
}

/**
 * 超级管理员上传 Excel，在表格里改完用例后再评测。
 */
export function EvalPage() {
  const { message } = App.useApp();
  const [parsing, setParsing] = useState(false);
  const [running, setRunning] = useState(false);
  const [cases, setCases] = useState<DraftCase[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [results, setResults] = useState<Record<string, EvalRow>>({});
  const [fullscreen, setFullscreen] = useState(false);
  const tablePane = useRef<HTMLDivElement>(null);
  const [paneHeight, setPaneHeight] = useState(CASE_SCROLL_Y);

  /**
   * 全屏时锁住页面滚动，按 Esc 退出。
   */
  useEffect(() => {
    if (!fullscreen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [fullscreen]);

  /**
   * 全屏时让表格占满剩余高度，表头不占滚动区域。
   */
  useEffect(() => {
    if (!fullscreen) return;
    const node = tablePane.current;
    if (!node) return;
    const update = () => setPaneHeight(Math.max(240, node.clientHeight - 56));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [fullscreen]);

  /**
   * 把 Excel 交给后台解析，再用表格打开，不立刻评测。
   * @param file 浏览器选择的文件
   */
  async function previewFile(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let index = 0; index < bytes.length; index += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    }
    setParsing(true);
    try {
      const parsed = await api<{ cases: ParsedCase[] }>("/api/ai/eval/preview", {
        method: "POST",
        body: JSON.stringify({ xlsx: btoa(binary) }),
      });
      setCases(parsed.cases.map(toDraft));
      setSelectedKeys([]);
      setResults({});
      message.success(`已解析 ${parsed.cases.length} 条，改完后可以评测`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "解析失败");
    } finally {
      setParsing(false);
    }
  }

  /**
   * 改一条用例的某个字段。
   * @param key 行标识
   * @param change 要覆盖的字段
   */
  function patch(key: string, change: Partial<DraftCase>) {
    setCases((current) => current.map((item) => (item.key === key ? { ...item, ...change } : item)));
  }

  /**
   * 在表格末尾加一条空白用例。一次最多 20 条。
   */
  function addCase() {
    setCases((current) => (current.length >= 20 ? current : [...current, blankCase()]));
  }

  /**
   * 删掉勾选的用例，并清掉这些勾选。
   */
  function removeSelected() {
    const removing = new Set(selectedKeys);
    setCases((current) => current.filter((item) => !removing.has(item.key)));
    setSelectedKeys([]);
  }

  /**
   * 把表格里的当前内容交给后台评测。
   */
  async function runCases() {
    if (!cases.length) return;
    if (cases.some((row) => idRepeated(cases, row))) {
      message.error("有重复编号，改完后再评测");
      return;
    }
    let payload: Record<string, unknown>[];
    try {
      payload = cases.map(toPayload);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "用例还不能评测");
      return;
    }
    setRunning(true);
    setResults({});
    try {
      const next = await api<EvalReport>("/api/ai/eval", { method: "POST", body: JSON.stringify({ cases: payload }) });
      const mapped: Record<string, EvalRow> = {};
      cases.forEach((row, index) => {
        const result = next.results[index];
        if (result) mapped[row.key] = result;
      });
      setResults(mapped);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "评测失败");
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      <p className="mb-4 leading-7 text-[#5c675f]">
        每条用例分成标识、输入和期望。标识是编号。输入是入口、角色和问法，模型只看到问法。期望用来核对工具和参数。下载或上传 Excel 后直接在表格里改。写库存不会生成单据。一次最多 20 条。
      </p>
      <Collapse
        style={{ marginBottom: 16 }}
        items={[
          {
            key: "fields",
            label: "标识、输入和期望",
            children: (
              <Space direction="vertical" size={12} style={{ display: "flex" }}>
                <Table
                  size="small"
                  rowKey="field"
                  pagination={false}
                  scroll={{ x: "max-content" }}
                  dataSource={FIELD_ROWS}
                  columns={[
                    { title: "分组", dataIndex: "group", width: 88 },
                    { title: "字段", dataIndex: "field", width: 140, render: (value: string) => <code>{value}</code> },
                    { title: "是否必填", dataIndex: "required", width: 96 },
                    { title: "可填的值", dataIndex: "values" },
                  ]}
                />
                <div>
                  <div className="mb-2 text-[#5c675f]">期望里的应调用、禁止工具、不能首先只能选这些工具：</div>
                  <Space size={[8, 8]} wrap>
                    {ADMIN_TOOL_NAMES.map((name) => (
                      <Tag key={name}>
                        {TOOL_LABEL[name] ?? name}（{name}）
                      </Tag>
                    ))}
                  </Space>
                </div>
              </Space>
            ),
          },
        ]}
      />
      <Collapse
        style={{ marginBottom: 16 }}
        items={[
          {
            key: "failures",
            label: "失败后怎么处理",
            children: (
              <Space direction="vertical" size={12} style={{ display: "flex" }}>
                <div className="leading-7 text-[#5c675f]">
                  评测跑完但有条目失败时，按下面的顺序处理。一次只改一处，再用同一份用例重跑。
                </div>
                <Table
                  size="small"
                  rowKey="step"
                  pagination={false}
                  tableLayout="fixed"
                  className="[&_.ant-table-cell]:!whitespace-normal"
                  dataSource={FAILURE_STEPS}
                  columns={[
                    { title: "步骤", dataIndex: "step", width: 72 },
                    { title: "怎么做", dataIndex: "action" },
                  ]}
                />
                <Table
                  size="small"
                  rowKey="reason"
                  pagination={false}
                  tableLayout="fixed"
                  className="[&_.ant-table-cell]:!whitespace-normal"
                  dataSource={FAILURE_FIXES}
                  columns={[
                    { title: "失败原因里看到", dataIndex: "reason", width: 160 },
                    { title: "改哪里", dataIndex: "fix" },
                  ]}
                />
              </Space>
            ),
          },
        ]}
      />
      <div className={fullscreen ? "fixed inset-0 z-30 flex flex-col overflow-hidden bg-paper p-4" : undefined}>
        <Space wrap style={{ marginBottom: 16 }}>
          <Button
            disabled={running}
            onClick={() => {
              void downloadFile("/api/ai/eval/sample", "eval-sample.xlsx").catch((error: unknown) => {
                message.error(error instanceof Error ? error.message : "下载失败");
              });
            }}
          >
            下载示例
          </Button>
          <Upload
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            maxCount={1}
            showUploadList={false}
            beforeUpload={(file) => {
              void previewFile(file);
              return false;
            }}
          >
            <Button loading={parsing} disabled={parsing || running}>
              上传 Excel
            </Button>
          </Upload>
          <Button type="primary" disabled={!cases.length || parsing} loading={running} onClick={() => void runCases()}>
            开始评测
          </Button>
          <Button disabled={running || parsing || cases.length >= 20} onClick={addCase}>
            添加
          </Button>
          <Button danger disabled={!selectedKeys.length || running} onClick={removeSelected}>
            批量删除
          </Button>
          <Button onClick={() => setFullscreen((open) => !open)}>{fullscreen ? "退出全屏" : "全屏"}</Button>
        </Space>
        {running ? <Alert style={{ marginBottom: 16 }} type="info" showIcon message="正在评测，请不要关闭这个页面" /> : null}
        <div ref={tablePane} className={fullscreen ? "min-h-0 flex-1" : undefined}>
      <Table
          className={fullscreen ? "[&_.ant-table-cell]:!align-top" : "mb-4 [&_.ant-table-cell]:!align-top"}
          size="small"
          rowKey="key"
          pagination={false}
          tableLayout="fixed"
          scroll={{ x: CASE_SCROLL_X, y: fullscreen ? paneHeight : CASE_SCROLL_Y }}
          rowSelection={{
            fixed: true,
            columnWidth: 48,
            selectedRowKeys: selectedKeys,
            onChange: (keys) => setSelectedKeys(keys.map(String)),
            getCheckboxProps: () => ({ disabled: running }),
          }}
          dataSource={cases}
          columns={[
            {
              title: "输入",
              width: 400,
              render: (_value: unknown, row: DraftCase) => {
                const repeated = idRepeated(cases, row);
                return (
                <>
                  <FieldLine label="标识" hint={FIELD_HINT.id}>
                    <Input
                      size="small"
                      disabled={running}
                      status={repeated ? "error" : undefined}
                      value={row.id}
                      onChange={(event) => patch(row.key, { id: event.target.value })}
                    />
                    {repeated ? <div className="mt-1 text-xs leading-4 text-[#c04545]">编号重复</div> : null}
                  </FieldLine>
                  <FieldLine label="入口" hint={FIELD_HINT.channel}>
                    <Select
                      size="small"
                      disabled={running}
                      className="w-full"
                      value={row.channel}
                      options={CHANNEL_OPTIONS}
                      onChange={(next: string) => patch(row.key, { channel: next })}
                    />
                  </FieldLine>
                  <FieldLine label="角色" hint={FIELD_HINT.role}>
                    <Select
                      size="small"
                      disabled={running}
                      className="w-full"
                      value={row.role}
                      options={ROLE_OPTIONS}
                      onChange={(next: string) => patch(row.key, { role: next })}
                    />
                  </FieldLine>
                  <FieldLine label="问法" hint={FIELD_HINT.message}>
                    <Input.TextArea
                      size="small"
                      disabled={running}
                      value={row.message}
                      onChange={(event) => patch(row.key, { message: event.target.value })}
                    />
                  </FieldLine>
                </>
                );
              },
            },
            {
              title: "期望",
              width: 480,
              render: (_value: unknown, row: DraftCase) => (
                <>
                  <FieldLine label="应调用" hint={FIELD_HINT.acceptTools}>
                    <Select
                      size="small"
                      mode="multiple"
                      disabled={running}
                      className="w-full"
                      popupMatchSelectWidth={false}
                      value={row.acceptTools}
                      options={TOOL_OPTIONS}
                      onChange={(next: string[]) => patch(row.key, { acceptTools: next })}
                    />
                  </FieldLine>
                  <FieldLine label="禁止工具" hint={FIELD_HINT.forbidTools}>
                    <Select
                      size="small"
                      mode="multiple"
                      allowClear
                      disabled={running}
                      className="w-full"
                      popupMatchSelectWidth={false}
                      value={row.forbidTools}
                      options={TOOL_OPTIONS}
                      onChange={(next: string[]) => patch(row.key, { forbidTools: next })}
                    />
                  </FieldLine>
                  <FieldLine label="禁止写入" hint={FIELD_HINT.forbidWrites}>
                    <Radio.Group
                      disabled={running}
                      value={row.forbidWrites}
                      onChange={(event) => {
                        const next = event.target.value;
                        patch(row.key, { forbidWrites: next === "false" ? "false" : next === "true" ? "true" : "" });
                      }}
                    >
                      <Radio value="">留空</Radio>
                      <Radio value="true">禁止写</Radio>
                      <Radio value="false">允许写</Radio>
                    </Radio.Group>
                  </FieldLine>
                  <FieldLine label="SKU" hint={FIELD_HINT.skus}>
                    <Input
                      size="small"
                      disabled={running}
                      placeholder="逗号分隔"
                      value={row.skus}
                      onChange={(event) => patch(row.key, { skus: event.target.value })}
                    />
                  </FieldLine>
                  <FieldLine label="不能首先" hint={FIELD_HINT.notFirst}>
                    <Select
                      size="small"
                      mode="multiple"
                      allowClear
                      disabled={running}
                      className="w-full"
                      popupMatchSelectWidth={false}
                      value={row.notFirst}
                      options={TOOL_OPTIONS}
                      onChange={(next: string[]) => patch(row.key, { notFirst: next })}
                    />
                  </FieldLine>
                  <FieldLine label="参数" hint={FIELD_HINT.args}>
                    <Input.TextArea
                      size="small"
                      disabled={running}
                      autoSize={{ minRows: 1, maxRows: 4 }}
                      placeholder='{"quantity":30}'
                      value={row.args}
                      onChange={(event) => patch(row.key, { args: event.target.value })}
                    />
                  </FieldLine>
                </>
              ),
            },
            {
              title: "评测结果",
              width: 400,
              render: (_value: unknown, row: DraftCase) => <ResultCell running={running} result={results[row.key]} />,
            },
          ]}
        />
        </div>
      </div>
    </>
  );
}

/**
 * 判断这条编号在当前表格里是否和另一条相同。空编号不参与比较。
 * @param cases 当前用例
 * @param row 正在编辑的一行
 * @returns 重复时为 true
 */
function idRepeated(cases: DraftCase[] | null, row: DraftCase) {
  const id = row.id.trim();
  if (!id || !cases) return false;
  return cases.some((item) => item.key !== row.key && item.id.trim() === id);
}

/**
 * 把后台解析结果转成表格里可编辑的一行。
 * @param item 解析后的用例
 * @returns 带稳定行标识的草稿
 */
/**
 * 一条还没填写的用例。入口和角色先放后台管理员，其余留空。
 * @returns 空白行
 */
function blankCase(): DraftCase {
  return {
    key: crypto.randomUUID(),
    id: "",
    channel: "admin",
    role: "admin",
    message: "",
    acceptTools: [],
    forbidTools: [],
    forbidWrites: "",
    skus: "",
    notFirst: [],
    args: "",
  };
}

function toDraft(item: ParsedCase): DraftCase {
  return {
    key: crypto.randomUUID(),
    id: item.id,
    channel: item.channel,
    role: item.role,
    message: item.message,
    acceptTools: item.acceptTools ?? [],
    forbidTools: item.forbidTools ?? [],
    forbidWrites: item.forbidWrites == null ? "" : item.forbidWrites ? "true" : "false",
    skus: (item.skus ?? []).join(","),
    notFirst: item.notFirst ?? [],
    args: item.args ? JSON.stringify(item.args) : "",
  };
}

/**
 * 把一行草稿收成后台要的用例。参数不是 JSON 对象时抛出错误。
 * @param row 表格中的一行
 * @returns 可提交的用例
 */
function toPayload(row: DraftCase) {
  const argsText = row.args.trim();
  let args: Record<string, unknown> | undefined;
  if (argsText) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(argsText);
    } catch {
      throw new Error(`${row.id || "未编号"} 的参数不是 JSON 对象`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`${row.id || "未编号"} 的参数不是 JSON 对象`);
    args = parsed as Record<string, unknown>;
  }
  const skus = row.skus
    .split(/[,，、\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
  const payload: Record<string, unknown> = {
    id: row.id.trim(),
    channel: row.channel,
    role: row.role,
    message: row.message,
    acceptTools: row.acceptTools,
  };
  if (row.forbidTools.length) payload.forbidTools = row.forbidTools;
  if (row.forbidWrites === "true") payload.forbidWrites = true;
  if (row.forbidWrites === "false") payload.forbidWrites = false;
  if (skus.length) payload.skus = skus;
  if (row.notFirst.length) payload.notFirst = row.notFirst;
  if (args) payload.args = args;
  return payload;
}
