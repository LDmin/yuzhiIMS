import { Button } from "@shopify/polaris";
import { useState } from "react";
import { useI18n } from "../i18n";

const PREVIEW_COUNT = 3;

/**
 * 订单明细预览：默认显示前 3 行，可展开全部。
 */
export function OrderLinesPreview(props: {
  lines: Array<{ id?: string; text: string }>;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const lines = props.lines ?? [];
  const total = lines.length;
  const visible = expanded || total <= PREVIEW_COUNT ? lines : lines.slice(0, PREVIEW_COUNT);

  return (
    <div style={{ whiteSpace: "normal", lineHeight: 1.45 }} onClick={(event) => event.stopPropagation()}>
      {visible.map((line, index) => (
        <p key={line.id ?? `${line.text}-${index}`} style={{ margin: 0, fontSize: "13px" }}>
          {line.text}
        </p>
      ))}
      {total > PREVIEW_COUNT ? (
        <Button
          variant="plain"
          size="slim"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded
            ? t("admin.orders.linesCollapse")
            : t("admin.orders.linesMore", { n: total - PREVIEW_COUNT })}
        </Button>
      ) : null}
    </div>
  );
}
