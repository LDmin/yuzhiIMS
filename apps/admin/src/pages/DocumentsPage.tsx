import { App, Button, Card, Form, Input, InputNumber, Select, Space, Table, Tag } from "antd";
import { useEffect, useState } from "react";
import { isAdminRole } from "@yuzhi/shared";
import { api, currentUser, qty } from "../api";

interface ItemOption {
  sku: string;
  name: string;
}

interface DocumentRow {
  id: string;
  docNo: string;
  type: string;
  source: string;
  note: string | null;
  createdAt: string;
  lines: Array<{ sku: string; name: string; qty: number }>;
}

const typeLabel: Record<string, string> = { inbound: "入库", outbound: "出库", adjust: "调整" };

/**
 * 手工办理入库、出库和库存调整。
 */
export function DocumentsPage() {
  const { message } = App.useApp();
  const user = currentUser();
  const admin = isAdminRole(user?.role ?? "viewer");
  const typeOptions = [
    ...(admin || user?.canInbound ? [{ value: "inbound", label: "入库" }] : []),
    ...(admin || user?.canOutbound ? [{ value: "outbound", label: "出库" }] : []),
    ...(admin ? [{ value: "adjust", label: "调整" }] : []),
  ];
  const [items, setItems] = useState<ItemOption[]>([]);
  const [rows, setRows] = useState<DocumentRow[]>([]);
  const [form] = Form.useForm();

  /**
   * 同时刷新物料选项和最近单据。
   */
  async function load() {
    const [itemRows, documents] = await Promise.all([
      api<ItemOption[]>("/api/items"),
      api<DocumentRow[]>("/api/inventory/documents"),
    ]);
    setItems(itemRows);
    setRows(documents);
  }

  useEffect(() => {
    void load().catch((error) => message.error(error instanceof Error ? error.message : "加载失败"));
  }, []);

  return (
    <Space direction="vertical" size={16} style={{ display: "flex" }}>
      <Card title="办理出入库">
        <Form
          form={form}
          layout="inline"
          initialValues={{ type: typeOptions[0]?.value ?? "inbound", qty: 1 }}
          onFinish={async (values) => {
            try {
              const result = await api<{ docNo: string }>("/api/inventory/documents", {
                method: "POST",
                body: JSON.stringify({ type: values.type, note: values.note, lines: [{ sku: values.sku, qty: values.qty }] }),
              });
              message.success(`已过账 ${result.docNo}`);
              form.resetFields();
              form.setFieldsValue({ type: typeOptions[0]?.value ?? "inbound", qty: 1 });
              await load();
            } catch (error) {
              message.error(error instanceof Error ? error.message : "过账失败");
            }
          }}
        >
          <Form.Item name="type" label="类型" rules={[{ required: true }]}>
            <Select style={{ width: 120 }} options={typeOptions} />
          </Form.Item>
          <Form.Item name="sku" label="物料" rules={[{ required: true }]}>
            <Select
              showSearch
              style={{ width: 260 }}
              options={items.map((item) => ({ value: item.sku, label: `${item.sku} ${item.name}` }))}
              optionFilterProp="label"
            />
          </Form.Item>
          <Form.Item name="qty" label="数量" rules={[{ required: true }]}>
            <InputNumber />
          </Form.Item>
          <Form.Item name="note" label="备注">
            <Input style={{ width: 220 }} />
          </Form.Item>
          <Button type="primary" htmlType="submit">过账</Button>
        </Form>
      </Card>
      <Card title="最近单据">
        <Table
          rowKey="id"
          scroll={{ x: "max-content" }}
          dataSource={rows}
          columns={[
            { title: "单据号", dataIndex: "docNo" },
            { title: "类型", dataIndex: "type", render: (value: string) => typeLabel[value] ?? value },
            { title: "来源", dataIndex: "source", render: (value: string) => <Tag>{value === "ai" ? "AI" : "人工"}</Tag> },
            {
              title: "明细",
              render: (_v, row: DocumentRow) => row.lines.map((line) => `${line.sku} ${qty(line.qty)}`).join("，"),
            },
            { title: "备注", dataIndex: "note" },
          ]}
        />
      </Card>
    </Space>
  );
}
