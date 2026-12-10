import { FORECAST_METHODS, forecastMethodLabel, type ForecastMethod } from "@yuzhi/shared";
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
  Modal,
  Page,
  Select,
  Text,
  TextField,
  Tooltip,
} from "@shopify/polaris";
import { QuestionCircleIcon } from "@shopify/polaris-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { currentUser, qty } from "../api";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { listGroups } from "../services/groups";
import {
  addItemImage,
  deleteItemImage,
  getItem,
  setItemListing,
  updateItem,
  updateItemMetadata,
  updateItemPolicy,
  type ItemMetadataValue,
} from "../services/items";
import { queryKeys } from "../services/keys";
import { runItemPlanning } from "../services/planning";
import { useToast } from "../toast";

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
  const navigate = useNavigate();
  const toast = useToast();
  const { t, locale } = useI18n();
  const canItems = Boolean(currentUser()?.canManageItems);
  const canPlan = Boolean(currentUser()?.canManageOrg);
  const queryClient = useQueryClient();
  const detailQuery = useQuery({
    queryKey: queryKeys.items.detail(id),
    queryFn: () => getItem(id),
    enabled: Boolean(id),
  });
  const groupsQuery = useQuery({
    queryKey: queryKeys.groups("seasonal"),
    queryFn: () => listGroups("seasonal"),
  });
  const item = detailQuery.data ?? null;
  const categories = groupsQuery.data ?? [];
  useLoadError(detailQuery.error, detailQuery.errorUpdatedAt, t("common.loadFailed"));
  const [policy, setPolicy] = useState<PolicyForm | null>(null);
  const [skuCode, setSkuCode] = useState("");
  const [itemName, setItemName] = useState("");
  const [abcClass, setAbcClass] = useState("B");
  const [unitCost, setUnitCost] = useState("");
  const [categoryGroupId, setCategoryGroupId] = useState("");
  const [metadataValues, setMetadataValues] = useState<Record<string, string | boolean>>({});
  const [uploading, setUploading] = useState(false);
  const [listingOpen, setListingOpen] = useState(false);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.items.detail(id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
  };
  const basicsMutation = useMutation({
    mutationFn: () =>
      updateItem(id, {
        sku: skuCode.trim(),
        name: itemName.trim(),
        abcClass,
        unitCost: Number(unitCost),
        categoryGroupId: categoryGroupId || null,
      }),
    onSuccess: refresh,
  });
  const policyMutation = useMutation({
    mutationFn: async (body: Parameters<typeof updateItemPolicy>[1]) => {
      await updateItemPolicy(id, body);
      await runItemPlanning(id);
    },
    onSuccess: refresh,
  });
  const metadataMutation = useMutation({
    mutationFn: (values: Record<string, unknown>) => updateItemMetadata(id, values),
    onSuccess: refresh,
  });
  const deleteImageMutation = useMutation({
    mutationFn: (imageId: string) => deleteItemImage(id, imageId),
    onSuccess: refresh,
  });
  const listingMutation = useMutation({
    mutationFn: (status: "active" | "discontinued") => setItemListing(id, status),
    onSuccess: refresh,
  });

  useEffect(() => {
    if (!item) return;
    setSkuCode(item.sku);
    setItemName(item.name);
    setAbcClass(item.abcClass);
    setUnitCost(String(item.unitCost));
    setCategoryGroupId(item.category?.id ?? "");
    const nextPolicy = item.policy;
    if (nextPolicy) {
      setPolicy({
        forecastMethod: nextPolicy.forecastMethod,
        forecastInterval: nextPolicy.forecastInterval,
        serviceLevel: String(nextPolicy.serviceLevel),
        leadTimeDays: String(nextPolicy.leadTimeDays),
        orderCycleDays: String(nextPolicy.orderCycleDays),
        alpha: String(nextPolicy.alpha),
        beta: String(nextPolicy.beta),
        movingWindow: String(nextPolicy.movingWindow),
        orderCost: String(nextPolicy.orderCost),
        carryingCostRate: String(nextPolicy.carryingCostRate),
      });
    } else {
      setPolicy(null);
    }
    setMetadataValues(
      Object.fromEntries(
        item.metadata.map((field) => [
          field.code,
          field.fieldType === "boolean" ? field.value === "true" : field.value ?? "",
        ]),
      ),
    );
  }, [item]);

  if (!item) return null;

  const metrics: Array<{ label: string; hint: string; value: string }> = [
    { label: t("admin.item.metric.onHand"), hint: t("admin.item.hint.onHand"), value: qty(item.onHand) },
    { label: t("admin.item.metric.available"), hint: t("admin.item.hint.available"), value: qty(item.available) },
    { label: t("admin.item.metric.inTransit"), hint: t("admin.item.hint.inTransit"), value: qty(item.inTransit) },
    { label: t("admin.item.metric.unitCost"), hint: t("admin.item.hint.unitCost"), value: qty(item.unitCost) },
    { label: t("admin.item.metric.listPrice"), hint: t("admin.item.hint.listPrice"), value: qty(item.listPrice) },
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

  async function saveBasics() {
    if (!skuCode.trim() || !itemName.trim()) {
      toast.error(t("admin.items.skuRequired"));
      return;
    }
    if (!(Number(unitCost) >= 0)) {
      toast.error(t("admin.items.unitCostInvalid"));
      return;
    }
    try {
      await basicsMutation.mutateAsync();
      toast.success(t("admin.items.saved"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  async function savePolicy() {
    if (!policy) return;
    try {
      await policyMutation.mutateAsync({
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
      });
      toast.success(t("admin.item.policy.saved"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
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
    try {
      await metadataMutation.mutateAsync(metadataPayload(item.metadata, metadataValues));
      toast.success(t("admin.item.metadata.saved"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  async function onDropZoneDrop(_dropFiles: File[], acceptedFiles: File[]) {
    if (!canItems || !acceptedFiles.length) return;
    setUploading(true);
    try {
      for (const file of acceptedFiles) {
        await uploadItemImage(file, id, toast, t);
      }
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.item.images.uploadFailed"));
    } finally {
      setUploading(false);
    }
  }

  return (
    <Page
      title={`${item.sku} ${item.name}`}
      subtitle={item.product ? `${item.product.code} · ${item.product.name}` : undefined}
      backAction={{ url: "/items" }}
      titleMetadata={
        <InlineStack gap="200">
          {item.status === "active" ? (
            <Badge tone="success">{t("admin.items.status.listed")}</Badge>
          ) : (
            <Badge>{t("admin.items.status.unlisted")}</Badge>
          )}
          {item.belowReorder ? (
            <Badge tone="warning">{t("common.status.belowReorder")}</Badge>
          ) : (
            <Badge tone="success">{t("admin.item.status.ok")}</Badge>
          )}
        </InlineStack>
      }
      secondaryActions={
        canItems
          ? [
              ...(item.product
                ? [{ content: t("admin.items.editTitle"), onAction: () => navigate(`/items/products/${item.product!.id}`) }]
                : []),
              {
                content: item.status === "active" ? t("admin.items.action.unlist") : t("admin.items.action.list"),
                destructive: item.status === "active",
                onAction: () => setListingOpen(true),
              },
            ]
          : undefined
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

        {(item.variants?.length ?? 0) > 0 ? (
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingSm">
                {t("admin.item.variants.title")}
              </Text>
              <IndexTable
                itemCount={item.variants!.length}
                selectable={false}
                headings={[
                  { title: t("common.col.sku") },
                  { title: t("common.col.name") },
                  { title: t("common.col.onHand"), alignment: "end" },
                ]}
              >
                {item.variants!.map((row, index) => (
                  <IndexTable.Row
                    id={row.id}
                    key={row.id}
                    position={index}
                    onClick={() => navigate(`/items/${row.id}`)}
                  >
                    <IndexTable.Cell>
                      <Text as="span" fontWeight="semibold">
                        {row.sku}
                      </Text>
                    </IndexTable.Cell>
                    <IndexTable.Cell>
                      {[row.color, row.size].filter(Boolean).join(" · ") || row.name}
                    </IndexTable.Cell>
                    <IndexTable.Cell>
                      <Text as="span" alignment="end" numeric>
                        {qty(row.onHand, 0)}
                      </Text>
                    </IndexTable.Cell>
                  </IndexTable.Row>
                ))}
              </IndexTable>
            </BlockStack>
          </Card>
        ) : null}

        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingSm">
              {t("admin.item.locationBalances.title")}
            </Text>
            {(item.locationBalances ?? []).length ? (
              <IndexTable
                itemCount={item.locationBalances!.length}
                selectable={false}
                headings={[
                  { title: t("admin.orders.warehouse") },
                  { title: t("admin.orders.location") },
                  { title: t("admin.item.metric.onHand") },
                ]}
              >
                {item.locationBalances!.map((row, index) => (
                  <IndexTable.Row id={`${row.locationId}-${index}`} key={`${row.locationId}-${index}`} position={index}>
                    <IndexTable.Cell>
                      {row.warehouseCode} {row.warehouseName}
                    </IndexTable.Cell>
                    <IndexTable.Cell>{row.locationCode}</IndexTable.Cell>
                    <IndexTable.Cell>{qty(row.onHand)}</IndexTable.Cell>
                  </IndexTable.Row>
                ))}
              </IndexTable>
            ) : (
              <Text as="p" tone="subdued">
                {t("admin.item.locationBalances.empty")}
              </Text>
            )}
          </BlockStack>
        </Card>

        {canItems ? (
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingSm">
                {t("admin.items.basic")}
              </Text>
              <FormLayout>
                <FormLayout.Group>
                  <TextField label={t("common.col.sku")} value={skuCode} onChange={setSkuCode} autoComplete="off" />
                  <TextField label={t("common.col.name")} value={itemName} onChange={setItemName} autoComplete="off" />
                </FormLayout.Group>
                <FormLayout.Group>
                  <Select
                    label={t("admin.items.category")}
                    options={[
                      { label: t("admin.items.categoryNone"), value: "" },
                      ...categories.map((row) => ({ label: `${row.name} (${row.code})`, value: row.id })),
                    ]}
                    value={categoryGroupId}
                    onChange={setCategoryGroupId}
                  />
                  <Select
                    label={t("common.col.abc")}
                    options={["A", "B", "C"].map((value) => ({ value, label: value }))}
                    value={abcClass}
                    onChange={setAbcClass}
                  />
                  <TextField
                    label={t("admin.items.unitCost")}
                    type="number"
                    value={unitCost}
                    onChange={setUnitCost}
                    autoComplete="off"
                  />
                </FormLayout.Group>
              </FormLayout>
              <InlineStack align="end">
                <Button variant="primary" loading={basicsMutation.isPending} onClick={() => void saveBasics()}>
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
                    disabled={!canPlan}
                    onChange={(value) => setPolicy({ ...policy, forecastMethod: value as ForecastMethod })}
                  />
                  <Select
                    label={<FieldLabel text={t("admin.item.policy.interval")} hint={t("admin.item.hint.forecastInterval")} />}
                    options={[
                      { value: "week", label: t("admin.item.policy.week") },
                      { value: "month", label: t("admin.item.policy.month") },
                    ]}
                    value={policy.forecastInterval}
                    disabled={!canPlan}
                    onChange={(value) => setPolicy({ ...policy, forecastInterval: value as "week" | "month" })}
                  />
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.serviceLevel")} hint={t("admin.item.hint.serviceLevel")} />}
                    type="number"
                    value={policy.serviceLevel}
                    disabled={!canPlan}
                    onChange={(value) => setPolicy({ ...policy, serviceLevel: value })}
                    autoComplete="off"
                  />
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.leadTimeDays")} hint={t("admin.item.hint.leadTimeDays")} />}
                    type="number"
                    value={policy.leadTimeDays}
                    disabled={!canPlan}
                    onChange={(value) => setPolicy({ ...policy, leadTimeDays: value })}
                    autoComplete="off"
                  />
                </FormLayout.Group>
                <FormLayout.Group>
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.orderCycleDays")} hint={t("admin.item.hint.orderCycleDays")} />}
                    type="number"
                    value={policy.orderCycleDays}
                    disabled={!canPlan}
                    onChange={(value) => setPolicy({ ...policy, orderCycleDays: value })}
                    autoComplete="off"
                  />
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.alpha")} hint={t("admin.item.hint.alpha")} />}
                    type="number"
                    value={policy.alpha}
                    disabled={!canPlan}
                    onChange={(value) => setPolicy({ ...policy, alpha: value })}
                    autoComplete="off"
                  />
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.beta")} hint={t("admin.item.hint.beta")} />}
                    type="number"
                    value={policy.beta}
                    disabled={!canPlan}
                    onChange={(value) => setPolicy({ ...policy, beta: value })}
                    autoComplete="off"
                  />
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.moveWindow")} hint={t("admin.item.hint.moveWindow")} />}
                    type="number"
                    value={policy.movingWindow}
                    disabled={!canPlan}
                    onChange={(value) => setPolicy({ ...policy, movingWindow: value })}
                    autoComplete="off"
                  />
                </FormLayout.Group>
                <FormLayout.Group>
                  <TextField
                    label={<FieldLabel text={t("admin.item.policy.orderCost")} hint={t("admin.item.hint.orderCost")} />}
                    type="number"
                    value={policy.orderCost}
                    disabled={!canPlan}
                    onChange={(value) => setPolicy({ ...policy, orderCost: value })}
                    autoComplete="off"
                  />
                  <TextField
                    label={
                      <FieldLabel text={t("admin.item.policy.holdingCostRate")} hint={t("admin.item.hint.holdingCostRate")} />
                    }
                    type="number"
                    value={policy.carryingCostRate}
                    disabled={!canPlan}
                    onChange={(value) => setPolicy({ ...policy, carryingCostRate: value })}
                    autoComplete="off"
                  />
                </FormLayout.Group>
                {canPlan ? (
                  <InlineStack>
                    <Button variant="primary" loading={policyMutation.isPending} onClick={() => void savePolicy()}>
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
            {canItems ? (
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
                  {canItems ? (
                    <Button
                      variant="plain"
                      tone="critical"
                      onClick={() => {
                        void deleteImageMutation.mutateAsync(image.id).catch((error: unknown) =>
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
              {canItems && item.metadata.length > 0 ? (
                <Button variant="primary" loading={metadataMutation.isPending} onClick={() => void saveMetadata()}>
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
                      disabled={!canItems}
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
          <div style={{ padding: "16px" }}>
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
          <div style={{ padding: "16px" }}>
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
      <Modal
        open={listingOpen}
        onClose={() => {
          if (!listingMutation.isPending) setListingOpen(false);
        }}
        title={item.status === "active" ? t("admin.items.listing.unlistTitle") : t("admin.items.listing.listTitle")}
        primaryAction={{
          content: item.status === "active" ? t("admin.items.action.unlist") : t("admin.items.action.list"),
          destructive: item.status === "active",
          loading: listingMutation.isPending,
          onAction: () => {
            const next = item.status === "active" ? "discontinued" : "active";
            void listingMutation
              .mutateAsync(next)
              .then(() => {
                toast.success(next === "active" ? t("admin.items.listing.doneList") : t("admin.items.listing.doneUnlist"));
                setListingOpen(false);
              })
              .catch((error: unknown) => {
                toast.error(error instanceof Error ? error.message : t("admin.items.listing.failed"));
              });
          },
        }}
        secondaryActions={[
          { content: t("common.cancel"), disabled: listingMutation.isPending, onAction: () => setListingOpen(false) },
        ]}
      >
        <Modal.Section>
          <Text as="p">
            {item.status === "active"
              ? t("admin.items.listing.unlistSku", { sku: item.sku })
              : t("admin.items.listing.listSku", { sku: item.sku })}
          </Text>
        </Modal.Section>
      </Modal>
    </Page>
  );
}

function MetadataControl(props: {
  field: ItemMetadataValue;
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
  await addItemImage(id, dataUrl);
}

/**
 * 把表单值收成接口要求的文本、数字、布尔或空值。
 */
function metadataPayload(fields: ItemMetadataValue[], values: Record<string, string | boolean>) {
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
