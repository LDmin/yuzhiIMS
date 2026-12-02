import { BlockStack, Button, Card, Form, FormLayout, InlineGrid, Select, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { currentUser } from "../api";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { postDocument } from "../services/inventory";
import { listItems } from "../services/items";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

/**
 * 按当前账号的入库、出库权限办理库存。
 */
export function StockPage() {
  const toast = useToast();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const user = currentUser();
  const catalogQuery = useQuery({ queryKey: queryKeys.items.list(""), queryFn: () => listItems() });
  useLoadError(catalogQuery.error, catalogQuery.errorUpdatedAt, t("web.stock.catalogFailed"));
  const catalog = catalogQuery.data ?? [];
  const postMutation = useMutation({
    mutationFn: postDocument,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.items.all }),
  });

  const options = catalog.map((item) => ({ value: item.sku, label: `${item.sku} ${item.name}` }));

  const submit = useCallback(
    async (type: "inbound" | "outbound", values: { sku: string; qty: string; note: string }, reset: () => void) => {
      const result = await postMutation.mutateAsync({
        type,
        note: values.note || undefined,
        lines: [{ sku: values.sku, qty: Number(values.qty) }],
      });
      toast.success(
        type === "inbound"
          ? t("web.stock.postedInbound", { docNo: result.docNo })
          : t("web.stock.postedOutbound", { docNo: result.docNo }),
      );
      reset();
    },
    [postMutation, t, toast],
  );

  return (
    <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
      {user?.canInbound ? (
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              {t("common.docType.inbound")}
            </Text>
            <StockForm
              options={options}
              action={t("web.stock.submitInbound")}
              onFinish={(values, reset) => submit("inbound", values, reset)}
            />
          </BlockStack>
        </Card>
      ) : null}
      {user?.canOutbound ? (
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              {t("common.docType.outbound")}
            </Text>
            <StockForm
              options={options}
              action={t("web.stock.submitOutbound")}
              onFinish={(values, reset) => submit("outbound", values, reset)}
            />
          </BlockStack>
        </Card>
      ) : null}
    </InlineGrid>
  );
}

/**
 * 办理一张单据所需的 SKU、数量和备注。
 */
function StockForm(props: {
  options: Array<{ value: string; label: string }>;
  action: string;
  onFinish: (values: { sku: string; qty: string; note: string }, reset: () => void) => Promise<void>;
}) {
  const toast = useToast();
  const { t } = useI18n();
  const [sku, setSku] = useState("");
  const [qty, setQty] = useState("1");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);

  const reset = () => {
    setSku("");
    setQty("1");
    setNote("");
  };

  const onSubmit = useCallback(async () => {
    if (!sku) {
      toast.error(t("web.stock.field.skuRequired"));
      return;
    }
    if (!qty || Number(qty) < 1) {
      toast.error(t("web.stock.field.qtyRequired"));
      return;
    }
    setLoading(true);
    try {
      await props.onFinish({ sku, qty, note }, reset);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("web.stock.failed"));
    } finally {
      setLoading(false);
    }
  }, [sku, qty, note, props, t, toast]);

  return (
    <Form onSubmit={onSubmit}>
      <FormLayout>
        <Select
          label={t("web.stock.field.sku")}
          options={[{ label: t("web.stock.field.skuPlaceholder"), value: "" }, ...props.options]}
          value={sku}
          onChange={setSku}
        />
        <TextField
          label={t("web.stock.field.qty")}
          type="number"
          min={1}
          value={qty}
          onChange={setQty}
          autoComplete="off"
        />
        <TextField label={t("web.stock.field.note")} value={note} onChange={setNote} autoComplete="off" />
        <Button submit variant="primary" loading={loading}>
          {props.action}
        </Button>
      </FormLayout>
    </Form>
  );
}
