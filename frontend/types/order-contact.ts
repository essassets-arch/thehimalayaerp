export interface OrderQuotationContact {
  lead?: {
    groupName?: string | null;
    companyName?: string | null;
    projectName?: string | null;
    customerName?: string | null;
    gstName?: string | null;
    contactPerson?: string | null;
    phone?: string | null;
    name?: string | null;
  } | null;
}
