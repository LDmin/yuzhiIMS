import { PlusOutlined } from "@ant-design/icons";
import { FORECAST_METHODS, FORECAST_METHOD_LABEL, isAdminRole } from "@yuzhi/shared";
import { App, Button, Card, DatePicker, Descriptions, Form, Image, Input, InputNumber, Select, Space, Switch, Table, Tag, Typography, Upload } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, currentUser, qty } from "../api";

interface Detail {
  id: string;
  sku: string;
  name: string;
  abcClass: string;
  unitCost: number;
  onHand: number;
  available: number;
  inTransit: number;
  belowReorder: boolean;
  groups: Array<{ name: string; type: string }>;
  images: Array<{ id: string; url: string }>;
  policy: {
    serviceLevel: number;
    orderCycleDays: number;
    leadTimeDays: number;
    forecastInterval: "week" | "month";
    forecastMethod: string;
    alpha: number;
    beta: number;
    movingWindow: number;
    orderCost: number;
    carryingCostRate: number;
    annualDemandOverride: number | null;
  } | null;
  snapshot: {
    sigma: number;
    asl: number;
    z: number;
    safetyStock: number;
    leadTimeDemand: number;
    reorderPoint: number;
    annualDemand: number;
    eoq: number;
    carryingCost: number;
  } | null;
  demands: Array<{ periodStart: string; actualDemand: number; stockoutFlag: boolean; oneTimeFlag: boolean }>;
  forecast: Array<{ periodStart: string; isFuture: boolean; actualD: number | null; f: number | null; errorPct: number | null; b: number | null; t: number | null }>;
  transactions: Array<{ id: string; docNo: string; type: string; source: string; qtyDelta: number; onHandAfter: number; createdAt: string }>;
  metadata: MetadataFieldValue[];
}

interface MetadataFieldValue {
  code: string;
  label: string;
  fieldType: "text" | "number" | "date" | "boolean" | "select";
  required: boolean;
  options: string[];
  description: string | null;
  value: string | null;
}

/**
 * 物料计划策略、预测和流水。
 */
