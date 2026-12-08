import { Badge, Button, Card, FormLayout, IndexTable, InlineStack, Modal, Page, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { createWarehouse, listWarehouses } from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

/**
 * 仓库列表：新建并进入平面布局编辑。
 */
export function WarehousesPage() {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: queryKeys.warehouses, queryFn: listWarehouses });
  useLoadError(query.error, query.errorUpdatedAt, t("common.loadFailed"));
  const rows = query.data ?? [];
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const createMutation = useMutation({
    mutationFn: createWarehouse,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.warehouses }),
  });

  async function save() {
    try {
      const row = await createMutation.mutateAsync({ code: code.trim(), name: name.trim() });
      setOpen(false);
      setCode("");
      setName("");
      navigate(`/warehouses/${row.id}/layout`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  return (
    <Page
      fullWidth
      title={t("admin.menu.warehouses")}
      primaryAction={{ content: t("admin.warehouses.add"), onAction: () => setOpen(true) }}
    >
      <Card padding="0">
        <IndexTable
          itemCount={rows.length}
          selectable={false}
          headings={[
            { title: t("admin.customers.col.code") },
            { title: t("admin.customers.col.name") },
            { title: t("admin.warehouses.col.racks") },
            { title: t("admin.warehouses.col.zones") },
            { title: t("admin.warehouses.col.locations") },
            { title: t("common.actions") },
          ]}
          loading={query.isLoading}
        >
          {rows.map((row, index) => (
            <IndexTable.Row id={row.id} key={row.id} position={index}>
              <IndexTable.Cell>{row.code}</IndexTable.Cell>
              <IndexTable.Cell>{row.name}</IndexTable.Cell>
              <IndexTable.Cell>
                <Badge>{String(row.rackCount ?? 0)}</Badge>
              </IndexTable.Cell>
              <IndexTable.Cell>
                <Badge>{String(row.zoneCount ?? 0)}</Badge>
              </IndexTable.Cell>
              <IndexTable.Cell>
                <Badge>{String(row.locationCount ?? 0)}</Badge>
              </IndexTable.Cell>
              <IndexTable.Cell>
                <InlineStack gap="200">
                  <Button size="slim" onClick={() => navigate(`/warehouses/${row.id}/layout`)}>
                    {t("admin.warehouses.editLayout")}
                  </Button>
                </InlineStack>
              </IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
      </Card>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("admin.warehouses.add")}
        primaryAction={{ content: t("common.save"), onAction: () => void save(), loading: createMutation.isPending }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <TextField label={t("admin.customers.col.code")} value={code} onChange={setCode} autoComplete="off" />
            <TextField label={t("admin.customers.col.name")} value={name} onChange={setName} autoComplete="off" />
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
