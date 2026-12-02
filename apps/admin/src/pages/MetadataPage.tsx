import {
  Badge,
  BlockStack,
  Button,
  Card,
  Checkbox,
  ChoiceList,
  EmptySearchResult,
  FormLayout,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  InlineStack,
  Modal,
  Page,
  Select,
  Text,
  TextField,
  useSetIndexFiltersMode,
  type IndexFiltersProps,
  type TabProps,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { queryKeys } from "../services/keys";
import {
  createMetadataField,
  deleteMetadataField,
  listMetadataFields,
  updateMetadataField,
  type MetadataField,
  type MetadataFieldInput,
  type MetadataFieldType,
  type MetadataTarget,
} from "../services/metadata";
import { useToast } from "../toast";

type FieldSort = "label asc" | "label desc" | "code asc" | "code desc" | "sortOrder asc" | "sortOrder desc";

interface FieldForm {
  target: MetadataTarget;
  fieldType: MetadataFieldType;
  code: string;
  label: string;
  optionsText: string;
  description: string;
  sortOrder: string;
  required: boolean;
  enabled: boolean;
}

const blankForm = (): FieldForm => ({
  target: "item",
  fieldType: "text",
  code: "",
  label: "",
  optionsText: "",
  description: "",
  sortOrder: "0",
  required: false,
  enabled: true,
});

/**
 * 超级管理员维护自定义元数据字段。
 */
export function MetadataPage() {
  const toast = useToast();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const fieldsQuery = useQuery({ queryKey: queryKeys.metadata, queryFn: listMetadataFields });
  useLoadError(fieldsQuery.error, fieldsQuery.errorUpdatedAt, t("common.loadFailed"));
  const rows = fieldsQuery.data ?? [];
  const loading = fieldsQuery.isLoading;
  const [query, setQuery] = useState("");
  const [selectedTab, setSelectedTab] = useState(0);
  const [typeFilter, setTypeFilter] = useState<string[]>([]);
  const [sortSelected, setSortSelected] = useState<FieldSort[]>(["sortOrder asc"]);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);
  const [open, setOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editing, setEditing] = useState<MetadataField | null>(null);
  const [form, setForm] = useState<FieldForm>(blankForm);
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.metadata });
  const saveMutation = useMutation({
    mutationFn: (input: { id?: string; body: MetadataFieldInput }) =>
      input.id ? updateMetadataField(input.id, input.body) : createMetadataField(input.body),
    onSuccess: refresh,
  });
  const deleteMutation = useMutation({ mutationFn: deleteMetadataField, onSuccess: refresh });
  const toggleMutation = useMutation({
    mutationFn: (input: { id: string; enabled: boolean }) => updateMetadataField(input.id, { enabled: input.enabled }),
    onSuccess: refresh,
  });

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

  const tabs: TabProps[] = useMemo(
    () => [
      { id: "all", content: t("admin.metadata.filterAll"), badge: String(rows.length) },
      {
        id: "item",
        content: targetLabel.item,
        badge: String(rows.filter((row) => row.target === "item").length),
      },
      {
        id: "warehouse",
        content: targetLabel.warehouse,
        badge: String(rows.filter((row) => row.target === "warehouse").length),
      },
      {
        id: "supplier",
        content: targetLabel.supplier,
        badge: String(rows.filter((row) => row.target === "supplier").length),
      },
    ],
    [rows, t, targetLabel],
  );

  const filteredRows = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const target = (["item", "warehouse", "supplier"] as const)[selectedTab - 1];
    let next = target ? rows.filter((row) => row.target === target) : rows;
    if (typeFilter.length) next = next.filter((row) => typeFilter.includes(row.fieldType));
    if (keyword) {
      next = next.filter((row) =>
        [row.code, row.label, row.description ?? "", ...row.options].some((part) => part.toLowerCase().includes(keyword)),
      );
    }
    const [sort] = sortSelected;
    const [field, direction] = (sort ?? "sortOrder asc").split(" ") as [string, "asc" | "desc"];
    const factor = direction === "desc" ? -1 : 1;
    return [...next].sort((left, right) => {
      if (field === "sortOrder") return (left.sortOrder - right.sortOrder) * factor;
      const a = field === "code" ? left.code : left.label;
      const b = field === "code" ? right.code : right.label;
      return a.localeCompare(b, undefined, { sensitivity: "base" }) * factor;
    });
  }, [rows, selectedTab, typeFilter, query, sortSelected]);

  const sortOptions: IndexFiltersProps["sortOptions"] = useMemo(
    () => [
      { label: t("admin.metadata.col.label"), value: "label asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.metadata.col.label"), value: "label desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.metadata.col.code"), value: "code asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.metadata.col.code"), value: "code desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.metadata.col.sort"), value: "sortOrder asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.metadata.col.sort"), value: "sortOrder desc", directionLabel: t("admin.items.sort.desc") },
    ],
    [t],
  );

  const filters: IndexFiltersProps["filters"] = [
    {
      key: "type",
      label: t("admin.metadata.col.type"),
      filter: (
        <ChoiceList
          title={t("admin.metadata.col.type")}
          titleHidden
          choices={Object.entries(typeLabel).map(([value, label]) => ({ value, label }))}
          selected={typeFilter}
          onChange={setTypeFilter}
          allowMultiple
        />
      ),
      shortcut: true,
    },
  ];

  const appliedFilters: IndexFiltersProps["appliedFilters"] = [];
  if (typeFilter.length) {
    appliedFilters.push({
      key: "type",
      label: t("admin.metadata.filter.type", { value: typeFilter.map((value) => typeLabel[value as MetadataFieldType]).join(", ") }),
      onRemove: () => setTypeFilter([]),
    });
  }

  function openEditor(row?: MetadataField) {
    setEditing(row ?? null);
    if (row) {
      setForm({
        target: row.target,
        fieldType: row.fieldType,
        code: row.code,
        label: row.label,
        optionsText: row.options.join(","),
        description: row.description ?? "",
        sortOrder: String(row.sortOrder),
        required: row.required,
        enabled: row.enabled,
      });
    } else {
      setForm(blankForm());
    }
    setOpen(true);
  }

  function patchForm(change: Partial<FieldForm>) {
    setForm((current) => ({ ...current, ...change }));
  }

  async function saveField() {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(form.code)) {
      toast.error(t("admin.metadata.validation.code"));
      return;
    }
    if (!form.label.trim()) {
      toast.error(t("admin.metadata.col.label"));
      return;
    }
    const options =
      form.fieldType === "select"
        ? form.optionsText
            .split(/[,，]/)
            .map((item) => item.trim())
            .filter(Boolean)
        : [];
    if (form.fieldType === "select" && options.length === 0) {
      toast.error(t("admin.metadata.options.required"));
      return;
    }
    const body = {
      target: form.target,
      fieldType: form.fieldType,
      code: form.code,
      label: form.label.trim(),
      description: form.description.trim() || null,
      options,
      sortOrder: Number(form.sortOrder) || 0,
      required: form.required,
      enabled: form.enabled,
    };
    try {
      await saveMutation.mutateAsync({ id: editing?.id, body });
      toast.success(editing ? t("common.updated") : t("common.created"));
      setOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  async function confirmDelete() {
    if (!deleteId) return;
    try {
      await deleteMutation.mutateAsync(deleteId);
      toast.success(t("admin.metadata.deleted"));
      setDeleteId(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.metadata.deleteFailed"));
    }
  }

  const rowMarkup = filteredRows.map((row, index) => (
    <IndexTable.Row id={row.id} key={row.id} position={index} onClick={() => openEditor(row)}>
      <IndexTable.Cell>{targetLabel[row.target]}</IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" variant="bodyMd">
          {row.code}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <BlockStack gap="050">
          <Text as="span" variant="bodyMd" fontWeight="semibold">
            {row.label}
          </Text>
          {row.description ? (
            <Text as="span" variant="bodySm" tone="subdued">
              {row.description}
            </Text>
          ) : null}
        </BlockStack>
      </IndexTable.Cell>
      <IndexTable.Cell>{typeLabel[row.fieldType]}</IndexTable.Cell>
      <IndexTable.Cell>
        <InlineStack gap="100">
          {row.options.map((item) => (
            <Badge key={item}>{item}</Badge>
          ))}
        </InlineStack>
      </IndexTable.Cell>
      <IndexTable.Cell>{row.required ? t("common.yes") : t("common.no")}</IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" alignment="end" numeric>
          {row.sortOrder}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <div onClick={(event) => event.stopPropagation()}>
          <Checkbox
            label={t("admin.metadata.col.enabled")}
            labelHidden
            checked={row.enabled}
            onChange={async (enabled) => {
              try {
                await toggleMutation.mutateAsync({ id: row.id, enabled });
              } catch (error) {
                toast.error(error instanceof Error ? error.message : t("admin.metadata.updateFailed"));
              }
            }}
          />
        </div>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <div onClick={(event) => event.stopPropagation()}>
          <InlineStack gap="200">
            <Button variant="plain" onClick={() => openEditor(row)}>
              {t("common.edit")}
            </Button>
            <Button variant="plain" tone="critical" onClick={() => setDeleteId(row.id)}>
              {t("common.delete")}
            </Button>
          </InlineStack>
        </div>
      </IndexTable.Cell>
    </IndexTable.Row>
  ));

  return (
    <Page
      fullWidth
      title={t("admin.menu.metadata")}
      primaryAction={{ content: t("admin.metadata.create"), onAction: () => openEditor() }}
    >
      <Card padding="0">
        <IndexFilters
          queryValue={query}
          queryPlaceholder={t("admin.metadata.searchPlaceholder")}
          onQueryChange={setQuery}
          onQueryClear={() => setQuery("")}
          cancelAction={{
            onAction: () => {
              setQuery("");
              setTypeFilter([]);
              setMode(IndexFiltersMode.Default);
            },
            disabled: false,
            loading: false,
          }}
          tabs={tabs}
          selected={selectedTab}
          onSelect={setSelectedTab}
          canCreateNewView={false}
          filters={filters}
          appliedFilters={appliedFilters}
          onClearAll={() => setTypeFilter([])}
          mode={mode}
          setMode={setMode}
          sortOptions={sortOptions}
          sortSelected={sortSelected}
          onSort={(value) => setSortSelected(value as FieldSort[])}
          loading={loading}
        />
        <IndexTable
          resourceName={{
            singular: t("admin.metadata.resource.singular"),
            plural: t("admin.metadata.resource.plural"),
          }}
          itemCount={filteredRows.length}
          selectable={false}
          headings={[
            { title: t("admin.metadata.col.target") },
            { title: t("admin.metadata.col.code") },
            { title: t("admin.metadata.col.label") },
            { title: t("admin.metadata.col.type") },
            { title: t("admin.metadata.col.options") },
            { title: t("admin.metadata.col.required") },
            { title: t("admin.metadata.col.sort"), alignment: "end" },
            { title: t("admin.metadata.col.enabled") },
            { title: t("admin.metadata.col.actions") },
          ]}
          loading={loading}
          emptyState={
            <EmptySearchResult title={t("admin.list.empty.title")} description={t("admin.list.empty.body")} withIllustration />
          }
        >
          {rowMarkup}
        </IndexTable>
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? t("admin.metadata.editTitle") : t("admin.metadata.createTitle")}
        primaryAction={{ content: t("common.save"), onAction: () => void saveField(), loading: saveMutation.isPending }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <FormLayout.Group>
              <Select
                label={t("admin.metadata.col.target")}
                options={Object.entries(targetLabel).map(([value, label]) => ({ value, label }))}
                value={form.target}
                onChange={(value) => patchForm({ target: value as MetadataTarget })}
              />
              <Select
                label={t("admin.metadata.col.type")}
                options={Object.entries(typeLabel).map(([value, label]) => ({ value, label }))}
                value={form.fieldType}
                onChange={(value) => patchForm({ fieldType: value as MetadataFieldType })}
              />
            </FormLayout.Group>
            <FormLayout.Group>
              <TextField
                label={t("admin.metadata.col.code")}
                value={form.code}
                onChange={(value) => patchForm({ code: value })}
                placeholder={t("admin.metadata.ph.code")}
                autoComplete="off"
              />
              <TextField
                label={t("admin.metadata.col.label")}
                value={form.label}
                onChange={(value) => patchForm({ label: value })}
                placeholder={t("admin.metadata.ph.label")}
                autoComplete="off"
              />
            </FormLayout.Group>
            {form.fieldType === "select" ? (
              <TextField
                label={t("admin.metadata.col.options")}
                value={form.optionsText}
                onChange={(value) => patchForm({ optionsText: value })}
                placeholder={t("admin.metadata.options.ph")}
                helpText={t("admin.metadata.options.ph")}
                autoComplete="off"
              />
            ) : null}
            <TextField
              label={t("admin.metadata.description")}
              value={form.description}
              onChange={(value) => patchForm({ description: value })}
              multiline={2}
              maxLength={255}
              placeholder={t("admin.metadata.descriptionPh")}
              autoComplete="off"
            />
            <TextField
              label={t("admin.metadata.col.sort")}
              type="number"
              value={form.sortOrder}
              onChange={(value) => patchForm({ sortOrder: value })}
              autoComplete="off"
            />
            <InlineStack gap="400">
              <Checkbox
                label={t("admin.metadata.col.required")}
                checked={form.required}
                onChange={(checked) => patchForm({ required: checked })}
              />
              <Checkbox
                label={t("admin.metadata.col.enabled")}
                checked={form.enabled}
                onChange={(checked) => patchForm({ enabled: checked })}
              />
            </InlineStack>
          </FormLayout>
        </Modal.Section>
      </Modal>

      <Modal
        open={Boolean(deleteId)}
        onClose={() => setDeleteId(null)}
        title={t("admin.metadata.confirmDelete")}
        primaryAction={{ content: t("common.delete"), destructive: true, onAction: () => void confirmDelete() }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setDeleteId(null) }]}
      >
        <Modal.Section>{t("admin.metadata.confirmDelete")}</Modal.Section>
      </Modal>
    </Page>
  );
}
