import { ADMIN_TOOL_NAMES, type MessageVars } from "@yuzhi/shared";
import {
  Autocomplete,
  Badge,
  Banner,
  BlockStack,
  Button,
  Card,
  Checkbox,
  ChoiceList,
  Collapsible,
  DataTable,
  EmptySearchResult,
  Icon,
  InlineStack,
  Page,
  Select,
  Text,
  TextField,
  Tooltip,
} from "@shopify/polaris";
import { ChevronDownIcon, ChevronUpIcon, QuestionCircleIcon } from "@shopify/polaris-icons";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, downloadFile } from "../api";
import { useI18n } from "../i18n";
import { useToast } from "../toast";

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
 * 合并列里的一行：字段名在上，控件在下。
 */
function FieldLine({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="mb-2 last:mb-0">
      <div className="mb-1 flex items-center gap-1 text-xs leading-4 text-[#5c675f]">
        {label}
        <Tooltip content={hint}>
          <Button icon={QuestionCircleIcon} variant="plain" size="slim" accessibilityLabel={hint} />
        </Tooltip>
      </div>
      {children}
    </div>
  );
}

/**
 * 多选工具名。
 */
function MultiToolSelect(props: {
  label: string;
  options: Array<{ value: string; label: string }>;
  selected: string[];
  disabled?: boolean;
  onChange: (next: string[]) => void;
}) {
  const [input, setInput] = useState("");
  const filtered = useMemo(() => {
    const q = input.trim().toLowerCase();
    if (!q) return props.options;
    return props.options.filter(
      (option) => option.label.toLowerCase().includes(q) || option.value.toLowerCase().includes(q),
    );
  }, [input, props.options]);

  return (
    <Autocomplete
      allowMultiple
      options={filtered}
      selected={props.selected}
      onSelect={props.onChange}
      textField={
        <Autocomplete.TextField
          label={props.label}
          labelHidden
          value={input}
          onChange={setInput}
          disabled={props.disabled}
          autoComplete="off"
          placeholder={props.selected.map((value) => props.options.find((o) => o.value === value)?.label ?? value).join(", ")}
        />
      }
    />
  );
}

/**
 * 一条用例的只读评测结果。
 */
