import { App, Button, Card, Form, Input, Space } from "antd";
import { useEffect, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";

interface AiPrompt {
  code: string;
  name: string;
  content: string;
  updatedAt: string;
}

/**
 * 超级管理员修改对话用的系统提示词。
 */
export function PromptsPage() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const [rows, setRows] = useState<AiPrompt[]>([]);
  const [saving, setSaving] = useState("");

  /**
   * 读取数据库里的提示词。
   */
  async function load() {
    try {
      setRows(await api<AiPrompt[]>("/api/ai/prompts"));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("common.loadFailed"));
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
      message.success(t("admin.prompts.saved"));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("common.saveFailed"));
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
  const { t } = useI18n();
  const [form] = Form.useForm<{ name: string; content: string }>();
  const usage =
    props.row.code === "admin"
      ? t("admin.prompts.usage.admin")
      : props.row.code === "portal"
        ? t("admin.prompts.usage.portal")
        : t("admin.prompts.usage.default");

  useEffect(() => {
    form.setFieldsValue({ name: props.row.name, content: props.row.content });
  }, [props.row, form]);

  return (
    <Form form={form} layout="vertical" onFinish={props.onSave}>
      <p className="mb-4 text-sm text-[#5c675f]">{usage}</p>
      <Form.Item name="name" label={t("admin.prompts.field.name")} rules={[{ required: true, message: t("admin.prompts.field.nameRequired") }]}>
        <Input maxLength={40} />
      </Form.Item>
      <Form.Item name="content" label={t("admin.prompts.field.body")} rules={[{ required: true, message: t("admin.prompts.field.bodyRequired") }]}>
        <Input.TextArea rows={8} maxLength={8000} />
      </Form.Item>
      <Button type="primary" htmlType="submit" loading={props.saving}>
        {t("common.save")}
      </Button>
    </Form>
  );
}
