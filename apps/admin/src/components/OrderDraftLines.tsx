import { Autocomplete, BlockStack, Button, InlineStack, Select, Text, TextField } from "@shopify/polaris";
import { useEffect, useMemo, useState } from "react";
import { qty } from "../api";
import { useI18n } from "../i18n";
import type { ItemListRow, ProductListRow } from "../services/items";

export type OrderDraftLine = {
  productId: string;
  sku: string;
  qty: string;
  price: string;
};

type Option = { value: string; label: string };

/**
 * 可搜索的单选下拉（Polaris Autocomplete）。
 */
function SearchSelect(props: {
  label: string;
  placeholder: string;
  value: string;
  options: Option[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const selectedLabel = props.options.find((row) => row.value === props.value)?.label ?? "";
  const [query, setQuery] = useState(selectedLabel);

  useEffect(() => {
    setQuery(selectedLabel);
  }, [selectedLabel, props.value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || q === selectedLabel.toLowerCase()) return props.options;
    return props.options.filter(
      (row) => row.label.toLowerCase().includes(q) || row.value.toLowerCase().includes(q),
    );
  }, [props.options, query, selectedLabel]);

  return (
    <Autocomplete
      options={filtered}
      selected={props.value ? [props.value] : []}
      onSelect={(selected) => {
        const next = selected[0] ?? "";
        props.onChange(next);
        setQuery(props.options.find((row) => row.value === next)?.label ?? "");
      }}
      textField={
        <Autocomplete.TextField
          label={props.label}
          value={query}
          onChange={setQuery}
          onFocus={() => {
            if (query === selectedLabel) setQuery("");
          }}
          onBlur={() => {
            window.setTimeout(() => setQuery(selectedLabel), 150);
          }}
          placeholder={props.placeholder}
          autoComplete="off"
          disabled={props.disabled}
          clearButton
          onClearButtonClick={() => {
            props.onChange("");
            setQuery("");
          }}
        />
      }
    />
  );
}

/**
 * 订单明细：先选产品再选 SKU；可选展示本仓库存与补货参考。
 */
export function OrderDraftLines(props: {
  lines: OrderDraftLine[];
  products: ProductListRow[];
  onChange: (lines: OrderDraftLine[]) => void;
  defaultPrice?: (item: ItemListRow) => string;
  /** 选中仓库编码；有值时按该仓展示库存 */
  warehouseCode?: string;
  /** 是否展示库存/缺口/预测 */
  showStockHint?: boolean;
  /** 选中 SKU 时是否用建议量预填数量 */
  preferSuggestedQty?: boolean;
}) {
  const { t } = useI18n();
  const productOptions = useMemo(
    () =>
      props.products.map((row) => ({
        label: `${row.code} ${row.name} (${row.variantCount})`,
        value: row.id,
      })),
    [props.products],
  );

  const skuByProduct = useMemo(() => {
    const map = new Map<string, ItemListRow[]>();
    for (const product of props.products) {
      map.set(product.id, product.skus);
    }
    return map;
  }, [props.products]);

  function findItem(productId: string, sku: string) {
    return (skuByProduct.get(productId) ?? []).find((row) => row.sku === sku);
  }

  function stockFor(item: ItemListRow | undefined) {
    if (!item) return null;
    const leadTimeDemand = item.leadTimeDemand ?? item.snapshot?.leadTimeDemand ?? null;
    const code = props.warehouseCode?.trim();
    if (!code) {
      return {
        onHand: item.onHand,
        available: item.available,
        inTransit: item.inTransit,
        gap: item.gap,
        suggestedQty: item.suggestedQty,
        leadTimeDemand,
      };
    }
    const wh = item.warehouseBalances?.find((row) => row.warehouseCode === code);
    if (wh) {
      return {
        onHand: wh.onHand,
        available: wh.available,
        inTransit: wh.inTransit,
        gap: wh.gap,
        suggestedQty: wh.suggestedQty,
        leadTimeDemand,
      };
    }
    const onHand = 0;
    const available = 0;
    const inTransit = 0;
    const rop = item.snapshot?.reorderPoint;
    const gap = rop != null ? Math.max(0, rop - onHand - inTransit) : null;
    const eoq = item.snapshot?.eoq;
    const suggestedQty = gap != null && eoq != null ? (gap > 0 ? Math.ceil(Math.max(gap, eoq)) : 0) : null;
    return { onHand, available, inTransit, gap, suggestedQty, leadTimeDemand };
  }

  function updateLine(index: number, patch: Partial<OrderDraftLine>) {
    props.onChange(props.lines.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function onProductChange(index: number, productId: string) {
    if (!productId) {
      updateLine(index, { productId: "", sku: "", price: "", qty: "1" });
      return;
    }
    const skus = skuByProduct.get(productId) ?? [];
    const first = skus[0];
    const price = first && props.defaultPrice ? props.defaultPrice(first) : "";
    const stock = stockFor(first);
    const nextQty =
      props.preferSuggestedQty && stock?.suggestedQty != null && stock.suggestedQty > 0
        ? String(Math.ceil(stock.suggestedQty))
        : props.lines[index]?.qty ?? "1";
    updateLine(index, {
      productId,
      sku: first?.sku ?? "",
      price: first ? price : "",
      qty: first ? nextQty : "1",
    });
  }

  function onSkuChange(index: number, sku: string) {
    const line = props.lines[index];
    if (!line) return;
    const item = findItem(line.productId, sku);
    const price = item && props.defaultPrice ? props.defaultPrice(item) : line.price;
    const stock = stockFor(item);
    const nextQty =
      props.preferSuggestedQty && stock?.suggestedQty != null && stock.suggestedQty > 0
        ? String(Math.ceil(stock.suggestedQty))
        : line.qty;
    updateLine(index, { sku, price, qty: nextQty });
  }

  return (
    <BlockStack gap="400">
      {props.lines.map((line, index) => {
        const skuOptions = [
          { label: t("admin.orders.selectSku"), value: "" },
          ...(skuByProduct.get(line.productId) ?? []).map((row) => ({
            label: `${row.sku}${row.color || row.size ? ` · ${[row.color, row.size].filter(Boolean).join("/")}` : ""}`,
            value: row.sku,
          })),
        ];
        const stock = props.showStockHint && line.sku ? stockFor(findItem(line.productId, line.sku)) : null;
        return (
          <BlockStack key={index} gap="200">
            <InlineStack gap="200" blockAlign="end" wrap>
              <div style={{ flex: "1 1 200px", minWidth: 180 }}>
                <SearchSelect
                  label={t("admin.items.col.product")}
                  placeholder={t("admin.orders.selectProduct")}
                  value={line.productId}
                  options={productOptions}
                  onChange={(value) => onProductChange(index, value)}
                />
              </div>
              <div style={{ flex: "1 1 160px", minWidth: 140 }}>
                <Select
                  label={t("common.col.sku")}
                  options={skuOptions}
                  value={line.sku}
                  onChange={(value) => onSkuChange(index, value)}
                  disabled={!line.productId}
                />
              </div>
              <div style={{ flex: "0 1 88px", minWidth: 72 }}>
                <TextField
                  label={t("admin.orders.qty")}
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  value={line.qty}
                  onChange={(value) => updateLine(index, { qty: value })}
                  autoComplete="off"
                />
              </div>
              <div style={{ flex: "0 1 88px", minWidth: 72 }}>
                <TextField
                  label={t("admin.orders.price")}
                  type="number"
                  min={0}
                  value={line.price}
                  onChange={(value) => updateLine(index, { price: value })}
                  autoComplete="off"
                />
              </div>
              <Button
                tone="critical"
                disabled={props.lines.length <= 1}
                onClick={() => props.onChange(props.lines.filter((_, i) => i !== index))}
              >
                {t("common.delete")}
              </Button>
            </InlineStack>
            {stock ? (
              <Text as="p" tone="subdued" variant="bodySm">
                {t("admin.orders.stockHint", {
                  onHand: qty(stock.onHand, 0),
                  available: qty(stock.available, 0),
                  inTransit: qty(stock.inTransit, 0),
                  gap: qty(stock.gap, 0),
                  forecast: qty(stock.leadTimeDemand, 0),
                  suggested: qty(stock.suggestedQty, 0),
                })}
              </Text>
            ) : null}
          </BlockStack>
        );
      })}
      <Button
        onClick={() =>
          props.onChange([...props.lines, { productId: "", sku: "", qty: "1", price: "" }])
        }
      >
        {t("admin.orders.addLine")}
      </Button>
    </BlockStack>
  );
}
