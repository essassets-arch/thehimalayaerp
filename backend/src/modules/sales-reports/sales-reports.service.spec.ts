import { BadRequestException } from '@nestjs/common';
import { SalesReportsService } from './sales-reports.service';

describe('SalesReportsService', () => {
  let service: SalesReportsService;
  let queryRawMock: jest.Mock;

  beforeEach(() => {
    queryRawMock = jest.fn().mockResolvedValue([]);
    service = new SalesReportsService({ $queryRaw: queryRawMock } as any);
  });

  function flattenSqlCall(args: any[]): { text: string; values: any[] } {
    const [strings, ...rest] = args;
    const parts: string[] = [];
    const values: any[] = [];

    const collect = (item: any) => {
      if (item && typeof item === 'object' && typeof item.sql === 'string') {
        parts.push(item.sql);
        if (Array.isArray(item.values)) values.push(...item.values);
      } else if (item && typeof item === 'object' && Array.isArray(item.strings)) {
        parts.push(item.strings.join(' '));
        if (Array.isArray(item.values)) item.values.forEach(collect);
      } else {
        values.push(item);
      }
    };

    if (Array.isArray(strings)) {
      strings.forEach((chunk, idx) => {
        parts.push(chunk);
        if (idx < rest.length) collect(rest[idx]);
      });
    } else {
      collect(strings);
    }

    return { text: parts.join(' '), values };
  }

  it('scopes getSalesSummary via Customer.companyId instead of non-existent SalesOrder.companyId', async () => {
    await service.getSalesSummary(
      '2026-06-15',
      '2026-12-15',
      'user-1',
      'SUPER_ADMIN',
      'comp-1',
    );

    expect(queryRawMock).toHaveBeenCalledTimes(1);
    const { text, values } = flattenSqlCall(queryRawMock.mock.calls[0]);
    expect(text).toContain('JOIN "Customer" c ON o."customerId" = c.id');
    expect(text).toContain('o."deletedAt" IS NULL');
    expect(text).toContain('c."companyId" = ');
    expect(text).not.toContain('AND "companyId" =');
    expect(values).toContain('comp-1');
  });

  it('scopes getTopProducts via Customer.companyId and clamps limit safely', async () => {
    await service.getTopProducts(
      '2026-06-15',
      '2026-12-15',
      -5,
      'user-1',
      'SALES_EXECUTIVE',
      'comp-1',
    );

    expect(queryRawMock).toHaveBeenCalledTimes(1);
    const { text, values } = flattenSqlCall(queryRawMock.mock.calls[0]);
    expect(text).toContain('JOIN "Customer" c ON o."customerId" = c.id');
    expect(text).toContain('c."companyId" = ');
    expect(text).toContain('o."createdById" = ');
    expect(text).not.toContain('o."companyId"');
    expect(values).toContain('comp-1');
    expect(values).toContain('user-1');
    expect(values).toContain(1);
  });

  it('scopes getCustomerPerformance via Customer.companyId without referencing SalesOrder.companyId', async () => {
    await service.getCustomerPerformance(
      '2026-06-15',
      '2026-12-15',
      'user-1',
      'SUPER_ADMIN',
      'comp-1',
    );

    expect(queryRawMock).toHaveBeenCalledTimes(1);
    const { text, values } = flattenSqlCall(queryRawMock.mock.calls[0]);
    expect(text).toContain('c."companyId" = ');
    expect(text).not.toContain('o."companyId"');
    expect(values).toContain('comp-1');
  });

  it('defaults omitted dates safely and rejects malformed dates with 400 BadRequestException', async () => {
    await expect(
      service.getSalesSummary(undefined, undefined, 'u1', 'SUPER_ADMIN', 'c1'),
    ).resolves.toEqual([]);

    await expect(
      service.getSalesSummary('not-a-date', '2026-12-15', 'u1', 'SUPER_ADMIN', 'c1'),
    ).rejects.toThrow(BadRequestException);
  });
});
