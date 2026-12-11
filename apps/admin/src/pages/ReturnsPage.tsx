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
  Text,
  TextField,
  useSetIndexFiltersMode,
  type IndexFiltersProps,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { OrderLinesPreview } from "../components/OrderLinesPreview";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import {
  listReturnablePurchases,
  listReturnableSales,
  purchaseReturn,
  salesReturn,
  type ReturnableLine,
} from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type ReturnKind = "purchase" | "sales";
type ReturnSort = "createdAt desc" | "createdAt asc" | "docNo asc" | "docNo desc" | "openQty asc" | "openQty desc";

type ReturnDocRow = {
  stockDocumentId: string;
  docNo: string;
  createdAt: string;
  openQty: number;
  lines: ReturnableLine[];
};

const PAGE_SIZE = 50;

/**
 * 采购退货或销售退货（由路由决定类型）。
 */
export function ReturnsPage({ kind }: { kind: ReturnKind }) {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const isPurchase = kind === "purchase";
  const actionLabel = isPurchase ? t("admin.returns.purchase") : t("admin.returns.sales");

  const list = useQuery({
    queryKey: isPurchase ? queryKeys.returnablePurchases : queryKeys.returnableSales,
    queryFn: isPurchase ? listReturnablePurchases : listReturnableSales,
  });
  useLoadError(list.error, list.errorUpdatedAt, t("common.loadFailed"));

  const [search, setSearch] = useState("");
  const [sortSelected, setSortSelected] = useState<ReturnSort[]>(["createdAt desc"]);
  const [page, setPage] = useState(1);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);
  const [open, setOpen] = useState(false);
  const [docId, setDocId] = useState("");
  const [docNo, setDocNo] = useState("");
  const [qtyMap, setQtyMap] = useState<Record<string, string>>({});

  const refresh = () => {
    void queryClient.invalidateQueries({
      queryKey: isPurchase ? queryKeys.returnablePurchases : queryKeys.returnableSales,
    });
    void queryClient.invalidateQueries({ queryKey: queryKeys.documents });
    void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
  };

  const lineRows = list.data ?? [];

  const docRows = useMemo(() => {
    const map = new Map<string, ReturnDocRow>();
    for (const line of lineRows) {
      const existing = map.get(line.stockDocumentId);
      if (existing) {
        existing.lines.push(line);
        existing.openQty += line.openQty;
        continue;
      }
      map.set(line.stockDocumentId, {
        stockDocumentId: line.stockDocumentId,
        docNo: line.docNo,
        createdAt: line.createdAt,
        openQty: line.openQty,
        lines: [line],
      });
    }
    return [...map.values()];
  }, [lineRows]);

  const filteredRows = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    let next = docRows;
    if (keyword) {
      next = next.filter((row) => {
        const lineText = row.lines.map((line) => `${line.sku} ${line.name}`).join(" ");
        return `${row.docNo} ${lineText}`.toLowerCase().includes(keyword);
      });
    }
    const [sort] = sortSelected;
    const [field, direction] = (sort ?? "createdAt desc").split(" ") as ["createdAt" | "docNo" | "openQty", "asc" | "desc"];
    const factor = direction === "desc" ? -1 : 1;
    return [...next].sort((left, right) => {
      if (field === "openQty") return (left.openQty - right.openQty) * factor;
      if (field === "createdAt") return (new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()) * factor;
      return left.docNo.localeCompare(right.docNo, undefined, { sensitivity: "base" }) * factor;
    });
  }, [docRows, search, sortSelected]);

  useEffect(() => {
    setPage(1);
  }, [search, sortSelected]);

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, currentPage]);

  const selectedDoc = useMemo(
    () => docRows.find((row) => row.stockDocumentId === docId) ?? null,
    [docRows, docId],
  );

  const mutation = useMutation({
    mutationFn: async () => {
      const lines = (selectedDoc?.lines ?? [])
        .map((row) => ({ stockLineId: row.stockLineId, qty: Number(qtyMap[row.stockLineId] ?? "0") }))
        .filter((row) => row.qty > 0);
      if (!docId || !lines.length) throw new Error(t("admin.orders.validation.lines"));
      if (isPurchase) return purchaseReturn({ stockDocumentId: docId, lines });
      return salesReturn({ stockDocumentId: docId, lines });
    },
    onSuccess: refresh,
  });

  const sortOptions: IndexFiltersProps["sortOptions"] = useMemo(
    () => [
      { label: t("admin.documents.col.time"), value: "createdAt desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.documents.col.time"), value: "createdAt asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.orders.col.docNo"), value: "docNo asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.orders.col.docNo"), value: "docNo desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.returns.openQty"), value: "openQty asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.returns.openQty"), value: "openQty desc", directionLabel: t("admin.items.sort.desc") },
    ],
    [t],
  );

  function openReturn(row: ReturnDocRow) {
    setDocId(row.stockDocumentId);
    setDocNo(row.docNo);
    setQtyMap(Object.fromEntries(row.lines.map((line) => [line.stockLineId, String(line.openQty)])));
    setOpen(true);
  }

  return (
    <Page fullWidth title={isPurchase ? t("admin.menu.purchaseReturns") : t("admin.menu.salesReturns")}>
      <Card padding="0">
        <IndexFilters
          queryValue={search}
          queryPlaceholder={t("admin.returns.searchPlaceholder")}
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
          tabs={[{ id: "all", content: t("admin.list.tab.all"), badge: String(docRows.length) }]}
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
          onSort={(value) => setSortSelected(value as ReturnSort[])}
          loading={list.isFetching}
        />
        <Box paddingInline="400" paddingBlockStart="300" paddingBlockEnd="100">
          <Text as="h2" variant="headingMd">
            {isPurchase ? t("admin.returns.purchaseable") : t("admin.returns.salesable")}
          </Text>
        </Box>
        <IndexTable
          itemCount={filteredRows.length}
          selectable={false}
          headings={[
            { title: t("admin.orders.col.docNo") },
            { title: t("admin.orders.col.lines") },
            { title: t("admin.documents.col.time") },
            { title: t("admin.returns.openQty") },
            { title: t("common.actions") },
          ]}
          loading={list.isLoading}
          emptyState={
            <EmptySearchResult
              title={search ? t("admin.returns.empty.title") : t("common.noData")}
              description={search ? t("admin.returns.empty.body") : undefined}
              withIllustration
            />
          }
        >
          {pageRows.map((row, index) => (
            <IndexTable.Row id={row.stockDocumentId} key={row.stockDocumentId} position={index}>
              <IndexTable.Cell>
                <Text as="span" variant="bodyMd" fontWeight="semibold">
                  {row.docNo}
                </Text>
              </IndexTable.Cell>
              <IndexTable.Cell>
                <OrderLinesPreview
                  lines={row.lines.map((line) => ({
                    id: line.stockLineId,
                    text: `${line.sku} ${line.openQty}`,
                  }))}
                />
              </IndexTable.Cell>
              <IndexTable.Cell>{new Date(row.createdAt).toLocaleString()}</IndexTable.Cell>
              <IndexTable.Cell>{row.openQty}</IndexTable.Cell>
              <IndexTable.Cell>
                <InlineStack>
                  <Button size="slim" onClick={() => openReturn(row)}>
                    {actionLabel}
                  </Button>
                </InlineStack>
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
        title={`${actionLabel} · ${docNo}`}
        primaryAction={{
          content: t("common.save"),
          loading: mutation.isPending,
          onAction: () =>
            void mutation
              .mutateAsync()
              .then(() => setOpen(false))
              .catch((e) => toast.error(String(e.message))),
        }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            {(selectedDoc?.lines ?? []).map((line) => (
              <TextField
                key={line.stockLineId}
                label={`${line.sku}（可退 ${line.openQty}）`}
                value={qtyMap[line.stockLineId] ?? ""}
                onChange={(value) => setQtyMap((prev) => ({ ...prev, [line.stockLineId]: value }))}
                autoComplete="off"
              />
            ))}
            {!selectedDoc?.lines.length ? <Text as="p">{t("common.noData")}</Text> : null}
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
