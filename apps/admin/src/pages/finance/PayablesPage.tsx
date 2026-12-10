import { InvoiceWorkbench } from "./InvoiceWorkbench";

/** 采购发票、付款和应付账龄。 */
export function PayablesPage() {
  return <InvoiceWorkbench kind="purchase" />;
}
