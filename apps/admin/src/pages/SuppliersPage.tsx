import { Badge, Card, FormLayout, IndexTable, Modal, Page, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { createSupplier, listSuppliers } from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

/**
 * 供应商档案。
 */
export function SuppliersPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: queryKeys.suppliers, queryFn: listSuppliers });
  useLoadError(query.error, query.errorUpdatedAt, t("common.loadFailed"));
  const rows = query.data ?? [];
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [days, setDays] = useState("30");
  const createMutation = useMutation({
    mutationFn: createSupplier,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.suppliers }),
  });

  async function save() {
    try {
      await createMutation.mutateAsync({
        code: code.trim(),
        name: name.trim(),
        contact: contact.trim() || undefined,
        paymentTermDays: Number(days) || 0,
      });
      setOpen(false);
      setCode("");
      setName("");
      setContact("");
      setDays("30");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  return (
    <Page fullWidth title={t("admin.menu.suppliers")} primaryAction={{ content: t("admin.suppliers.add"), onAction: () => setOpen(true) }}>
      <Card padding="0">
        <IndexTable
          itemCount={rows.length}
          selectable={false}
          headings={[
            { title: t("admin.customers.col.code") },
            { title: t("admin.customers.col.name") },
            { title: t("admin.customers.col.contact") },
            { title: t("admin.customers.col.terms") },
          ]}
          loading={query.isLoading}
        >
          {rows.map((row, index) => (
            <IndexTable.Row id={row.id} key={row.id} position={index}>
              <IndexTable.Cell>{row.code}</IndexTable.Cell>
              <IndexTable.Cell>{row.name}</IndexTable.Cell>
              <IndexTable.Cell>{row.contact ?? t("common.emDash")}</IndexTable.Cell>
              <IndexTable.Cell>
                <Badge>{row.paymentTermDays === 0 ? t("admin.customers.cash") : `${row.paymentTermDays}`}</Badge>
              </IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
      </Card>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("admin.suppliers.add")}
        primaryAction={{ content: t("common.save"), onAction: () => void save(), loading: createMutation.isPending }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <TextField label={t("admin.customers.col.code")} value={code} onChange={setCode} autoComplete="off" />
            <TextField label={t("admin.customers.col.name")} value={name} onChange={setName} autoComplete="off" />
            <TextField label={t("admin.customers.col.contact")} value={contact} onChange={setContact} autoComplete="off" />
            <TextField label={t("admin.customers.col.terms")} value={days} onChange={setDays} autoComplete="off" />
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
