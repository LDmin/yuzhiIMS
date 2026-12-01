import { App, Button, Form, Input, Modal, Space, Switch, Table } from "antd";
import { useEffect, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";

interface StaffMember {
  id: string;
  username: string;
  displayName: string;
  enabled: boolean;
  canQuery: boolean;
  canInbound: boolean;
  canOutbound: boolean;
}

/**
 * 管理查询员，并用开关控制查询、入库、出库和是否启用。
 */
export function UsersPage() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const [rows, setRows] = useState<StaffMember[]>([]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  /**
   * 重新加载查询员列表。
   */
  async function load() {
    try {
      setRows(await api<StaffMember[]>("/api/users"));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("common.loadFailed"));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  /**
   * 保存一个权限或启用开关。
   * @param id 查询员主键
   * @param patch 要改的开关
   */
  async function toggle(id: string, patch: Partial<StaffMember>) {
    try {
      const updated = await api<StaffMember>(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
      setRows((current) => current.map((row) => (row.id === id ? updated : row)));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("common.saveFailed"));
      void load();
    }
  }

  return (
    <>
      <Space style={{ marginBottom: 16 }}>
        <Button type="primary" onClick={() => setOpen(true)}>
          {t("admin.users.add")}
        </Button>
      </Space>
      <Table
        rowKey="id"
        dataSource={rows}
        pagination={false}
        scroll={{ x: 760 }}
        columns={[
          { title: t("admin.users.col.displayName"), dataIndex: "displayName" },
          { title: t("admin.users.col.username"), dataIndex: "username" },
          {
            title: t("admin.users.col.query"),
            dataIndex: "canQuery",
            render: (value: boolean, row) => <Switch checked={value} onChange={(checked) => void toggle(row.id, { canQuery: checked })} />,
          },
          {
            title: t("admin.users.col.inbound"),
            dataIndex: "canInbound",
            render: (value: boolean, row) => <Switch checked={value} onChange={(checked) => void toggle(row.id, { canInbound: checked })} />,
          },
          {
            title: t("admin.users.col.outbound"),
            dataIndex: "canOutbound",
            render: (value: boolean, row) => <Switch checked={value} onChange={(checked) => void toggle(row.id, { canOutbound: checked })} />,
          },
          {
            title: t("admin.users.col.enabled"),
            dataIndex: "enabled",
            render: (value: boolean, row) => <Switch checked={value} onChange={(checked) => void toggle(row.id, { enabled: checked })} />,
          },
        ]}
      />
      <Modal
        width="min(520px, calc(100vw - 32px))"
        title={t("admin.users.add")}
        open={open}
        okText={t("common.save")}
        cancelText={t("common.cancel")}
        confirmLoading={saving}
        destroyOnHidden
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ canQuery: true, canInbound: false, canOutbound: false }}
          onFinish={async (values: {
            username: string;
            password: string;
            displayName: string;
            canQuery: boolean;
            canInbound: boolean;
            canOutbound: boolean;
          }) => {
            setSaving(true);
            try {
              await api("/api/users", { method: "POST", body: JSON.stringify(values) });
              setOpen(false);
              form.resetFields();
              await load();
            } catch (error) {
              message.error(error instanceof Error ? error.message : t("admin.users.addFailed"));
            } finally {
              setSaving(false);
            }
          }}
        >
          <Form.Item label={t("admin.users.col.displayName")} name="displayName" rules={[{ required: true, message: t("admin.users.validation.displayName") }]}>
            <Input />
          </Form.Item>
          <Form.Item label={t("admin.users.col.username")} name="username" rules={[{ required: true, message: t("admin.users.validation.username") }]}>
            <Input />
          </Form.Item>
          <Form.Item label={t("common.password")} name="password" rules={[{ required: true, min: 6, message: t("admin.users.validation.password") }]}>
            <Input.Password />
          </Form.Item>
          <div className="grid grid-cols-1 sm:grid-cols-3">
            <Form.Item label={t("admin.users.col.query")} name="canQuery" valuePropName="checked">
              <Switch />
            </Form.Item>
            <Form.Item label={t("admin.users.col.inbound")} name="canInbound" valuePropName="checked">
              <Switch />
            </Form.Item>
            <Form.Item label={t("admin.users.col.outbound")} name="canOutbound" valuePropName="checked">
              <Switch />
            </Form.Item>
          </div>
        </Form>
      </Modal>
    </>
  );
}
