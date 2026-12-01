import { App, Button, Card, Form, Input, InputNumber, Select, Space, Table, Tag } from "antd";
import { useEffect, useState } from "react";
import { isAdminRole } from "@yuzhi/shared";
import { api, currentUser, qty } from "../api";
import { useI18n } from "../i18n";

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

/**
 * 手工办理入库、出库和库存调整。
 */
export function DocumentsPage() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const user = currentUser();
  const admin = isAdminRole(user?.role ?? "viewer");
  const typeOptions = [
    ...(admin || user?.canInbound ? [{ value: "inbound", label: t("common.docType.inbound") }] : []),
    ...(admin || user?.canOutbound ? [{ value: "outbound", label: t("common.docType.outbound") }] : []),
    ...(admin ? [{ value: "adjust", label: t("common.docType.adjust") }] : []),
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
    void load().catch((error) => message.error(error instanceof Error ? error.message : t("common.loadFailed")));
  }, []);

  return (
    <Space direction="vertical" size={16} style={{ display: "flex" }}>
      <Card title={t("admin.documents.formTitle")}>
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
              message.success(t("admin.documents.posted", { docNo: result.docNo }));
              form.resetFields();
              form.setFieldsValue({ type: typeOptions[0]?.value ?? "inbound", qty: 1 });
              await load();
            } catch (error) {
              message.error(error instanceof Error ? error.message : t("admin.documents.postFailed"));
            }
          }}
        >
          <Form.Item name="type" label={t("admin.documents.field.type")} rules={[{ required: true }]}>
            <Select style={{ width: 120 }} options={typeOptions} />
          </Form.Item>
          <Form.Item name="sku" label={t("admin.documents.field.item")} rules={[{ required: true }]}>
            <Select
              showSearch
              style={{ width: 260 }}
              options={items.map((item) => ({ value: item.sku, label: `${item.sku} ${item.name}` }))}
              optionFilterProp="label"
            />
          </Form.Item>
          <Form.Item name="qty" label={t("admin.documents.field.qty")} rules={[{ required: true }]}>
            <InputNumber />
          </Form.Item>
          <Form.Item name="note" label={t("admin.documents.field.note")}>
            <Input style={{ width: 220 }} />
          </Form.Item>
          <Button type="primary" htmlType="submit">
            {t("admin.documents.submit")}
          </Button>
        </Form>
      </Card>
      <Card title={t("admin.documents.listTitle")}>
        <Table
          rowKey="id"
          scroll={{ x: "max-content" }}
          dataSource={rows}
          columns={[
            { title: t("admin.documents.col.docNo"), dataIndex: "docNo" },
            {
              title: t("admin.documents.col.type"),
              dataIndex: "type",
              render: (value: string) =>
                value === "inbound" || value === "outbound" || value === "adjust" ? t(`common.docType.${value}`) : value,
            },
            {
              title: t("admin.documents.col.source"),
              dataIndex: "source",
              render: (value: string) => <Tag>{value === "ai" ? t("common.source.ai") : t("common.source.manual")}</Tag>,
            },
            {
              title: t("admin.documents.col.lines"),
              render: (_v, row: DocumentRow) => row.lines.map((line) => `${line.sku} ${qty(line.qty)}`).join("，"),
            },
            { title: t("admin.documents.col.note"), dataIndex: "note" },
          ]}
        />
      </Card>
    </Space>
  );
}
