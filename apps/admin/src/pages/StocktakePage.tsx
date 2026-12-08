import { Button, Card, FormLayout, IndexTable, InlineStack, Page, Select, Tabs, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import {
  cancelStocktake,
  createStocktake,
  listStocktakes,
  listWarehouses,
  postStocktake,
  reconcileBalances,
  updateStocktakeLines,
  type StocktakeRow,
} from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

/**
 * 盘点录入与仓级/库位/流水对账。
 */
export function StocktakePage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState(0);
  const [warehouseId, setWarehouseId] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>({});

  const warehouses = useQuery({ queryKey: queryKeys.warehouses, queryFn: listWarehouses });
  const stocktakes = useQuery({ queryKey: queryKeys.stocktakes, queryFn: listStocktakes });
  const reconcile = useQuery({
    queryKey: queryKeys.reconcile(warehouseId),
    queryFn: () => reconcileBalances(warehouseId || undefined),
    enabled: tab === 1,
  });
  useLoadError(warehouses.error ?? stocktakes.error ?? reconcile.error, stocktakes.errorUpdatedAt, t("common.loadFailed"));

  const rows = stocktakes.data ?? [];
  const active = rows.find((row) => row.id === activeId) ?? null;
  const warehouseOptions = useMemo(
    () => (warehouses.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.id })),
    [warehouses.data],
  );

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.stocktakes });
    void queryClient.invalidateQueries({ queryKey: ["reconcile"] });
  };

  const createMutation = useMutation({
    mutationFn: () => createStocktake({ warehouseId: warehouseId || warehouseOptions[0]?.value || "" }),
    onSuccess: (row) => {
      setActiveId(row.id);
      setCounts(Object.fromEntries(row.lines.map((line) => [line.id, line.countedQty == null ? String(line.bookQty) : String(line.countedQty)])));
      refresh();
    },
  });
  const saveMutation = useMutation({
    mutationFn: (row: StocktakeRow) =>
      updateStocktakeLines(
        row.id,
        row.lines.map((line) => ({ id: line.id, countedQty: Number(counts[line.id] ?? line.bookQty) })),
      ),
    onSuccess: refresh,
  });
  const postMutation = useMutation({
    mutationFn: async (row: StocktakeRow) => {
      await updateStocktakeLines(
        row.id,
        row.lines.map((line) => ({ id: line.id, countedQty: Number(counts[line.id] ?? line.bookQty) })),
      );
      return postStocktake(row.id);
    },
    onSuccess: refresh,
  });
  const cancelMutation = useMutation({ mutationFn: cancelStocktake, onSuccess: refresh });

  function openRow(row: StocktakeRow) {
    setActiveId(row.id);
    setCounts(Object.fromEntries(row.lines.map((line) => [line.id, line.countedQty == null ? String(line.bookQty) : String(line.countedQty)])));
  }

  const open = active && (active.status === "draft" || active.status === "counting");

  return (
    <Page
      fullWidth
      title={t("admin.menu.stocktake")}
      primaryAction={
        tab === 0
          ? {
              content: t("admin.stocktake.create"),
              loading: createMutation.isPending,
              onAction: () =>
                void createMutation.mutateAsync().catch((error: unknown) => {
                  toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
                }),
            }
          : undefined
      }
    >
      <Tabs
        tabs={[
          { id: "count", content: t("admin.menu.stocktake") },
          { id: "reconcile", content: t("admin.stocktake.reconcile") },
        ]}
        selected={tab}
        onSelect={setTab}
      />
      <div style={{ height: 16 }} />
      {tab === 0 ? (
        <>
          <Card>
            <FormLayout>
              <Select
                label={t("admin.orders.warehouse")}
                options={warehouseOptions}
                value={warehouseId || warehouseOptions[0]?.value || ""}
                onChange={setWarehouseId}
              />
            </FormLayout>
          </Card>
          <div style={{ height: 16 }} />
          <Card padding="0">
            <IndexTable
              itemCount={rows.length}
              selectable={false}
              headings={[
                { title: t("admin.orders.col.docNo") },
                { title: t("admin.orders.warehouse") },
                { title: t("common.col.status") },
                { title: t("common.actions") },
              ]}
              loading={stocktakes.isLoading}
            >
              {rows.map((row, index) => (
                <IndexTable.Row id={row.id} key={row.id} position={index} selected={row.id === activeId}>
                  <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
                  <IndexTable.Cell>{row.warehouse.code}</IndexTable.Cell>
                  <IndexTable.Cell>{row.status}</IndexTable.Cell>
                  <IndexTable.Cell>
                    <Button size="slim" onClick={() => openRow(row)}>
                      {t("common.edit")}
                    </Button>
                  </IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          </Card>
          {active ? (
            <>
              <div style={{ height: 16 }} />
              <Card>
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingMd">
                    {active.docNo} · {active.status}
                    {active.postedDocNo ? ` · ${active.postedDocNo}` : ""}
                  </Text>
                  {open ? (
                    <InlineStack gap="200">
                      <Button
                        onClick={() =>
                          void saveMutation.mutateAsync(active).catch((error: unknown) => {
                            toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
                          })
                        }
                        loading={saveMutation.isPending}
                      >
                        {t("admin.stocktake.saveCounts")}
                      </Button>
                      <Button
                        variant="primary"
                        loading={postMutation.isPending}
                        onClick={() =>
                          void postMutation.mutateAsync(active).catch((error: unknown) => {
                            toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
                          })
                        }
                      >
                        {t("admin.stocktake.post")}
                      </Button>
                      <Button
                        tone="critical"
                        onClick={() =>
                          void cancelMutation.mutateAsync(active.id).catch((error: unknown) => {
                            toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
                          })
                        }
                      >
                        {t("common.cancel")}
                      </Button>
                    </InlineStack>
                  ) : null}
                </InlineStack>
                <IndexTable
                  itemCount={active.lines.length}
                  selectable={false}
                  headings={[
                    { title: t("common.col.sku") },
                    { title: t("admin.stocktake.location") },
                    { title: t("admin.stocktake.book"), alignment: "end" },
                    { title: t("admin.stocktake.counted") },
                    { title: t("admin.stocktake.variance"), alignment: "end" },
                  ]}
                >
                  {active.lines.map((line, index) => {
                    const counted = Number(counts[line.id] ?? line.countedQty ?? line.bookQty);
                    const variance = Number.isFinite(counted) ? counted - line.bookQty : line.varianceQty;
                    return (
                      <IndexTable.Row id={line.id} key={line.id} position={index}>
                        <IndexTable.Cell>
                          {line.sku} {line.name}
                        </IndexTable.Cell>
                        <IndexTable.Cell>{line.locationCode}</IndexTable.Cell>
                        <IndexTable.Cell>{line.bookQty}</IndexTable.Cell>
                        <IndexTable.Cell>
                          {open ? (
                            <TextField
                              label={t("admin.stocktake.counted")}
                              labelHidden
                              value={counts[line.id] ?? ""}
                              onChange={(value) => setCounts((prev) => ({ ...prev, [line.id]: value }))}
                              autoComplete="off"
                            />
                          ) : (
                            line.countedQty ?? t("common.emDash")
                          )}
                        </IndexTable.Cell>
                        <IndexTable.Cell>{variance}</IndexTable.Cell>
                      </IndexTable.Row>
                    );
                  })}
                </IndexTable>
              </Card>
            </>
          ) : null}
        </>
      ) : (
        <Card>
          <FormLayout>
            <Select
              label={t("admin.orders.warehouse")}
              options={[{ label: t("admin.stocktake.allWarehouses"), value: "" }, ...warehouseOptions]}
              value={warehouseId}
              onChange={setWarehouseId}
            />
          </FormLayout>
          {(reconcile.data?.mismatches.length ?? 0) === 0 ? (
            <Text as="p">{t("admin.stocktake.noMismatch")}</Text>
          ) : (
            <IndexTable
              itemCount={reconcile.data?.mismatches.length ?? 0}
              selectable={false}
              headings={[
                { title: t("admin.orders.warehouse") },
                { title: t("common.col.sku") },
                { title: t("admin.stocktake.warehouseOnHand"), alignment: "end" },
                { title: t("admin.stocktake.locationOnHand"), alignment: "end" },
                { title: t("admin.stocktake.txnOnHand"), alignment: "end" },
              ]}
              loading={reconcile.isLoading}
            >
              {(reconcile.data?.mismatches ?? []).map((row, index) => (
                <IndexTable.Row id={`${row.warehouseId}-${row.sku}`} key={`${row.warehouseId}-${row.sku}`} position={index}>
                  <IndexTable.Cell>{row.warehouseCode}</IndexTable.Cell>
                  <IndexTable.Cell>
                    {row.sku} {row.name}
                  </IndexTable.Cell>
                  <IndexTable.Cell>{row.warehouseOnHand}</IndexTable.Cell>
                  <IndexTable.Cell>{row.locationOnHand}</IndexTable.Cell>
                  <IndexTable.Cell>{row.transactionOnHand}</IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          )}
        </Card>
      )}
    </Page>
  );
}
