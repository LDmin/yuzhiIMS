import { Badge, BlockStack, Button, Card, DescriptionList, EmptySearchResult, IndexTable, InlineStack, Page, Text } from "@shopify/polaris";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, qty } from "../api";
import { useI18n } from "../i18n";
import { useToast } from "../toast";

interface Detail {
  sku: string;
  name: string;
  abcClass: string;
  onHand: number;
  available: number;
  inTransit: number;
  belowReorder: boolean;
  policy: { forecastMethodLabel: string; serviceLevel: number; leadTimeDays: number } | null;
  snapshot: {
    safetyStock: number;
    leadTimeDemand: number;
    reorderPoint: number;
    eoq: number;
    asl: number;
    z: number;
  } | null;
  forecast: Array<{ periodStart: string; isFuture: boolean; f: number | null; actualD: number | null }>;
  metadata?: Array<{ code: string; label: string; fieldType: string; value: string | null }>;
}

/**
 * 只读展示一条物料的库存、再订货点和未来预测。
 */
export function DetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { t } = useI18n();
  const [item, setItem] = useState<Detail | null>(null);

  useEffect(() => {
    void api<Detail>(`/api/items/${id}`)
      .then(setItem)
      .catch((error) => toast.error(error instanceof Error ? error.message : t("common.loadFailed")));
  }, [id]);

  if (!item) return null;
  const futureForecast = item.forecast.filter((row) => row.isFuture);
  const snapshot = item.snapshot;

  const metricItems = [
    { term: t("web.detail.metric.onHand"), description: qty(item.onHand) },
    { term: t("web.detail.metric.available"), description: qty(item.available) },
    { term: t("web.detail.metric.inTransit"), description: qty(item.inTransit) },
    { term: t("web.detail.metric.safetyStock"), description: qty(snapshot?.safetyStock) },
    { term: t("admin.item.metric.leadTimeDemand"), description: qty(snapshot?.leadTimeDemand) },
    { term: t("web.detail.metric.reorderPoint"), description: qty(snapshot?.reorderPoint) },
    { term: t("common.col.suggestedQty"), description: qty(snapshot?.eoq) },
    {
      term: t("web.detail.metric.serviceLevel"),
      description: item.policy ? `${(item.policy.serviceLevel * 100).toFixed(1)}%` : t("common.emDash"),
    },
    {
      term: t("web.detail.metric.status"),
      description: item.belowReorder ? (
        <Badge tone="warning">{t("common.status.belowReorder")}</Badge>
      ) : (
        <Badge tone="success">{t("common.status.available")}</Badge>
      ),
    },
    ...(item.metadata ?? []).map((field) => ({
      term: field.label,
      description:
        field.value == null
          ? t("common.emDash")
          : field.fieldType === "boolean"
            ? field.value === "true"
              ? t("common.yes")
              : t("common.no")
            : field.value,
    })),
  ];

  return (
    <Page
      title={`${item.sku} ${item.name}`}
      backAction={{ content: t("common.back"), onAction: () => navigate("/") }}
    >
      <BlockStack gap="400">
        <Card>
          <DescriptionList items={metricItems} />
          {snapshot ? (
            <Text as="p" tone="subdued">
              {t("web.detail.formula", { rop: qty(snapshot.reorderPoint) })}
            </Text>
          ) : null}
        </Card>
        <Card padding="0">
          <IndexTable
            resourceName={{
              singular: t("admin.items.resource.singular"),
              plural: t("admin.items.resource.plural"),
            }}
            itemCount={futureForecast.length}
            selectable={false}
            headings={[
              { title: t("web.detail.forecast.period") },
              { title: t("web.detail.forecast.demand"), alignment: "end" },
            ]}
            emptyState={<EmptySearchResult title={t("common.noData")} withIllustration />}
          >
            {futureForecast.map((row, index) => (
              <IndexTable.Row id={`${row.periodStart}-${index}`} key={`${row.periodStart}-${index}`} position={index}>
                <IndexTable.Cell>{row.periodStart}</IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" alignment="end" numeric>
                    {qty(row.f)}
                  </Text>
                </IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        </Card>
        <InlineStack>
          <Button onClick={() => navigate("/")}>{t("common.back")}</Button>
        </InlineStack>
      </BlockStack>
    </Page>
  );
}
