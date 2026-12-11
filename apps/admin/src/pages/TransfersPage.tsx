import {
  Box,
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
  Pagination,
  Select,
  Text,
  TextField,
  useSetIndexFiltersMode,
  type IndexFiltersProps,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { OrderLinesPreview } from "../components/OrderLinesPreview";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { createTransfer, listTransfers, listWarehouseLocations, listWarehouses } from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type DraftLine = { sku: string; qty: string; fromLocationId: string; toLocationId: string };
type TransferSort = "createdAt desc" | "createdAt asc" | "docNo asc" | "docNo desc";

const PAGE_SIZE = 50;

/**
 * 仓间调拨。
 */
export function TransfersPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: queryKeys.transfers, queryFn: listTransfers });
  const warehouses = useQuery({ queryKey: queryKeys.warehouses, queryFn: listWarehouses });
  useLoadError(query.error ?? warehouses.error, query.errorUpdatedAt, t("common.loadFailed"));
  const rows = query.data ?? [];

  const [search, setSearch] = useState("");
  const [sortSelected, setSortSelected] = useState<TransferSort[]>(["createdAt desc"]);
  const [page, setPage] = useState(1);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);

  const [open, setOpen] = useState(false);
  const [fromCode, setFromCode] = useState("WH-MAIN");
  const [toCode, setToCode] = useState("WH-2");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([{ sku: "", qty: "1", fromLocationId: "", toLocationId: "" }]);
  const fromWarehouse = useMemo(
    () => (warehouses.data ?? []).find((row) => row.code === fromCode),
    [warehouses.data, fromCode],
  );
  const toWarehouse = useMemo(
    () => (warehouses.data ?? []).find((row) => row.code === toCode),
    [warehouses.data, toCode],
  );
  const fromLocations = useQuery({
    queryKey: queryKeys.warehouseLocations(fromWarehouse?.id ?? ""),
    queryFn: () => listWarehouseLocations(fromWarehouse!.id),
    enabled: Boolean(fromWarehouse?.id) && open,
  });
  const toLocations = useQuery({
    queryKey: queryKeys.warehouseLocations(toWarehouse?.id ?? ""),
    queryFn: () => listWarehouseLocations(toWarehouse!.id),
    enabled: Boolean(toWarehouse?.id) && open,
  });
  const createMutation = useMutation({
    mutationFn: createTransfer,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.transfers });
      void queryClient.invalidateQueries({ queryKey: queryKeys.documents });
      void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
    },
  });

  const warehouseOptions = useMemo(
    () => (warehouses.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [warehouses.data],
  );
  const fromLocationOptions = useMemo(
    () => (fromLocations.data ?? []).map((row) => ({ label: row.code, value: row.id })),
    [fromLocations.data],
  );
  const toLocationOptions = useMemo(
    () => (toLocations.data ?? []).map((row) => ({ label: row.code, value: row.id })),
    [toLocations.data],
  );

  const filteredRows = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    let next = rows;
    if (keyword) {
      next = next.filter((row) => {
        const lineText = row.lines.map((line) => `${line.sku}`).join(" ");
        return `${row.docNo} ${row.fromWarehouse.name} ${row.toWarehouse.name} ${row.note ?? ""} ${lineText}`
          .toLowerCase()
          .includes(keyword);
      });
    }
    const [sort] = sortSelected;
    const [field, direction] = (sort ?? "createdAt desc").split(" ") as ["createdAt" | "docNo", "asc" | "desc"];
    const factor = direction === "desc" ? -1 : 1;
    return [...next].sort((left, right) => {
      if (field === "createdAt") {
        return (new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()) * factor;
      }
      return left.docNo.localeCompare(right.docNo, undefined, { sensitivity: "base" }) * factor;
    });
  }, [rows, search, sortSelected]);

  useEffect(() => {
    setPage(1);
  }, [search, sortSelected]);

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
      { label: t("admin.orders.col.docNo"), value: "docNo asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.orders.col.docNo"), value: "docNo desc", directionLabel: t("admin.items.sort.desc") },
    ],
    [t],
  );

  async function save() {
    const defaultFrom = fromLocationOptions[0]?.value;
    const defaultTo = toLocationOptions[0]?.value;
    const parsed = lines
      .map((line) => ({
        sku: line.sku.trim(),
        qty: Number(line.qty),
        fromLocationId: line.fromLocationId || defaultFrom,
        toLocationId: line.toLocationId || defaultTo,
      }))
      .filter((line) => line.sku && line.qty > 0);
    if (!parsed.length) {
      toast.error(t("admin.orders.validation.lines"));
      return;
    }
    try {
      await createMutation.mutateAsync({
        fromWarehouseCode: fromCode,
        toWarehouseCode: toCode,
        note: note.trim() || undefined,
        lines: parsed,
      });
      setOpen(false);
      setLines([{ sku: "", qty: "1", fromLocationId: "", toLocationId: "" }]);
      setNote("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  return (
    <Page fullWidth title={t("admin.menu.transfers")} primaryAction={{ content: t("admin.transfers.add"), onAction: () => setOpen(true) }}>
      <Card padding="0">
        <IndexFilters
          queryValue={search}
          queryPlaceholder={t("admin.transfers.searchPlaceholder")}
          onQueryChange={setSearch}
          onQueryClear={() => setSearch("")}
          cancelAction={{
            onAction: () => {
              setSearch("");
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
          appliedFilters={[]}
          onClearAll={() => setSearch("")}
          mode={mode}
          setMode={setMode}
          sortOptions={sortOptions}
          sortSelected={sortSelected}
          onSort={(value) => setSortSelected(value as TransferSort[])}
          loading={query.isFetching}
        />
        <IndexTable
          itemCount={filteredRows.length}
          selectable={false}
          headings={[
            { title: t("admin.orders.col.docNo") },
            { title: t("admin.transfers.from") },
            { title: t("admin.transfers.to") },
            { title: t("admin.orders.col.lines") },
          ]}
          loading={query.isLoading}
          emptyState={
            <EmptySearchResult title={t("admin.list.empty.title")} description={t("admin.list.empty.body")} withIllustration />
          }
        >
          {pageRows.map((row, index) => (
            <IndexTable.Row id={row.id} key={row.id} position={index}>
              <IndexTable.Cell>
                <Text as="span" variant="bodyMd" fontWeight="semibold">
                  {row.docNo}
                </Text>
              </IndexTable.Cell>
              <IndexTable.Cell>{row.fromWarehouse.name}</IndexTable.Cell>
              <IndexTable.Cell>{row.toWarehouse.name}</IndexTable.Cell>
              <IndexTable.Cell>
                <OrderLinesPreview
                  lines={row.lines.map((line, lineIndex) => ({
                    id: `${row.id}-${lineIndex}`,
                    text: `${line.sku} ${line.qty}`,
                  }))}
                />
              </IndexTable.Cell>
            </IndexTable.Row>
          ))}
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
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("admin.transfers.add")}
        primaryAction={{ content: t("common.save"), onAction: () => void save(), loading: createMutation.isPending }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <Select
              label={t("admin.transfers.from")}
              options={warehouseOptions}
              helpText={t("admin.transfers.oneStepHint")}
              value={fromCode}
              onChange={(value) => {
                setFromCode(value);
                setLines((prev) => prev.map((row) => ({ ...row, fromLocationId: "" })));
              }}
            />
            <Select
              label={t("admin.transfers.to")}
              options={warehouseOptions}
              value={toCode}
              onChange={(value) => {
                setToCode(value);
                setLines((prev) => prev.map((row) => ({ ...row, toLocationId: "" })));
              }}
            />
            <TextField label={t("admin.orders.note")} value={note} onChange={setNote} autoComplete="off" />
            {lines.map((line, index) => (
              <BlockLine
                key={index}
                line={line}
                index={index}
                canDelete={lines.length > 1}
                fromLocationOptions={fromLocationOptions}
                toLocationOptions={toLocationOptions}
                onChange={(patch) => setLines((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)))}
                onDelete={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                t={t}
              />
            ))}
            <Button onClick={() => setLines((prev) => [...prev, { sku: "", qty: "1", fromLocationId: "", toLocationId: "" }])}>
              {t("admin.orders.addLine")}
            </Button>
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}

function BlockLine({
  line,
  index,
  canDelete,
  fromLocationOptions,
  toLocationOptions,
  onChange,
  onDelete,
  t,
}: {
  line: DraftLine;
  index: number;
  canDelete: boolean;
  fromLocationOptions: Array<{ label: string; value: string }>;
  toLocationOptions: Array<{ label: string; value: string }>;
  onChange: (patch: Partial<DraftLine>) => void;
  onDelete: () => void;
  t: (key: string) => string;
}) {
  void index;
  return (
    <BlockStackLike>
      <InlineStack gap="200" blockAlign="end" wrap>
        <div style={{ flex: 2, minWidth: 120 }}>
          <TextField
            label={t("common.col.sku")}
            value={line.sku}
            onChange={(value) => onChange({ sku: value })}
            autoComplete="off"
          />
        </div>
        <div style={{ flex: 1, minWidth: 80 }}>
          <TextField
            label={t("admin.orders.qty")}
            value={line.qty}
            onChange={(value) => onChange({ qty: value })}
            autoComplete="off"
          />
        </div>
        <div style={{ flex: 1, minWidth: 120 }}>
          <Select
            label={t("admin.transfers.fromLocation")}
            options={fromLocationOptions}
            value={line.fromLocationId || fromLocationOptions[0]?.value || ""}
            onChange={(value) => onChange({ fromLocationId: value })}
          />
        </div>
        <div style={{ flex: 1, minWidth: 120 }}>
          <Select
            label={t("admin.transfers.toLocation")}
            options={toLocationOptions}
            value={line.toLocationId || toLocationOptions[0]?.value || ""}
            onChange={(value) => onChange({ toLocationId: value })}
          />
        </div>
        <Button tone="critical" disabled={!canDelete} onClick={onDelete}>
          {t("common.delete")}
        </Button>
      </InlineStack>
    </BlockStackLike>
  );
}

function BlockStackLike({ children }: { children: ReactNode }) {
  return <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{children}</div>;
}
