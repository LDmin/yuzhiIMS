import { App, Button, Card, Descriptions, Table, Tag } from "antd";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, qty } from "../api";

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
  const [item, setItem] = useState<Detail | null>(null);

  useEffect(() => {
    void api<Detail>(`/api/items/${id}`)
      .then(setItem)
      .catch((error) => message.error(error instanceof Error ? error.message : "加载失败"));
  }, [id]);

  if (!item) return null;
  const snapshot = item.snapshot;
  return (
    <Card
      title={`${item.sku} ${item.name}`}
      extra={<Button onClick={() => navigate("/")}>返回</Button>}
    >
      <Descriptions column={3} style={{ marginBottom: 16 }}>
        <Descriptions.Item label="现存">{qty(item.onHand)}</Descriptions.Item>
        <Descriptions.Item label="可用">{qty(item.available)}</Descriptions.Item>
        <Descriptions.Item label="在途">{qty(item.inTransit)}</Descriptions.Item>
        <Descriptions.Item label="安全库存">{qty(snapshot?.safetyStock)}</Descriptions.Item>
        <Descriptions.Item label="提前期需求">{qty(snapshot?.leadTimeDemand)}</Descriptions.Item>
        <Descriptions.Item label="再订货点">{qty(snapshot?.reorderPoint)}</Descriptions.Item>
        <Descriptions.Item label="建议订货量">{qty(snapshot?.eoq)}</Descriptions.Item>
        <Descriptions.Item label="服务水平">{item.policy ? `${(item.policy.serviceLevel * 100).toFixed(1)}%` : "—"}</Descriptions.Item>
        <Descriptions.Item label="状态">{item.belowReorder ? <Tag color="volcano">低于再订货点</Tag> : <Tag color="green">可供应</Tag>}</Descriptions.Item>
        {item.metadata?.map((field) => (
          <Descriptions.Item key={field.code} label={field.label}>
            {field.value == null ? "—" : field.fieldType === "boolean" ? (field.value === "true" ? "是" : "否") : field.value}
          </Descriptions.Item>
        ))}
      </Descriptions>
      {snapshot && (
        <p>
          再订货点 {qty(snapshot.reorderPoint)} = 提前期需求 {qty(snapshot.leadTimeDemand)} + 安全库存 {qty(snapshot.safetyStock)}。
          安全库存使用订货周期修正后的服务系数 Z={qty(snapshot.z, 3)}。建议每次订货 {qty(snapshot.eoq)}。
        </p>
      )}
      <Table
        size="small"
        rowKey="periodStart"
        scroll={{ x: "max-content" }}
        pagination={{ pageSize: 8 }}
        dataSource={item.forecast.filter((row) => row.isFuture)}
        columns={[
          { title: "未来周期", dataIndex: "periodStart" },
          { title: "预测需求", dataIndex: "f", render: (value: number | null) => qty(value) },
        ]}
      />
    </Card>
  );
}
