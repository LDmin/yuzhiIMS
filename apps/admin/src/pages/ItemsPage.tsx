import { App, Button, Form, Input, InputNumber, Modal, Select, Space, Table, Tag } from "antd";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { isAdminRole } from "@yuzhi/shared";
import { api, currentUser, qty } from "../api";

interface ItemRow {
  id: string;
  sku: string;
  name: string;
  abcClass: "A" | "B" | "C";
  unitCost: number;
  onHand: number;
  available: number;
  belowReorder: boolean;
  policy: { forecastMethodLabel: string } | null;
  snapshot: { reorderPoint: number; eoq: number } | null;
}

/**
 * 物料列表和新建物料。
 */
export function ItemsPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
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
      message.error(error instanceof Error ? error.message : "加载失败");
    }
  }

  useEffect(() => {
    void load("");
  }, []);

  return (
    <>
      <Space style={{ marginBottom: 16 }}>
        <Input.Search
          placeholder="SKU 或名称"
          allowClear
          onSearch={(value) => {
            setQuery(value);
            void load(value);
          }}
          style={{ width: 280 }}
        />
        {isAdminRole(currentUser()?.role ?? "viewer") ? (
          <Button type="primary" onClick={() => setOpen(true)}>
            新建物料
          </Button>
        ) : null}
      </Space>
      <Table
        rowKey="id"
        scroll={{ x: "max-content" }}
        dataSource={rows}
        onRow={(row) => ({ onClick: () => navigate(`/items/${row.id}`), style: { cursor: "pointer" } })}
        columns={[
          { title: "SKU", dataIndex: "sku" },
          { title: "名称", dataIndex: "name" },
          { title: "ABC", dataIndex: "abcClass", render: (value: string) => <Tag color={value === "A" ? "red" : value === "B" ? "gold" : "default"}>{value}</Tag> },
          { title: "现存", dataIndex: "onHand", render: (value: number) => qty(value) },
          { title: "可用", dataIndex: "available", render: (value: number) => qty(value) },
          { title: "再订货点", render: (_v, row: ItemRow) => qty(row.snapshot?.reorderPoint) },
          { title: "EOQ", render: (_v, row: ItemRow) => qty(row.snapshot?.eoq) },
          { title: "方法", render: (_v, row: ItemRow) => row.policy?.forecastMethodLabel ?? "—" },
          {
            title: "状态",
            render: (_v, row: ItemRow) => (row.belowReorder ? <Tag color="volcano">低于再订货点</Tag> : <Tag color="green">充足</Tag>),
          },
        ]}
      />
      <Modal title="新建物料" width="min(520px, calc(100vw - 32px))" open={open} onCancel={() => setOpen(false)} footer={null} destroyOnHidden>
        <Form
          form={form}
          layout="vertical"
          onFinish={async (values) => {
            try {
              const created = await api<ItemRow>("/api/items", { method: "POST", body: JSON.stringify(values) });
              message.success("已创建。录入需求后可以计算计划。");
              setOpen(false);
              form.resetFields();
              navigate(`/items/${created.id}`);
            } catch (error) {
              message.error(error instanceof Error ? error.message : "创建失败");
            }
          }}
        >
          <Form.Item name="sku" label="SKU" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="name" label="名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="abcClass" label="ABC" initialValue="B" rules={[{ required: true }]}>
            <Select options={["A", "B", "C"].map((value) => ({ value, label: value }))} />
          </Form.Item>
          <Form.Item name="unitCost" label="单位成本" initialValue={10} rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: "100%" }} />
          </Form.Item>
          <Button type="primary" htmlType="submit">
            保存
          </Button>
        </Form>
      </Modal>
    </>
  );
}
