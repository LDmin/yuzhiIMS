import { InvoiceWorkbench } from "./InvoiceWorkbench";

/** 销售发票、收款和应收账龄。 */
export function ReceivablesPage() {
  return <InvoiceWorkbench kind="sales" />;
}