function ResultCell({ running, result, t }: { running: boolean; result?: EvalRow; t: Translate }) {
  if (running) return <div className="text-xs leading-6 text-[#5c675f]">{t("admin.eval.result.running")}</div>;
  if (!result) return <div className="text-xs leading-6 text-[#5c675f]">{t("admin.eval.result.pending")}</div>;
  return (
    <>
      <Badge tone={result.pass ? "success" : "critical"}>
        {result.pass ? t("admin.eval.result.pass") : t("admin.eval.result.fail")}
      </Badge>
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
  const toast = useToast();
  const { t } = useI18n();
  const [parsing, setParsing] = useState(false);
  const [running, setRunning] = useState(false);
  const [rerunningKey, setRerunningKey] = useState<string | null>(null);
  const [cases, setCases] = useState<DraftCase[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [results, setResults] = useState<Record<string, EvalRow>>({});
  const [fullscreen, setFullscreen] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [failuresOpen, setFailuresOpen] = useState(false);
  const tablePane = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const failureCursor = useRef(0);

  const toolLabel = useCallback(
    (name: string) => {
      const label = t(`common.aiTool.${name}`);
      return label.startsWith("common.aiTool.") ? name : label;
    },
    [t],
  );
  const toolOptions = useMemo(
    () => ADMIN_TOOL_NAMES.map((name) => ({ value: name, label: toolLabel(name) })),
    [t, toolLabel],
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
    return FIELD_KEYS.map((field) => [
      groupFor(field),
      <code key={field}>{field}</code>,
      requiredFor(field),
      t(`admin.eval.field.values.${field}`),
    ]);
  }, [t]);
  const fieldHint = useMemo(
    () => Object.fromEntries(FIELD_KEYS.map((field) => [field, t(`admin.eval.field.values.${field}`)])) as Record<string, string>,
    [t],
  );
  const failureSteps = useMemo(
    () => [1, 2, 3, 4, 5].map((step) => [String(step), t(`admin.eval.failure.action${step}`)]),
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
      ).map((key) => [t(`admin.eval.failure.seen.${key}`), t(`admin.eval.failure.guide.${key}`)]),
    [t],
  );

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

  useEffect(() => {
    failureCursor.current = 0;
  }, [results]);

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
      toast.success(t("admin.eval.parsed", { n: parsed.cases.length }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.eval.errors.parse"));
    } finally {
      setParsing(false);
    }
  }

  function patch(key: string, change: Partial<DraftCase>) {
    setCases((current) => current.map((item) => (item.key === key ? { ...item, ...change } : item)));
  }

  function addCase() {
    setCases((current) => (current.length >= 20 ? current : [...current, blankCase()]));
  }

  function removeSelected() {
    const removing = new Set(selectedKeys);
    setCases((current) => current.filter((item) => !removing.has(item.key)));
    setSelectedKeys([]);
  }

  async function runCases() {
    if (!cases.length) return;
    if (cases.some((row) => idRepeated(cases, row))) {
      toast.error(t("admin.eval.errors.duplicate"));
      return;
    }
    let payload: Record<string, unknown>[];
    try {
      payload = cases.map((row) => toPayload(row, t));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.eval.errors.notReady"));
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
      toast.error(error instanceof Error ? error.message : t("admin.eval.errors.runFailed"));
    } finally {
      setRunning(false);
    }
  }

  async function rerunCase(row: DraftCase) {
    if (running || rerunningKey) return;
    if (idRepeated(cases, row)) {
      toast.error(t("admin.eval.errors.duplicate"));
      return;
    }
    let payload: Record<string, unknown>;
    try {
      payload = toPayload(row, t);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.eval.errors.notReady"));
      return;
    }
    setRerunningKey(row.key);
    try {
      const next = await api<EvalReport>("/api/ai/eval", { method: "POST", body: JSON.stringify({ cases: [payload] }) });
      const result = next.results[0];
      if (!result) throw new Error(t("admin.eval.errors.missingResult"));
      setResults((current) => ({ ...current, [row.key]: result }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.eval.errors.runFailed"));
    } finally {
      setRerunningKey(null);
    }
  }

  const busy = running || rerunningKey !== null;
  const finished = Object.values(results);
  const passedCount = finished.filter((item) => item.pass).length;
  const failedCount = finished.length - passedCount;

  function showNextFailure() {
    const failedKeys = cases.filter((row) => results[row.key]?.pass === false).map((row) => row.key);
    const pane = tablePane.current;
    if (!failedKeys.length || !pane) return;
    const index = failureCursor.current % failedKeys.length;
    failureCursor.current = index + 1;
    const row = pane.querySelector<HTMLElement>(`[data-eval-key="${CSS.escape(failedKeys[index])}"]`);
    if (!row) return;
    row.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function toggleSelected(key: string, checked: boolean) {
    setSelectedKeys((current) => (checked ? [...current, key] : current.filter((item) => item !== key)));
  }

  const caseTableRows = cases.map((row) => {
    const repeated = idRepeated(cases, row);
    const failed = results[row.key]?.pass === false;
    return [
      <div key={`${row.key}-sel`} data-eval-key={row.key} style={{ background: failed ? "#fff4f4" : undefined }}>
        <Checkbox
          label={row.id || row.key}
          labelHidden
          checked={selectedKeys.includes(row.key)}
          disabled={busy}
          onChange={(checked) => toggleSelected(row.key, checked)}
        />
      </div>,
      <div key={`${row.key}-input`} style={{ background: failed ? "#fff4f4" : undefined, minWidth: 280 }}>
        <FieldLine label={t("admin.eval.row.id")} hint={fieldHint.id}>
          <TextField
            label={t("admin.eval.row.id")}
            labelHidden
            disabled={busy}
            error={repeated ? t("admin.eval.row.duplicate") : undefined}
            value={row.id}
            onChange={(value) => patch(row.key, { id: value })}
            autoComplete="off"
          />
        </FieldLine>
        <FieldLine label={t("admin.eval.row.channel")} hint={fieldHint.channel}>
          <Select
            label={t("admin.eval.row.channel")}
            labelHidden
            disabled={busy}
            options={channelOptions}
            value={row.channel}
            onChange={(value) => patch(row.key, { channel: value })}
          />
        </FieldLine>
        <FieldLine label={t("admin.eval.row.role")} hint={fieldHint.role}>
          <Select
            label={t("admin.eval.row.role")}
            labelHidden
            disabled={busy}
            options={roleOptions}
            value={row.role}
            onChange={(value) => patch(row.key, { role: value })}
          />
        </FieldLine>
        <FieldLine label={t("admin.eval.row.prompt")} hint={fieldHint.message}>
          <TextField
            label={t("admin.eval.row.prompt")}
            labelHidden
            disabled={busy}
            value={row.message}
            onChange={(value) => patch(row.key, { message: value })}
            multiline={3}
            autoComplete="off"
          />
        </FieldLine>
        <Button
          fullWidth
          disabled={busy || parsing}
          loading={rerunningKey === row.key}
          onClick={() => void rerunCase(row)}
        >
          {t("admin.eval.rerun")}
        </Button>
      </div>,
      <div key={`${row.key}-expect`} style={{ background: failed ? "#fff4f4" : undefined, minWidth: 320 }}>
        <FieldLine label={t("admin.eval.expect.acceptTools")} hint={fieldHint.acceptTools}>
          <MultiToolSelect
            label={t("admin.eval.expect.acceptTools")}
            options={toolOptions}
            selected={row.acceptTools}
            disabled={busy}
            onChange={(next) => patch(row.key, { acceptTools: next })}
          />
        </FieldLine>
        <FieldLine label={t("admin.eval.expect.forbidTools")} hint={fieldHint.forbidTools}>
          <MultiToolSelect
            label={t("admin.eval.expect.forbidTools")}
            options={toolOptions}
            selected={row.forbidTools}
            disabled={busy}
            onChange={(next) => patch(row.key, { forbidTools: next })}
          />
        </FieldLine>
        <FieldLine label={t("admin.eval.expect.forbidWrite")} hint={fieldHint.forbidWrites}>
          <ChoiceList
            title={t("admin.eval.expect.forbidWrite")}
            titleHidden
            choices={[
              { label: t("admin.eval.expect.empty"), value: "" },
              { label: t("admin.eval.expect.forbidWriteYes"), value: "true" },
              { label: t("admin.eval.expect.forbidWriteNo"), value: "false" },
            ]}
            selected={[row.forbidWrites]}
            disabled={busy}
            onChange={(selected) => {
              const next = selected[0] ?? "";
              patch(row.key, { forbidWrites: next === "false" ? "false" : next === "true" ? "true" : "" });
            }}
          />
        </FieldLine>
        <FieldLine label={t("admin.eval.expect.skus")} hint={fieldHint.skus}>
          <TextField
            label={t("admin.eval.expect.skus")}
            labelHidden
            disabled={busy}
            placeholder={t("admin.eval.expect.skusPh")}
            value={row.skus}
            onChange={(value) => patch(row.key, { skus: value })}
            autoComplete="off"
          />
        </FieldLine>
        <FieldLine label={t("admin.eval.expect.cannotFirst")} hint={fieldHint.notFirst}>
          <MultiToolSelect
            label={t("admin.eval.expect.cannotFirst")}
            options={toolOptions}
            selected={row.notFirst}
            disabled={busy}
            onChange={(next) => patch(row.key, { notFirst: next })}
          />
        </FieldLine>
        <FieldLine label={t("admin.eval.expect.args")} hint={fieldHint.args}>
          <TextField
            label={t("admin.eval.expect.args")}
            labelHidden
            disabled={busy}
            value={row.args}
            onChange={(value) => patch(row.key, { args: value })}
            multiline={2}
            autoComplete="off"
          />
        </FieldLine>
        <FieldLine label={t("admin.eval.expect.replyIncludes")} hint={fieldHint.replyIncludes}>
          <TextField
            label={t("admin.eval.expect.replyIncludes")}
            labelHidden
            disabled={busy}
            value={row.replyIncludes}
            onChange={(value) => patch(row.key, { replyIncludes: value })}
            autoComplete="off"
          />
        </FieldLine>
      </div>,
      <div key={`${row.key}-result`} style={{ background: failed ? "#fff4f4" : undefined, minWidth: 260 }}>
        <ResultCell running={running || rerunningKey === row.key} result={results[row.key]} t={t} />
      </div>,
    ];
  });

  return (
    <Page fullWidth title={t("admin.menu.eval")} subtitle={t("admin.eval.pageIntro")}>
      <BlockStack gap="400">
        <Card>
          <BlockStack gap="300">
            <SectionToggle
              title={t("admin.eval.collapse.fields")}
              open={fieldsOpen}
              controls="eval-fields"
              onToggle={() => setFieldsOpen((open) => !open)}
            />
            <Collapsible open={fieldsOpen} id="eval-fields" transition={{ duration: "150ms", timingFunction: "ease" }}>
              <BlockStack gap="300">
                <DataTable
                  columnContentTypes={["text", "text", "text", "text"]}
                  headings={[
                    t("admin.eval.help.col.group"),
                    t("admin.eval.help.col.field"),
                    t("admin.eval.help.col.required"),
                    t("admin.eval.help.col.values"),
                  ]}
                  rows={fieldRows}
                />
                <Text as="p" tone="subdued">
                  {t("admin.eval.toolsLegendFull")}
                </Text>
                <InlineStack gap="200" wrap>
                  {ADMIN_TOOL_NAMES.map((name) => (
                    <Badge key={name}>{`${toolLabel(name)}（${name}）`}</Badge>
                  ))}
                </InlineStack>
              </BlockStack>
            </Collapsible>
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="300">
            <SectionToggle
              title={t("admin.eval.collapse.failures")}
              open={failuresOpen}
              controls="eval-failures"
              onToggle={() => setFailuresOpen((open) => !open)}
            />
            <Collapsible open={failuresOpen} id="eval-failures" transition={{ duration: "150ms", timingFunction: "ease" }}>
              <BlockStack gap="300">
                <Text as="p" tone="subdued">
                  {t("admin.eval.failure.introFull")}
                </Text>
                <DataTable
                  columnContentTypes={["text", "text"]}
                  headings={[t("admin.eval.failure.col.step"), t("admin.eval.failure.col.how")]}
                  rows={failureSteps}
                />
                <DataTable
                  columnContentTypes={["text", "text"]}
                  headings={[t("admin.eval.failure.col.seen"), t("admin.eval.failure.col.fix")]}
                  rows={failureFixes}
                />
              </BlockStack>
            </Collapsible>
          </BlockStack>
        </Card>

        <div className={fullscreen ? "fixed inset-0 z-30 flex flex-col overflow-hidden bg-paper p-4" : undefined}>
          <BlockStack gap="300">
            <InlineStack gap="200" blockAlign="center" wrap>
              <Button
                disabled={busy}
                onClick={() => {
                  void downloadFile("/api/ai/eval/sample", "eval-sample.xlsx").catch((error: unknown) => {
                    toast.error(error instanceof Error ? error.message : t("common.downloadFailed"));
                  });
                }}
              >
                {t("admin.eval.action.downloadSample")}
              </Button>
              <input
                ref={fileInput}
                type="file"
                accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void previewFile(file);
                }}
              />
              <Button disabled={parsing || busy} loading={parsing} onClick={() => fileInput.current?.click()}>
                {t("admin.eval.action.uploadExcel")}
              </Button>
              <Button variant="primary" disabled={!cases.length || parsing || busy} loading={running} onClick={() => void runCases()}>
                {t("admin.eval.action.run")}
              </Button>
              <Button disabled={busy || parsing || cases.length >= 20} onClick={addCase}>
                {t("admin.eval.action.add")}
              </Button>
              <Button tone="critical" disabled={!selectedKeys.length || busy} onClick={removeSelected}>
                {t("admin.eval.action.batchDelete")}
              </Button>
              <Button onClick={() => setFullscreen((open) => !open)}>
                {fullscreen ? t("admin.eval.action.exitFullscreen") : t("admin.eval.action.fullscreen")}
              </Button>
            </InlineStack>

            {finished.length ? (
              <InlineStack gap="300" blockAlign="center">
                <Text as="span">{t("admin.eval.summary", { pass: passedCount, fail: failedCount })}</Text>
                {failedCount > 0 ? (
                  <Button variant="plain" tone="critical" onClick={showNextFailure}>
                    {t("admin.eval.nextFailure")}
                  </Button>
                ) : null}
              </InlineStack>
            ) : null}

            {running ? <Banner tone="info">{t("admin.eval.runningAlert")}</Banner> : null}

            <div
              ref={tablePane}
              className={fullscreen ? "min-h-0 flex-1 overflow-auto" : undefined}
              style={fullscreen ? undefined : { maxHeight: CASE_SCROLL_Y, overflow: "auto" }}
            >
              {cases.length === 0 ? (
                <Card>
                  <EmptySearchResult title={t("common.noData")} withIllustration />
                </Card>
              ) : (
                <Card padding="0">
                  <DataTable
                    columnContentTypes={["text", "text", "text", "text"]}
                    headings={[
                      "",
                      t("admin.eval.col.input"),
                      t("admin.eval.col.expect"),
                      t("admin.eval.col.result"),
                    ]}
                    rows={caseTableRows}
                  />
                </Card>
              )}
            </div>
          </BlockStack>
        </div>
      </BlockStack>
    </Page>
  );
}

/**
 * 卡片里的折叠标题：文字在左，箭头在右。
 */
function SectionToggle(props: { title: string; open: boolean; controls: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={props.open}
      aria-controls={props.controls}
      onClick={props.onToggle}
      className="flex w-full items-center justify-between gap-3 bg-transparent p-0 text-left"
    >
      <Text as="h2" variant="headingSm">
        {props.title}
      </Text>
      <Icon source={props.open ? ChevronUpIcon : ChevronDownIcon} tone="subdued" />
    </button>
  );
}

function idRepeated(cases: DraftCase[] | null, row: DraftCase) {
  const id = row.id.trim();
  if (!id || !cases) return false;
  return cases.some((item) => item.key !== row.key && item.id.trim() === id);
}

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

function splitDraftList(value: string) {
  return value
    .split(/[,，、\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}
