import { Modal, Text } from "@shopify/polaris";
import { useI18n } from "../i18n";

export type OrderAction = "confirm" | "cancel" | "unconfirm" | "close";

const TITLE: Record<OrderAction, string> = {
  confirm: "admin.orders.ask.confirmTitle",
  cancel: "admin.orders.ask.cancelTitle",
  unconfirm: "admin.orders.ask.unconfirmTitle",
  close: "admin.orders.ask.closeTitle",
};

const BUTTON: Record<OrderAction, string> = {
  confirm: "admin.orders.confirm",
  cancel: "admin.orders.cancel",
  unconfirm: "admin.orders.unconfirm",
  close: "admin.orders.close",
};

/**
 * 销售/采购订单状态操作的二次确认。
 */
export function OrderActionConfirm(props: {
  docNo: string;
  action: OrderAction | null;
  side: "sales" | "purchase";
  loading: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  const action = props.action;
  const bodyKey = !action
    ? ""
    : action === "cancel"
      ? "admin.orders.ask.cancel"
      : `admin.orders.ask.${action}.${props.side}`;

  return (
    <Modal
      open={action != null}
      onClose={() => {
        if (!props.loading) props.onClose();
      }}
      title={action ? t(TITLE[action]) : ""}
      primaryAction={{
        content: action ? t(BUTTON[action]) : "",
        destructive: action === "cancel" || action === "close",
        loading: props.loading,
        onAction: props.onConfirm,
      }}
      secondaryActions={[{ content: t("common.cancel"), disabled: props.loading, onAction: props.onClose }]}
    >
      <Modal.Section>
        <Text as="p">{action ? t(bodyKey, { docNo: props.docNo }) : ""}</Text>
      </Modal.Section>
    </Modal>
  );
}
