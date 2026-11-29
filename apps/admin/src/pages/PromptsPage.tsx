import { App, Button, Card, Form, Input, Space } from "antd";
import { useEffect, useState } from "react";
import { api } from "../api";

interface AiPrompt {
  code: string;
  name: string;
  content: string;
  updatedAt: string;
}

const USAGE: Record<string, string> = {
  admin: "后台 AI 助手使用。角色需要是管理员或超级管理员。",
  portal: "前台问库存使用。后台里不是管理员的账号也使用这段。",
};

/**
 * 超级管理员修改对话用的系统提示词。
 */
export function PromptsPage() {
  const { message } = App.useApp();
  const [rows, setRows] = useState<AiPrompt[]>([]);
  const [saving, setSaving] = useState("");

  /**
   * 读取数据库里的提示词。
   */
  async function load() {
    try {
      setRows(await api<AiPrompt[]>("/api/ai/prompts"));
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载失败");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  /**
   * 保存一段提示词。
   * @param code 提示词编号
   * @param values 名称和正文
   */
  async function save(code: string, values: { name: string; content: string }) {
    setSaving(code);
    try {
      const updated = await api<AiPrompt>(`/api/ai/prompts/${code}`, { method: "PATCH", body: JSON.stringify(values) });
      setRows((current) => current.map((row) => (row.code === code ? updated : row)));
      message.success("提示词已保存");
    } catch (error) {
      message.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving("");
    }
  }

  return (
    <Space direction="vertical" size={16} style={{ display: "flex" }}>
      {rows.map((row) => (
        <Card key={row.code} title={row.name}>
          <PromptForm row={row} saving={saving === row.code} onSave={(values) => save(row.code, values)} />
        </Card>
      ))}
    </Space>
  );
}

/**
 * 一段提示词的编辑表单。
 * @param row 当前提示词
 * @param saving 是否正在保存
 * @param onSave 提交名称和正文
 */
function PromptForm(props: { row: AiPrompt; saving: boolean; onSave: (values: { name: string; content: string }) => void }) {
  const [form] = Form.useForm<{ name: string; content: string }>();

  useEffect(() => {
    form.setFieldsValue({ name: props.row.name, content: props.row.content });
  }, [props.row, form]);

  return (
    <Form form={form} layout="vertical" onFinish={props.onSave}>
      <p className="mb-4 text-sm text-[#5c675f]">{USAGE[props.row.code] ?? "对话时作为系统提示发给模型。"}</p>
      <Form.Item name="name" label="名称" rules={[{ required: true, message: "请填写名称" }]}>
        <Input maxLength={40} />
      </Form.Item>
      <Form.Item name="content" label="提示词" rules={[{ required: true, message: "请填写提示词" }]}>
        <Input.TextArea rows={8} maxLength={8000} />
      </Form.Item>
      <Button type="primary" htmlType="submit" loading={props.saving}>
        保存
      </Button>
    </Form>
  );
}
