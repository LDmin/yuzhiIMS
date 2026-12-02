import { FORECAST_METHODS, forecastMethodLabel, isAdminRole, type ForecastMethod } from "@yuzhi/shared";
import {
  Badge,
  Banner,
  BlockStack,
  Button,
  Card,
  Checkbox,
  DropZone,
  EmptySearchResult,
  IndexTable,
  FormLayout,
  InlineGrid,
  InlineStack,
  Page,
  Select,
  Text,
  TextField,
  Tooltip,
} from "@shopify/polaris";
import { QuestionCircleIcon } from "@shopify/polaris-icons";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, currentUser, qty } from "../api";
import { useI18n } from "../i18n";
import { useToast } from "../toast";

interface Detail {
  id: string;
  sku: string;
  name: string;
  abcClass: string;
  unitCost: number;
  onHand: number;
  available: number;
  inTransit: number;
  belowReorder: boolean;
  groups: Array<{ id: string; name: string; type: string }>;
  category: { id: string; code: string; name: string } | null;
  images: Array<{ id: string; url: string }>;
  policy: {
    serviceLevel: number;
    orderCycleDays: number;
    leadTimeDays: number;
    forecastInterval: "week" | "month";
    forecastMethod: ForecastMethod;
    alpha: number;
    beta: number;
    movingWindow: number;
    orderCost: number;
    carryingCostRate: number;
    annualDemandOverride: number | null;
  } | null;
  snapshot: {
    sigma: number;
    asl: number;
    z: number;
    safetyStock: number;
    leadTimeDemand: number;
    reorderPoint: number;
    annualDemand: number;
    eoq: number;
    carryingCost: number;
  } | null;
  demands: Array<{ periodStart: string; actualDemand: number; stockoutFlag: boolean; oneTimeFlag: boolean }>;
  forecast: Array<{
    periodStart: string;
    isFuture: boolean;
    actualD: number | null;
    f: number | null;
    errorPct: number | null;
    b: number | null;
    t: number | null;
  }>;
  transactions: Array<{
    id: string;
    docNo: string;
    type: string;
    source: string;
    qtyDelta: number;
    onHandAfter: number;
    createdAt: string;
  }>;
  metadata: MetadataFieldValue[];
}

interface MetadataFieldValue {
  code: string;
  label: string;
  fieldType: "text" | "number" | "date" | "boolean" | "select";
  required: boolean;
  options: string[];
  description: string | null;
  value: string | null;
}

interface PolicyForm {
  forecastMethod: ForecastMethod;
  forecastInterval: "week" | "month";
  serviceLevel: string;
  leadTimeDays: string;
  orderCycleDays: string;
  alpha: string;
  beta: string;
  movingWindow: string;
  orderCost: string;
  carryingCostRate: string;
}

/**
 * 指标名。悬停时说明这个数字怎么来的。
 */
function MetricLabel({ text, hint }: { text: string; hint: string }) {
  return (
    <Tooltip content={hint}>
      <span className="cursor-help border-b border-dotted border-current">{text}</span>
    </Tooltip>
  );
}

/**
 * 字段名旁边的问号。
 */
function FieldLabel({ text, hint }: { text: string; hint: string }) {
  return (
    <InlineStack gap="100" blockAlign="center">
      <span>{text}</span>
      <Tooltip content={hint}>
        <Button icon={QuestionCircleIcon} variant="plain" accessibilityLabel={hint} />
      </Tooltip>
    </InlineStack>
  );
}

/**
 * 物料计划策略、预测和流水。
 */
