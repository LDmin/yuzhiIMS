import {
  Badge,
  BlockStack,
  Box,
  Button,
  Card,
  ChoiceList,
  EmptySearchResult,
  FormLayout,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  InlineStack,
  Page,
  Pagination,
  Select,
  Text,
  TextField,
  useSetIndexFiltersMode,
  type IndexFiltersProps,
  type TabProps,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { currentUser, qty } from "../api";
import { LocationCascadePicker } from "../components/LocationCascadePicker";
import { OrderLinesPreview } from "../components/OrderLinesPreview";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { listDocuments, postDocument, type DocumentRow } from "../services/inventory";
import { listItems } from "../services/items";
import { listWarehouseLocations, listWarehouses } from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type DocSort = "createdAt desc" | "createdAt asc" | "docNo asc" | "docNo desc";

const PAGE_SIZE = 50;

/**
 * 手工办理入库、出库和库存调整。
 */
export function DocumentsPage() {
  const toast = useToast();
  const { t } = useI18n();
  const [searchParams] = useSearchParams();
  const user = currentUser();
  const admin = Boolean(user?.canManageOrg);
  const typeOptions = [
    ...(admin || user?.canInbound ? [{ value: "inbound", label: t("common.docType.inbound") }] : []),
    ...(admin || user?.canOutbound ? [{ value: "outbound", label: t("common.docType.outbound") }] : []),
    ...(admin || user?.canAdjust ? [{ value: "adjust", label: t("common.docType.adjust") }] : []),
  ];
  const queryClient = useQueryClient();
  const itemsQuery = useQuery({
    queryKey: queryKeys.items.list({ flat: true }),
    queryFn: async () => (await listItems({ flat: true })).items,
  });
  const documentsQuery = useQuery({ queryKey: queryKeys.documents, queryFn: listDocuments });
  const warehousesQuery = useQuery({ queryKey: queryKeys.warehouses, queryFn: listWarehouses });
  useLoadError(
    itemsQuery.error ?? documentsQuery.error ?? warehousesQuery.error,
    itemsQuery.errorUpdatedAt || documentsQuery.errorUpdatedAt || warehousesQuery.errorUpdatedAt,
    t("common.loadFailed"),
  );
  const items = itemsQuery.data ?? [];
  const rows = documentsQuery.data ?? [];
  const loading = documentsQuery.isLoading;
  const [query, setQuery] = useState("");
  const [selectedTab, setSelectedTab] = useState(0);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const type = searchParams.get("type");
    if (type === "inbound") setSelectedTab(1);
    else if (type === "outbound") setSelectedTab(2);
    else if (type === "adjust") setSelectedTab(3);
  }, [searchParams]);
  const [sourceFilter, setSourceFilter] = useState<string[]>([]);
  const [sortSelected, setSortSelected] = useState<DocSort[]>(["createdAt desc"]);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);
  const [type, setType] = useState(typeOptions[0]?.value ?? "inbound");
  const [warehouseCode, setWarehouseCode] = useState("WH-MAIN");
  const [locationId, setLocationId] = useState("");
  const [sku, setSku] = useState("");
  const [qtyValue, setQtyValue] = useState("1");
  const [note, setNote] = useState("");
  const selectedWarehouse = useMemo(
    () => (warehousesQuery.data ?? []).find((row) => row.code === warehouseCode),
    [warehousesQuery.data, warehouseCode],
  );
  const locationsQuery = useQuery({
    queryKey: queryKeys.warehouseLocations(selectedWarehouse?.id ?? ""),
    queryFn: () => listWarehouseLocations(selectedWarehouse!.id),
    enabled: Boolean(selectedWarehouse?.id),
  });
  const warehouseOptions = useMemo(
    () => (warehousesQuery.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [warehousesQuery.data],
  );
  const locationRows = locationsQuery.data ?? [];
  const locationOptions = useMemo(
    () => locationRows.map((row) => ({ label: row.code, value: row.id })),
    [locationRows],
  );
  const postMutation = useMutation({
    mutationFn: postDocument,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.documents });
      void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      void queryClient.invalidateQueries({ queryKey: queryKeys.warehouseStock(selectedWarehouse?.id ?? "") });
    },
  });

  const typeLabel = useCallback(
    (value: string) =>
      value === "inbound" || value === "outbound" || value === "adjust" ? t(`common.docType.${value}`) : value,
    [t],
  );

  const tabs: TabProps[] = useMemo(
    () => [
      { id: "all", content: t("admin.list.tab.all"), badge: String(rows.length) },
      {
        id: "inbound",
        content: t("common.docType.inbound"),
        badge: String(rows.filter((row) => row.type === "inbound").length),
      },
      {
        id: "outbound",
        content: t("common.docType.outbound"),
        badge: String(rows.filter((row) => row.type === "outbound").length),
      },
      {
        id: "adjust",
        content: t("common.docType.adjust"),
        badge: String(rows.filter((row) => row.type === "adjust").length),
      },
    ],
    [rows, t],
  );

  const filteredRows = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const tabType = (["inbound", "outbound", "adjust"] as const)[selectedTab - 1];
    let next = tabType ? rows.filter((row) => row.type === tabType) : rows;
    if (sourceFilter.length) next = next.filter((row) => sourceFilter.includes(row.source));
    if (keyword) {
      next = next.filter((row) => {
        const lineText = row.lines.map((line) => `${line.sku} ${line.name}`).join(" ");
        return `${row.docNo} ${row.note ?? ""} ${lineText}`.toLowerCase().includes(keyword);
      });
    }
    const [sort] = sortSelected;
    const [field, direction] = (sort ?? "createdAt desc").split(" ") as ["createdAt" | "docNo", "asc" | "desc"];
    const factor = direction === "desc" ? -1 : 1;
    return [...next].sort((left, right) => {
      if (field === "createdAt") return (new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()) * factor;
      return left.docNo.localeCompare(right.docNo, undefined, { sensitivity: "base" }) * factor;
    });
  }, [rows, query, selectedTab, sourceFilter, sortSelected]);

  useEffect(() => {
    setPage(1);
  }, [query, selectedTab, sourceFilter, sortSelected]);

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, currentPage]);

  const sortOptions: IndexFiltersProps["sortOptions"] = useMemo(
    () => [
      { label: t("admin.documents.col.time"), value: "createdAt asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.documents.col.time"), value: "createdAt desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.documents.col.docNo"), value: "docNo asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.documents.col.docNo"), value: "docNo desc", directionLabel: t("admin.items.sort.desc") },
    ],
    [t],
  );

  const filters: IndexFiltersProps["filters"] = [
    {
      key: "source",
      label: t("admin.documents.col.source"),
      filter: (
        <ChoiceList
          title={t("admin.documents.col.source")}
          titleHidden
          choices={[
            { label: t("common.source.manual"), value: "manual" },
            { label: t("common.source.ai"), value: "ai" },
          ]}
          selected={sourceFilter}
          onChange={setSourceFilter}
          allowMultiple
        />
      ),
      shortcut: true,
    },
  ];

  const appliedFilters: IndexFiltersProps["appliedFilters"] = [];
  if (sourceFilter.length) {
    const labels = sourceFilter.map((value) => (value === "ai" ? t("common.source.ai") : t("common.source.manual")));
    appliedFilters.push({
      key: "source",
      label: t("admin.documents.filter.source", { value: labels.join(", ") }),
      onRemove: () => setSourceFilter([]),
    });
  }

  async function submit() {
    if (!sku) {
      toast.error(t("admin.documents.field.item"));
      return;
    }
    const loc = locationId || locationOptions[0]?.value;
    try {
      const result = await postMutation.mutateAsync({
        type,
        warehouseCode,
        note: note || undefined,
        lines: [{ sku, qty: Number(qtyValue), locationId: loc || undefined }],
      });
      toast.success(t("admin.documents.posted", { docNo: result.docNo }));
      setType(typeOptions[0]?.value ?? "inbound");
      setSku("");
      setQtyValue("1");
      setNote("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.documents.postFailed"));
    }
  }

  const rowMarkup = pageRows.map((row, index) => (
    <IndexTable.Row id={row.id} key={row.id} position={index}>
      <IndexTable.Cell>
        <Text as="span" variant="bodyMd" fontWeight="semibold">
          {row.docNo}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>{typeLabel(row.type)}</IndexTable.Cell>
      <IndexTable.Cell>
        <Badge>{row.source === "ai" ? t("common.source.ai") : t("common.source.manual")}</Badge>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <OrderLinesPreview
          lines={row.lines.map((line, lineIndex) => ({
            id: `${row.id}-${lineIndex}`,
            text: `${line.sku} ${qty(line.qty)}`,
          }))}
        />
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" tone="subdued">
          {row.note ?? ""}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" tone="subdued">
          {new Date(row.createdAt).toLocaleString()}
        </Text>
      </IndexTable.Cell>
    </IndexTable.Row>
  ));

  return (
    <Page fullWidth title={t("admin.menu.documents")}>
      <BlockStack gap="400">
        <Card>
          <BlockStack gap="300">
            <FormLayout>
              <FormLayout.Group>
                <Select
                  label={t("admin.documents.field.type")}
                  options={typeOptions}
                  value={type}
                  onChange={setType}
                />
                <Select
                  label={t("admin.orders.warehouse")}
                  options={warehouseOptions}
                  value={warehouseCode}
                  onChange={(value) => {
                    setWarehouseCode(value);
                    setLocationId("");
                  }}
                />
                <Select
                  label={t("admin.documents.field.item")}
                  options={[
                    { value: "", label: t("admin.documents.field.item") },
                    ...items.map((item) => ({ value: item.sku, label: `${item.sku} ${item.name}` })),
                  ]}
                  value={sku}
                  onChange={setSku}
                />
                <TextField
                  label={t("admin.documents.field.qty")}
                  type="number"
                  value={qtyValue}
                  onChange={setQtyValue}
                  autoComplete="off"
                />
                <TextField
                  label={t("admin.documents.field.note")}
                  value={note}
                  onChange={setNote}
                  autoComplete="off"
                />
              </FormLayout.Group>
              <LocationCascadePicker
                t={t}
                locations={locationRows}
                locationId={locationId || locationOptions[0]?.value || ""}
                onChange={setLocationId}
              />
            </FormLayout>
            <InlineStack>
              <Button variant="primary" loading={postMutation.isPending} onClick={() => void submit()}>
                {t("admin.documents.submit")}
              </Button>
            </InlineStack>
          </BlockStack>
        </Card>
        <Card padding="0">
          <IndexFilters
            queryValue={query}
            queryPlaceholder={t("admin.documents.searchPlaceholder")}
            onQueryChange={setQuery}
            onQueryClear={() => setQuery("")}
            cancelAction={{
              onAction: () => {
                setQuery("");
                setSourceFilter([]);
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
            onClearAll={() => setSourceFilter([])}
            mode={mode}
            setMode={setMode}
            sortOptions={sortOptions}
            sortSelected={sortSelected}
            onSort={(value) => setSortSelected(value as DocSort[])}
            loading={documentsQuery.isFetching}
          />
          <IndexTable
            resourceName={{
              singular: t("admin.documents.resource.singular"),
              plural: t("admin.documents.resource.plural"),
            }}
            itemCount={filteredRows.length}
            selectable={false}
            headings={[
              { title: t("admin.documents.col.docNo") },
              { title: t("admin.documents.col.type") },
              { title: t("admin.documents.col.source") },
              { title: t("admin.documents.col.lines") },
              { title: t("admin.documents.col.note") },
              { title: t("admin.documents.col.time") },
            ]}
            loading={loading}
            emptyState={
              <EmptySearchResult title={t("admin.list.empty.title")} description={t("admin.list.empty.body")} withIllustration />
            }
          >
            {rowMarkup}
          </IndexTable>
          {filteredRows.length > PAGE_SIZE ? (
            <Box padding="300">
              <InlineStack align="center">
                <Pagination
                  hasPrevious={currentPage > 1}
                  onPrevious={() => setPage((value) => Math.max(1, value - 1))}
                  hasNext={currentPage < pageCount}
                  onNext={() => setPage((value) => Math.min(pageCount, value + 1))}
                  label={`${currentPage} / ${pageCount}`}
                />
              </InlineStack>
            </Box>
          ) : null}
        </Card>
      </BlockStack>
    </Page>
  );
}
