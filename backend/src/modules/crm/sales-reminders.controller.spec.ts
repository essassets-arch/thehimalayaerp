import { ForbiddenException, NotFoundException, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SalesRemindersController } from './sales-reminders.controller';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { createMockPrismaService } from '../../../test/mocks/prisma.mock';

function createHttpContext(handler: Function, user: any): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => SalesRemindersController,
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('SalesRemindersController (Finance & Sales Access + Scope)', () => {
  let controller: SalesRemindersController;
  let prisma: any;
  let guard: PermissionsGuard;

  beforeEach(() => {
    PermissionsGuard.clearCache();
    prisma = createMockPrismaService();
    prisma.user.findUnique.mockResolvedValue({
      id: 'fin-1',
      email: 'sahad@himalayaerp.com',
      role: { code: 'FINANCE_MANAGER', name: 'Finance Manager', permissions: [] },
      userPermissions: [],
    });
    prisma.followUp = {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };
    prisma.user.findUnique.mockImplementation(async ({ where }: any) => {
      if (where?.id === 'fin-1') {
        return {
          id: 'fin-1',
          role: { code: 'FINANCE_MANAGER', name: 'Finance Manager', permissions: [] },
          userPermissions: [],
        };
      }
      return {
        id: 'drv-1',
        role: { code: 'DRIVER', name: 'Driver', permissions: [] },
        userPermissions: [],
      };
    });
    controller = new SalesRemindersController(prisma);
    guard = new PermissionsGuard(new Reflector(), prisma);
  });

  it('allows FINANCE_MANAGER through PermissionsGuard on read and write reminder handlers', async () => {
    const finUser = { sub: 'fin-1', role: 'FINANCE_MANAGER' };
    await expect(
      guard.canActivate(createHttpContext(SalesRemindersController.prototype.getDailyTasks, finUser)),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(createHttpContext(SalesRemindersController.prototype.list, finUser)),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(createHttpContext(SalesRemindersController.prototype.create, finUser)),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(createHttpContext(SalesRemindersController.prototype.complete, finUser)),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(createHttpContext(SalesRemindersController.prototype.dismiss, finUser)),
    ).resolves.toBe(true);
  });

  it('still denies unpermitted roles (e.g. DRIVER) with ForbiddenException', async () => {
    const driverUser = { sub: 'drv-1', role: 'DRIVER' };
    await expect(
      guard.canActivate(createHttpContext(SalesRemindersController.prototype.getDailyTasks, driverUser)),
    ).rejects.toThrow(ForbiddenException);
  });

  it('forces Finance-only moduleType filter even if Finance user queries module=All', async () => {
    await controller.getDailyTasks(
      { user: { sub: 'fin-1', role: 'FINANCE_MANAGER', companyId: 'comp-1' } },
      undefined,
      undefined,
      undefined,
      undefined,
      'All',
    );

    expect(prisma.followUp.findMany).toHaveBeenCalled();
    const firstWhere = prisma.followUp.findMany.mock.calls[0][0].where;
    expect(firstWhere.moduleType?.in).toEqual(
      expect.arrayContaining(['Payment', 'PaymentFollowup', 'Invoice', 'Finance']),
    );
    expect(firstWhere.moduleType?.in).not.toContain('Lead');
  });

  it('blocks Finance-only role from reading a Lead reminder by id while allowing Payment reminders', async () => {
    prisma.followUp.findUnique.mockResolvedValueOnce({
      id: 'rem-lead-1',
      moduleType: 'Lead',
      entityType: 'Lead',
      reminderAt: new Date('2026-12-19T10:00:00.000Z'),
    });

    await expect(
      controller.getById('rem-lead-1', { user: { sub: 'fin-1', role: 'FINANCE_MANAGER' } }),
    ).rejects.toThrow(NotFoundException);

    prisma.followUp.findUnique.mockResolvedValueOnce({
      id: 'rem-pay-1',
      moduleType: 'Payment',
      entityType: 'Payment',
      reminderAt: new Date('2026-12-19T10:00:00.000Z'),
      createdAt: new Date('2026-12-18T10:00:00.000Z'),
      notes: 'Follow up for invoice',
      status: 'Pending',
    });

    const result = await controller.getById('rem-pay-1', {
      user: { sub: 'fin-1', role: 'FINANCE_MANAGER' },
    });
    expect(result.id).toBe('rem-pay-1');
    expect(result.moduleType).toBe('Payment');
  });
});
