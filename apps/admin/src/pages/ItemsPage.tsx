import { isAdminRole } from "@yuzhi/shared";
import {
  Badge,
  BlockStack,
  Card,
  ChoiceList,
  EmptySearchResult,
  FormLayout,
  IndexFilters,
  IndexTable,
  InlineStack,
  Modal,
  Page,
  Select,
  Text,
  TextField,
  Thumbnail,
  useIndexResourceState,
  useSetIndexFiltersMode,
  IndexFiltersMode,
  type IndexFiltersProps,
  type TabProps,
} from "@shopify/polaris";
import { ImageIcon } from "@shopify/polaris-icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, currentUser, qty } from "../api";
import { useI18n } from "../i18n";
import { useToast } from "../toast";

interface ItemRow {
  id: string;
  sku: string;
  name: string;
  abcClass: "A" | "B" | "C";
  unitCost: number;
  onHand: number;
  allocated: number;
  available: number;
  inTransit: number;
  belowReorder: boolean;
  category: { id: string; code: string; name: string } | null;
  images: Array<{ id: string; url: string }>;
  snapshot: { reorderPoint: number; eoq: number } | null;
}

interface CategoryOption {
  id: string;
  code: string;
  name: string;
}

type SortKey = "name asc" | "name desc" | "sku asc" | "sku desc" | "onHand asc" | "onHand desc" | "available asc" | "available desc";

/**
 * Shopify 库存列表式物料页：IndexFilters + IndexTable（缩略图、筛选徽章、右对齐数量）。
 */
