import { Badge, BlockStack, Button, Card, DescriptionList, InlineStack, Text } from "@shopify/polaris";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { qty } from "../api";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { getItem } from "../services/items";
import { queryKeys } from "../services/keys";

/**
 * 展示一件商品的图集、价格和已填写的元数据。
 */
export function ProductPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const [active, setActive] = useState(0);
  const detailQuery = useQuery({
    queryKey: queryKeys.items.detail(id),
    queryFn: () => getItem(id),
    enabled: Boolean(id),
  });
  useLoadError(detailQuery.error, detailQuery.errorUpdatedAt, t("common.loadFailed"));
  const item = detailQuery.data ?? null;

  useEffect(() => {
    setActive(0);
  }, [id]);

  if (!item) return null;
  const category = item.groups.find((group) => group.type === "seasonal")?.name;
  const current = item.images[active] ?? item.images[0];

  return (
    <Card>
      <div
        style={{
          display: "grid",
          gap: 24,
          gridTemplateColumns: "minmax(0, 1.1fr) minmax(260px, 0.9fr)",
        }}
        className="product-detail-grid"
      >
        <style>{`
          @media (max-width: 989px) {
            .product-detail-grid { grid-template-columns: 1fr !important; }
          }
        `}</style>
        <div>
          {current ? (
            <img
              src={current.url}
              alt={item.name}
              style={{
                aspectRatio: "16 / 10",
                width: "100%",
                borderRadius: 8,
                objectFit: "cover",
                background: "#f6f3ec",
                display: "block",
              }}
            />
          ) : (
            <div
              style={{
                aspectRatio: "16 / 10",
                display: "grid",
                placeItems: "center",
                borderRadius: 8,
                background: "#f6f3ec",
                padding: 16,
                textAlign: "center",
                color: "#6b7280",
              }}
            >
              {item.name}
            </div>
          )}
          {item.images.length > 1 ? (
            <div style={{ marginTop: 12, display: "flex", gap: 8, overflowX: "auto" }}>
              {item.images.map((image, index) => (
                <button
                  key={image.id}
                  type="button"
                  onClick={() => setActive(index)}
                  style={{
                    height: 60,
                    width: 96,
                    flexShrink: 0,
                    cursor: "pointer",
                    overflow: "hidden",
                    borderRadius: 6,
                    border: index === active ? "2px solid #2f5d50" : "2px solid transparent",
                    background: "#f6f3ec",
                    padding: 0,
                  }}
                >
                  <img src={image.url} alt="" style={{ height: "100%", width: "100%", objectFit: "cover" }} />
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <BlockStack gap="300">
          {category ? (
            <Text as="p" tone="subdued">
              {category}
            </Text>
          ) : null}
          <Text as="h2" variant="headingLg">
            {item.name}
          </Text>
          <Text as="p" fontWeight="semibold">
            ¥{qty(item.unitCost)}
          </Text>
          <InlineStack gap="200">
            <Badge tone={item.available > 0 ? "success" : undefined}>
              {item.available > 0
                ? t("web.product.forSale", { qty: qty(item.available), uom: item.uom })
                : t("web.product.outOfStock")}
            </Badge>
            <Badge>{item.sku}</Badge>
          </InlineStack>
          <DescriptionList
            items={item.metadata.map((field) => ({
              term: field.label,
              description:
                field.value == null
                  ? t("common.emDash")
                  : field.fieldType === "boolean"
                    ? field.value === "true"
                      ? t("common.yes")
                      : t("common.no")
                    : field.value,
            }))}
          />
          <Button onClick={() => navigate("/products")}>{t("web.product.back")}</Button>
        </BlockStack>
      </div>
    </Card>
  );
}
