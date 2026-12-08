import { Button, Card, FormLayout, IndexTable, InlineStack, Modal, Page, Select, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { createTransfer, listTransfers, listWarehouseLocations, listWarehouses } from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type DraftLine = { sku: string; qty: string; fromLocationId: string; toLocationId: string };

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
        <IndexTable
          itemCount={rows.length}
          selectable={false}
          headings={[
            { title: t("admin.orders.col.docNo") },
            { title: t("admin.transfers.from") },
            { title: t("admin.transfers.to") },
            { title: t("admin.orders.col.lines") },
          ]}
          loading={query.isLoading}
        >
          {rows.map((row, index) => (
            <IndexTable.Row id={row.id} key={row.id} position={index}>
              <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
              <IndexTable.Cell>{row.fromWarehouse.name}</IndexTable.Cell>
              <IndexTable.Cell>{row.toWarehouse.name}</IndexTable.Cell>
              <IndexTable.Cell>
                <Text as="span" variant="bodySm">
                  {row.lines.map((line) => `${line.sku} ${line.qty}`).join("；")}
                </Text>
              </IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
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