export function ItemDetailPage() {
  const { id = "" } = useParams();
  const toast = useToast();
  const { t, locale } = useI18n();
  const admin = isAdminRole(currentUser()?.role ?? "viewer");
  const [item, setItem] = useState<Detail | null>(null);
  const [policy, setPolicy] = useState<PolicyForm | null>(null);
  const [categories, setCategories] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [categoryGroupId, setCategoryGroupId] = useState("");
  const [metadataValues, setMetadataValues] = useState<Record<string, string | boolean>>({});
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const [savingMetadata, setSavingMetadata] = useState(false);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    const detail = await api<Detail>(`/api/items/${id}`);
    setItem(detail);
    setCategoryGroupId(detail.category?.id ?? "");
    const p = detail.policy;
    if (p) {
      setPolicy({
        forecastMethod: p.forecastMethod,
        forecastInterval: p.forecastInterval,
        serviceLevel: String(p.serviceLevel),
        leadTimeDays: String(p.leadTimeDays),
        orderCycleDays: String(p.orderCycleDays),
        alpha: String(p.alpha),
        beta: String(p.beta),
        movingWindow: String(p.movingWindow),
        orderCost: String(p.orderCost),
        carryingCostRate: String(p.carryingCostRate),
      });
    } else {
      setPolicy(null);
    }
    setMetadataValues(
      Object.fromEntries(
        detail.metadata.map((field) => [
          field.code,
          field.fieldType === "boolean" ? field.value === "true" : field.value ?? "",
        ]),
      ),
    );
  }, [id]);

  useEffect(() => {
    void load().catch((error) => toast.error(error instanceof Error ? error.message : t("common.loadFailed")));
  }, [load, t, toast]);

  useEffect(() => {
    void api<Array<{ id: string; code: string; name: string }>>("/api/groups?type=seasonal")
      .then(setCategories)
      .catch(() => setCategories([]));
  }, []);

  if (!item) return null;

  const metrics: Array<{ label: string; hint: string; value: string }> = [
    { label: t("admin.item.metric.onHand"), hint: t("admin.item.hint.onHand"), value: qty(item.onHand) },
    { label: t("admin.item.metric.available"), hint: t("admin.item.hint.available"), value: qty(item.available) },
    { label: t("admin.item.metric.inTransit"), hint: t("admin.item.hint.inTransit"), value: qty(item.inTransit) },
    { label: t("admin.item.metric.unitCost"), hint: t("admin.item.hint.unitCost"), value: qty(item.unitCost) },
    { label: t("admin.item.metric.safetyStock"), hint: t("admin.item.hint.safetyStock"), value: qty(item.snapshot?.safetyStock) },
    {
      label: t("admin.item.metric.leadTimeDemand"),
      hint: t("admin.item.hint.leadTimeDemand"),
      value: qty(item.snapshot?.leadTimeDemand),
    },
    {
      label: t("admin.item.metric.reorderPoint"),
      hint: t("admin.item.hint.reorderPoint"),
      value: qty(item.snapshot?.reorderPoint),
    },
    { label: t("admin.item.metric.eoq"), hint: t("admin.item.hint.eoq"), value: qty(item.snapshot?.eoq) },
    { label: t("admin.item.metric.errorStd"), hint: t("admin.item.hint.errorStd"), value: qty(item.snapshot?.sigma, 3) },
    {
      label: t("admin.item.metric.adjustedServiceLevel"),
      hint: t("admin.item.hint.adjustedServiceLevel"),
      value: item.snapshot ? `${(item.snapshot.asl * 100).toFixed(1)}%` : t("common.emDash"),
    },
    { label: t("admin.item.metric.z"), hint: t("admin.item.hint.z"), value: qty(item.snapshot?.z, 3) },
    {
      label: t("admin.items.category"),
      hint: t("admin.item.hint.groups"),
      value: item.category?.name ?? t("admin.items.categoryNone"),
    },
  ];

  async function saveCategory() {
    setSavingCategory(true);
    try {
      await api(`/api/items/${id}/category`, {
        method: "PATCH",
        body: JSON.stringify({ categoryGroupId: categoryGroupId || null }),
      });
      toast.success(t("admin.items.categorySaved"));
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    } finally {
      setSavingCategory(false);
    }
  }

  async function savePolicy() {
    if (!policy) return;
    setSavingPolicy(true);
    try {
      await api(`/api/items/${id}/policy`, {
        method: "PATCH",
        body: JSON.stringify({
          forecastMethod: policy.forecastMethod,
          forecastInterval: policy.forecastInterval,
          serviceLevel: Number(policy.serviceLevel),
          leadTimeDays: Number(policy.leadTimeDays),
          orderCycleDays: Number(policy.orderCycleDays),
          alpha: Number(policy.alpha),
          beta: Number(policy.beta),
          movingWindow: Number(policy.movingWindow),
          orderCost: Number(policy.orderCost),
          carryingCostRate: Number(policy.carryingCostRate),
        }),
      });
      await api(`/api/planning/run/${id}`, { method: "POST" });
      toast.success(t("admin.item.policy.saved"));
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    } finally {
      setSavingPolicy(false);
    }
  }

  async function saveMetadata() {
    if (!item) return;
    for (const field of item.metadata) {
      if (field.required && field.fieldType !== "boolean") {
        const raw = metadataValues[field.code];
        if (raw == null || String(raw).trim() === "") {
          toast.error(t("common.pleaseFill", { label: field.label }));
          return;
        }
      }
    }
    setSavingMetadata(true);
    try {
      await api(`/api/items/${id}/metadata`, {
        method: "PATCH",
        body: JSON.stringify({ values: metadataPayload(item.metadata, metadataValues) }),
      });
      toast.success(t("admin.item.metadata.saved"));
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    } finally {
      setSavingMetadata(false);
    }
  }

  async function onDropZoneDrop(_dropFiles: File[], acceptedFiles: File[]) {
    if (!admin || !acceptedFiles.length) return;
    setUploading(true);
    try {
      for (const file of acceptedFiles) {
        await uploadItemImage(file, id, toast, t);
      }
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.item.images.uploadFailed"));
    } finally {
      setUploading(false);
    }
  }

  return (
    <Page
      title={`${item.sku} ${item.name}`}
      backAction={{ url: "/items" }}
      titleMetadata={
        item.belowReorder ? (
          <Badge tone="warning">{t("common.status.belowReorder")}</Badge>
        ) : (
          <Badge tone="success">{t("admin.item.status.ok")}</Badge>
        )
      }
    >
      <BlockStack gap="400">
        <Card>
          <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="400">
            {metrics.map((metric) => (
              <BlockStack key={metric.label} gap="100">
                <Text as="p" tone="subdued" variant="bodySm">
                  <MetricLabel text={metric.label} hint={metric.hint} />
                </Text>
                <Text as="p" variant="headingMd">
                  {metric.value}
                </Text>
              </BlockStack>
            ))}
          </InlineGrid>
        </Card>

        {admin ? (
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingSm">
                {t("admin.items.category")}
              </Text>
              <InlineStack gap="300" blockAlign="end" wrap>
                <div style={{ minWidth: 240, flex: 1 }}>
                  <Select
                    label={t("admin.items.category")}
                    labelHidden
                    options={[
                      { label: t("admin.items.categoryNone"), value: "" },
                      ...categories.map((row) => ({ label: `${row.name} (${row.code})`, value: row.id })),
                    ]}
                    value={categoryGroupId}
                    onChange={setCategoryGroupId}
                  />
                </div>
                <Button
                  variant="primary"
                  loading={savingCategory}
                  disabled={categoryGroupId === (item.category?.id ?? "")}
                  onClick={() => void saveCategory()}
                >
                  {t("common.save")}
                </Button>
              </InlineStack>
            </BlockStack>
          </Card>
        ) : null}

        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingSm">
              {t("admin.item.policy.title")}
            </Text>
            {policy ? (
              <FormLayout>
                <FormLayout.Group>
                  <Select
                    label={
                      <FieldLabel text={t("admin.item.policy.forecastMethod")} hint={t("admin.item.hint.forecastMethod")} />
                    }
                    options={FORECAST_METHODS.map((value) => ({ value, label: forecastMethodLabel(value, locale) }))}
                    value={policy.forecastMethod}
                    disabled={!admin}
                    onChange={(value) => setPolicy({ ...policy, forecastMethod: value as ForecastMethod })}
                  />
                  <Select
                    label={<FieldLabel text={t("admin.item.policy.interval")} hint={t("admin.item.hint.forecastInterval")} />}
                    options={[
                      { value: "week", label: t("admin.item.policy.week") },
                      { value: "month", label: t("admin.item.policy.month") },
                    ]}
                    value={policy.forecastInterval}
                    disabled={!admin}
                    onChange={(value) => setPolicy({ ...policy, forecastInterval: value as "week" | "month" })}
                  />
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.serviceLevel")} hint={t("admin.item.hint.serviceLevel")} />}
                    type="number"
                    value={policy.serviceLevel}
                    disabled={!admin}
                    onChange={(value) => setPolicy({ ...policy, serviceLevel: value })}
                    autoComplete="off"
                  />
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.leadTimeDays")} hint={t("admin.item.hint.leadTimeDays")} />}
                    type="number"
                    value={policy.leadTimeDays}
                    disabled={!admin}
                    onChange={(value) => setPolicy({ ...policy, leadTimeDays: value })}
                    autoComplete="off"
                  />
                </FormLayout.Group>
                <FormLayout.Group>
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.orderCycleDays")} hint={t("admin.item.hint.orderCycleDays")} />}
                    type="number"
                    value={policy.orderCycleDays}
                    disabled={!admin}
                    onChange={(value) => setPolicy({ ...policy, orderCycleDays: value })}
                    autoComplete="off"
                  />
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.alpha")} hint={t("admin.item.hint.alpha")} />}
                    type="number"
                    value={policy.alpha}
                    disabled={!admin}
                    onChange={(value) => setPolicy({ ...policy, alpha: value })}
                    autoComplete="off"
                  />
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.beta")} hint={t("admin.item.hint.beta")} />}
                    type="number"
                    value={policy.beta}
                    disabled={!admin}
                    onChange={(value) => setPolicy({ ...policy, beta: value })}
                    autoComplete="off"
                  />
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.moveWindow")} hint={t("admin.item.hint.moveWindow")} />}
                    type="number"
                    value={policy.movingWindow}
                    disabled={!admin}
                    onChange={(value) => setPolicy({ ...policy, movingWindow: value })}
                    autoComplete="off"
                  />
                </FormLayout.Group>
                <FormLayout.Group>
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.orderCost")} hint={t("admin.item.hint.orderCost")} />}
                    type="number"
                    value={policy.orderCost}
                    disabled={!admin}
                    onChange={(value) => setPolicy({ ...policy, orderCost: value })}
                    autoComplete="off"
                  />
                  <TextField
                    label={
                      <FieldLabel text={t("admin.item.policy.holdingCostRate")} hint={t("admin.item.hint.holdingCostRate")} />
                    }
                    type="number"
                    value={policy.carryingCostRate}
                    disabled={!admin}
                    onChange={(value) => setPolicy({ ...policy, carryingCostRate: value })}
                    autoComplete="off"
                  />
                </FormLayout.Group>
                {admin ? (
                  <InlineStack>
                    <Button variant="primary" loading={savingPolicy} onClick={() => void savePolicy()}>
                      {t("admin.item.policy.submit")}
                    </Button>
                  </InlineStack>
                ) : null}
              </FormLayout>
            ) : (
              <Banner>{t("common.noData")}</Banner>
            )}
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingSm">
              {t("admin.item.images.title")}
            </Text>
            {admin ? (
              <DropZone
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                type="image"
                allowMultiple
                disabled={uploading}
                onDrop={onDropZoneDrop}
              >
                <DropZone.FileUpload actionHint={t("admin.item.images.add")} />
              </DropZone>
            ) : null}
            <InlineStack gap="300" wrap>
              {item.images.map((image) => (
                <BlockStack key={image.id} gap="100" inlineAlign="center">
                  <a href={image.url} target="_blank" rel="noreferrer">
                    <img src={image.url} alt={item.name} width={160} height={100} style={{ objectFit: "cover", borderRadius: 8 }} />
                  </a>
                  {admin ? (
                    <Button
                      variant="plain"
                      tone="critical"
                      onClick={() => {
                        void api(`/api/items/${id}/images/${image.id}`, { method: "DELETE" })
                          .then(() => load())
                          .catch((error) =>
                            toast.error(error instanceof Error ? error.message : t("admin.item.images.deleteFailed")),
                          );
                      }}
                    >
                      {t("common.delete")}
                    </Button>
                  ) : null}
                </BlockStack>
              ))}
            </InlineStack>
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="300">
            <InlineStack align="space-between" blockAlign="center">
              <Text as="h2" variant="headingSm">
                {t("admin.item.metadata.title")}
              </Text>
              {admin && item.metadata.length > 0 ? (
                <Button variant="primary" loading={savingMetadata} onClick={() => void saveMetadata()}>
                  {t("admin.item.metadata.save")}
                </Button>
              ) : null}
            </InlineStack>
            {item.metadata.length === 0 ? (
              <Text as="p" tone="subdued">
                {t("admin.item.metadata.empty")}
              </Text>
            ) : (
              <FormLayout>
                <FormLayout.Group>
                  {item.metadata.map((field) => (
                    <MetadataControl
                      key={field.code}
                      field={field}
                      disabled={!admin}
                      value={metadataValues[field.code]}
                      onChange={(value) => setMetadataValues((current) => ({ ...current, [field.code]: value }))}
                    />
                  ))}
                </FormLayout.Group>
              </FormLayout>
            )}
          </BlockStack>
        </Card>

        <Card padding="0">
          <div style={{ padding: "16px 16px 0" }}>
            <Text as="h2" variant="headingSm">
              {t("admin.item.forecast.title")}
            </Text>
          </div>
          <IndexTable
            resourceName={{
              singular: t("admin.items.resource.singular"),
              plural: t("admin.items.resource.plural"),
            }}
            itemCount={item.forecast.length}
            selectable={false}
            headings={[
              { title: t("admin.item.forecast.col.period") },
              { title: t("admin.item.forecast.col.actual"), alignment: "end" },
              { title: t("admin.item.forecast.col.forecast"), alignment: "end" },
              { title: t("admin.item.forecast.col.error"), alignment: "end" },
              { title: t("admin.item.forecast.col.baseline"), alignment: "end" },
              { title: t("admin.item.forecast.col.trend"), alignment: "end" },
              { title: t("admin.item.forecast.col.interval") },
            ]}
            emptyState={<EmptySearchResult title={t("common.noData")} withIllustration />}
          >
            {item.forecast.map((row, index) => (
              <IndexTable.Row id={`${row.periodStart}-${index}`} key={`${row.periodStart}-${index}`} position={index}>
                <IndexTable.Cell>{row.periodStart}</IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" alignment="end" numeric>
                    {qty(row.actualD)}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" alignment="end" numeric>
                    {qty(row.f)}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" alignment="end" numeric>
                    {row.errorPct == null ? t("common.emDash") : `${(row.errorPct * 100).toFixed(2)}%`}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" alignment="end" numeric>
                    {qty(row.b)}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" alignment="end" numeric>
                    {qty(row.t, 3)}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>{row.isFuture ? t("admin.item.forecast.future") : t("admin.item.forecast.history")}</IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        </Card>

        <Card padding="0">
          <div style={{ padding: "16px 16px 0" }}>
            <Text as="h2" variant="headingSm">
              {t("admin.item.txns.title")}
            </Text>
          </div>
          <IndexTable
            resourceName={{
              singular: t("admin.documents.resource.singular"),
              plural: t("admin.documents.resource.plural"),
            }}
            itemCount={item.transactions.length}
            selectable={false}
            headings={[
              { title: t("admin.item.txns.col.doc") },
              { title: t("admin.item.txns.col.type") },
              { title: t("admin.item.txns.col.source") },
              { title: t("admin.item.txns.col.qtyChange"), alignment: "end" },
              { title: t("admin.item.txns.col.balance"), alignment: "end" },
            ]}
            emptyState={<EmptySearchResult title={t("common.noData")} withIllustration />}
          >
            {item.transactions.map((row, index) => (
              <IndexTable.Row id={row.id} key={row.id} position={index}>
                <IndexTable.Cell>
                  <Text as="span" fontWeight="semibold">
                    {row.docNo}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  {row.type === "inbound" || row.type === "outbound" || row.type === "adjust"
                    ? t(`common.docType.${row.type}`)
                    : row.type}
                </IndexTable.Cell>
                <IndexTable.Cell>
                  {row.source === "ai" ? t("common.source.ai") : row.source === "manual" ? t("common.source.manual") : row.source}
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" alignment="end" numeric>
                    {qty(row.qtyDelta)}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" alignment="end" numeric>
                    {qty(row.onHandAfter)}
                  </Text>
                </IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        </Card>
      </BlockStack>
    </Page>
  );
}

function MetadataControl(props: {
  field: MetadataFieldValue;
  disabled: boolean;
  value: string | boolean | undefined;
  onChange: (value: string | boolean) => void;
}) {
  const { field, disabled, value, onChange } = props;
  if (field.fieldType === "boolean") {
    return (
      <Checkbox
        label={field.label}
        helpText={field.description || undefined}
        checked={Boolean(value)}
        disabled={disabled}
        onChange={(checked) => onChange(checked)}
      />
    );
  }
  if (field.fieldType === "select") {
    return (
      <Select
        label={field.label}
        helpText={field.description || undefined}
        options={[
          ...(field.required ? [] : [{ value: "", label: "—" }]),
          ...field.options.map((option) => ({ value: option, label: option })),
        ]}
        value={typeof value === "string" ? value : ""}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }
  return (
    <TextField
      label={field.label}
      helpText={field.description || undefined}
      type={field.fieldType === "number" ? "number" : field.fieldType === "date" ? "date" : "text"}
      value={typeof value === "string" ? value : ""}
      disabled={disabled}
      onChange={onChange}
      autoComplete="off"
    />
  );
}

/**
 * 读取本地图片并追加到物料图集。超过 2MB 时只提示。
 */
async function uploadItemImage(
  file: File,
  id: string,
  toast: { error: (text: string) => void },
  t: (key: string) => string,
) {
  if (file.size > 2 * 1024 * 1024) {
    toast.error(t("admin.item.images.tooLarge"));
    return;
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  await api(`/api/items/${id}/images`, { method: "POST", body: JSON.stringify({ dataUrl }) });
}

/**
 * 把表单值收成接口要求的文本、数字、布尔或空值。
 */
function metadataPayload(fields: MetadataFieldValue[], values: Record<string, string | boolean>) {
  return Object.fromEntries(
    fields.map((field) => {
      const raw = values[field.code];
      if (field.fieldType === "boolean") return [field.code, Boolean(raw)];
      if (field.fieldType === "number") {
        const text = typeof raw === "string" ? raw.trim() : "";
        return [field.code, text === "" ? null : Number(text)];
      }
      if (field.fieldType === "date") {
        const text = typeof raw === "string" ? raw.trim() : "";
        return [field.code, text || null];
      }
      const text = typeof raw === "string" ? raw.trim() : "";
      return [field.code, text || null];
    }),
  );
}
