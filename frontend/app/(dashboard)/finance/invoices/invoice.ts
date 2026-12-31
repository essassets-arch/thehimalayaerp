type DecimalValue = string | number;

export interface InvoiceSummary {
  id: string;
  invoiceNumber: string;
  createdAt: string;
  dispatchId: string | null;
  status: string;
  totalAmount: DecimalValue;
  salesOrder: {
    orderNumber: string;
    customer: { companyName: string };
  };
}

export interface InvoiceDetail extends InvoiceSummary {
  workflowState?: { code: string } | null;
  dispatch?: { dispatchNo: string } | null;
  items: {
    id: string;
    quantity: DecimalValue;
    amount: DecimalValue;
    salesOrderItem?: { productId?: string } | null;
  }[];
  paymentAllocations: {
    id: string;
    createdAt: string;
    amount: DecimalValue;
    payment?: { paymentNo?: string } | null;
  }[];
}

const currencyFormat = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function formatInvoiceAmount(value: DecimalValue) {
  return currencyFormat.format(Number(value));
}
