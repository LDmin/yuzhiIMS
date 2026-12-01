import { App, Button, Card, Descriptions, Table, Tag } from "antd";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, qty } from "../api";
import { useI18n } from "../i18n";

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
  const { message } = App.useApp();
  const { t } = useI18n();
  const [item, setItem] = useState<Detail | null>(null);

  useEffect(() => {
    void api<Detail>(`/api/items/${id}`)
      .then(setItem)
      .catch((error) => message.error(error instanceof Error ? error.message : t("common.loadFailed")));
  }, [id]);

  if (!item) return null;
  const snapshot = item.snapshot;
  return (
    <Card
      title={`${item.sku} ${item.name}`}
      extra={<Button onClick={() => navigate("/")}>{t("common.back")}</Button>}
    >
      <Descriptions column={3} style={{ marginBottom: 16 }}>
        <Descriptions.Item label={t("web.detail.metric.onHand")}>{qty(item.onHand)}</Descriptions.Item>
        <Descriptions.Item label={t("web.detail.metric.available")}>{qty(item.available)}</Descriptions.Item>
        <Descriptions.Item label={t("web.detail.metric.inTransit")}>{qty(item.inTransit)}</Descriptions.Item>
        <Descriptions.Item label={t("web.detail.metric.safetyStock")}>{qty(snapshot?.safetyStock)}</Descriptions.Item>
        <Descriptions.Item label={t("admin.item.metric.leadTimeDemand")}>{qty(snapshot?.leadTimeDemand)}</Descriptions.Item>
        <Descriptions.Item label={t("web.detail.metric.reorderPoint")}>{qty(snapshot?.reorderPoint)}</Descriptions.Item>
        <Descriptions.Item label={t("common.col.suggestedQty")}>{qty(snapshot?.eoq)}</Descriptions.Item>
        <Descriptions.Item label={t("web.detail.metric.serviceLevel")}>
          {item.policy ? `${(item.policy.serviceLevel * 100).toFixed(1)}%` : t("common.emDash")}
        </Descriptions.Item>
        <Descriptions.Item label={t("web.detail.metric.status")}>
          {item.belowReorder ? <Tag color="volcano">{t("common.status.belowReorder")}</Tag> : <Tag color="green">{t("common.status.available")}</Tag>}
        </Descriptions.Item>
        {item.metadata?.map((field) => (
          <Descriptions.Item key={field.code} label={field.label}>
            {field.value == null
              ? t("common.emDash")
              : field.fieldType === "boolean"
                ? field.value === "true"
                  ? t("common.yes")
                  : t("common.no")
                : field.value}
          </Descriptions.Item>
        ))}
      </Descriptions>
      {snapshot && (
        <p>{t("web.detail.formula", { rop: qty(snapshot.reorderPoint) })}</p>
      )}
      <Table
        size="small"
        rowKey="periodStart"
        scroll={{ x: "max-content" }}
        pagination={{ pageSize: 8 }}
        dataSource={item.forecast.filter((row) => row.isFuture)}
        columns={[
          { title: t("web.detail.forecast.period"), dataIndex: "periodStart" },
          { title: t("web.detail.forecast.demand"), dataIndex: "f", render: (value: number | null) => qty(value) },
        ]}
      />
    </Card>
  );
}