export function ItemsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { t } = useI18n();
  const admin = isAdminRole(currentUser()?.role ?? "viewer");

  const [rows, setRows] = useState<ItemRow[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selectedTab, setSelectedTab] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [abcFilter, setAbcFilter] = useState<string[]>([]);
  const [sortSelected, setSortSelected] = useState<SortKey[]>(["name asc"]);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);

  const [open, setOpen] = useState(false);
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [abcClass, setAbcClass] = useState("B");
  const [unitCost, setUnitCost] = useState("10");
  const [categoryGroupId, setCategoryGroupId] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    async (q = "") => {
      setLoading(true);
      try {
        setRows(await api<ItemRow[]>(`/api/items${q ? `?q=${encodeURIComponent(q)}` : ""}`));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("common.loadFailed"));
      } finally {
        setLoading(false);
      }
    },
    [t, toast],
  );

  const loadCategories = useCallback(async () => {
    try {
      setCategories(await api<CategoryOption[]>("/api/groups?type=seasonal"));
    } catch {
      setCategories([]);
    }
  }, []);

  useEffect(() => {
    void load("");
    void loadCategories();
  }, [load, loadCategories]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void load(query.trim());
    }, 250);
    return () => window.clearTimeout(handle);
  }, [query, load]);

  const tabs: TabProps[] = useMemo(
    () => [
      { id: "all", content: t("admin.items.tab.all"), badge: String(rows.length) },
      {
        id: "low",
        content: t("admin.dashboard.health.low"),
        badge: String(rows.filter((row) => row.belowReorder).length),
      },
      {
        id: "zero",
        content: t("admin.dashboard.health.zero"),
        badge: String(rows.filter((row) => row.onHand <= 0).length),
      },
    ],
    [rows, t],
  );

  const filteredRows = useMemo(() => {
    let next = rows;
    if (selectedTab === 1) next = next.filter((row) => row.belowReorder);
    if (selectedTab === 2) next = next.filter((row) => row.onHand <= 0);
    if (categoryFilter.length) {
      next = next.filter((row) => row.category && categoryFilter.includes(row.category.id));
    }
    if (abcFilter.length) {
      next = next.filter((row) => abcFilter.includes(row.abcClass));
    }

    const [sort] = sortSelected;
    const [field, direction] = (sort ?? "name asc").split(" ") as [string, "asc" | "desc"];
    const factor = direction === "desc" ? -1 : 1;
    return [...next].sort((left, right) => {
      if (field === "onHand" || field === "available") {
        return (left[field] - right[field]) * factor;
      }
      const a = String(left[field as "name" | "sku"] ?? "");
      const b = String(right[field as "name" | "sku"] ?? "");
      return a.localeCompare(b, undefined, { sensitivity: "base" }) * factor;
    });
  }, [rows, selectedTab, categoryFilter, abcFilter, sortSelected]);

  const { selectedResources, allResourcesSelected, handleSelectionChange, clearSelection } =
    useIndexResourceState(filteredRows as unknown as Array<{ [key: string]: unknown }>, {
      resourceIDResolver: (resource) => String(resource.id),
    });

  const sortOptions: IndexFiltersProps["sortOptions"] = useMemo(
    () => [
      { label: t("common.col.name"), value: "name asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("common.col.name"), value: "name desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("common.col.sku"), value: "sku asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("common.col.sku"), value: "sku desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("common.col.onHand"), value: "onHand asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("common.col.onHand"), value: "onHand desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("common.col.available"), value: "available asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("common.col.available"), value: "available desc", directionLabel: t("admin.items.sort.desc") },
    ],
    [t],
  );

  const filters: IndexFiltersProps["filters"] = [
    {
      key: "category",
      label: t("admin.items.category"),
      filter: (
        <ChoiceList
          title={t("admin.items.category")}
          titleHidden
          choices={categories.map((row) => ({ label: row.name, value: row.id }))}
          selected={categoryFilter}
          onChange={setCategoryFilter}
          allowMultiple
        />
      ),
      shortcut: true,
    },
    {
      key: "abc",
      label: t("common.col.abc"),
      filter: (
        <ChoiceList
          title={t("common.col.abc")}
          titleHidden
          choices={["A", "B", "C"].map((value) => ({ label: value, value }))}
          selected={abcFilter}
          onChange={setAbcFilter}
          allowMultiple
        />
      ),
      shortcut: true,
    },
  ];

  const appliedFilters: IndexFiltersProps["appliedFilters"] = [];
  if (categoryFilter.length) {
    const labels = categories.filter((row) => categoryFilter.includes(row.id)).map((row) => row.name);
    appliedFilters.push({
      key: "category",
      label: t("admin.items.filter.category", { value: labels.join(", ") }),
      onRemove: () => setCategoryFilter([]),
    });
  }
  if (abcFilter.length) {
    appliedFilters.push({
      key: "abc",
      label: t("admin.items.filter.abc", { value: abcFilter.join(", ") }),
      onRemove: () => setAbcFilter([]),
    });
  }

  const resourceName = {
    singular: t("admin.items.resource.singular"),
    plural: t("admin.items.resource.plural"),
  };

  const emptyState = (
    <EmptySearchResult title={t("admin.items.empty.title")} description={t("admin.items.empty.body")} withIllustration />
  );

  async function createItem() {
    setSaving(true);
    try {
      const created = await api<ItemRow>("/api/items", {
        method: "POST",
        body: JSON.stringify({
          sku,
          name,
          abcClass,
          unitCost: Number(unitCost),
          ...(categoryGroupId ? { categoryGroupId } : {}),
        }),
      });
      toast.success(t("admin.items.createSuccess"));
      setOpen(false);
      setSku("");
      setName("");
      setAbcClass("B");
      setUnitCost("10");
      setCategoryGroupId("");
      navigate(`/items/${created.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.items.createFailed"));
    } finally {
      setSaving(false);
    }
  }

  const rowMarkup = filteredRows.map((row, index) => {
    const thumb = row.images[0]?.url;
    return (
      <IndexTable.Row
        id={row.id}
        key={row.id}
        position={index}
        selected={selectedResources.includes(row.id)}
        onClick={() => navigate(`/items/${row.id}`)}
      >
        <IndexTable.Cell>
          <InlineStack gap="300" blockAlign="center" wrap={false}>
            <Thumbnail source={thumb || ImageIcon} alt={row.name} size="small" />
            <BlockStack gap="050">
              <Text as="span" variant="bodyMd" fontWeight="semibold">
                {row.name}
              </Text>
              <Text as="span" variant="bodySm" tone="subdued">
                {row.category?.name ?? t("admin.items.categoryNone")}
              </Text>
            </BlockStack>
          </InlineStack>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text as="span" variant="bodyMd">
            {row.sku}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text as="span" alignment="end" numeric>
            {qty(row.allocated)}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text as="span" alignment="end" numeric>
            {qty(row.available)}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text as="span" alignment="end" numeric>
            {qty(row.onHand)}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text as="span" alignment="end" numeric>
            {qty(row.inTransit)}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          {row.belowReorder ? (
            <Badge tone="warning">{t("common.status.belowReorder")}</Badge>
          ) : (
            <Badge tone="success">{t("admin.items.status.ok")}</Badge>
          )}
        </IndexTable.Cell>
      </IndexTable.Row>
    );
  });

  return (
    <Page
      fullWidth
      title={t("admin.menu.items")}
      primaryAction={
        admin
          ? {
              content: t("admin.items.create"),
              onAction: () => {
                void loadCategories();
                setOpen(true);
              },
            }
          : undefined
      }
    >
      <Card padding="0">
        <IndexFilters
          queryValue={query}
          queryPlaceholder={t("admin.items.searchPlaceholder")}
          onQueryChange={setQuery}
          onQueryClear={() => setQuery("")}
          cancelAction={{
            onAction: () => {
              setQuery("");
              setCategoryFilter([]);
              setAbcFilter([]);
              setMode(IndexFiltersMode.Default);
            },
            disabled: false,
            loading: false,
          }}
          tabs={tabs}
          selected={selectedTab}
          onSelect={(index) => {
            setSelectedTab(index);
            clearSelection();
          }}
          canCreateNewView={false}
          filters={filters}
          appliedFilters={appliedFilters}
          onClearAll={() => {
            setCategoryFilter([]);
            setAbcFilter([]);
          }}
          mode={mode}
          setMode={setMode}
          sortOptions={sortOptions}
          sortSelected={sortSelected}
          onSort={(value) => setSortSelected(value as SortKey[])}
          loading={loading}
        />
        <IndexTable
          resourceName={resourceName}
          itemCount={filteredRows.length}
          selectedItemsCount={allResourcesSelected ? "All" : selectedResources.length}
          onSelectionChange={handleSelectionChange}
          headings={[
            { title: t("admin.items.col.product") },
            { title: t("common.col.sku") },
            {
              title: t("common.col.allocated"),
              alignment: "end",
              tooltipContent: t("admin.items.hint.allocated"),
            },
            {
              title: t("common.col.available"),
              alignment: "end",
              tooltipContent: t("admin.items.hint.available"),
            },
            {
              title: t("common.col.onHand"),
              alignment: "end",
              tooltipContent: t("admin.items.hint.onHand"),
            },
            {
              title: t("common.col.inTransit"),
              alignment: "end",
              tooltipContent: t("admin.items.hint.inTransit"),
            },
            { title: t("common.col.status") },
          ]}
          loading={loading}
          emptyState={emptyState}
          promotedBulkActions={
            selectedResources.length
              ? [
                  {
                    content: t("admin.items.bulk.open"),
                    onAction: () => {
                      const first = selectedResources[0];
                      if (first) navigate(`/items/${first}`);
                    },
                  },
                ]
              : undefined
          }
        >
          {rowMarkup}
        </IndexTable>
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("admin.items.createTitle")}
        primaryAction={{ content: t("common.save"), onAction: () => void createItem(), loading: saving }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <TextField label={t("common.col.sku")} value={sku} onChange={setSku} autoComplete="off" />
            <TextField label={t("common.col.name")} value={name} onChange={setName} autoComplete="off" />
            <Select
              label={t("admin.items.category")}
              options={[
                { label: t("admin.items.categoryNone"), value: "" },
                ...categories.map((row) => ({ label: `${row.name} (${row.code})`, value: row.id })),
              ]}
              value={categoryGroupId}
              onChange={setCategoryGroupId}
            />
            <Select
              label={t("common.col.abc")}
              options={["A", "B", "C"].map((value) => ({ value, label: value }))}
              value={abcClass}
              onChange={setAbcClass}
            />
            <TextField
              label={t("admin.items.unitCost")}
              type="number"
              value={unitCost}
              onChange={setUnitCost}
              autoComplete="off"
            />
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
