import { App, Button, Card, Form, Input, InputNumber, Select } from "antd";
import { useEffect, useState } from "react";
import { api, currentUser } from "../api";

interface CatalogItem {
  sku: string;
  name: string;
}

interface PostedDocument {
  docNo: string;
}

/**
 * 按当前账号的入库、出库权限办理库存。
 */
export function StockPage() {
  const { message } = App.useApp();
  const user = currentUser();
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [inboundForm] = Form.useForm();
  const [outboundForm] = Form.useForm();

  useEffect(() => {
    void api<CatalogItem[]>("/api/items")
      .then(setCatalog)
      .catch((error) => message.error(error instanceof Error ? error.message : "物料加载失败"));
  }, []);

  /**
   * 提交一张入库或出库单。
   * @param type 入库或出库
   * @param values SKU、数量和备注
   */
  async function submit(type: "inbound" | "outbound", values: { sku: string; qty: number; note?: string }) {
    const result = await api<PostedDocument>("/api/inventory/documents", {
      method: "POST",
      body: JSON.stringify({ type, note: values.note || undefined, lines: [{ sku: values.sku, qty: values.qty }] }),
    });
    message.success(`已办理${type === "inbound" ? "入库" : "出库"} ${result.docNo}`);
    (type === "inbound" ? inboundForm : outboundForm).resetFields();
  }

  const options = catalog.map((item) => ({ value: item.sku, label: `${item.sku} ${item.name}` }));

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {user?.canInbound ? (
        <Card title="入库">
          <StockForm form={inboundForm} options={options} onFinish={(values) => submit("inbound", values)} action="办理入库" />
        </Card>
      ) : null}
      {user?.canOutbound ? (
        <Card title="出库">
          <StockForm form={outboundForm} options={options} onFinish={(values) => submit("outbound", values)} action="办理出库" />
        </Card>
      ) : null}
    </div>
  );
}

/**
 * 办理一张单据所需的 SKU、数量和备注。
 * @param props 表单实例、物料选项和提交动作
 */
function StockForm(props: {
  form: ReturnType<typeof Form.useForm>[0];
  options: Array<{ value: string; label: string }>;
  action: string;
  onFinish: (values: { sku: string; qty: number; note?: string }) => Promise<void>;
}) {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);
  return (
    <Form
      form={props.form}
      layout="vertical"
      onFinish={(values: { sku: string; qty: number; note?: string }) => {
        setLoading(true);
        void props
          .onFinish(values)
          .catch((error) => message.error(error instanceof Error ? error.message : "办理失败"))
          .finally(() => setLoading(false));
      }}
    >
      <Form.Item label="SKU" name="sku" rules={[{ required: true, message: "请选择 SKU" }]}>
        <Select showSearch optionFilterProp="label" options={props.options} placeholder="搜索 SKU 或名称" />
      </Form.Item>
      <Form.Item label="数量" name="qty" rules={[{ required: true, message: "请填写数量" }]}>
        <InputNumber min={1} style={{ width: "100%" }} />
      </Form.Item>
      <Form.Item label="备注" name="note">
        <Input allowClear />
      </Form.Item>
      <Button type="primary" htmlType="submit" loading={loading}>
        {props.action}
      </Button>
    </Form>
  );
}
