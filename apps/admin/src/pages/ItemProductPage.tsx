import { BlockStack, Button, Card, FormLayout, InlineStack, Page, Select, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { listGroups } from "../services/groups";
import { createProduct, getProduct, updateProduct, type ProductSkuInput } from "../services/items";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type SkuDraft = {
  key: string;
  id?: string;
  sku: string;
  name: string;
  abcClass: string;
  unitCost: string;
  categoryGroupId: string;
};

function blankSku(): SkuDraft {
  return {
    key: crypto.randomUUID(),
    sku: "",
    name: "",
    abcClass: "B",
    unitCost: "10",
    categoryGroupId: "",
  };
}

/**
 * 添加或编辑产品。规格可以一次填写多条。
 */
export function ItemProductPage() {
  const { productId = "" } = useParams();
  const editing = Boolean(productId);
  const navigate = useNavigate();
  const toast = useToast();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const productQuery = useQuery({
    queryKey: ["product", productId],
    queryFn: () => getProduct(productId),
    enabled: editing,
  });
  const groupsQuery = useQuery({
    queryKey: queryKeys.groups("seasonal"),
    queryFn: () => listGroups("seasonal"),
  });
  useLoadError(productQuery.error, productQuery.errorUpdatedAt, t("common.loadFailed"));

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [skus, setSkus] = useState<SkuDraft[]>([blankSku()]);

  useEffect(() => {
    const product = productQuery.data;
    if (!product) return;
    setCode(product.code);
    setName(product.name);
    setSkus(
      product.skus.map((row) => ({
        key: row.id,
        id: row.id,
        sku: row.sku,
        name: row.name,
        abcClass: row.abcClass,
        unitCost: String(row.unitCost),
        categoryGroupId: row.categoryGroupId,
      })),
    );
  }, [productQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async (body: { code?: string; name?: string; skus: ProductSkuInput[] }) => {
      if (editing) return updateProduct(productId, body);
      return createProduct(body);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
    },
  });

  const categories = groupsQuery.data ?? [];
  const categoryOptions = [
    { label: t("admin.items.categoryNone"), value: "" },
    ...categories.map((row) => ({ label: `${row.name} (${row.code})`, value: row.id })),
  ];

  function patchSku(key: string, patch: Partial<SkuDraft>) {
    setSkus((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  async function save() {
    const filled = skus.filter((row) => row.sku.trim() || row.name.trim());
    if (!filled.length || filled.some((row) => !row.sku.trim() || !row.name.trim())) {
      toast.error(t("admin.items.skuRequired"));
      return;
    }
    if (new Set(filled.map((row) => row.sku.trim())).size !== filled.length) {
      toast.error(t("admin.items.duplicateSku"));
      return;
    }
    if (filled.some((row) => !(Number(row.unitCost) >= 0))) {
      toast.error(t("admin.items.unitCostInvalid"));
      return;
    }
    const body = {
      ...(code.trim() ? { code: code.trim() } : {}),
      ...(name.trim() ? { name: name.trim() } : {}),
      skus: filled.map((row) => ({
        ...(row.id ? { id: row.id } : {}),
        sku: row.sku.trim(),
        name: row.name.trim(),
        abcClass: row.abcClass,
        unitCost: Number(row.unitCost),
        categoryGroupId: row.categoryGroupId,
      })),
    };
    try {
      const saved = await saveMutation.mutateAsync(body);
      toast.success(editing ? t("admin.items.saved") : t("admin.items.createSuccess"));
      if (!editing) navigate(`/items/products/${saved.id}`, { replace: true });
      else void productQuery.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.items.createFailed"));
    }
  }

  if (editing && productQuery.isLoading) {
    return (
      <Page title={t("admin.items.editTitle")} backAction={{ url: "/items" }}>
        <Text as="p">{t("common.loading")}</Text>
      </Page>
    );
  }

  return (
    <Page
      title={editing ? t("admin.items.editTitle") : t("admin.items.createTitle")}
      backAction={{ url: "/items" }}
      primaryAction={{ content: t("common.save"), loading: saveMutation.isPending, onAction: () => void save() }}
      secondaryActions={[{ content: t("common.cancel"), onAction: () => navigate("/items") }]}
    >
      <BlockStack gap="400">
        <Card>
          <FormLayout>
            <FormLayout.Group>
              <TextField
                label={t("admin.items.col.productCode")}
                value={code}
                onChange={setCode}
                autoComplete="off"
                helpText={editing ? undefined : t("admin.items.productCodeHelp")}
              />
              <TextField label={t("admin.items.productName")} value={name} onChange={setName} autoComplete="off" />
            </FormLayout.Group>
          </FormLayout>
        </Card>
        <BlockStack gap="300">
          <InlineStack align="space-between" blockAlign="center">
            <Text as="h2" variant="headingMd">
              {t("admin.items.skuSection")}
            </Text>
            <Button onClick={() => setSkus((current) => [...current, blankSku()])}>{t("admin.items.addSku")}</Button>
          </InlineStack>
          {skus.map((row, index) => {
            const canRemove = !row.id && skus.length > 1;
            return (
              <Card key={row.key}>
                <BlockStack gap="300">
                  <InlineStack align="space-between" blockAlign="center">
                    <Text as="h3" variant="headingSm">
                      {t("admin.items.skuIndex", { n: index + 1 })}
                    </Text>
                    {canRemove ? (
                      <Button
                        variant="plain"
                        tone="critical"
                        onClick={() => setSkus((current) => current.filter((item) => item.key !== row.key))}
                      >
                        {t("admin.items.removeSku")}
                      </Button>
                    ) : null}
                  </InlineStack>
                  <FormLayout>
                    <FormLayout.Group>
                      <TextField
                        label={t("common.col.sku")}
                        value={row.sku}
                        onChange={(value) => patchSku(row.key, { sku: value })}
                        autoComplete="off"
                      />
                      <TextField
                        label={t("common.col.name")}
                        value={row.name}
                        onChange={(value) => patchSku(row.key, { name: value })}
                        autoComplete="off"
                      />
                    </FormLayout.Group>
                    <FormLayout.Group>
                      <Select
                        label={t("admin.items.category")}
                        options={categoryOptions}
                        value={row.categoryGroupId}
                        onChange={(value) => patchSku(row.key, { categoryGroupId: value })}
                      />
                      <Select
                        label={t("common.col.abc")}
                        options={["A", "B", "C"].map((value) => ({ value, label: value }))}
                        value={row.abcClass}
                        onChange={(value) => patchSku(row.key, { abcClass: value })}
                      />
                      <TextField
                        label={t("admin.items.unitCost")}
                        type="number"
                        value={row.unitCost}
                        onChange={(value) => patchSku(row.key, { unitCost: value })}
                        autoComplete="off"
                      />
                    </FormLayout.Group>
                  </FormLayout>
                </BlockStack>
              </Card>
            );
          })}
        </BlockStack>
      </BlockStack>
    </Page>
  );
}
