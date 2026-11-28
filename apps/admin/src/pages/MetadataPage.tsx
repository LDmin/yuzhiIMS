import { App, Button, Flex, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Switch, Table, Tag } from "antd";
import { useEffect, useState } from "react";
import { api } from "../api";

type MetadataTarget = "item" | "warehouse" | "supplier";
type MetadataFieldType = "text" | "number" | "date" | "boolean" | "select";

interface MetadataField {
  id: string;
  target: MetadataTarget;
  code: string;
  label: string;
  fieldType: MetadataFieldType;
  required: boolean;
  options: string[];
  sortOrder: number;
  enabled: boolean;
  description: string | null;
}

const TARGET_LABEL: Record<MetadataTarget, string> = {
  item: "物料",
  warehouse: "仓库",
  supplier: "供应商",
};

const TYPE_LABEL: Record<MetadataFieldType, string> = {
  text: "文本",
  number: "数字",
  date: "日期",
  boolean: "是否",
  select: "下拉",
};

/**
 * 超级管理员维护自定义元数据字段。
 */
export function MetadataPage() {
  const { message } = App.useApp();
  const [rows, setRows] = useState<MetadataField[]>([]);
  const [target, setTarget] = useState<MetadataTarget | "all">("all");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<MetadataField | null>(null);
  const [form] = Form.useForm();
  const fieldType = Form.useWatch("fieldType", form) as MetadataFieldType | undefined;
  const blank = {
    target: "item" as const,
    fieldType: "text" as const,
    required: false,
    enabled: true,
    sortOrder: 0,
    options: [] as string[],
    description: "",
  };

  /**
   * 重新加载字段定义。
   */
  async function load() {
    try {
      setRows(await api<MetadataField[]>("/api/metadata/fields"));
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载失败");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const visible = target === "all" ? rows : rows.filter((row) => row.target === target);

  /**
   * 打开新建或编辑弹窗，并填入当前字段。
   * @param row 要编辑的字段；新建时为空
   */
  function openEditor(row?: MetadataField) {
    setEditing(row ?? null);
    setOpen(true);
  }

  return (
    <>
      <Space style={{ marginBottom: 16 }}>
        <Select
          value={target}
          style={{ width: 160 }}
          onChange={setTarget}
          options={[
            { value: "all", label: "全部对象" },
            ...Object.entries(TARGET_LABEL).map(([value, label]) => ({ value, label })),
          ]}
        />
        <Button type="primary" onClick={() => openEditor()}>
          新建字段
        </Button>
      </Space>
      <Table
        rowKey="id"
        scroll={{ x: "max-content" }}
        dataSource={visible}
        pagination={false}
        columns={[
          { title: "适用对象", dataIndex: "target", render: (value: MetadataTarget) => TARGET_LABEL[value] },
          { title: "编码", dataIndex: "code" },
          { title: "名称", dataIndex: "label" },
          { title: "类型", dataIndex: "fieldType", render: (value: MetadataFieldType) => TYPE_LABEL[value] },
          {
            title: "选项",
            dataIndex: "options",
            render: (value: string[]) => value.map((item) => <Tag key={item}>{item}</Tag>),
          },
          { title: "必填", dataIndex: "required", render: (value: boolean) => (value ? "是" : "否") },
          { title: "排序", dataIndex: "sortOrder" },
          {
            title: "启用",
            render: (_value, row: MetadataField) => (
              <Switch
                checked={row.enabled}
                onChange={async (enabled) => {
                  try {
                    await api(`/api/metadata/fields/${row.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({ enabled }),
                    });
                    await load();
                  } catch (error) {
                    message.error(error instanceof Error ? error.message : "更新失败");
                  }
                }}
              />
            ),
          },
          {
            title: "操作",
            render: (_value, row: MetadataField) => (
              <Space>
                <Button
                  type="link"
                  onClick={(event) => {
                    event.stopPropagation();
                    openEditor(row);
                  }}
                >
                  编辑
                </Button>
                <Popconfirm
                  title="删除这个字段？"
                  onConfirm={async () => {
                    try {
                      await api(`/api/metadata/fields/${row.id}`, { method: "DELETE" });
                      message.success("已删除");
                      await load();
                    } catch (error) {
                      message.error(error instanceof Error ? error.message : "删除失败");
                    }
                  }}
                >
                  <Button type="link" danger>
                    删除
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      <Modal
        title={editing ? "编辑元数据" : "新建元数据"}
        open={open}
        width="min(560px, calc(100vw - 32px))"
        okText="保存"
        cancelText="取消"
        onOk={() => form.submit()}
        onCancel={() => setOpen(false)}
        destroyOnHidden
      >
        <Form
          key={editing?.id ?? "create"}
          form={form}
          layout="vertical"
          className="[&_.ant-form-item]:mb-4"
          initialValues={
            editing
              ? { ...editing, description: editing.description ?? "" }
              : blank
          }
          onFinish={async (values: Omit<MetadataField, "id" | "description"> & { description?: string }) => {
            const body = {
              ...values,
              description: values.description?.trim() || null,
              options: values.fieldType === "select" ? values.options ?? [] : [],
            };
            try {
              await api(editing ? `/api/metadata/fields/${editing.id}` : "/api/metadata/fields", {
                method: editing ? "PATCH" : "POST",
                body: JSON.stringify(body),
              });
              message.success(editing ? "已更新" : "已创建");
              setOpen(false);
              form.resetFields();
              await load();
            } catch (error) {
              message.error(error instanceof Error ? error.message : "保存失败");
            }
          }}
        >
          <div className="grid grid-cols-1 gap-x-4 md:grid-cols-2">
            <Form.Item name="target" label="适用对象" rules={[{ required: true }]}>
              <Select options={Object.entries(TARGET_LABEL).map(([value, label]) => ({ value, label }))} />
            </Form.Item>
            <Form.Item name="fieldType" label="类型" rules={[{ required: true }]}>
              <Select options={Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
            </Form.Item>
            <Form.Item
              name="code"
              label="编码"
              rules={[{ required: true, pattern: /^[A-Za-z][A-Za-z0-9_]*$/, message: "以字母开头，只能包含字母、数字和下划线" }]}
            >
              <Input placeholder="例如 color" />
            </Form.Item>
            <Form.Item name="label" label="名称" rules={[{ required: true }]}>
              <Input placeholder="例如 颜色" />
            </Form.Item>
          </div>
          {fieldType === "select" ? (
            <Form.Item name="options" label="选项" rules={[{ required: true, message: "至少填写一个选项" }]}>
              <Select mode="tags" tokenSeparators={[",", "，"]} placeholder="输入后回车，例如 国产" />
            </Form.Item>
          ) : null}
          <Form.Item name="description" label="说明">
            <Input.TextArea rows={2} maxLength={255} placeholder="选填，显示在物料详情的字段下方" />
          </Form.Item>
          <div className="grid grid-cols-1 gap-x-4 md:grid-cols-2">
            <Form.Item name="sortOrder" label="排序">
              <InputNumber min={0} style={{ width: "100%" }} />
            </Form.Item>
            <Flex gap={32} align="start" className="pb-4 [&_.ant-form-item]:mb-0">
              <Form.Item name="required" label="必填" valuePropName="checked">
                <Switch />
              </Form.Item>
              <Form.Item name="enabled" label="启用" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Flex>
          </div>
        </Form>
      </Modal>
    </>
  );
}
