import { PlusOutlined, QuestionCircleOutlined } from "@ant-design/icons";
import { FORECAST_METHODS, forecastMethodLabel, isAdminRole, type ForecastMethod } from "@yuzhi/shared";
import { App, Button, Card, DatePicker, Descriptions, Form, Image, Input, InputNumber, Popover, Select, Space, Switch, Table, Tag, Tooltip, Typography, Upload } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, currentUser, qty } from "../api";
import { useI18n } from "../i18n";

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
    forecastMethod: ForecastMethod;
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
 * 指标名。点击后弹出这个数字怎么来的。
 */
function MetricLabel({ text, hint }: { text: string; hint: string }) {
  return (
    <Popover trigger="click" content={<div className="max-w-[280px] leading-6">{hint}</div>}>
      <span className="cursor-pointer">{text}</span>
    </Popover>
  );
}

/**
 * 字段名旁边的问号。悬停时说明这个参数怎么参与计划。
 */
function FieldLabel({ text, hint }: { text: string; hint: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {text}
      <Tooltip title={hint}>
        <QuestionCircleOutlined className="cursor-help text-[#8a938c]" />
      </Tooltip>
    </span>
  );
}

/**
 * 物料计划策略、预测和流水。
 */
export function ItemDetailPage() {
  const { id = "" } = useParams();
  const { message } = App.useApp();
  const { t, locale } = useI18n();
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
    void load().catch((error) => message.error(error instanceof Error ? error.message : t("common.loadFailed")));
  }, [id]);

  if (!item) return null;

  return (
    <Space direction="vertical" size={16} style={{ display: "flex" }}>
      <Card
        title={`${item.sku} ${item.name}`}
        extra={
          item.belowReorder ? (
            <Tag color="volcano">{t("common.status.belowReorder")}</Tag>
          ) : (
            <Tag color="green">{t("admin.item.status.ok")}</Tag>
          )
        }
      >
        <Descriptions column={4}>
          <Descriptions.Item label={<MetricLabel text={t("admin.item.metric.onHand")} hint={t("admin.item.hint.onHand")} />}>
            {qty(item.onHand)}
          </Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text={t("admin.item.metric.available")} hint={t("admin.item.hint.available")} />}>
            {qty(item.available)}
          </Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text={t("admin.item.metric.inTransit")} hint={t("admin.item.hint.inTransit")} />}>
            {qty(item.inTransit)}
          </Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text={t("admin.item.metric.unitCost")} hint={t("admin.item.hint.unitCost")} />}>
            {qty(item.unitCost)}
          </Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text={t("admin.item.metric.safetyStock")} hint={t("admin.item.hint.safetyStock")} />}>
            {qty(item.snapshot?.safetyStock)}
          </Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text={t("admin.item.metric.leadTimeDemand")} hint={t("admin.item.hint.leadTimeDemand")} />}>
            {qty(item.snapshot?.leadTimeDemand)}
          </Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text={t("admin.item.metric.reorderPoint")} hint={t("admin.item.hint.reorderPoint")} />}>
            {qty(item.snapshot?.reorderPoint)}
          </Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text={t("admin.item.metric.eoq")} hint={t("admin.item.hint.eoq")} />}>
            {qty(item.snapshot?.eoq)}
          </Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text={t("admin.item.metric.errorStd")} hint={t("admin.item.hint.errorStd")} />}>
            {qty(item.snapshot?.sigma, 3)}
          </Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text={t("admin.item.metric.adjustedServiceLevel")} hint={t("admin.item.hint.adjustedServiceLevel")} />}>
            {item.snapshot ? `${(item.snapshot.asl * 100).toFixed(1)}%` : t("common.emDash")}
          </Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text={t("admin.item.metric.z")} hint={t("admin.item.hint.z")} />}>
            {qty(item.snapshot?.z, 3)}
          </Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text={t("admin.item.metric.groups")} hint={t("admin.item.hint.groups")} />}>
            {item.groups.map((group) => group.name).join("、") || t("common.emDash")}
          </Descriptions.Item>
        </Descriptions>
      </Card>
      <Card title={t("admin.item.policy.title")}>
        <Form
          form={form}
          layout="vertical"
          disabled={!admin}
          onFinish={async (values) => {
            try {
              await api(`/api/items/${id}/policy`, { method: "PATCH", body: JSON.stringify(values) });
              await api(`/api/planning/run/${id}`, { method: "POST" });
              message.success(t("admin.item.policy.saved"));
              await load();
            } catch (error) {
              message.error(error instanceof Error ? error.message : t("common.saveFailed"));
            }
          }}
        >
          <Space wrap align="start">
            <Form.Item name="forecastMethod" label={<FieldLabel text={t("admin.item.policy.forecastMethod")} hint={t("admin.item.hint.forecastMethod")} />}>
              <Select
                style={{ width: 180 }}
                options={FORECAST_METHODS.map((value) => ({ value, label: forecastMethodLabel(value, locale) }))}
              />
            </Form.Item>
            <Form.Item name="forecastInterval" label={<FieldLabel text={t("admin.item.policy.interval")} hint={t("admin.item.hint.forecastInterval")} />}>
              <Select
                style={{ width: 120 }}
                options={[
                  { value: "week", label: t("admin.item.policy.week") },
                  { value: "month", label: t("admin.item.policy.month") },
                ]}
              />
            </Form.Item>
            <Form.Item name="serviceLevel" label={<FieldLabel text={t("admin.item.policy.serviceLevel")} hint={t("admin.item.hint.serviceLevel")} />}>
              <InputNumber min={0.5} max={0.999} step={0.01} />
            </Form.Item>
            <Form.Item name="leadTimeDays" label={<FieldLabel text={t("admin.item.policy.leadTimeDays")} hint={t("admin.item.hint.leadTimeDays")} />}>
              <InputNumber min={1} />
            </Form.Item>
            <Form.Item name="orderCycleDays" label={<FieldLabel text={t("admin.item.policy.orderCycleDays")} hint={t("admin.item.hint.orderCycleDays")} />}>
              <InputNumber min={1} />
            </Form.Item>
            <Form.Item name="alpha" label={<FieldLabel text={t("admin.item.policy.alpha")} hint={t("admin.item.hint.alpha")} />}>
              <InputNumber min={0.01} max={0.99} step={0.05} />
            </Form.Item>
            <Form.Item name="beta" label={<FieldLabel text={t("admin.item.policy.beta")} hint={t("admin.item.hint.beta")} />}>
              <InputNumber min={0.01} max={0.99} step={0.05} />
            </Form.Item>
            <Form.Item name="movingWindow" label={<FieldLabel text={t("admin.item.policy.moveWindow")} hint={t("admin.item.hint.moveWindow")} />}>
              <InputNumber min={1} />
            </Form.Item>
            <Form.Item name="orderCost" label={<FieldLabel text={t("admin.item.policy.orderCost")} hint={t("admin.item.hint.orderCost")} />}>
              <InputNumber min={0} />
            </Form.Item>
            <Form.Item name="carryingCostRate" label={<FieldLabel text={t("admin.item.policy.holdingCostRate")} hint={t("admin.item.hint.holdingCostRate")} />}>
              <InputNumber min={0} step={0.01} />
            </Form.Item>
          </Space>
          {admin ? (
            <Button type="primary" htmlType="submit">
              {t("admin.item.policy.submit")}
            </Button>
          ) : null}
        </Form>
      </Card>
      <Card title={t("admin.item.images.title")}>
        {admin ? (
          <Upload
            accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
            multiple
            showUploadList={false}
            beforeUpload={(file) => {
              void uploadItemImage(file, id, message, t)
                .then(() => load())
                .catch((error: unknown) => message.error(error instanceof Error ? error.message : t("admin.item.images.uploadFailed")));
              return false;
            }}
          >
            <Button icon={<PlusOutlined />}>{t("admin.item.images.add")}</Button>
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
                        .catch((error) => message.error(error instanceof Error ? error.message : t("admin.item.images.deleteFailed")));
                    }}
                  >
                    {t("common.delete")}
                  </Button>
                ) : null}
              </figure>
            ))}
          </div>
        </Image.PreviewGroup>
      </Card>
      <Card
        title={t("admin.item.metadata.title")}
        extra={
          admin && item.metadata.length > 0 ? (
            <Button type="primary" onClick={() => metadataForm.submit()}>
              {t("admin.item.metadata.save")}
            </Button>
          ) : null
        }
      >
        {item.metadata.length === 0 ? (
          <Typography.Text type="secondary">{t("admin.item.metadata.empty")}</Typography.Text>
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
                message.success(t("admin.item.metadata.saved"));
                await load();
              } catch (error) {
                message.error(error instanceof Error ? error.message : t("common.saveFailed"));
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
                rules={
                  field.required && field.fieldType !== "boolean"
                    ? [{ required: true, message: t("common.pleaseFill", { label: field.label }) }]
                    : undefined
                }
              >
                {metadataControl(field)}
              </Form.Item>
            ))}
          </Form>
        )}
      </Card>
      <Card title={t("admin.item.forecast.title")}>
        <Table
          size="small"
          rowKey="periodStart"
          pagination={{ pageSize: 8 }}
          scroll={{ x: "max-content" }}
          dataSource={item.forecast}
          columns={[
            { title: t("admin.item.forecast.col.period"), dataIndex: "periodStart" },
            { title: t("admin.item.forecast.col.actual"), dataIndex: "actualD", render: (value: number | null) => qty(value) },
            { title: t("admin.item.forecast.col.forecast"), dataIndex: "f", render: (value: number | null) => qty(value) },
            {
              title: t("admin.item.forecast.col.error"),
              dataIndex: "errorPct",
              render: (value: number | null) => (value == null ? t("common.emDash") : `${(value * 100).toFixed(2)}%`),
            },
            { title: t("admin.item.forecast.col.baseline"), dataIndex: "b", render: (value: number | null) => qty(value) },
            { title: t("admin.item.forecast.col.trend"), dataIndex: "t", render: (value: number | null) => qty(value, 3) },
            {
              title: t("admin.item.forecast.col.interval"),
              dataIndex: "isFuture",
              render: (value: boolean) => (value ? t("admin.item.forecast.future") : t("admin.item.forecast.history")),
            },
          ]}
        />
      </Card>
      <Card title={t("admin.item.txns.title")}>
        <Table
          size="small"
          rowKey="id"
          pagination={false}
          scroll={{ x: "max-content" }}
          dataSource={item.transactions}
          columns={[
            { title: t("admin.item.txns.col.doc"), dataIndex: "docNo" },
            {
              title: t("admin.item.txns.col.type"),
              dataIndex: "type",
              render: (value: string) =>
                value === "inbound" || value === "outbound" || value === "adjust" ? t(`common.docType.${value}`) : value,
            },
            {
              title: t("admin.item.txns.col.source"),
              dataIndex: "source",
              render: (value: string) => (value === "ai" ? t("common.source.ai") : value === "manual" ? t("common.source.manual") : value),
            },
            { title: t("admin.item.txns.col.qtyChange"), dataIndex: "qtyDelta", render: (value: number) => qty(value) },
            { title: t("admin.item.txns.col.balance"), dataIndex: "onHandAfter", render: (value: number) => qty(value) },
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
async function uploadItemImage(
  file: File,
  id: string,
  message: { error: (text: string) => void },
  t: (key: string) => string,
) {
  if (file.size > 2 * 1024 * 1024) {
    message.error(t("admin.item.images.tooLarge"));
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
