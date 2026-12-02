import { BlockStack, Button, Card, InlineGrid, InlineStack, Text, TextField } from "@shopify/polaris";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { qty } from "../api";
import { useI18n } from "../i18n";
import { keepPreviousData, useLoadError } from "../query";
import { listItems } from "../services/items";
import { queryKeys } from "../services/keys";

/**
 * 按名称或 SKU 搜索商品，并用封面图展示。
 */
export function ProductsPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [keyword, setKeyword] = useState("");
  const productsQuery = useQuery({
    queryKey: queryKeys.items.list(keyword),
    queryFn: () => listItems(keyword),
    placeholderData: keepPreviousData,
  });
  useLoadError(productsQuery.error, productsQuery.errorUpdatedAt, t("web.products.queryFailed"));
  const rows = productsQuery.data ?? [];

  return (
    <BlockStack gap="400">
      <InlineStack gap="300" align="start" blockAlign="end">
        <div style={{ flex: 1, minWidth: 200 }}>
          <TextField
            label={t("web.products.placeholder")}
            labelHidden
            value={query}
            onChange={setQuery}
            autoComplete="off"
            placeholder={t("web.products.placeholder")}
            clearButton
            onClearButtonClick={() => {
              setQuery("");
              setKeyword("");
            }}
          />
        </div>
        <Button
          onClick={() => {
            const next = query.trim();
            if (next === keyword) void productsQuery.refetch();
            else setKeyword(next);
          }}
        >
          {t("common.refresh")}
        </Button>
      </InlineStack>
      {rows.length === 0 ? (
        <Card>
          <Text as="p" tone="subdued" alignment="center">
            {keyword ? t("web.products.emptySearch", { keyword }) : t("web.products.empty")}
          </Text>
        </Card>
      ) : (
        <InlineGrid columns={{ xs: 1, sm: 2, md: 3, lg: 4 }} gap="400">
          {rows.map((item) => {
            const cover = item.images[0];
            const category = item.groups.find((group) => group.type === "seasonal")?.name;
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/products/${item.id}`)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") navigate(`/products/${item.id}`);
                }}
                style={{ cursor: "pointer" }}
              >
                <Card padding="0">
                  {cover ? (
                    <img
                      src={cover.url}
                      alt={item.name}
                      style={{ aspectRatio: "16 / 10", width: "100%", objectFit: "cover", display: "block", background: "#f6f3ec" }}
                    />
                  ) : (
                    <div
                      style={{
                        aspectRatio: "16 / 10",
                        display: "grid",
                        placeItems: "center",
                        background: "#f6f3ec",
                        padding: 16,
                        textAlign: "center",
                        color: "#6b7280",
                      }}
                    >
                      {item.name}
                    </div>
                  )}
                  <div style={{ padding: 12 }}>
                    <BlockStack gap="100">
                      <Text as="h3" variant="headingSm">
                        {item.name}
                      </Text>
                      <Text as="p" tone="subdued" variant="bodySm">
                        {[item.sku, category].filter(Boolean).join(" · ")}
                      </Text>
                      <Text as="p" fontWeight="semibold">
                        ¥{qty(item.unitCost)}
                      </Text>
                    </BlockStack>
                  </div>
                </Card>
              </div>
            );
          })}
        </InlineGrid>
      )}
    </BlockStack>
  );
}
