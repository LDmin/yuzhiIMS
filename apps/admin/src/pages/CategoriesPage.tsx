import {
  BlockStack,
  Button,
  Card,
  EmptySearchResult,
  FormLayout,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  InlineStack,
  Modal,
  Page,
  Text,
  TextField,
  useSetIndexFiltersMode,
  type IndexFiltersProps,
} from "@shopify/polaris";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";
import { useToast } from "../toast";

interface CategoryRow {
  id: string;
  code: string;
  name: string;
  type: string;
  memberCount: number;
}

type CategorySort = "name asc" | "name desc" | "code asc" | "code desc" | "memberCount asc" | "memberCount desc";

/**
 * 商品分类（seasonal 分组）维护。
 */
export function CategoriesPage() {
  const toast = useToast();
  const { t } = useI18n();
  const [rows, setRows] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [sortSelected, setSortSelected] = useState<CategorySort[]>(["name asc"]);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);
  const [open, setOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editing, setEditing] = useState<CategoryRow | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        setRows(await api<CategoryRow[]>("/api/groups?type=seasonal"));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("common.loadFailed"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [t, toast],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const filteredRows = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const next = keyword
      ? rows.filter((row) => `${row.code} ${row.name}`.toLowerCase().includes(keyword))
      : rows;
    const [sort] = sortSelected;
    const [field, direction] = (sort ?? "name asc").split(" ") as [string, "asc" | "desc"];
    const factor = direction === "desc" ? -1 : 1;
    return [...next].sort((left, right) => {
      if (field === "memberCount") return (left.memberCount - right.memberCount) * factor;
      const a = field === "code" ? left.code : left.name;
      const b = field === "code" ? right.code : right.name;
      return a.localeCompare(b, undefined, { sensitivity: "base" }) * factor;
    });
  }, [rows, query, sortSelected]);

  const sortOptions: IndexFiltersProps["sortOptions"] = useMemo(
    () => [
      { label: t("admin.categories.col.name"), value: "name asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.categories.col.name"), value: "name desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.categories.col.code"), value: "code asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.categories.col.code"), value: "code desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.categories.col.members"), value: "memberCount asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.categories.col.members"), value: "memberCount desc", directionLabel: t("admin.items.sort.desc") },
    ],
    [t],
  );

  function openEditor(row?: CategoryRow) {
    setEditing(row ?? null);
    setCode(row?.code ?? "");
    setName(row?.name ?? "");
    setOpen(true);
  }

  async function save() {
    const trimmedCode = code.trim();
    const trimmedName = name.trim();
    if (!trimmedCode || !trimmedName) {
      toast.error(t("admin.categories.validation.required"));
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api(`/api/groups/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify({ code: trimmedCode, name: trimmedName }),
        });
        toast.success(t("common.updated"));
      } else {
        await api("/api/groups", {
          method: "POST",
          body: JSON.stringify({ code: trimmedCode, name: trimmedName, type: "seasonal" }),
        });
        toast.success(t("admin.categories.created"));
      }
      setOpen(false);
      await load(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    setSaving(true);
    try {
      await api(`/api/groups/${id}`, { method: "DELETE" });
      toast.success(t("admin.categories.deleted"));
      setDeleteId(null);
      await load(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.categories.deleteFailed"));
    } finally {
      setSaving(false);
    }
  }

  const rowMarkup = filteredRows.map((row, index) => (
    <IndexTable.Row id={row.id} key={row.id} position={index} onClick={() => openEditor(row)}>
      <IndexTable.Cell>
        <BlockStack gap="050">
          <Text as="span" variant="bodyMd" fontWeight="semibold">
            {row.name}
          </Text>
          <Text as="span" variant="bodySm" tone="subdued">
            {row.code}
          </Text>
        </BlockStack>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" alignment="end" numeric>
          {row.memberCount}
        </Text>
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
      title={t("admin.menu.categories")}
      primaryAction={{ content: t("admin.categories.create"), onAction: () => openEditor() }}
    >
      <Card padding="0">
        <IndexFilters
          queryValue={query}
          queryPlaceholder={t("admin.categories.searchPlaceholder")}
          onQueryChange={setQuery}
          onQueryClear={() => setQuery("")}
          cancelAction={{
            onAction: () => {
              setQuery("");
              setMode(IndexFiltersMode.Default);
            },
            disabled: false,
            loading: false,
          }}
          tabs={[{ id: "all", content: t("admin.list.tab.all"), badge: String(rows.length) }]}
          selected={0}
          onSelect={() => undefined}
          canCreateNewView={false}
          filters={[]}
          onClearAll={() => setQuery("")}
          mode={mode}
          setMode={setMode}
          sortOptions={sortOptions}
          sortSelected={sortSelected}
          onSort={(value) => setSortSelected(value as CategorySort[])}
          loading={loading}
        />
        <IndexTable
          resourceName={{
            singular: t("admin.categories.resource.singular"),
            plural: t("admin.categories.resource.plural"),
          }}
          itemCount={filteredRows.length}
          selectable={false}
          headings={[
            { title: t("admin.categories.col.name") },
            { title: t("admin.categories.col.members"), alignment: "end" },
            { title: t("common.actions") },
          ]}
          loading={loading}
          emptyState={
            <EmptySearchResult
              title={query.trim() ? t("admin.list.empty.title") : t("admin.categories.empty")}
              description={t("admin.list.empty.body")}
              withIllustration
            />
          }
        >
          {rowMarkup}
        </IndexTable>
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? t("admin.categories.editTitle") : t("admin.categories.createTitle")}
        primaryAction={{ content: t("common.save"), onAction: () => void save(), loading: saving }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <TextField
              label={t("admin.categories.col.code")}
              value={code}
              onChange={setCode}
              autoComplete="off"
              helpText={t("admin.categories.codeHelp")}
              disabled={Boolean(editing)}
            />
            <TextField label={t("admin.categories.col.name")} value={name} onChange={setName} autoComplete="off" />
          </FormLayout>
        </Modal.Section>
      </Modal>

      <Modal
        open={Boolean(deleteId)}
        onClose={() => setDeleteId(null)}
        title={t("admin.categories.confirmDelete")}
        primaryAction={{
          content: t("common.delete"),
          destructive: true,
          loading: saving,
          onAction: () => {
            if (deleteId) void remove(deleteId);
          },
        }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setDeleteId(null) }]}
      >
        <Modal.Section>{t("admin.categories.confirmDeleteBody")}</Modal.Section>
      </Modal>
    </Page>
  );
}
