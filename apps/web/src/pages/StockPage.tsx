import { App, Button, Card, Form, Input, InputNumber, Select, type FormInstance } from "antd";
import { useEffect, useState } from "react";
import { api, currentUser } from "../api";
import { useI18n } from "../i18n";

interface CatalogItem {
  sku: string;
  name: string;
}

interface PostedDocument {
  docNo: string;
}

type StockValues = { sku: string; qty: number; note?: string };

/**
 * 按当前账号的入库、出库权限办理库存。
 */
export function StockPage() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const user = currentUser();
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [inboundForm] = Form.useForm<StockValues>();
  const [outboundForm] = Form.useForm<StockValues>();

  useEffect(() => {
    void api<CatalogItem[]>("/api/items")
      .then(setCatalog)
      .catch((error) => message.error(error instanceof Error ? error.message : t("web.stock.catalogFailed")));
  }, []);

  /**
   * 提交一张入库或出库单。
   * @param type 入库或出库
   * @param values SKU、数量和备注
   */
  async function submit(type: "inbound" | "outbound", values: StockValues) {
    const result = await api<PostedDocument>("/api/inventory/documents", {
      method: "POST",
      body: JSON.stringify({ type, note: values.note || undefined, lines: [{ sku: values.sku, qty: values.qty }] }),
    });
    message.success(
      type === "inbound" ? t("web.stock.postedInbound", { docNo: result.docNo }) : t("web.stock.postedOutbound", { docNo: result.docNo }),
    );
    (type === "inbound" ? inboundForm : outboundForm).resetFields();
  }

  const options = catalog.map((item) => ({ value: item.sku, label: `${item.sku} ${item.name}` }));

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {user?.canInbound ? (
        <Card title={t("common.docType.inbound")}>
          <StockForm form={inboundForm} options={options} onFinish={(values) => submit("inbound", values)} action={t("web.stock.submitInbound")} />
        </Card>
      ) : null}
      {user?.canOutbound ? (
        <Card title={t("common.docType.outbound")}>
          <StockForm form={outboundForm} options={options} onFinish={(values) => submit("outbound", values)} action={t("web.stock.submitOutbound")} />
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
  form: FormInstance<StockValues>;
  options: Array<{ value: string; label: string }>;
  action: string;
  onFinish: (values: StockValues) => Promise<void>;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
  return (
    <Form
      form={props.form}
      layout="vertical"
      onFinish={(values: StockValues) => {
        setLoading(true);
        void props
          .onFinish(values)
          .catch((error) => message.error(error instanceof Error ? error.message : t("web.stock.failed")))
          .finally(() => setLoading(false));
      }}
    >
      <Form.Item label={t("web.stock.field.sku")} name="sku" rules={[{ required: true, message: t("web.stock.field.skuRequired") }]}>
        <Select showSearch optionFilterProp="label" options={props.options} placeholder={t("web.stock.field.skuPlaceholder")} />
      </Form.Item>
      <Form.Item label={t("web.stock.field.qty")} name="qty" rules={[{ required: true, message: t("web.stock.field.qtyRequired") }]}>
        <InputNumber min={1} style={{ width: "100%" }} />
      </Form.Item>
      <Form.Item label={t("web.stock.field.note")} name="note">
        <Input allowClear />
      </Form.Item>
      <Button type="primary" htmlType="submit" loading={loading}>
        {props.action}
      </Button>
    </Form>
  );
}
