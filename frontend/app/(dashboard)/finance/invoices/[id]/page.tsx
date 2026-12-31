'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { EntityHeader } from '@/components/erp/common/EntityHeader';
import { ActionButtons } from '../components/ActionButtons';
import { WorkflowTimeline } from '@/components/erp/workflow/WorkflowTimeline';
import { CommentPanel } from '@/components/erp/communication/CommentPanel';
import { AttachmentUploader } from '@/components/erp/communication/AttachmentUploader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ArrowLeft } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { backendFetch } from '@/lib/backendFetch';
import { useAuthStore } from '@/store/authStore';
import { formatInvoiceAmount, type InvoiceDetail } from '../invoice';

export default function InvoiceDetailsPage() {
  const params = useParams();
  const queueQuery = useSearchParams().toString();
  const userId = useAuthStore((state) => state.user?.id);
  const id = params.id as string;

  const { data: invoice, error, isFetching, refetch } = useQuery({
    queryKey: ['invoice', id, userId],
    queryFn: () => backendFetch<InvoiceDetail>(`/api/backend/finance/invoices/${id}`, { cacheTtlMs: 0 }),
    staleTime: 0,
  });
  const backLink = (
    <Link href={{ pathname: '/finance/invoices', search: queueQuery }} className={buttonVariants({ variant: 'ghost' })}>
      <ArrowLeft aria-hidden="true" /> Back to Invoices
    </Link>
  );

  if (isFetching && !invoice) {
    return <p role="status" className="p-8">Loading invoice details…</p>;
  }

  if (error || !invoice) {
    return (
      <div className="space-y-4 p-8">
        {backLink}
        <p role="alert">Unable to load invoice details. {error?.message}</p>
        <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>Retry</Button>
      </div>
    );
  }

  const status = invoice.workflowState?.code || invoice.status;
  const so = invoice.salesOrder;
  const customer = so.customer;

  const headerDetails = [
    { label: 'Sales order', value: so.orderNumber },
    { label: 'Customer', value: customer.companyName },
    { label: 'Invoice total', value: formatInvoiceAmount(invoice.totalAmount) },
    { label: 'Paid amount', value: formatInvoiceAmount(invoice.paymentAllocations.reduce((sum, allocation) => sum + Number(allocation.amount), 0)) },
  ];
  if (invoice.dispatch) headerDetails.push({ label: 'Dispatch', value: invoice.dispatch.dispatchNo });

  return (
    <div className="container mx-auto py-8 max-w-7xl px-4 sm:px-6 lg:px-8 space-y-6">
      {backLink}

      <EntityHeader
        title={invoice.invoiceNumber}
        status={status}
        actions={<ActionButtons invoiceId={id} status={status} disabled={isFetching} />}
      />

      <dl className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2 lg:flex lg:flex-wrap lg:gap-8">
        {headerDetails.map(({ label, value }) => (
          <div key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Invoice Items</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product ID</TableHead>
                    <TableHead>Qty</TableHead>
                    <TableHead className="text-right">Amount (₹)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoice.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell data-label="Product ID" className="font-medium">{item.salesOrderItem?.productId || 'Unknown'}</TableCell>
                      <TableCell data-label="Qty">{item.quantity}</TableCell>
                      <TableCell data-label="Amount" className="text-right">{formatInvoiceAmount(item.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Payment Allocations</CardTitle>
            </CardHeader>
            <CardContent>
              {invoice.paymentAllocations.length === 0 ? (
                <p className="text-sm text-muted-foreground">No payments allocated yet.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Payment No</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead className="text-right">Amount (₹)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invoice.paymentAllocations.map((alloc) => (
                      <TableRow key={alloc.id}>
                        <TableCell data-label="Payment No" className="font-medium">{alloc.payment?.paymentNo}</TableCell>
                        <TableCell data-label="Date">{new Date(alloc.createdAt).toLocaleDateString()}</TableCell>
                        <TableCell data-label="Amount" className="text-right font-bold text-green-600">{formatInvoiceAmount(alloc.amount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <CommentPanel entityType="INVOICE" entityId={id} />
            <AttachmentUploader entityType="INVOICE" entityId={id} />
          </div>
        </div>

        <div className="space-y-6">
          <WorkflowTimeline entityType="INVOICE" entityId={id} />
        </div>
      </div>
    </div>
  );
}
