import { App, Button, Flex, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Switch, Table, Tag } from "antd";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";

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

/**
 * 超级管理员维护自定义元数据字段。
 */
export function MetadataPage() {
  const { message } = App.useApp();
  const { t } = useI18n();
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
  const targetLabel = useMemo(
    () =>
      ({
        item: t("admin.metadata.target.item"),
        warehouse: t("admin.metadata.target.warehouse"),
        supplier: t("admin.metadata.target.supplier"),
      }) as Record<MetadataTarget, string>,
    [t],
  );
  const typeLabel = useMemo(
    () =>
      ({
        text: t("admin.metadata.type.text"),
        number: t("admin.metadata.type.number"),
        date: t("admin.metadata.type.date"),
        boolean: t("admin.metadata.type.boolean"),
        select: t("admin.metadata.type.select"),
      }) as Record<MetadataFieldType, string>,
    [t],
  );

  /**
   * 重新加载字段定义。
   */
  async function load() {
    try {
      setRows(await api<MetadataField[]>("/api/metadata/fields"));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("common.loadFailed"));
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
            { value: "all", label: t("admin.metadata.filterAll") },
            ...Object.entries(targetLabel).map(([value, label]) => ({ value, label })),
          ]}
        />
        <Button type="primary" onClick={() => openEditor()}>
          {t("admin.metadata.create")}
        </Button>
      </Space>
      <Table
        rowKey="id"
        scroll={{ x: "max-content" }}
        dataSource={visible}
        pagination={false}
        columns={[
          { title: t("admin.metadata.col.target"), dataIndex: "target", render: (value: MetadataTarget) => targetLabel[value] },
          { title: t("admin.metadata.col.code"), dataIndex: "code" },
          { title: t("admin.metadata.col.label"), dataIndex: "label" },
          { title: t("admin.metadata.col.type"), dataIndex: "fieldType", render: (value: MetadataFieldType) => typeLabel[value] },
          {
            title: t("admin.metadata.col.options"),
            dataIndex: "options",
            render: (value: string[]) => value.map((item) => <Tag key={item}>{item}</Tag>),
          },
          { title: t("admin.metadata.col.required"), dataIndex: "required", render: (value: boolean) => (value ? t("common.yes") : t("common.no")) },
          { title: t("admin.metadata.col.sort"), dataIndex: "sortOrder" },
          {
            title: t("admin.metadata.col.enabled"),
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
                    message.error(error instanceof Error ? error.message : t("admin.metadata.updateFailed"));
                  }
                }}
              />
            ),
          },
          {
            title: t("admin.metadata.col.actions"),
            render: (_value, row: MetadataField) => (
              <Space>
                <Button
                  type="link"
                  onClick={(event) => {
                    event.stopPropagation();
                    openEditor(row);
                  }}
                >
                  {t("common.edit")}
                </Button>
                <Popconfirm
                  title={t("admin.metadata.confirmDelete")}
                  onConfirm={async () => {
                    try {
                      await api(`/api/metadata/fields/${row.id}`, { method: "DELETE" });
                      message.success(t("admin.metadata.deleted"));
                      await load();
                    } catch (error) {
                      message.error(error instanceof Error ? error.message : t("admin.metadata.deleteFailed"));
                    }
                  }}
                >
                  <Button type="link" danger>
                    {t("common.delete")}
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      <Modal
        title={editing ? t("admin.metadata.editTitle") : t("admin.metadata.createTitle")}
        open={open}
        width="min(560px, calc(100vw - 32px))"
        okText={t("common.save")}
        cancelText={t("common.cancel")}
        onOk={() => form.submit()}
        onCancel={() => setOpen(false)}
        destroyOnHidden
      >
        <Form
          key={editing?.id ?? "create"}
          form={form}
          layout="vertical"
          className="[&_.ant-form-item]:mb-4"
          initialValues={editing ? { ...editing, description: editing.description ?? "" } : blank}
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
              message.success(editing ? t("common.updated") : t("common.created"));
              setOpen(false);
              form.resetFields();
              await load();
            } catch (error) {
              message.error(error instanceof Error ? error.message : t("common.saveFailed"));
            }
          }}
        >
          <div className="grid grid-cols-1 gap-x-4 md:grid-cols-2">
            <Form.Item name="target" label={t("admin.metadata.col.target")} rules={[{ required: true }]}>
              <Select options={Object.entries(targetLabel).map(([value, label]) => ({ value, label }))} />
            </Form.Item>
            <Form.Item name="fieldType" label={t("admin.metadata.col.type")} rules={[{ required: true }]}>
              <Select options={Object.entries(typeLabel).map(([value, label]) => ({ value, label }))} />
            </Form.Item>
            <Form.Item
              name="code"
              label={t("admin.metadata.col.code")}
              rules={[{ required: true, pattern: /^[A-Za-z][A-Za-z0-9_]*$/, message: t("admin.metadata.validation.code") }]}
            >
              <Input placeholder={t("admin.metadata.ph.code")} />
            </Form.Item>
            <Form.Item name="label" label={t("admin.metadata.col.label")} rules={[{ required: true }]}>
              <Input placeholder={t("admin.metadata.ph.label")} />
            </Form.Item>
          </div>
          {fieldType === "select" ? (
            <Form.Item name="options" label={t("admin.metadata.col.options")} rules={[{ required: true, message: t("admin.metadata.options.required") }]}>
              <Select mode="tags" tokenSeparators={[",", "，"]} placeholder={t("admin.metadata.options.ph")} />
            </Form.Item>
          ) : null}
          <Form.Item name="description" label={t("admin.metadata.description")}>
            <Input.TextArea rows={2} maxLength={255} placeholder={t("admin.metadata.descriptionPh")} />
          </Form.Item>
          <div className="grid grid-cols-1 gap-x-4 md:grid-cols-2">
            <Form.Item name="sortOrder" label={t("admin.metadata.col.sort")}>
              <InputNumber min={0} style={{ width: "100%" }} />
            </Form.Item>
            <Flex gap={32} align="start" className="pb-4 [&_.ant-form-item]:mb-0">
              <Form.Item name="required" label={t("admin.metadata.col.required")} valuePropName="checked">
                <Switch />
              </Form.Item>
              <Form.Item name="enabled" label={t("admin.metadata.col.enabled")} valuePropName="checked">
                <Switch />
              </Form.Item>
            </Flex>
          </div>
        </Form>
      </Modal>
    </>
  );
}