export function ItemDetailPage() {
  const { id = "" } = useParams();
  const { message } = App.useApp();
  const admin = isAdminRole(currentUser()?.role ?? "viewer");
  const [item, setItem] = useState<Detail | null>(null);
  const [form] = Form.useForm();
  const [metadataForm] = Form.useForm();

  /**
   * 读取物料详情并填入策略、元数据表单。
   */
  async function load() {
    const detail = await api<Detail>(`/api/items/${id}`);
    setItem(detail);
    form.setFieldsValue(detail.policy ?? {});
    metadataForm.setFieldsValue(Object.fromEntries(detail.metadata.map((field) => [field.code, metadataFormValue(field)])));
  }

  useEffect(() => {
    void load().catch((error) => message.error(error instanceof Error ? error.message : "加载失败"));
  }, [id]);

  if (!item) return null;

  return (
    <Space direction="vertical" size={16} style={{ display: "flex" }}>
      <Card
        title={`${item.sku} ${item.name}`}
        extra={item.belowReorder ? <Tag color="volcano">低于再订货点</Tag> : <Tag color="green">库存充足</Tag>}
      >
        <Descriptions column={4}>
          <Descriptions.Item label="现存">{qty(item.onHand)}</Descriptions.Item>
          <Descriptions.Item label="可用">{qty(item.available)}</Descriptions.Item>
          <Descriptions.Item label="在途">{qty(item.inTransit)}</Descriptions.Item>
          <Descriptions.Item label="单位成本">{qty(item.unitCost)}</Descriptions.Item>
          <Descriptions.Item label="安全库存">{qty(item.snapshot?.safetyStock)}</Descriptions.Item>
          <Descriptions.Item label="提前期需求">{qty(item.snapshot?.leadTimeDemand)}</Descriptions.Item>
          <Descriptions.Item label="再订货点">{qty(item.snapshot?.reorderPoint)}</Descriptions.Item>
          <Descriptions.Item label="EOQ">{qty(item.snapshot?.eoq)}</Descriptions.Item>
          <Descriptions.Item label="误差标准差">{qty(item.snapshot?.sigma, 3)}</Descriptions.Item>
          <Descriptions.Item label="修正服务水平">{item.snapshot ? `${(item.snapshot.asl * 100).toFixed(1)}%` : "—"}</Descriptions.Item>
          <Descriptions.Item label="Z">{qty(item.snapshot?.z, 3)}</Descriptions.Item>
          <Descriptions.Item label="分组">{item.groups.map((group) => group.name).join("、") || "—"}</Descriptions.Item>
        </Descriptions>
      </Card>
      <Card title="计划策略">
        <Form
          form={form}
          layout="vertical"
          disabled={!admin}
          onFinish={async (values) => {
            try {
              await api(`/api/items/${id}/policy`, { method: "PATCH", body: JSON.stringify(values) });
              await api(`/api/planning/run/${id}`, { method: "POST" });
              message.success("策略已保存，并完成重算");
              await load();
            } catch (error) {
              message.error(error instanceof Error ? error.message : "保存失败");
            }
          }}
        >
          <Space wrap align="start">
            <Form.Item name="forecastMethod" label="预测方法">
              <Select style={{ width: 180 }} options={FORECAST_METHODS.map((value) => ({ value, label: FORECAST_METHOD_LABEL[value] }))} />
            </Form.Item>
            <Form.Item name="forecastInterval" label="间隔">
              <Select style={{ width: 120 }} options={[{ value: "week", label: "周" }, { value: "month", label: "月" }]} />
            </Form.Item>
            <Form.Item name="serviceLevel" label="服务水平"><InputNumber min={0.5} max={0.999} step={0.01} /></Form.Item>
            <Form.Item name="leadTimeDays" label="提前期天数"><InputNumber min={1} /></Form.Item>
            <Form.Item name="orderCycleDays" label="订货周期天数"><InputNumber min={1} /></Form.Item>
            <Form.Item name="alpha" label="α"><InputNumber min={0.01} max={0.99} step={0.05} /></Form.Item>
            <Form.Item name="beta" label="β"><InputNumber min={0.01} max={0.99} step={0.05} /></Form.Item>
            <Form.Item name="movingWindow" label="移动窗口"><InputNumber min={1} /></Form.Item>
            <Form.Item name="orderCost" label="每单订货成本"><InputNumber min={0} /></Form.Item>
            <Form.Item name="carryingCostRate" label="持有成本率"><InputNumber min={0} step={0.01} /></Form.Item>
          </Space>
          {admin ? <Button type="primary" htmlType="submit">保存并重算</Button> : null}
        </Form>
      </Card>
      <Card title="商品图片">
        {admin ? (
          <Upload
            accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
            multiple
            showUploadList={false}
            beforeUpload={(file) => {
              void uploadItemImage(file, id, message)
                .then(() => load())
                .catch((error: unknown) => message.error(error instanceof Error ? error.message : "上传失败"));
              return false;
            }}
          >
            <Button icon={<PlusOutlined />}>添加图片</Button>
          </Upload>
        ) : null}
        <Image.PreviewGroup>
          <div className="mt-4 flex flex-wrap gap-3">
            {item.images.map((image) => (
              <figure key={image.id} className="m-0 flex flex-col items-center">
                <Image src={image.url} alt={item.name} width={160} height={100} style={{ objectFit: "cover" }} />
                {admin ? (
                  <Button
                    type="link"
                    danger
                    onClick={() => {
                      void api(`/api/items/${id}/images/${image.id}`, { method: "DELETE" })
                        .then(() => load())
                        .catch((error) => message.error(error instanceof Error ? error.message : "删除失败"));
                    }}
                  >
                    删除
                  </Button>
                ) : null}
              </figure>
            ))}
          </div>
        </Image.PreviewGroup>
      </Card>
      <Card
        title="元数据"
        extra={
          admin && item.metadata.length > 0 ? (
            <Button type="primary" onClick={() => metadataForm.submit()}>
              保存元数据
            </Button>
          ) : null
        }
      >
        {item.metadata.length === 0 ? (
          <Typography.Text type="secondary">还没有启用的物料元数据</Typography.Text>
        ) : (
          <Form
            form={metadataForm}
            layout="vertical"
            className="grid grid-cols-1 gap-x-4 sm:grid-cols-2 xl:grid-cols-3 [&_.ant-form-item]:mb-2"
            disabled={!admin}
            onFinish={async (values: Record<string, unknown>) => {
              try {
                await api(`/api/items/${id}/metadata`, {
                  method: "PATCH",
                  body: JSON.stringify({ values: metadataPayload(item.metadata, values) }),
                });
                message.success("元数据已保存");
                await load();
              } catch (error) {
                message.error(error instanceof Error ? error.message : "保存失败");
              }
            }}
          >
            {item.metadata.map((field) => (
              <Form.Item
                key={field.code}
                name={field.code}
                label={field.label}
                extra={field.description || undefined}
                valuePropName={field.fieldType === "boolean" ? "checked" : "value"}
                rules={field.required && field.fieldType !== "boolean" ? [{ required: true, message: `请填写${field.label}` }] : undefined}
              >
                {metadataControl(field)}
              </Form.Item>
            ))}
          </Form>
        )}
      </Card>
      <Card title="需求与预测">
        <Table
          size="small"
          rowKey="periodStart"
          pagination={{ pageSize: 8 }}
          scroll={{ x: "max-content" }}
          dataSource={item.forecast}
          columns={[
            { title: "周期", dataIndex: "periodStart" },
            { title: "实际", dataIndex: "actualD", render: (value: number | null) => qty(value) },
            { title: "预测", dataIndex: "f", render: (value: number | null) => qty(value) },
            { title: "误差", dataIndex: "errorPct", render: (value: number | null) => (value == null ? "—" : `${(value * 100).toFixed(2)}%`) },
            { title: "基线", dataIndex: "b", render: (value: number | null) => qty(value) },
            { title: "趋势", dataIndex: "t", render: (value: number | null) => qty(value, 3) },
            { title: "区间", dataIndex: "isFuture", render: (value: boolean) => (value ? "未来" : "历史") },
          ]}
        />
      </Card>
      <Card title="近期流水">
        <Table
          size="small"
          rowKey="id"
          pagination={false}
          scroll={{ x: "max-content" }}
          dataSource={item.transactions}
          columns={[
            { title: "单据", dataIndex: "docNo" },
            { title: "类型", dataIndex: "type" },
            { title: "来源", dataIndex: "source" },
            { title: "数量变化", dataIndex: "qtyDelta", render: (value: number) => qty(value) },
            { title: "结存", dataIndex: "onHandAfter", render: (value: number) => qty(value) },
          ]}
        />
      </Card>
    </Space>
  );
}

