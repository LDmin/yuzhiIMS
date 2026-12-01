import { QuestionCircleOutlined } from "@ant-design/icons";
import { ADMIN_TOOL_NAMES, type MessageVars } from "@yuzhi/shared";
import { Alert, App, Button, Collapse, Input, Radio, Select, Space, Table, Tag, Tooltip, Upload, theme } from "antd";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, downloadFile } from "../api";
import { useI18n } from "../i18n";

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
  reply: string;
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
  replyIncludes?: string[];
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
  replyIncludes: string;
}

type Translate = (key: string, vars?: MessageVars) => string;

const CASE_SCROLL_X = 1360;
const CASE_SCROLL_Y = 520;
const FIELD_KEYS = [
  "id",
  "channel",
  "role",
  "message",
  "acceptTools",
  "forbidTools",
  "forbidWrites",
  "skus",
  "args",
  "notFirst",
  "replyIncludes",
] as const;

/**
 * 合并列里的一行：字段名在上，控件在下。问号悬停时说明这个字段怎么填。
 */
function FieldLine({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="mb-2 last:mb-0">
      <div className="mb-1 flex items-center gap-1 text-xs leading-4 text-[#5c675f]">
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
function ResultCell({ running, result, t }: { running: boolean; result?: EvalRow; t: Translate }) {
  if (running) return <div className="text-xs leading-6 text-[#5c675f]">{t("admin.eval.result.running")}</div>;
  if (!result) return <div className="text-xs leading-6 text-[#5c675f]">{t("admin.eval.result.pending")}</div>;
  return (
    <>
      <Tag color={result.pass ? "green" : "red"}>{result.pass ? t("admin.eval.result.pass") : t("admin.eval.result.fail")}</Tag>
      <div className="mb-1 mt-3 text-xs leading-4 text-[#5c675f]">{t("admin.eval.result.actualTools")}</div>
      <pre className="m-0 whitespace-pre-wrap text-xs leading-6">
        {result.calls.length
          ? result.calls.map((call) => `${call.name} ${JSON.stringify(call.arguments)}`).join("\n")
          : t("admin.eval.result.noTools")}
      </pre>
      <div className="mb-1 mt-3 text-xs leading-4 text-[#5c675f]">{t("admin.eval.result.actualReply")}</div>
      <div className="whitespace-pre-wrap text-xs leading-6">{result.reply || t("common.emDash")}</div>
      <div className="mb-1 mt-3 text-xs leading-4 text-[#5c675f]">{t("admin.eval.result.failReason")}</div>
      <div className="whitespace-pre-wrap text-xs leading-6">{result.reasons.join("\n") || t("common.emDash")}</div>
    </>
  );
}

/**
 * 超级管理员上传 Excel，在表格里改完用例后再评测。
 */
export function EvalPage() {
  const { token } = theme.useToken();
  const { message } = App.useApp();
  const { t } = useI18n();
  const [parsing, setParsing] = useState(false);
  const [running, setRunning] = useState(false);
  const [rerunningKey, setRerunningKey] = useState<string | null>(null);
  const [cases, setCases] = useState<DraftCase[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [results, setResults] = useState<Record<string, EvalRow>>({});
  const [fullscreen, setFullscreen] = useState(false);
  const tablePane = useRef<HTMLDivElement>(null);
  const failureCursor = useRef(0);
  const [paneHeight, setPaneHeight] = useState(CASE_SCROLL_Y);

  const toolLabel = (name: string) => {
    const label = t(`common.aiTool.${name}`);
    return label.startsWith("common.aiTool.") ? name : label;
  };
  const toolOptions = useMemo(
    () => ADMIN_TOOL_NAMES.map((name) => ({ value: name, label: toolLabel(name) })),
    [t],
  );
  const channelOptions = useMemo(
    () => [
      { value: "admin", label: t("common.channel.admin") },
      { value: "portal", label: t("common.channel.portal") },
    ],
    [t],
  );
  const roleOptions = useMemo(
    () => [
      { value: "admin", label: t("common.role.admin") },
      { value: "viewer", label: t("common.role.viewer") },
      { value: "super_admin", label: t("common.role.superAdmin") },
    ],
    [t],
  );
  const fieldRows = useMemo(() => {
    const groupFor = (field: (typeof FIELD_KEYS)[number]) => {
      if (field === "id") return t("admin.eval.row.id");
      if (field === "channel" || field === "role" || field === "message") return t("admin.eval.col.input");
      return t("admin.eval.col.expect");
    };
    const requiredFor = (field: (typeof FIELD_KEYS)[number]) =>
      field === "id" || field === "channel" || field === "role" || field === "message" || field === "acceptTools"
        ? t("admin.eval.field.required.required")
        : t("admin.eval.field.required.optional");
    return FIELD_KEYS.map((field) => ({
      group: groupFor(field),
      field,
      required: requiredFor(field),
      values: t(`admin.eval.field.values.${field}`),
    }));
  }, [t]);
  const fieldHint = useMemo(
    () => Object.fromEntries(FIELD_KEYS.map((field) => [field, t(`admin.eval.field.values.${field}`)])) as Record<string, string>,
    [t],
  );
  const failureSteps = useMemo(
    () =>
      [1, 2, 3, 4, 5].map((step) => ({
        step: String(step),
        action: t(`admin.eval.failure.action${step}`),
      })),
    [t],
  );
  const failureFixes = useMemo(
    () =>
      (
        [
          "writeTools",
          "forbiddenTool",
          "sku",
          "searchOnly",
          "missingTool",
          "args",
          "order",
          "reply",
        ] as const
      ).map((key) => ({
        reason: t(`admin.eval.failure.seen.${key}`),
        fix: t(`admin.eval.failure.guide.${key}`),
      })),
    [t],
  );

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
   * 新一次评测结果出来后，从第一条失败重新看。
   */
  useEffect(() => {
    failureCursor.current = 0;
  }, [results]);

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
      message.success(t("admin.eval.parsed", { n: parsed.cases.length }));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("admin.eval.errors.parse"));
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
      message.error(t("admin.eval.errors.duplicate"));
      return;
    }
    let payload: Record<string, unknown>[];
    try {
      payload = cases.map((row) => toPayload(row, t));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("admin.eval.errors.notReady"));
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
      message.error(error instanceof Error ? error.message : t("admin.eval.errors.runFailed"));
    } finally {
      setRunning(false);
    }
  }

  /**
   * 只重跑这一条。请求成功后替换它的评测结果，其它行保持不动。
   * @param row 要重跑的用例
   */
  async function rerunCase(row: DraftCase) {
    if (running || rerunningKey) return;
    if (idRepeated(cases, row)) {
      message.error(t("admin.eval.errors.duplicate"));
      return;
    }
    let payload: Record<string, unknown>;
    try {
      payload = toPayload(row, t);
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("admin.eval.errors.notReady"));
      return;
    }
    setRerunningKey(row.key);
    try {
      const next = await api<EvalReport>("/api/ai/eval", { method: "POST", body: JSON.stringify({ cases: [payload] }) });
      const result = next.results[0];
      if (!result) throw new Error(t("admin.eval.errors.missingResult"));
      setResults((current) => ({ ...current, [row.key]: result }));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("admin.eval.errors.runFailed"));
    } finally {
      setRerunningKey(null);
    }
  }

  const busy = running || rerunningKey !== null;
  const finished = Object.values(results);
  const passedCount = finished.filter((item) => item.pass).length;
  const failedCount = finished.length - passedCount;

  /**
   * 滚到下一条失败用例。到末尾后回到第一条。
   */
  function showNextFailure() {
    const failedKeys = cases.filter((row) => results[row.key]?.pass === false).map((row) => row.key);
    const pane = tablePane.current;
    if (!failedKeys.length || !pane) return;
    const index = failureCursor.current % failedKeys.length;
    failureCursor.current = index + 1;
    const row = pane.querySelector<HTMLElement>(`.ant-table-body tr[data-row-key="${CSS.escape(failedKeys[index])}"]`);
    const scroller = pane.querySelector<HTMLElement>(".ant-table-body");
    if (!row || !scroller) return;
    const top = scroller.scrollTop + row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTo({ top, behavior: "smooth" });
  }

  return (
    <>
      <p className="mb-4 leading-7 text-[#5c675f]">{t("admin.eval.pageIntro")}</p>
      <Collapse
        style={{ marginBottom: 16 }}
        items={[
          {
            key: "fields",
            label: t("admin.eval.collapse.fields"),
            children: (
              <Space direction="vertical" size={12} style={{ display: "flex" }}>
                <Table
                  size="small"
                  rowKey="field"
                  pagination={false}
                  scroll={{ x: "max-content" }}
                  dataSource={fieldRows}
                  columns={[
                    { title: t("admin.eval.help.col.group"), dataIndex: "group", width: 88 },
                    { title: t("admin.eval.help.col.field"), dataIndex: "field", width: 140, render: (value: string) => <code>{value}</code> },
                    { title: t("admin.eval.help.col.required"), dataIndex: "required", width: 96 },
                    { title: t("admin.eval.help.col.values"), dataIndex: "values" },
                  ]}
                />
                <div>
                  <div className="mb-2 text-[#5c675f]">{t("admin.eval.toolsLegendFull")}</div>
                  <Space size={[8, 8]} wrap>
                    {ADMIN_TOOL_NAMES.map((name) => (
                      <Tag key={name}>
                        {toolLabel(name)}（{name}）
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
            label: t("admin.eval.collapse.failures"),
            children: (
              <Space direction="vertical" size={12} style={{ display: "flex" }}>
                <div className="leading-7 text-[#5c675f]">{t("admin.eval.failure.introFull")}</div>
                <Table
                  size="small"
                  rowKey="step"
                  pagination={false}
                  tableLayout="fixed"
                  className="[&_.ant-table-cell]:!whitespace-normal"
                  dataSource={failureSteps}
                  columns={[
                    { title: t("admin.eval.failure.col.step"), dataIndex: "step", width: 72 },
                    { title: t("admin.eval.failure.col.how"), dataIndex: "action" },
                  ]}
                />
                <Table
                  size="small"
                  rowKey="reason"
                  pagination={false}
                  tableLayout="fixed"
                  className="[&_.ant-table-cell]:!whitespace-normal"
                  dataSource={failureFixes}
                  columns={[
                    { title: t("admin.eval.failure.col.seen"), dataIndex: "reason", width: 160 },
                    { title: t("admin.eval.failure.col.fix"), dataIndex: "fix" },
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
            disabled={busy}
            onClick={() => {
              void downloadFile("/api/ai/eval/sample", "eval-sample.xlsx").catch((error: unknown) => {
                message.error(error instanceof Error ? error.message : t("common.downloadFailed"));
              });
            }}
          >
            {t("admin.eval.action.downloadSample")}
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
            <Button loading={parsing} disabled={parsing || busy}>
              {t("admin.eval.action.uploadExcel")}
            </Button>
          </Upload>
          <Button type="primary" disabled={!cases.length || parsing || busy} loading={running} onClick={() => void runCases()}>
            {t("admin.eval.action.run")}
          </Button>
          <Button disabled={busy || parsing || cases.length >= 20} onClick={addCase}>
            {t("admin.eval.action.add")}
          </Button>
          <Button danger disabled={!selectedKeys.length || busy} onClick={removeSelected}>
            {t("admin.eval.action.batchDelete")}
          </Button>
          <Button onClick={() => setFullscreen((open) => !open)}>
            {fullscreen ? t("admin.eval.action.exitFullscreen") : t("admin.eval.action.fullscreen")}
          </Button>
        </Space>
        {finished.length ? (
          <div className="mb-4 flex items-center gap-3 text-sm leading-6">
            <span>{t("admin.eval.summary", { pass: passedCount, fail: failedCount })}</span>
            {failedCount > 0 ? (
              <Button type="link" danger size="small" className="h-auto px-0" onClick={showNextFailure}>
                {t("admin.eval.nextFailure")}
              </Button>
            ) : null}
          </div>
        ) : null}
        {running ? <Alert style={{ marginBottom: 16 }} type="info" showIcon message={t("admin.eval.runningAlert")} /> : null}
        <div ref={tablePane} className={fullscreen ? "min-h-0 flex-1" : undefined}>
          <style>{`
        .eval-table .ant-table-tbody > tr.eval-failed > td,
        .eval-table .ant-table-tbody > tr.eval-failed > td.ant-table-cell-row-hover {
          background: ${token.colorErrorBg} !important;
        }
        .eval-table .ant-table-tbody > tr.eval-failed:hover > td {
          background: ${token.colorErrorBgHover} !important;
        }
      `}</style>
          <Table
            className={`eval-table ${fullscreen ? "" : "mb-4"} [&_.ant-table-cell]:!align-top`}
            size="small"
            rowKey="key"
            pagination={false}
            tableLayout="fixed"
            rowClassName={(row) => (results[row.key]?.pass === false ? "eval-failed" : "")}
            scroll={{ x: CASE_SCROLL_X, y: fullscreen ? paneHeight : CASE_SCROLL_Y }}
            rowSelection={{
              fixed: true,
              columnWidth: 48,
              selectedRowKeys: selectedKeys,
              onChange: (keys) => setSelectedKeys(keys.map(String)),
              getCheckboxProps: () => ({ disabled: busy }),
            }}
            dataSource={cases}
            columns={[
              {
                title: t("admin.eval.col.input"),
                width: 400,
                render: (_value: unknown, row: DraftCase) => {
                  const repeated = idRepeated(cases, row);
                  return (
                    <>
                      <FieldLine label={t("admin.eval.row.id")} hint={fieldHint.id}>
                        <Input
                          size="small"
                          disabled={busy}
                          status={repeated ? "error" : undefined}
                          value={row.id}
                          onChange={(event) => patch(row.key, { id: event.target.value })}
                        />
                        {repeated ? <div className="mt-1 text-xs leading-4 text-[#c04545]">{t("admin.eval.row.duplicate")}</div> : null}
                      </FieldLine>
                      <FieldLine label={t("admin.eval.row.channel")} hint={fieldHint.channel}>
                        <Select
                          size="small"
                          disabled={busy}
                          className="w-full"
                          value={row.channel}
                          options={channelOptions}
                          onChange={(next: string) => patch(row.key, { channel: next })}
                        />
                      </FieldLine>
                      <FieldLine label={t("admin.eval.row.role")} hint={fieldHint.role}>
                        <Select
                          size="small"
                          disabled={busy}
                          className="w-full"
                          value={row.role}
                          options={roleOptions}
                          onChange={(next: string) => patch(row.key, { role: next })}
                        />
                      </FieldLine>
                      <FieldLine label={t("admin.eval.row.prompt")} hint={fieldHint.message}>
                        <Input.TextArea
                          size="small"
                          disabled={busy}
                          value={row.message}
                          onChange={(event) => patch(row.key, { message: event.target.value })}
                        />
                      </FieldLine>
                      <Button
                        block
                        size="small"
                        className="mt-2"
                        disabled={busy || parsing}
                        loading={rerunningKey === row.key}
                        onClick={() => void rerunCase(row)}
                      >
                        {t("admin.eval.rerun")}
                      </Button>
                    </>
                  );
                },
              },
              {
                title: t("admin.eval.col.expect"),
                width: 480,
                render: (_value: unknown, row: DraftCase) => (
                  <>
                    <FieldLine label={t("admin.eval.expect.acceptTools")} hint={fieldHint.acceptTools}>
                      <Select
                        size="small"
                        mode="multiple"
                        disabled={busy}
                        className="w-full"
                        popupMatchSelectWidth={false}
                        value={row.acceptTools}
                        options={toolOptions}
                        onChange={(next: string[]) => patch(row.key, { acceptTools: next })}
                      />
                    </FieldLine>
                    <FieldLine label={t("admin.eval.expect.forbidTools")} hint={fieldHint.forbidTools}>
                      <Select
                        size="small"
                        mode="multiple"
                        allowClear
                        disabled={busy}
                        className="w-full"
                        popupMatchSelectWidth={false}
                        value={row.forbidTools}
                        options={toolOptions}
                        onChange={(next: string[]) => patch(row.key, { forbidTools: next })}
                      />
                    </FieldLine>
                    <FieldLine label={t("admin.eval.expect.forbidWrite")} hint={fieldHint.forbidWrites}>
                      <Radio.Group
                        className="!flex !flex-wrap gap-x-3 gap-y-1"
                        disabled={busy}
                        value={row.forbidWrites}
                        onChange={(event) => {
                          const next = event.target.value;
                          patch(row.key, { forbidWrites: next === "false" ? "false" : next === "true" ? "true" : "" });
                        }}
                      >
                        <Radio value="">{t("admin.eval.expect.empty")}</Radio>
                        <Radio value="true">{t("admin.eval.expect.forbidWriteYes")}</Radio>
                        <Radio value="false">{t("admin.eval.expect.forbidWriteNo")}</Radio>
                      </Radio.Group>
                    </FieldLine>
                    <FieldLine label={t("admin.eval.expect.skus")} hint={fieldHint.skus}>
                      <Input
                        size="small"
                        disabled={busy}
                        placeholder={t("admin.eval.expect.skusPh")}
                        value={row.skus}
                        onChange={(event) => patch(row.key, { skus: event.target.value })}
                      />
                    </FieldLine>
                    <FieldLine label={t("admin.eval.expect.cannotFirst")} hint={fieldHint.notFirst}>
                      <Select
                        size="small"
                        mode="multiple"
                        allowClear
                        disabled={busy}
                        className="w-full"
                        popupMatchSelectWidth={false}
                        value={row.notFirst}
                        options={toolOptions}
                        onChange={(next: string[]) => patch(row.key, { notFirst: next })}
                      />
                    </FieldLine>
                    <FieldLine label={t("admin.eval.expect.args")} hint={fieldHint.args}>
                      <Input.TextArea
                        size="small"
                        disabled={busy}
                        autoSize={{ minRows: 1, maxRows: 4 }}
                        value={row.args}
                        onChange={(event) => patch(row.key, { args: event.target.value })}
                      />
                    </FieldLine>
                    <FieldLine label={t("admin.eval.expect.replyIncludes")} hint={fieldHint.replyIncludes}>
                      <Input
                        size="small"
                        disabled={busy}
                        value={row.replyIncludes}
                        onChange={(event) => patch(row.key, { replyIncludes: event.target.value })}
                      />
                    </FieldLine>
                  </>
                ),
              },
              {
                title: t("admin.eval.col.result"),
                width: 400,
                render: (_value: unknown, row: DraftCase) => (
                  <ResultCell running={running || rerunningKey === row.key} result={results[row.key]} t={t} />
                ),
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
    replyIncludes: "",
  };
}

/**
 * 把后台解析结果转成表格里可编辑的一行。
 * @param item 解析后的用例
 * @returns 带稳定行标识的草稿
 */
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
    replyIncludes: (item.replyIncludes ?? []).join(","),
  };
}

/**
 * 把一行草稿收成后台要的用例。参数不是 JSON 对象时抛出错误。
 * @param row 表格中的一行
 * @returns 可提交的用例
 */
function toPayload(row: DraftCase, t: Translate) {
  const argsText = row.args.trim();
  let args: Record<string, unknown> | undefined;
  if (argsText) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(argsText);
    } catch {
      throw new Error(t("admin.eval.invalidArgs", { id: row.id || t("admin.eval.untitled") }));
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(t("admin.eval.invalidArgs", { id: row.id || t("admin.eval.untitled") }));
    }
    args = parsed as Record<string, unknown>;
  }
  const skus = splitDraftList(row.skus);
  const replyIncludes = splitDraftList(row.replyIncludes);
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
  if (replyIncludes.length) payload.replyIncludes = replyIncludes;
  return payload;
}

/**
 * 按逗号、顿号或换行拆开草稿里的列表。
 * @param value 输入框文本
 * @returns 非空条目
 */
function splitDraftList(value: string) {
  return value
    .split(/[,，、\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}
