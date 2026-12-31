'use client';

import { useEffect, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { StatusBadge } from '@/components/erp/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { backendFetch } from '@/lib/backendFetch';
import PaginationControl from '@/shared/components/PaginationControl';
import { useAuthStore } from '@/store/authStore';
import { formatInvoiceAmount, type InvoiceSummary } from './invoice';

const QUEUE_PATH = '/finance/invoices';
const PAGE_SIZE = 25;
const STATUS_OPTIONS = {
  DRAFT: 'Draft',
  POSTED: 'Posted',
  PARTIALLY_PAID: 'Partially paid',
  PAID: 'Paid',
  VOID: 'Void',
  CANCELLED: 'Cancelled',
  ALL: 'All statuses',
};
const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });

interface InvoicePage {
  items: InvoiceSummary[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export default function InvoicesDashboard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const userId = useAuthStore((state) => state.user?.id);
  const requestedStatus = searchParams.get('status');
  const status = requestedStatus && Object.hasOwn(STATUS_OPTIONS, requestedStatus) ? requestedStatus : 'DRAFT';
  const source = searchParams.get('source') === 'all' ? 'all' : 'dispatch';
  const search = searchParams.get('search')?.trim() ?? '';
  const requestedPage = Number(searchParams.get('page'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage >= 1 ? requestedPage : 1;

  const apiParams = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
  if (status !== 'ALL') apiParams.set('status', status);
  if (source === 'dispatch') apiParams.set('dispatchOnly', 'true');
  if (search) apiParams.set('search', search);

  const queueQuery = searchParams.toString();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['invoice-list', userId, apiParams.toString()],
    queryFn: () => backendFetch<InvoicePage>(`/api/backend/finance/invoices?${apiParams}`, { cacheTtlMs: 0 }),
    staleTime: 0,
  });
  const totalPages = data?.pagination.totalPages;

  useEffect(() => {
    // Posting the last draft on a page can remove that page from the queue.
    if (totalPages && page > totalPages && !isFetching && !error) {
      const params = new URLSearchParams(queueQuery);
      params.set('page', String(totalPages));
      router.replace(`${QUEUE_PATH}?${params}`, { scroll: false });
    }
  }, [error, isFetching, page, queueQuery, router, totalPages]);

  function updateQueue(patch: Record<string, string>) {
    const params = new URLSearchParams(queueQuery);
    for (const [name, value] of Object.entries(patch)) {
      if (value) params.set(name, value);
      else params.delete(name);
    }
    const nextQuery = params.toString();
    router.replace(nextQuery ? `${QUEUE_PATH}?${nextQuery}` : QUEUE_PATH, { scroll: false });
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = String(new FormData(event.currentTarget).get('search') ?? '').trim();
    updateQueue({ search: term, page: '' });
  }

  return (
    <section aria-labelledby="invoice-queue-heading" className="container mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="invoice-queue-heading" className="text-2xl font-semibold tracking-tight text-gray-900">Invoice Queue</h1>
        <Button type="button" variant="outline" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw aria-hidden="true" /> Refresh invoices
        </Button>
      </header>

      <Card>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <form role="search" aria-label="Search invoices" onSubmit={submitSearch} className="flex min-w-0 grow basis-64 items-end gap-2">
              <div className="grid min-w-0 flex-1 gap-1">
                <label htmlFor="invoice-search" className="font-medium">Search invoices</label>
                <Input key={search} id="invoice-search" name="search" type="search" defaultValue={search} placeholder="Invoice, order, or customer" />
              </div>
              <Button type="submit" variant="outline">Search</Button>
            </form>

            <div className="grid gap-1">
              <label htmlFor="invoice-source" className="font-medium">Invoice source</label>
              <select id="invoice-source" className="h-8 rounded-lg border border-input bg-background px-2" value={source} onChange={(event) => updateQueue({ source: event.target.value === 'all' ? 'all' : '', page: '' })}>
                <option value="dispatch">Dispatch invoices</option>
                <option value="all">All invoices</option>
              </select>
            </div>

            <div className="grid gap-1">
              <label htmlFor="invoice-status" className="font-medium">Status</label>
              <select id="invoice-status" className="h-8 rounded-lg border border-input bg-background px-2" value={status} onChange={(event) => updateQueue({ status: event.target.value === 'DRAFT' ? '' : event.target.value, page: '' })}>
                {Object.entries(STATUS_OPTIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>

          {isFetching && <p role="status" className="py-6 text-muted-foreground">Loading invoices…</p>}
          {!isFetching && error && <p role="alert" className="py-6 text-destructive">Unable to load invoices. {error.message}</p>}
          {!isFetching && !error && data && page <= data.pagination.totalPages && (
            data.items.length === 0 ? (
              <p role="status" className="py-8 text-center text-muted-foreground">No invoices match these filters.</p>
            ) : (
              <>
                <Table aria-label="Invoices">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Invoice</TableHead>
                      <TableHead>Sales order</TableHead>
                      <TableHead>Customer</TableHead>
                      <TableHead>Source</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((invoice) => (
                      <TableRow key={invoice.id}>
                        <TableCell data-label="Invoice">
                          <Link href={{ pathname: `${QUEUE_PATH}/${invoice.id}`, search: queueQuery }} className="font-semibold text-blue-700 underline-offset-4 hover:underline">
                            {invoice.invoiceNumber}
                          </Link>
                        </TableCell>
                        <TableCell data-label="Sales order">{invoice.salesOrder.orderNumber}</TableCell>
                        <TableCell data-label="Customer" className="whitespace-normal">{invoice.salesOrder.customer.companyName}</TableCell>
                        <TableCell data-label="Source">{invoice.dispatchId ? 'Dispatch' : 'Other'}</TableCell>
                        <TableCell data-label="Created">{dateFormat.format(new Date(invoice.createdAt))}</TableCell>
                        <TableCell data-label="Status"><StatusBadge status={invoice.status} /></TableCell>
                        <TableCell data-label="Total" className="text-right font-medium tabular-nums">{formatInvoiceAmount(invoice.totalAmount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                <PaginationControl currentPage={data.pagination.page} pageSize={data.pagination.limit} totalPages={data.pagination.totalPages} totalItems={data.pagination.total} onPageChange={(nextPage) => updateQueue({ page: nextPage === 1 ? '' : String(nextPage) })} />
              </>
            )
          )}
        </CardContent>
      </Card>
    </section>
  );
}