/**
 * 读取本地图片并追加到物料图集。超过 2MB 时只提示。
 * @param file 选择的文件
 * @param id 物料主键
 * @param message 页面提示
 */
async function uploadItemImage(file: File, id: string, message: { error: (text: string) => void }) {
  if (file.size > 2 * 1024 * 1024) {
    message.error("单张图片不能超过 2MB");
    return;
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  await api(`/api/items/${id}/images`, { method: "POST", body: JSON.stringify({ dataUrl }) });
}

/**
 * 把已保存的文本还原成表单控件能直接使用的值。
 * @param field 元数据字段
 * @returns 表单初始值
 */
function metadataFormValue(field: MetadataFieldValue) {
  if (field.fieldType === "number") return field.value == null ? null : Number(field.value);
  if (field.fieldType === "boolean") return field.value === "true";
  if (field.fieldType === "date") return field.value ? dayjs(field.value) : null;
  return field.value;
}

/**
 * 按字段类型渲染输入控件。
 * @param field 元数据字段
 * @returns 对应的 Ant Design 控件
 */
function metadataControl(field: MetadataFieldValue) {
  if (field.fieldType === "number") return <InputNumber style={{ width: "100%" }} />;
  if (field.fieldType === "date") return <DatePicker style={{ width: "100%" }} />;
  if (field.fieldType === "boolean") return <Switch />;
  if (field.fieldType === "select") {
    return <Select allowClear={!field.required} options={field.options.map((value) => ({ value, label: value }))} />;
  }
  return <Input allowClear />;
}

/**
 * 把表单值收成接口要求的文本、数字、布尔或空值。
 * @param fields 当前启用的字段
 * @param values 表单值
 * @returns 以字段编码为键的提交内容
 */
function metadataPayload(fields: MetadataFieldValue[], values: Record<string, unknown>) {
  return Object.fromEntries(
    fields.map((field) => {
      const raw = values[field.code];
      if (field.fieldType === "boolean") return [field.code, Boolean(raw)];
      if (field.fieldType === "number") return [field.code, raw == null ? null : Number(raw)];
      if (field.fieldType === "date") {
        const date = raw as Dayjs | null;
        return [field.code, date ? date.format("YYYY-MM-DD") : null];
      }
      const text = typeof raw === "string" ? raw.trim() : "";
      return [field.code, text || null];
    }),
  );
}
