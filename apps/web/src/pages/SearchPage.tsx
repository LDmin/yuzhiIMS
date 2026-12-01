import { App, Input, Table, Tag } from "antd";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, qty } from "../api";
import { useI18n } from "../i18n";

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
  const { t } = useI18n();
  const [rows, setRows] = useState<ItemRow[]>([]);

  /**
   * 按关键字查询库存。
   * @param q SKU 或名称，为空时列出全部
   */
  async function load(q = "") {
    try {
      setRows(await api<ItemRow[]>(`/api/items${q ? `?q=${encodeURIComponent(q)}` : ""}`));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("web.search.failed"));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <>
      <Input.Search
        size="large"
        placeholder={t("web.search.placeholder")}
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
          { title: t("common.col.sku"), dataIndex: "sku" },
          { title: t("common.col.name"), dataIndex: "name" },
          { title: t("common.col.category"), dataIndex: "abcClass" },
          { title: t("common.col.onHand"), dataIndex: "onHand", render: (value: number) => qty(value) },
          { title: t("common.col.available"), dataIndex: "available", render: (value: number) => qty(value) },
          { title: t("common.col.inTransit"), dataIndex: "inTransit", render: (value: number) => qty(value) },
          { title: t("common.col.reorderPoint"), render: (_v, row: ItemRow) => qty(row.snapshot?.reorderPoint) },
          {
            title: t("common.col.status"),
            render: (_v, row: ItemRow) =>
              row.belowReorder ? <Tag color="volcano">{t("common.status.reorder")}</Tag> : <Tag color="green">{t("common.status.available")}</Tag>,
          },
        ]}
      />
    </>
  );
}
