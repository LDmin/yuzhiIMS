import { Button, Card, IndexTable, InlineStack, Page, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { cancelStocktake, getStocktake, postStocktake, updateStocktakeLines, type StocktakeRow } from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

function stocktakeStatusLabel(t: (key: string) => string, status: string) {
  if (status === "draft" || status === "counting" || status === "posted" || status === "cancelled") {
    return t(`admin.stocktake.status.${status}`);
  }
  return status;
}

function countMap(row: StocktakeRow) {
  return Object.fromEntries(
    row.lines.map((line) => [line.id, line.countedQty == null ? String(line.bookQty) : String(line.countedQty)]),
  );
}

/**
 * 单张盘点单：录入实盘、保存、过账或取消。
 */
export function StocktakeCountPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [counts, setCounts] = useState<Record<string, string>>({});
  const loadedId = useRef("");

  const sheetQuery = useQuery({
    queryKey: [...queryKeys.stocktakes, id],
    queryFn: () => getStocktake(id),
    enabled: Boolean(id),
  });
  useLoadError(sheetQuery.error, sheetQuery.errorUpdatedAt, t("common.loadFailed"));
  const sheet = sheetQuery.data;

  useEffect(() => {
    if (!sheet || loadedId.current === sheet.id) return;
    loadedId.current = sheet.id;
    setCounts(countMap(sheet));
  }, [sheet]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.stocktakes });
  };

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

  const open = sheet && (sheet.status === "draft" || sheet.status === "counting");
  const title = sheet ? `${sheet.docNo} · ${stocktakeStatusLabel(t, sheet.status)}` : t("admin.menu.stocktake");

  return (
    <Page
      fullWidth
      title={title}
      subtitle={sheet ? `${sheet.warehouse.code} ${sheet.warehouse.name}${sheet.postedDocNo ? ` · ${sheet.postedDocNo}` : ""}` : undefined}
      backAction={{ content: t("common.back"), onAction: () => navigate("/stocktakes") }}
    >
      {sheet ? (
        <Card>
          {open ? (
            <InlineStack align="end" gap="200">
              <Button
                onClick={() =>
                  void saveMutation.mutateAsync(sheet).catch((error: unknown) => {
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
                  void postMutation.mutateAsync(sheet).catch((error: unknown) => {
                    toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
                  })
                }
              >
                {t("admin.stocktake.post")}
              </Button>
              <Button
                tone="critical"
                onClick={() =>
                  void cancelMutation.mutateAsync(sheet.id).catch((error: unknown) => {
                    toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
                  })
                }
              >
                {t("common.cancel")}
              </Button>
            </InlineStack>
          ) : null}
          <div className="stocktake-lines">
            <IndexTable
              itemCount={sheet.lines.length}
              selectable={false}
              headings={[
                { title: t("common.col.sku") },
                { title: t("admin.stocktake.location") },
                { title: t("admin.stocktake.book") },
                { title: t("admin.stocktake.counted") },
                { title: t("admin.stocktake.variance") },
              ]}
            >
              {sheet.lines.map((line, index) => {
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
                        (line.countedQty ?? t("common.emDash"))
                      )}
                    </IndexTable.Cell>
                    <IndexTable.Cell>{variance}</IndexTable.Cell>
                  </IndexTable.Row>
                );
              })}
            </IndexTable>
          </div>
        </Card>
      ) : (
        <Text as="p" tone="subdued">
          {t("common.loading")}
        </Text>
      )}
    </Page>
  );
}
