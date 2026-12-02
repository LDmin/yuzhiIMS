import {
  Badge,
  Card,
  ChoiceList,
  EmptySearchResult,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  Text,
  useSetIndexFiltersMode,
  type IndexFiltersProps,
  type TabProps,
} from "@shopify/polaris";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, qty } from "../api";
import { useI18n } from "../i18n";
import { useToast } from "../toast";

interface ItemRow {
  id: string;
  sku: string;
  name: string;
  abcClass: string;
  onHand: number;
  available: number;
  inTransit: number;
  belowReorder: boolean;
  snapshot: { reorderPoint: number; safetyStock: number } | null;
}

type SortKey = "name asc" | "name desc" | "sku asc" | "sku desc" | "onHand asc" | "onHand desc" | "available asc" | "available desc";

/**
 * 按 SKU 或名称查询库存。
 */
export function SearchPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { t } = useI18n();
  const [rows, setRows] = useState<ItemRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selectedTab, setSelectedTab] = useState(0);
  const [abcFilter, setAbcFilter] = useState<string[]>([]);
  const [sortSelected, setSortSelected] = useState<SortKey[]>(["name asc"]);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);

  const load = useCallback(
    async (q = "") => {
      setLoading(true);
      try {
        setRows(await api<ItemRow[]>(`/api/items${q ? `?q=${encodeURIComponent(q)}` : ""}`));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("web.search.failed"));
      } finally {
        setLoading(false);
      }
    },
    [t, toast],
  );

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
    if (abcFilter.length) next = next.filter((row) => abcFilter.includes(row.abcClass));
    const [sort] = sortSelected;
    const [field, direction] = (sort ?? "name asc").split(" ") as [string, "asc" | "desc"];
    const factor = direction === "desc" ? -1 : 1;
    return [...next].sort((left, right) => {
      if (field === "onHand" || field === "available") return (left[field] - right[field]) * factor;
      const a = String(left[field as "name" | "sku"] ?? "");
      const b = String(right[field as "name" | "sku"] ?? "");
      return a.localeCompare(b, undefined, { sensitivity: "base" }) * factor;
    });
  }, [rows, selectedTab, abcFilter, sortSelected]);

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
  if (abcFilter.length) {
    appliedFilters.push({
      key: "abc",
      label: t("admin.items.filter.abc", { value: abcFilter.join(", ") }),
      onRemove: () => setAbcFilter([]),
    });
  }

  const rowMarkup = filteredRows.map((row, index) => (
    <IndexTable.Row id={row.id} key={row.id} position={index} onClick={() => navigate(`/items/${row.id}`)}>
      <IndexTable.Cell>
        <Text as="span" variant="bodyMd" fontWeight="semibold">
          {row.name}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>{row.sku}</IndexTable.Cell>
      <IndexTable.Cell>{row.abcClass}</IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" alignment="end" numeric>
          {qty(row.onHand)}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" alignment="end" numeric>
          {qty(row.available)}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" alignment="end" numeric>
          {qty(row.inTransit)}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" alignment="end" numeric>
          {qty(row.snapshot?.reorderPoint)}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        {row.belowReorder ? (
          <Badge tone="warning">{t("common.status.reorder")}</Badge>
        ) : (
          <Badge tone="success">{t("common.status.available")}</Badge>
        )}
      </IndexTable.Cell>
    </IndexTable.Row>
  ));

  return (
    <Card padding="0">
      <IndexFilters
        queryValue={query}
        queryPlaceholder={t("web.search.placeholder")}
        onQueryChange={setQuery}
        onQueryClear={() => setQuery("")}
        cancelAction={{
          onAction: () => {
            setQuery("");
            setAbcFilter([]);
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
        onClearAll={() => setAbcFilter([])}
        mode={mode}
        setMode={setMode}
        sortOptions={sortOptions}
        sortSelected={sortSelected}
        onSort={(value) => setSortSelected(value as SortKey[])}
        loading={loading}
      />
      <IndexTable
        resourceName={{
          singular: t("admin.items.resource.singular"),
          plural: t("admin.items.resource.plural"),
        }}
        itemCount={filteredRows.length}
        selectable={false}
        headings={[
          { title: t("common.col.name") },
          { title: t("common.col.sku") },
          { title: t("common.col.abc") },
          { title: t("common.col.onHand"), alignment: "end" },
          { title: t("common.col.available"), alignment: "end" },
          { title: t("common.col.inTransit"), alignment: "end" },
          { title: t("common.col.reorderPoint"), alignment: "end" },
          { title: t("common.col.status") },
        ]}
        loading={loading}
        emptyState={
          <EmptySearchResult title={t("admin.items.empty.title")} description={t("admin.items.empty.body")} withIllustration />
        }
      >
        {rowMarkup}
      </IndexTable>
    </Card>
  );
}
