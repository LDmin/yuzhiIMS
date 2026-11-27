import { App, Button, Card, Space, Statistic, Table, Tag } from "antd";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { isAdminRole } from "@yuzhi/shared";
import { api, currentUser, qty } from "../api";

interface Overview {
  skuCount: number;
  onHandValue: number;
  belowReorder: number;
  suggestions: ItemRow[];
}

interface ItemRow {
  id: string;
  sku: string;
  name: string;
  abcClass: string;
  onHand: number;
  available: number;
  inTransit: number;
  snapshot: { reorderPoint: number; eoq: number; safetyStock: number } | null;
}

/**
 * 库存总览，并可触发全部物料重算。
 */
export function DashboardPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(false);

  /**
   * 拉取库存总览。
   */
  async function load() {
    setLoading(true);
    try {
      setData(await api<Overview>("/api/inventory/overview"));
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <>
      <Space style={{ marginBottom: 16 }}>
        <Button onClick={() => void load()}>刷新</Button>
        {isAdminRole(currentUser()?.role ?? "viewer") ? (
        <Button
          type="primary"
          onClick={async () => {
            setLoading(true);
            try {
              await api("/api/planning/run-all", { method: "POST" });
              message.success("已按当前策略重算全部物料");
              await load();
            } catch (error) {
              message.error(error instanceof Error ? error.message : "重算失败");
              setLoading(false);
            }
          }}
        >
          全部重算
        </Button>
        ) : null}
      </Space>
      <div className="stat-grid">
        <Card>
          <Statistic title="物料数" value={data?.skuCount ?? 0} />
        </Card>
        <Card>
          <Statistic title="库存金额" value={data?.onHandValue ?? 0} precision={0} prefix="¥" />
        </Card>
        <Card>
          <Statistic title="低于再订货点" value={data?.belowReorder ?? 0} />
        </Card>
      </div>
      <Card title="需要补货">
        <Table
          rowKey="id"
          loading={loading}
          dataSource={data?.suggestions ?? []}
          pagination={false}
          onRow={(row) => ({ onClick: () => navigate(`/items/${row.id}`), style: { cursor: "pointer" } })}
          columns={[
            { title: "SKU", dataIndex: "sku" },
            { title: "名称", dataIndex: "name" },
            { title: "分类", dataIndex: "abcClass", render: (value: string) => <Tag>{value}</Tag> },
            { title: "现存", dataIndex: "onHand", render: (value: number) => qty(value) },
            { title: "在途", dataIndex: "inTransit", render: (value: number) => qty(value) },
            {
              title: "再订货点",
              render: (_value, row: ItemRow) => qty(row.snapshot?.reorderPoint),
            },
            { title: "建议订货量", render: (_value, row: ItemRow) => qty(row.snapshot?.eoq) },
          ]}
        />
      </Card>
    </>
  );
}
