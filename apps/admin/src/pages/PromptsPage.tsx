import { BlockStack, Button, Card, Form, FormLayout, Page, Text, TextField } from "@shopify/polaris";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";
import { useToast } from "../toast";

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
  const toast = useToast();
  const { t } = useI18n();
  const [rows, setRows] = useState<AiPrompt[]>([]);
  const [saving, setSaving] = useState("");

  const load = useCallback(async () => {
    try {
      setRows(await api<AiPrompt[]>("/api/ai/prompts"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.loadFailed"));
    }
  }, [t, toast]);

  useEffect(() => {
    void load();
  }, [load]);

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
      toast.success(t("admin.prompts.saved"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    } finally {
      setSaving("");
    }
  }

  return (
    <Page title={t("admin.menu.prompts")}>
      <BlockStack gap="400">
        {rows.map((row) => (
          <Card key={row.code}>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                {row.name}
              </Text>
              <PromptForm row={row} saving={saving === row.code} onSave={(values) => void save(row.code, values)} />
            </BlockStack>
          </Card>
        ))}
      </BlockStack>
    </Page>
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
  const [name, setName] = useState(props.row.name);
  const [content, setContent] = useState(props.row.content);
  const [nameError, setNameError] = useState("");
  const [contentError, setContentError] = useState("");
  const usage =
    props.row.code === "admin"
      ? t("admin.prompts.usage.admin")
      : props.row.code === "portal"
        ? t("admin.prompts.usage.portal")
        : t("admin.prompts.usage.default");

  useEffect(() => {
    setName(props.row.name);
    setContent(props.row.content);
  }, [props.row]);

  return (
    <Form
      onSubmit={() => {
        let ok = true;
        if (!name.trim()) {
          setNameError(t("admin.prompts.field.nameRequired"));
          ok = false;
        } else {
          setNameError("");
        }
        if (!content.trim()) {
          setContentError(t("admin.prompts.field.bodyRequired"));
          ok = false;
        } else {
          setContentError("");
        }
        if (!ok) return;
        props.onSave({ name: name.trim(), content: content.trim() });
      }}
    >
      <FormLayout>
        <Text as="p" tone="subdued">
          {usage}
        </Text>
        <TextField
          label={t("admin.prompts.field.name")}
          value={name}
          onChange={setName}
          maxLength={40}
          autoComplete="off"
          error={nameError || undefined}
        />
        <TextField
          label={t("admin.prompts.field.body")}
          value={content}
          onChange={setContent}
          multiline={8}
          maxLength={8000}
          autoComplete="off"
          error={contentError || undefined}
        />
        <Button submit variant="primary" loading={props.saving}>
          {t("common.save")}
        </Button>
      </FormLayout>
    </Form>
  );
}
