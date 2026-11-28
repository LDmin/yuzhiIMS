import { App, Button, Form, Input, Modal, Space, Switch, Table } from "antd";
import { useEffect, useState } from "react";
import { api } from "../api";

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
      message.error(error instanceof Error ? error.message : "加载失败");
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
      message.error(error instanceof Error ? error.message : "保存失败");
      void load();
    }
  }

  return (
    <>
      <Space style={{ marginBottom: 16 }}>
        <Button
          type="primary"
          onClick={() => setOpen(true)}
        >
          添加成员
        </Button>
      </Space>
      <Table
        rowKey="id"
        dataSource={rows}
        pagination={false}
        scroll={{ x: 760 }}
        columns={[
          { title: "姓名", dataIndex: "displayName" },
          { title: "账号", dataIndex: "username" },
          {
            title: "查询",
            dataIndex: "canQuery",
            render: (value: boolean, row) => <Switch checked={value} onChange={(checked) => void toggle(row.id, { canQuery: checked })} />,
          },
          {
            title: "入库",
            dataIndex: "canInbound",
            render: (value: boolean, row) => <Switch checked={value} onChange={(checked) => void toggle(row.id, { canInbound: checked })} />,
          },
          {
            title: "出库",
            dataIndex: "canOutbound",
            render: (value: boolean, row) => <Switch checked={value} onChange={(checked) => void toggle(row.id, { canOutbound: checked })} />,
          },
          {
            title: "启用",
            dataIndex: "enabled",
            render: (value: boolean, row) => <Switch checked={value} onChange={(checked) => void toggle(row.id, { enabled: checked })} />,
          },
        ]}
      />
      <Modal
        width="min(520px, calc(100vw - 32px))"
        title="添加成员"
        open={open}
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        destroyOnHidden
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ canQuery: true, canInbound: false, canOutbound: false }}
          onFinish={async (values: { username: string; password: string; displayName: string; canQuery: boolean; canInbound: boolean; canOutbound: boolean }) => {
            setSaving(true);
            try {
              await api("/api/users", { method: "POST", body: JSON.stringify(values) });
              setOpen(false);
              form.resetFields();
              await load();
            } catch (error) {
              message.error(error instanceof Error ? error.message : "添加失败");
            } finally {
              setSaving(false);
            }
          }}
        >
          <Form.Item label="姓名" name="displayName" rules={[{ required: true, message: "请填写姓名" }]}>
            <Input />
          </Form.Item>
          <Form.Item label="账号" name="username" rules={[{ required: true, message: "请填写账号" }]}>
            <Input />
          </Form.Item>
          <Form.Item label="密码" name="password" rules={[{ required: true, min: 6, message: "密码至少 6 位" }]}>
            <Input.Password />
          </Form.Item>
          <div className="grid grid-cols-1 sm:grid-cols-3">
            <Form.Item label="查询" name="canQuery" valuePropName="checked">
              <Switch />
            </Form.Item>
            <Form.Item label="入库" name="canInbound" valuePropName="checked">
              <Switch />
            </Form.Item>
            <Form.Item label="出库" name="canOutbound" valuePropName="checked">
              <Switch />
            </Form.Item>
          </div>
        </Form>
      </Modal>
    </>
  );
}
