import { Badge, BlockStack, Button, Card, DescriptionList, EmptySearchResult, IndexTable, InlineStack, Page, Text } from "@shopify/polaris";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { qty } from "../api";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { getItem } from "../services/items";
import { queryKeys } from "../services/keys";

/**
 * 只读展示一条物料的库存、再订货点和未来预测。
 */
export function DetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const detailQuery = useQuery({
    queryKey: queryKeys.items.detail(id),
    queryFn: () => getItem(id),
    enabled: Boolean(id),
  });
  useLoadError(detailQuery.error, detailQuery.errorUpdatedAt, t("common.loadFailed"));
  const item = detailQuery.data ?? null;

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
