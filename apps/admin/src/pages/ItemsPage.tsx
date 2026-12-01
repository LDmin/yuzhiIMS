import { App, Button, Form, Input, InputNumber, Modal, Select, Space, Table, Tag } from "antd";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { forecastMethodLabel, isAdminRole, type ForecastMethod } from "@yuzhi/shared";
import { api, currentUser, qty } from "../api";
import { useI18n } from "../i18n";

interface ItemRow {
  id: string;
  sku: string;
  name: string;
  abcClass: "A" | "B" | "C";
  unitCost: number;
  onHand: number;
  available: number;
  belowReorder: boolean;
  policy: { forecastMethod: ForecastMethod; forecastMethodLabel: string } | null;
  snapshot: { reorderPoint: number; eoq: number } | null;
}

/**
 * 物料列表和新建物料。
 */
export function ItemsPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { t, locale } = useI18n();
  const [rows, setRows] = useState<ItemRow[]>([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  /**
   * 按关键字刷新物料列表。
   * @param q SKU 或名称，默认使用当前输入
   */
  async function load(q = query) {
    try {
      setRows(await api<ItemRow[]>(`/api/items${q ? `?q=${encodeURIComponent(q)}` : ""}`));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("common.loadFailed"));
    }
  }

  useEffect(() => {
    void load("");
  }, []);

  return (
    <>
      <Space style={{ marginBottom: 16 }}>
        <Input.Search
          placeholder={t("admin.items.searchPlaceholder")}
          allowClear
          onSearch={(value) => {
            setQuery(value);
            void load(value);
          }}
          style={{ width: 280 }}
        />
        {isAdminRole(currentUser()?.role ?? "viewer") ? (
          <Button type="primary" onClick={() => setOpen(true)}>
            {t("admin.items.create")}
          </Button>
        ) : null}
      </Space>
      <Table
        rowKey="id"
        scroll={{ x: "max-content" }}
        dataSource={rows}
        onRow={(row) => ({ onClick: () => navigate(`/items/${row.id}`), style: { cursor: "pointer" } })}
        columns={[
          { title: t("common.col.sku"), dataIndex: "sku" },
          { title: t("common.col.name"), dataIndex: "name" },
          {
            title: t("common.col.abc"),
            dataIndex: "abcClass",
            render: (value: string) => <Tag color={value === "A" ? "red" : value === "B" ? "gold" : "default"}>{value}</Tag>,
          },
          { title: t("common.col.onHand"), dataIndex: "onHand", render: (value: number) => qty(value) },
          { title: t("common.col.available"), dataIndex: "available", render: (value: number) => qty(value) },
          { title: t("common.col.reorderPoint"), render: (_v, row: ItemRow) => qty(row.snapshot?.reorderPoint) },
          { title: t("common.col.eoq"), render: (_v, row: ItemRow) => qty(row.snapshot?.eoq) },
          {
            title: t("common.col.method"),
            render: (_v, row: ItemRow) =>
              row.policy?.forecastMethod ? forecastMethodLabel(row.policy.forecastMethod, locale) : t("common.emDash"),
          },
          {
            title: t("common.col.status"),
            render: (_v, row: ItemRow) =>
              row.belowReorder ? (
                <Tag color="volcano">{t("common.status.belowReorder")}</Tag>
              ) : (
                <Tag color="green">{t("admin.items.status.ok")}</Tag>
              ),
          },
        ]}
      />
      <Modal title={t("admin.items.createTitle")} width="min(520px, calc(100vw - 32px))" open={open} onCancel={() => setOpen(false)} footer={null} destroyOnHidden>
        <Form
          form={form}
          layout="vertical"
          onFinish={async (values) => {
            try {
              const created = await api<ItemRow>("/api/items", { method: "POST", body: JSON.stringify(values) });
              message.success(t("admin.items.createSuccess"));
              setOpen(false);
              form.resetFields();
              navigate(`/items/${created.id}`);
            } catch (error) {
              message.error(error instanceof Error ? error.message : t("admin.items.createFailed"));
            }
          }}
        >
          <Form.Item name="sku" label={t("common.col.sku")} rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="name" label={t("common.col.name")} rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="abcClass" label={t("common.col.abc")} initialValue="B" rules={[{ required: true }]}>
            <Select options={["A", "B", "C"].map((value) => ({ value, label: value }))} />
          </Form.Item>
          <Form.Item name="unitCost" label={t("admin.items.unitCost")} initialValue={10} rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: "100%" }} />
          </Form.Item>
          <Button type="primary" htmlType="submit">
            {t("common.save")}
          </Button>
        </Form>
      </Modal>
    </>
  );
}
