import { App, Input, Table, Tag } from "antd";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, qty } from "../api";

interface ItemRow {
  id: string;
  sku: string;
  name: string;
  abcClass: string;
  onHand: number;
  available: number;
  inTransit: number;
  belowReorder: boolean;
  snapshot: { reorderPoint: number; safetyStock: number } | null;
}

/**
 * 按 SKU 或名称查询库存。
 */
export function SearchPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [rows, setRows] = useState<ItemRow[]>([]);

  /**
   * 按关键字查询库存。
   * @param q SKU 或名称，为空时列出全部
   */
  async function load(q = "") {
    try {
      setRows(await api<ItemRow[]>(`/api/items${q ? `?q=${encodeURIComponent(q)}` : ""}`));
    } catch (error) {
      message.error(error instanceof Error ? error.message : "查询失败");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <>
      <Input.Search
        size="large"
        placeholder="按 SKU 或名称查询，例如 TEE-Black"
        allowClear
        onSearch={(value) => void load(value)}
        style={{ marginBottom: 20 }}
      />
      <Table
        rowKey="id"
        scroll={{ x: "max-content" }}
        dataSource={rows}
        onRow={(row) => ({ onClick: () => navigate(`/items/${row.id}`), style: { cursor: "pointer" } })}
        columns={[
          { title: "SKU", dataIndex: "sku" },
          { title: "名称", dataIndex: "name" },
          { title: "分类", dataIndex: "abcClass" },
          { title: "现存", dataIndex: "onHand", render: (value: number) => qty(value) },
          { title: "可用", dataIndex: "available", render: (value: number) => qty(value) },
          { title: "在途", dataIndex: "inTransit", render: (value: number) => qty(value) },
          { title: "再订货点", render: (_v, row: ItemRow) => qty(row.snapshot?.reorderPoint) },
          {
            title: "状态",
            render: (_v, row: ItemRow) => (row.belowReorder ? <Tag color="volcano">建议补货</Tag> : <Tag color="green">可供应</Tag>),
          },
        ]}
      />
    </>
  );
}
