import { PlusOutlined, QuestionCircleOutlined } from "@ant-design/icons";
import { FORECAST_METHODS, FORECAST_METHOD_LABEL, isAdminRole } from "@yuzhi/shared";
import { App, Button, Card, DatePicker, Descriptions, Form, Image, Input, InputNumber, Popover, Select, Space, Switch, Table, Tag, Tooltip, Typography, Upload } from "antd";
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

const POLICY_HINTS = {
  forecastMethod:
    "用哪套算法把历史需求推成下一期需求。上期法取上一期实际；移动平均看最近几期的平均；加权移动平均让越近的期权重越高；指数平滑用 α 给近期更高权重；回归分析拟合一条趋势线；八步法会先去掉季节，再平滑水平和趋势。",
  forecastInterval: "需求和预测按周还是按月归集。算安全库存时，一周按 7 天、一月按 30 天。",
  serviceLevel: "希望补货周期内不缺货的概率。0.95 表示 95%。系统会按提前期和订货周期把它换成 Z 值，再算安全库存。",
  leadTimeDays: "从下单到货到入库要几天。天数越长，提前期需求和安全库存越高，再订货点也越高。",
  orderCycleDays: "两次订货相隔的天数。它和提前期一起，把服务水平换算成这次订单要达到的服务水平。",
  alpha: "水平平滑系数，介于 0 和 1。越大越跟着最近一期需求走。指数平滑和八步法会用到。",
  beta: "趋势平滑系数，介于 0 和 1。越大，趋势越快跟上最近的变化。只有八步法会用到。",
  movingWindow: "移动平均和加权移动平均往回看几期。窗口还没攒满的期不会给出预测。",
  orderCost: "下一张订单的固定成本，不随买多少件变化。和年需求、持有成本一起算经济订货量。",
  carryingCostRate: "一件货存一年的成本占单位成本的比例。0.20 表示每年持有成本是单位成本的 20%，用来算经济订货量。",
};

const METRIC_HINTS = {
  onHand: "仓库里现在实际有的数量。入库增加，出库减少，调整按正数增加、负数减少。",
  available: "现存减去已经分配、还没出库的数量。出库不能超过可用量。",
  inTransit: "已经采购、还没入库的数量。判断是否该补货时，用现存加上在途，再和再订货点比较。",
  unitCost: "一件货的成本。乘以持有成本率，得到每件每年的持有成本，用来算 EOQ。",
  safetyStock: "Z × 误差标准差 × √(提前期天数 / 间隔天数)。用来挡住预测偏差。周按 7 天、月按 30 天。Z、误差或间隔不大于 0 时为 0。",
  leadTimeDemand: "提前期里预计会卖掉的数量。用每期预测的平均值乘以提前期天数，再除以间隔天数。没有未来预测时，用历史需求的平均值。",
  reorderPoint: "提前期需求加上安全库存。现存加在途降到这个数及以下，就该补货。",
  eoq: "经济订货量，建议每次订多少。等于 √(2 × 年需求 × 每单订货成本 / 每件每年的持有成本)。年需求、订货成本或持有成本不大于 0 时为 0。",
  sigma: "预测误差的标准差。把每一期的实际需求减去预测，平方后加总，除以有效期数减 1，再开方。有效期不足 2 期时为 0。",
  asl: "按提前期和订货周期修正后的服务水平。先算 1 减去 (1 − 服务水平) 的 (提前期 ÷ 订货周期) 次方，再限制在 50% 到 99.9%。这个值用来查出 Z。",
  z: "修正服务水平对应的标准正态分位数。安全库存用它放大误差标准差。修正服务水平是 50% 时，Z 为 0，安全库存也是 0。",
  groups: "这条物料所属的分组。季节分组上的季节指数会按周或按月乘进预测。",
};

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
          <Descriptions.Item label={<MetricLabel text="现存" hint={METRIC_HINTS.onHand} />}>{qty(item.onHand)}</Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text="可用" hint={METRIC_HINTS.available} />}>{qty(item.available)}</Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text="在途" hint={METRIC_HINTS.inTransit} />}>{qty(item.inTransit)}</Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text="单位成本" hint={METRIC_HINTS.unitCost} />}>{qty(item.unitCost)}</Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text="安全库存" hint={METRIC_HINTS.safetyStock} />}>{qty(item.snapshot?.safetyStock)}</Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text="提前期需求" hint={METRIC_HINTS.leadTimeDemand} />}>{qty(item.snapshot?.leadTimeDemand)}</Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text="再订货点" hint={METRIC_HINTS.reorderPoint} />}>{qty(item.snapshot?.reorderPoint)}</Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text="EOQ" hint={METRIC_HINTS.eoq} />}>{qty(item.snapshot?.eoq)}</Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text="误差标准差" hint={METRIC_HINTS.sigma} />}>{qty(item.snapshot?.sigma, 3)}</Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text="修正服务水平" hint={METRIC_HINTS.asl} />}>{item.snapshot ? `${(item.snapshot.asl * 100).toFixed(1)}%` : "—"}</Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text="Z" hint={METRIC_HINTS.z} />}>{qty(item.snapshot?.z, 3)}</Descriptions.Item>
          <Descriptions.Item label={<MetricLabel text="分组" hint={METRIC_HINTS.groups} />}>{item.groups.map((group) => group.name).join("、") || "—"}</Descriptions.Item>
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
            <Form.Item name="forecastMethod" label={<FieldLabel text="预测方法" hint={POLICY_HINTS.forecastMethod} />}>
              <Select style={{ width: 180 }} options={FORECAST_METHODS.map((value) => ({ value, label: FORECAST_METHOD_LABEL[value] }))} />
            </Form.Item>
            <Form.Item name="forecastInterval" label={<FieldLabel text="间隔" hint={POLICY_HINTS.forecastInterval} />}>
              <Select style={{ width: 120 }} options={[{ value: "week", label: "周" }, { value: "month", label: "月" }]} />
            </Form.Item>
            <Form.Item name="serviceLevel" label={<FieldLabel text="服务水平" hint={POLICY_HINTS.serviceLevel} />}>
              <InputNumber min={0.5} max={0.999} step={0.01} />
            </Form.Item>
            <Form.Item name="leadTimeDays" label={<FieldLabel text="提前期天数" hint={POLICY_HINTS.leadTimeDays} />}>
              <InputNumber min={1} />
            </Form.Item>
            <Form.Item name="orderCycleDays" label={<FieldLabel text="订货周期天数" hint={POLICY_HINTS.orderCycleDays} />}>
              <InputNumber min={1} />
            </Form.Item>
            <Form.Item name="alpha" label={<FieldLabel text="α" hint={POLICY_HINTS.alpha} />}>
              <InputNumber min={0.01} max={0.99} step={0.05} />
            </Form.Item>
            <Form.Item name="beta" label={<FieldLabel text="β" hint={POLICY_HINTS.beta} />}>
              <InputNumber min={0.01} max={0.99} step={0.05} />
            </Form.Item>
            <Form.Item name="movingWindow" label={<FieldLabel text="移动窗口" hint={POLICY_HINTS.movingWindow} />}>
              <InputNumber min={1} />
            </Form.Item>
            <Form.Item name="orderCost" label={<FieldLabel text="每单订货成本" hint={POLICY_HINTS.orderCost} />}>
              <InputNumber min={0} />
            </Form.Item>
            <Form.Item name="carryingCostRate" label={<FieldLabel text="持有成本率" hint={POLICY_HINTS.carryingCostRate} />}>
              <InputNumber min={0} step={0.01} />
            </Form.Item>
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
