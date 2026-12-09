import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { SalesOrderStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { isTradingProduct } from '../../common/utils/trading-product.util';
import { WorkflowService } from '../workflow/workflow.service';
import { SequenceService } from '../../common/sequence/sequence.service';
import { Decimal } from '@prisma/client/runtime/library';
import {
  getQuotationSalesScope,
  getLeadSalesScope,
  getSalesScope,
  canAssignSalesOwner,
} from '../../common/utils/rbac.util';
import {
  parsePaginationParams,
  formatPaginatedResult,
} from '../../common/utils/pagination.util';


const SALES_EXECUTIVE_SELECT = {
  select: {
    id: true,
    name: true,
    email: true,
    employee: {
      select: {
        phoneNumber: true,
        companyPhoneNumber: true,
      },
    },
  },
};

@Injectable()
export class QuotationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workflowService: WorkflowService,
    private readonly sequenceService: SequenceService,
  ) {}

  private resolveSalesMobile(
    quotation: any,
    userMap?: Map<string, any>,
  ): string | null {
    const directPhone =
      quotation?.salesExecutive?.employee?.phoneNumber ||
      quotation?.salesExecutive?.employee?.companyPhoneNumber;
    if (directPhone && String(directPhone).trim()) {
      return String(directPhone).trim();
    }

    const leadPhone =
      quotation?.lead?.salesExecutive?.employee?.phoneNumber ||
      quotation?.lead?.salesExecutive?.employee?.companyPhoneNumber;
    if (leadPhone && String(leadPhone).trim()) {
      return String(leadPhone).trim();
    }

    if (quotation?.createdById && userMap?.has(quotation.createdById)) {
      const creator = userMap.get(quotation.createdById);
      const creatorPhone =
        creator?.employee?.phoneNumber || creator?.employee?.companyPhoneNumber;
      if (creatorPhone && String(creatorPhone).trim()) {
        return String(creatorPhone).trim();
      }
    }

    return null;
  }

  async listQuotations(
    companyId?: string,
    search?: string,
    userId?: string,
    role?: string,
    includeDeleted: boolean = false,
    paginationQuery?: { page?: string | number; limit?: string | number; pageSize?: string | number },
  ) {
    const scope = getQuotationSalesScope(userId, role);
    const pagination = parsePaginationParams(paginationQuery, 50, 100);

    const andClauses: any[] = [];
    if (scope && Object.keys(scope).length > 0) {
      andClauses.push(scope);
    }
    if (!includeDeleted) {
      andClauses.push({ deletedAt: null });
    }
    if (companyId) {
      andClauses.push({
        OR: [{ companyId }, { companyId: null }],
      });
    }
    if (search && search.trim()) {
      const q = search.trim();
      andClauses.push({
        OR: [
          { quotationNumber: { contains: q, mode: 'insensitive' } },
          { lead: { companyName: { contains: q, mode: 'insensitive' } } },
          { lead: { projectName: { contains: q, mode: 'insensitive' } } },
          { siteInchargeName: { contains: q, mode: 'insensitive' } },
          { remarks: { contains: q, mode: 'insensitive' } },
        ],
      });
    }

    const where: any = andClauses.length > 0 ? { AND: andClauses } : {};

    const [quotations, total] = await Promise.all([
      this.prisma.quotation.findMany({
        where,
        ...(pagination.hasExplicitPagination
          ? { skip: pagination.skip, take: pagination.take }
          : {}),
        include: {
          workflowState: { select: { id: true, code: true, name: true } },
          salesExecutive: SALES_EXECUTIVE_SELECT,
          lead: {
            select: {
              id: true,
              leadNumber: true,
              companyName: true,
              projectName: true,
              groupName: true,
              gstName: true,
              gstNumber: true,
              contactPerson: true,
              phone: true,
              address: true,
              salesExecutive: SALES_EXECUTIVE_SELECT,
            },
          },
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  sku: true,
                  unit: true,
                  category: true,
                  hsnCode: true,
                  gstRate: true,
                  dispatchCategory: true,
                  productType: true,
                },
              },
            },
          },
          selectedTerms: { orderBy: { sortOrder: 'asc' }, take: 15 },
          salesOrder: { select: { id: true, orderNumber: true, status: true } },
          sourceSalesOrders: { select: { id: true, orderNumber: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      pagination.hasExplicitPagination
        ? this.prisma.quotation.count({ where })
        : Promise.resolve(0),
    ]);

    const customerIds = Array.from(
      new Set(
        quotations
          .map((q) => q.customerId)
          .filter((id): id is string => !!id),
      ),
    );

    const missingCreatorIds = Array.from(
      new Set(
        quotations
          .filter(
            (q) =>
              !q.salesExecutive?.employee?.phoneNumber &&
              !q.salesExecutive?.employee?.companyPhoneNumber &&
              !q.lead?.salesExecutive?.employee?.phoneNumber &&
              !q.lead?.salesExecutive?.employee?.companyPhoneNumber &&
              q.createdById,
          )
          .map((q) => q.createdById as string),
      ),
    );

    const [customers, creators] = await Promise.all([
      customerIds.length > 0
        ? this.prisma.customer.findMany({
            where: { id: { in: customerIds } },
            select: {
              id: true,
              companyName: true,
              contactPerson: true,
              phone: true,
              email: true,
              gstin: true,
              billingAddress: true,
              shippingAddress: true,
              customerCode: true,
            },
          })
        : Promise.resolve([]),
      missingCreatorIds.length > 0
        ? this.prisma.user.findMany({
            where: { id: { in: missingCreatorIds } },
            select: {
              id: true,
              name: true,
              email: true,
              employee: {
                select: {
                  phoneNumber: true,
                  companyPhoneNumber: true,
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    const customerMap = new Map<string, any>(customers.map((c: any): [string, any] => [c.id, c]));
    const creatorMap = new Map<string, any>(creators.map((u: any): [string, any] => [u.id, u]));

    const quotationsMapped = quotations.map((q) => {
      const cust = q.customerId ? customerMap.get(q.customerId) || null : null;
      const leadName = q.lead?.companyName || q.lead?.projectName || '';
      const directCustName = cust?.companyName || '';
      const customerName = (q.leadId || q.lead ? leadName || directCustName : directCustName) || '';
      const groupName = (q.leadId || q.lead
        ? q.lead?.groupName || cust?.companyName || ''
        : cust?.companyName || '') || '';
      const gstName = (q.leadId || q.lead
        ? q.lead?.gstName || q.lead?.companyName || cust?.companyName || ''
        : cust?.companyName || '') || customerName;
      const gstNumber = (q.leadId || q.lead
        ? q.lead?.gstNumber || cust?.gstin || ''
        : cust?.gstin || '') || '';

      const salesMobile = this.resolveSalesMobile(q, creatorMap);
      const siteInchargeName =
        (q as any).siteInchargeName ||
        (q as any).contactPerson ||
        q.lead?.contactPerson ||
        cust?.contactPerson ||
        '';
      const siteInchargeMobile =
        (q as any).siteInchargeMobile ||
        (q as any).phone ||
        q.lead?.phone ||
        cust?.phone ||
        '';

      const resolvedAddress =
        q.address ||
        q.lead?.address ||
        cust?.shippingAddress ||
        cust?.billingAddress ||
        (cust as any)?.address ||
        null;
      const resolvedDeliveryAddress =
        q.deliveryAddress ||
        (typeof resolvedAddress === 'string'
          ? resolvedAddress
          : (resolvedAddress as any)?.deliveryAddress ||
            [
              (resolvedAddress as any)?.line1 || (resolvedAddress as any)?.addressLine1,
              (resolvedAddress as any)?.city,
              (resolvedAddress as any)?.state || (resolvedAddress as any)?.stateName,
              (resolvedAddress as any)?.pincode,
            ]
              .filter(Boolean)
              .join(', ')) ||
        null;

      return {
        ...q,
        customer: cust,
        customerName,
        groupName,
        gstName,
        gstNumber,
        contactPerson: siteInchargeName,
        siteInchargeName,
        siteInchargeMobile,
        phone: siteInchargeMobile,
        address: resolvedAddress,
        deliveryAddress: resolvedDeliveryAddress,
        salesExecutiveMobile: salesMobile,
        salesExecutivePhone: salesMobile,
        salesExecutive: q.salesExecutive
          ? {
              ...q.salesExecutive,
              phoneNumber: salesMobile,
              phone: salesMobile,
              mobile: salesMobile,
            }
          : null,
      };
    });

    return formatPaginatedResult(
      quotationsMapped,
      total || quotationsMapped.length,
      pagination,
    );
  }

  async getQuotation(
    id: string,
    companyId?: string,
    userId?: string,
    role?: string,
    includeDeleted: boolean = false,
  ) {
    const scope = getQuotationSalesScope(userId, role);
    const andClauses: any[] = [{ id }];
    if (scope && Object.keys(scope).length > 0) {
      andClauses.push(scope);
    }
    if (!includeDeleted) {
      andClauses.push({ deletedAt: null });
    }
    if (companyId) {
      andClauses.push({
        OR: [{ companyId }, { companyId: null }],
      });
    }

    const quotation = await this.prisma.quotation.findFirst({
      where: { AND: andClauses },
      include: {
        workflowState: true,
        salesExecutive: SALES_EXECUTIVE_SELECT,
        items: { include: { product: true } },
        selectedTerms: { orderBy: { sortOrder: 'asc' } },
        lead: {
          include: {
            salesExecutive: SALES_EXECUTIVE_SELECT,
          },
        },
        parentQuotation: true,
        childQuotations: {
          include: { workflowState: true },
          orderBy: { version: 'asc' },
        },
        salesOrder: true,
        sourceSalesOrders: true,
      },
    });
    if (!quotation) throw new NotFoundException('Quotation not found');
    let customer: any = null;
    if (quotation.customerId) {
      customer = await this.prisma.customer.findFirst({
        where: { id: quotation.customerId },
      });
    }
    const leadName = quotation.lead?.companyName || quotation.lead?.projectName || '';
    const directCustName = customer?.companyName || '';
    const customerName = (quotation.leadId || quotation.lead ? leadName || directCustName : directCustName) || '';
    const groupName = (quotation.leadId || quotation.lead
      ? quotation.lead?.groupName || customer?.companyName || ''
      : customer?.companyName || '') || '';
    const gstName = (quotation.leadId || quotation.lead
      ? quotation.lead?.gstName || quotation.lead?.companyName || customer?.companyName || ''
      : customer?.companyName || '') || customerName;
    const gstNumber = (quotation.leadId || quotation.lead
      ? quotation.lead?.gstNumber || customer?.gstin || ''
      : customer?.gstin || '') || '';

    let creatorUser: any = null;
    if (
      !quotation.salesExecutive?.employee?.phoneNumber &&
      !quotation.salesExecutive?.employee?.companyPhoneNumber &&
      !quotation.lead?.salesExecutive?.employee?.phoneNumber &&
      !quotation.lead?.salesExecutive?.employee?.companyPhoneNumber &&
      quotation.createdById
    ) {
      creatorUser = await this.prisma.user.findUnique({
        where: { id: quotation.createdById },
        select: {
          id: true,
          name: true,
          email: true,
          employee: {
            select: {
              phoneNumber: true,
              companyPhoneNumber: true,
            },
          },
        },
      });
    }

    const creatorMap = creatorUser
      ? new Map([[creatorUser.id, creatorUser]])
      : undefined;
    const salesMobile = this.resolveSalesMobile(quotation, creatorMap);
    const siteInchargeName =
      (quotation as any).siteInchargeName ||
      (quotation as any).contactPerson ||
      quotation.lead?.contactPerson ||
      customer?.contactPerson ||
      '';
    const siteInchargeMobile =
      (quotation as any).siteInchargeMobile ||
      (quotation as any).phone ||
      quotation.lead?.phone ||
      customer?.phone ||
      '';

      const resolvedAddress =
        quotation.address ||
        quotation.lead?.address ||
        customer?.shippingAddress ||
        customer?.billingAddress ||
        (customer as any)?.address ||
        null;
      const resolvedDeliveryAddress =
        quotation.deliveryAddress ||
        (typeof resolvedAddress === 'string'
          ? resolvedAddress
          : (resolvedAddress as any)?.deliveryAddress ||
            [
              (resolvedAddress as any)?.line1 || (resolvedAddress as any)?.addressLine1,
              (resolvedAddress as any)?.city,
              (resolvedAddress as any)?.state || (resolvedAddress as any)?.stateName,
              (resolvedAddress as any)?.pincode,
            ]
              .filter(Boolean)
              .join(', ')) ||
        null;

    return {
      ...quotation,
      customer,
      customerName,
      groupName,
      gstName,
      gstNumber,
      contactPerson: siteInchargeName,
      siteInchargeName,
      siteInchargeMobile,
      phone: siteInchargeMobile,
      address: resolvedAddress,
      deliveryAddress: resolvedDeliveryAddress,
      salesExecutiveMobile: salesMobile,
      salesExecutivePhone: salesMobile,
      salesExecutive: quotation.salesExecutive
        ? {
            ...quotation.salesExecutive,
            phoneNumber: salesMobile,
            phone: salesMobile,
            mobile: salesMobile,
          }
        : null,
    };
  }

  private calculate(items: any[], expectedTransportationCost: number = 0) {
    let subtotal = new Decimal(0);
    let discount = new Decimal(0);
    let itemsTax = new Decimal(0);
    let detectedGstRate: Decimal | null = null;
    const processedItems = (items || []).map((item) => {
      const gross = new Decimal(item.quantity).mul(item.unitPrice);
      const itemDiscount = new Decimal(item.discount || 0);
      const taxable = gross.sub(itemDiscount);
      let itemTaxAmount: Decimal;
      let effectiveRate: Decimal;
      const rateInput = (item.taxRate !== undefined && item.taxRate !== null && item.taxRate !== '')
        ? item.taxRate
        : (item.taxPercent !== undefined && item.taxPercent !== null && item.taxPercent !== '')
          ? item.taxPercent
          : item.tax;

      if (rateInput !== undefined && rateInput !== null && rateInput !== '') {
        const rawTax = new Decimal(rateInput);
        if (rawTax.lte(28) && rawTax.gte(0)) {
          // Indian GST slabs (0, 3, 5, 12, 18, 28)
          itemTaxAmount = taxable.mul(rawTax).div(100);
          effectiveRate = rawTax;
          if (detectedGstRate === null && rawTax.gt(0)) detectedGstRate = rawTax;
        } else if (taxable.gt(0)) {
          // Check if rawTax was sent as rupee amount (e.g. ₹72 on ₹400 taxable = 18%)
          const calcRate = rawTax.mul(100).div(taxable);
          if (calcRate.lte(28)) {
            itemTaxAmount = rawTax;
            effectiveRate = calcRate;
            if (detectedGstRate === null && calcRate.gt(0)) detectedGstRate = calcRate;
          } else {
            itemTaxAmount = taxable.mul(rawTax).div(100);
            effectiveRate = rawTax;
            if (detectedGstRate === null && rawTax.gt(0)) detectedGstRate = rawTax;
          }
        } else {
          itemTaxAmount = rawTax;
          effectiveRate = new Decimal(0);
        }
      } else {
        itemTaxAmount = new Decimal(0);
        effectiveRate = new Decimal(0);
      }
      const lineTotal = taxable.add(itemTaxAmount);
      subtotal = subtotal.add(gross);
      discount = discount.add(itemDiscount);
      itemsTax = itemsTax.add(itemTaxAmount);
      return {
        ...item,
        tax: effectiveRate.toNumber(),
        taxRate: effectiveRate.toNumber(),
        taxAmount: itemTaxAmount.toNumber(),
        lineTotal: lineTotal.toNumber(),
      };
    });

    const transport = new Decimal(expectedTransportationCost || 0);
    const itemsTaxable = subtotal.sub(discount);
    const effectiveGstRate = itemsTaxable.gt(0)
      ? itemsTax.mul(100).div(itemsTaxable)
      : (detectedGstRate ?? new Decimal(0));
    const transportTax = transport.mul(effectiveGstRate).div(100);
    const totalTax = itemsTax.add(transportTax);
    const taxableSubtotal = itemsTaxable.add(transport);
    const grandTotal = taxableSubtotal.add(totalTax);

    return {
      processedItems,
      subtotal: subtotal.toNumber(),
      discount: discount.toNumber(),
      tax: totalTax.toNumber(),
      total: grandTotal.toNumber(),
    };
  }

  private validateAndExtractPaymentTerms(
    dto: any,
    userRole?: string,
  ): { paymentTerms?: string; paymentTermDays?: number | null } {
    let days: number | undefined = undefined;
    if (
      dto.paymentTermDays !== undefined &&
      dto.paymentTermDays !== null &&
      dto.paymentTermDays !== ''
    ) {
      days = Number(dto.paymentTermDays);
    } else if (dto.paymentTerms) {
      const match = String(dto.paymentTerms).match(/^(\d+)\s*Days?$/i);
      if (match) {
        days = parseInt(match[1], 10);
      }
    }

    const normalizedRole = String(userRole || '')
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    const isSpecialRole = ['SUPER_SALES', 'SUPER_ADMIN', 'ADMIN'].includes(
      normalizedRole,
    );
    const maxPaymentTermDays = isSpecialRole ? 90 : 20;

    if (days !== undefined && !isNaN(days)) {
      if (days > maxPaymentTermDays) {
        throw new BadRequestException(
          `Payment terms cannot exceed ${maxPaymentTermDays} days.`,
        );
      }
      const paymentTerms = dto.paymentTerms || `${days} Days`;
      return { paymentTerms, paymentTermDays: days };
    } else if (dto.paymentTerms) {
      return { paymentTerms: String(dto.paymentTerms), paymentTermDays: null };
    }

    return {};
  }

  async createQuotation(
    dto: any,
    userId: string,
    companyId?: string,
    role?: string,
  ) {
    const initialState =
      await this.workflowService.getInitialState('QUOTATION');
    const resolvedCompanyId =
      companyId ||
      dto.companyId ||
      (await this.prisma.company.findFirst({ select: { id: true } }))?.id;
    if (!resolvedCompanyId)
      throw new BadRequestException('Company is required');
    if (!dto.leadId && !dto.customerId)
      throw new BadRequestException('Lead or customer is required');

    let leadSalesExecutiveId: string | null = null;
    if (dto.leadId) {
      const leadObj = await this.prisma.lead.findFirst({
        where: {
          id: dto.leadId,
          ...(resolvedCompanyId ? { companyId: resolvedCompanyId } : {}),
          ...getLeadSalesScope(userId, role),
        },
        select: {
          salesExecutiveId: true,
          assignedToId: true,
          createdById: true,
        },
      });
      if (!leadObj) {
        throw new NotFoundException('Lead not found');
      }
      leadSalesExecutiveId =
        leadObj.salesExecutiveId || leadObj.assignedToId || leadObj.createdById;

      // Duplicate prevention: if an active quotation already exists for this lead, return it
      if (!dto.allowMultiple && !dto.forceNew) {
        const existingQuotation = await this.prisma.quotation.findFirst({
          where: {
            leadId: dto.leadId,
            ...(resolvedCompanyId ? { companyId: resolvedCompanyId } : {}),
            deletedAt: null,
          },
          include: {
            workflowState: true,
            salesExecutive: SALES_EXECUTIVE_SELECT,
            items: { include: { product: true } },
            selectedTerms: { orderBy: { sortOrder: 'asc' } },
            lead: true,
          },
          orderBy: { createdAt: 'desc' },
        });
        if (existingQuotation) {
          const salesMobile = this.resolveSalesMobile(existingQuotation);
          const siteInchargeName =
            (existingQuotation as any).siteInchargeName ||
            (existingQuotation as any).contactPerson ||
            existingQuotation.lead?.contactPerson ||
            '';
          const siteInchargeMobile =
            (existingQuotation as any).siteInchargeMobile ||
            (existingQuotation as any).phone ||
            existingQuotation.lead?.phone ||
            '';
          return {
            ...existingQuotation,
            contactPerson: siteInchargeName,
            siteInchargeName,
            siteInchargeMobile,
            phone: siteInchargeMobile,
            salesExecutiveMobile: salesMobile,
            salesExecutivePhone: salesMobile,
            salesExecutive: existingQuotation.salesExecutive
              ? {
                  ...existingQuotation.salesExecutive,
                  phoneNumber: salesMobile,
                  phone: salesMobile,
                  mobile: salesMobile,
                }
              : null,
          };
        }
      }
    }

    const paymentTermInfo = this.validateAndExtractPaymentTerms(dto, role);
    const resolvedItems = await Promise.all(
      (dto.items || []).map(async (item: any) => {
        let product = await this.prisma.product.findFirst({
          where: {
            isActive: true,
            OR: [
              ...(item.productId
                ? [{ id: item.productId }, { publicId: item.productId }]
                : []),
              ...(item.productCode
                ? [{ sku: item.productCode }, { publicId: item.productCode }]
                : []),
              ...(item.productName
                ? [
                    {
                      name: {
                        equals: item.productName,
                        mode: 'insensitive' as const,
                      },
                    },
                  ]
                : []),
            ],
          },
          select: { id: true },
        });

        if (!product) {
          product = await this.prisma.product.findFirst({
            where: { isActive: true },
            select: { id: true },
          });
        }

        if (!product) {
          throw new BadRequestException(
            `Product "${item.productName || item.productCode || item.productId || 'Unknown'}" was not found in the product database.`,
          );
        }
        return { ...item, productId: product.id };
      }),
    );
    const transportCost = Number(
      dto.expectedTransportationCost ?? dto.transportCharge ?? 0,
    );
    const totals = this.calculate(resolvedItems, transportCost);
    if (!totals.processedItems.length)
      throw new BadRequestException('At least one quotation item is required');
    const quotationNumber =
      await this.sequenceService.generateQuotationNumber();

    const isManager = canAssignSalesOwner(role);
    let resolvedSalesExecutiveId = isManager
      ? dto.salesExecutiveId || leadSalesExecutiveId || userId
      : leadSalesExecutiveId || userId;

    if (resolvedSalesExecutiveId) {
      const execExists = await this.prisma.user.findFirst({
        where: { id: resolvedSalesExecutiveId },
        select: { id: true },
      });
      if (!execExists) {
        resolvedSalesExecutiveId = null;
      }
    }

    const rawTerms = Array.isArray(dto.selectedTerms)
      ? dto.selectedTerms
      : Array.isArray(dto.terms)
        ? dto.terms
        : null;

    const termsToSave =
      rawTerms !== null
        ? rawTerms
            .filter((t: any) => Boolean(t))
            .map((t: any, index: number) => ({
              termId: t.termId || t.id || null,
              text: String(t.text || t.label || t.title || (typeof t === 'string' ? t : '') || '').trim(),
              sortOrder:
                t.sortOrder !== undefined ? Number(t.sortOrder) : index + 1,
            }))
            .filter((t: any) => Boolean(t.text))
        : [
            { termId: 'payment-terms', text: 'Payment Terms', sortOrder: 1 },
            {
              termId: 'unloading-breakage',
              text: 'Unloading at Client scope & breakage risk & responsibility',
              sortOrder: 2,
            },
            {
              termId: 'delivery-timeline',
              text: 'Delivery timeline',
              sortOrder: 3,
            },
            {
              termId: 'jurisdiction',
              text: 'Any Dispute Shall Be Subject To Ahmedabad Jurisdiction',
              sortOrder: 4,
            },
            {
              termId: 'manufacturer-test-report',
              text: 'Manufacturer Test Report shall be provided',
              sortOrder: 5,
            },
            {
              termId: 'colour-options',
              text: 'Different Colour Options available at additional 10% cost',
              sortOrder: 6,
            },
          ];

    const computedDeliveryAddress =
      dto.deliveryAddress !== undefined && dto.deliveryAddress !== null && String(dto.deliveryAddress).trim() !== ''
        ? String(dto.deliveryAddress).trim()
        : (dto.addressLine1 || dto.city || dto.stateName || dto.state || dto.pincode)
          ? [dto.addressLine1, dto.city, dto.stateName || dto.state, dto.pincode].filter(Boolean).join(', ')
          : (dto.address ? (typeof dto.address === 'string' ? dto.address : (dto.address.deliveryAddress || [dto.address.line1 || dto.address.addressLine1, dto.address.city, dto.address.state, dto.address.pincode].filter(Boolean).join(', '))) : null);

    const computedAddressObj =
      dto.address !== undefined && dto.address !== null
        ? dto.address
        : (dto.addressLine1 !== undefined || dto.city !== undefined || dto.stateName !== undefined || dto.state !== undefined || dto.pincode !== undefined || computedDeliveryAddress)
          ? {
              line1: dto.addressLine1 || (typeof computedDeliveryAddress === 'string' ? computedDeliveryAddress.split(',')[0].trim() : '') || '',
              addressLine1: dto.addressLine1 || (typeof computedDeliveryAddress === 'string' ? computedDeliveryAddress.split(',')[0].trim() : '') || '',
              city: dto.city || '',
              state: dto.stateName || dto.state || '',
              stateName: dto.stateName || dto.state || '',
              pincode: dto.pincode || '',
              country: dto.country || 'India',
              deliveryAddress: computedDeliveryAddress || '',
            }
          : null;

    const quotation = await this.prisma.quotation.create({
      data: {
        quotationNumber,
        companyId: resolvedCompanyId,
        leadId: dto.leadId,
        customerId: dto.customerId,
        salesExecutiveId: resolvedSalesExecutiveId,
        validUntil: dto.validUntil
          ? new Date(dto.validUntil)
          : dto.validTill
            ? new Date(dto.validTill)
            : null,
        subtotal: totals.subtotal,
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        expectedTransportationCost: Number(
          dto.expectedTransportationCost ?? dto.transportCharge ?? 0,
        ),
        remarks:
          dto.remarks !== undefined
            ? dto.remarks
            : dto.notes !== undefined
              ? dto.notes
              : null,
        siteInchargeName: (dto.siteInchargeName || dto.contactPerson || '').trim() || null,
        siteInchargeMobile: (dto.siteInchargeMobile || dto.phone || '').trim() || null,
        deliveryAddress: computedDeliveryAddress ? String(computedDeliveryAddress).trim() : null,
        address: computedAddressObj,
        paymentTerms: paymentTermInfo.paymentTerms,
        paymentTermDays: paymentTermInfo.paymentTermDays,
        workflowStateId: initialState.id,
        createdById: userId,
        items: {
          create: totals.processedItems.map((item: any) => ({
            productId: item.productId,
            description:
              item.description ||
              item.specification ||
              item.productDetails ||
              '',
            quantity:
              item.quantity !== undefined &&
              item.quantity !== null &&
              item.quantity !== ''
                ? Number(item.quantity)
                : Number(item.qty || 0),
            unitPrice: item.unitPrice,
            discount: item.discount || 0,
            tax: item.tax || 0,
            lineTotal: item.lineTotal,
          })),
        },
        selectedTerms: {
          create: termsToSave.map((term: any) => ({
            termId: term.termId,
            text: term.text,
            sortOrder: term.sortOrder,
          })),
        },
      },
      include: {
        workflowState: true,
        salesExecutive: SALES_EXECUTIVE_SELECT,
        items: { include: { product: true } },
        selectedTerms: { orderBy: { sortOrder: 'asc' } },
        lead: true,
      },
    });

    if (dto.leadId) {
      const leadUpdateData: any = {};
      if (dto.siteInchargeName || dto.contactPerson) {
        leadUpdateData.contactPerson = (dto.siteInchargeName || dto.contactPerson).trim();
      }
      if (dto.siteInchargeMobile || dto.phone) {
        leadUpdateData.phone = (dto.siteInchargeMobile || dto.phone).trim();
      }
      if (computedAddressObj || computedDeliveryAddress) {
        leadUpdateData.address = computedAddressObj || {
          line1: dto.addressLine1 || computedDeliveryAddress || '',
          city: dto.city || '',
          state: dto.stateName || dto.state || '',
          pincode: dto.pincode || '',
          deliveryAddress: computedDeliveryAddress || ''
        };
      }
      const quotationState = await this.prisma.workflowState.findFirst({
        where: { workflow: { code: 'LEAD' }, code: 'QUOTATION_SENT' },
      });
      if (quotationState) {
        leadUpdateData.workflowStateId = quotationState.id;
      }
      if (Object.keys(leadUpdateData).length > 0) {
        await this.prisma.lead
          .update({
            where: { id: dto.leadId },
            data: leadUpdateData,
          })
          .catch(() => {});
      }
    }

    const createdSalesMobile = this.resolveSalesMobile(quotation);
    const siteInchargeName =
      dto.siteInchargeName ||
      dto.contactPerson ||
      quotation.lead?.contactPerson ||
      '';
    const siteInchargeMobile =
      dto.siteInchargeMobile ||
      dto.phone ||
      quotation.lead?.phone ||
      '';
    const resolvedAddress =
      quotation.address ||
      quotation.lead?.address ||
      computedAddressObj ||
      null;
    const resolvedDeliveryAddress =
      quotation.deliveryAddress ||
      computedDeliveryAddress ||
      (typeof resolvedAddress === 'string'
        ? resolvedAddress
        : (resolvedAddress as any)?.deliveryAddress ||
          [
            (resolvedAddress as any)?.line1 || (resolvedAddress as any)?.addressLine1,
            (resolvedAddress as any)?.city,
            (resolvedAddress as any)?.state || (resolvedAddress as any)?.stateName,
            (resolvedAddress as any)?.pincode,
          ]
            .filter(Boolean)
            .join(', ')) ||
      null;

    return {
      ...quotation,
      contactPerson: siteInchargeName,
      siteInchargeName,
      siteInchargeMobile,
      phone: siteInchargeMobile,
      address: resolvedAddress,
      deliveryAddress: resolvedDeliveryAddress,
      salesExecutiveMobile: createdSalesMobile,
      salesExecutivePhone: createdSalesMobile,
      salesExecutive: quotation.salesExecutive
        ? {
            ...quotation.salesExecutive,
            phoneNumber: createdSalesMobile,
            phone: createdSalesMobile,
            mobile: createdSalesMobile,
          }
        : null,
    };
  }

  async updateQuotation(
    id: string,
    dto: any,
    userId: string,
    companyId?: string,
    role?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const scope = getSalesScope(userId, role, 'Quotation');
      const andClauses: any[] = [{ id }, { deletedAt: null }];
      if (scope && Object.keys(scope).length > 0) {
        andClauses.push(scope);
      }
      if (companyId) {
        andClauses.push({
          OR: [{ companyId }, { companyId: null }],
        });
      }

      const quotation = await tx.quotation.findFirst({
        where: { AND: andClauses },
        include: { workflowState: true },
      });
      if (!quotation) throw new NotFoundException('Quotation not found');
      const lockedStates = [
        'APPROVED',
        'QUOTATION_APPROVED',
        'CONVERTED',
        'CONVERTED_TO_SO',
        'REJECTED',
        'QUOTATION_REJECTED',
        'CANCELLED',
        'SUPERSEDED',
      ];
      if (lockedStates.includes(quotation.workflowState?.code || '')) {
        throw new BadRequestException(
          `Quotations in state "${quotation.workflowState?.code || 'unknown'}" are locked and cannot be edited`,
        );
      }
      const paymentTermInfo = this.validateAndExtractPaymentTerms(dto, role);

      const resolvedItems = dto.items
        ? await Promise.all(
            (dto.items || []).map(async (item: any) => {
              let product = await tx.product.findFirst({
                where: {
                  isActive: true,
                  OR: [
                    ...(item.productId
                      ? [{ id: item.productId }, { publicId: item.productId }]
                      : []),
                    ...(item.productCode
                      ? [
                          { sku: item.productCode },
                          { publicId: item.productCode },
                        ]
                      : []),
                    ...(item.productName
                      ? [
                          {
                            name: {
                              equals: item.productName,
                              mode: 'insensitive' as const,
                            },
                          },
                        ]
                      : []),
                  ],
                },
                select: { id: true },
              });

              if (!product) {
                product = await tx.product.findFirst({
                  where: { isActive: true },
                  select: { id: true },
                });
              }

              if (!product) {
                throw new BadRequestException(
                  `Product "${item.productName || item.productCode || item.productId || 'Unknown'}" was not found in the product database.`,
                );
              }
              return { ...item, productId: product.id };
            }),
          )
        : null;

      const expectedTransportationCost =
        dto.expectedTransportationCost !== undefined &&
        dto.expectedTransportationCost !== null
          ? Number(dto.expectedTransportationCost)
          : dto.transportCharge !== undefined && dto.transportCharge !== null
            ? Number(dto.transportCharge)
            : undefined;

      const effectiveTransport = expectedTransportationCost !== undefined
        ? expectedTransportationCost
        : Number(quotation.expectedTransportationCost || 0);

      const totals = resolvedItems ? this.calculate(resolvedItems, effectiveTransport) : null;
      if (dto.items && !totals?.processedItems.length)
        throw new BadRequestException(
          'At least one quotation item is required',
        );
      if (dto.items)
        await tx.quotationItem.deleteMany({ where: { quotationId: id } });
      const computedDeliveryAddress =
        dto.deliveryAddress !== undefined && dto.deliveryAddress !== null && String(dto.deliveryAddress).trim() !== ''
          ? String(dto.deliveryAddress).trim()
          : (dto.addressLine1 || dto.city || dto.stateName || dto.state || dto.pincode)
            ? [dto.addressLine1, dto.city, dto.stateName || dto.state, dto.pincode].filter(Boolean).join(', ')
            : undefined;

      const computedAddressObj =
        dto.address !== undefined && dto.address !== null
          ? dto.address
          : (dto.addressLine1 !== undefined || dto.city !== undefined || dto.stateName !== undefined || dto.state !== undefined || dto.pincode !== undefined || computedDeliveryAddress !== undefined)
            ? {
                line1: dto.addressLine1 || (typeof computedDeliveryAddress === 'string' ? computedDeliveryAddress.split(',')[0].trim() : '') || '',
                addressLine1: dto.addressLine1 || (typeof computedDeliveryAddress === 'string' ? computedDeliveryAddress.split(',')[0].trim() : '') || '',
                city: dto.city || '',
                state: dto.stateName || dto.state || '',
                stateName: dto.stateName || dto.state || '',
                pincode: dto.pincode || '',
                country: dto.country || 'India',
                deliveryAddress: computedDeliveryAddress || '',
              }
            : undefined;

      // 1. If leadId is present or updated, update the associated Lead's name, group, GST details
      const targetLeadId =
        dto.leadId !== undefined ? dto.leadId : quotation.leadId;
      if (targetLeadId) {
        await tx.lead
          .update({
            where: { id: targetLeadId },
            data: {
              companyName:
                dto.customerName !== undefined ? dto.customerName : undefined,
              groupName:
                dto.groupName !== undefined ? dto.groupName : undefined,
              gstName: dto.gstName !== undefined ? dto.gstName : undefined,
              gstNumber:
                dto.gstNumber !== undefined ? dto.gstNumber || null : undefined,
              contactPerson:
                dto.siteInchargeName !== undefined
                  ? dto.siteInchargeName
                  : dto.contactPerson !== undefined
                    ? dto.contactPerson
                    : undefined,
              phone:
                dto.siteInchargeMobile !== undefined
                  ? dto.siteInchargeMobile
                  : dto.phone !== undefined
                    ? dto.phone
                    : undefined,
              ...(computedAddressObj !== undefined || computedDeliveryAddress !== undefined ? {
                address: computedAddressObj || {
                  line1: dto.addressLine1 || computedDeliveryAddress || '',
                  city: dto.city || '',
                  state: dto.stateName || dto.state || '',
                  pincode: dto.pincode || '',
                  deliveryAddress: computedDeliveryAddress || ''
                }
              } : {}),
            },
          })
          .catch(() => {});
      }

      // 2. If customerId is present or updated, update the associated Customer's name and GST
      const targetCustomerId =
        dto.customerId !== undefined ? dto.customerId : quotation.customerId;
      if (targetCustomerId) {
        await tx.customer
          .update({
            where: { id: targetCustomerId },
            data: {
              companyName:
                dto.customerName !== undefined ? dto.customerName : undefined,
              gstin:
                dto.gstNumber !== undefined ? dto.gstNumber || null : undefined,
            },
          })
          .catch(() => {});
      }

      // 3. Update Selected Terms if provided
      const rawUpdateTerms =
        dto.selectedTerms !== undefined ? dto.selectedTerms : dto.terms;
      if (Array.isArray(rawUpdateTerms)) {
        await tx.quotationTerm.deleteMany({ where: { quotationId: id } });
        if (rawUpdateTerms.length > 0) {
          await tx.quotationTerm.createMany({
            data: rawUpdateTerms
              .filter((t: any) => Boolean(t))
              .map((t: any, index: number) => ({
                quotationId: id,
                termId: t.termId || t.id || null,
                text: String(t.text || t.label || t.title || (typeof t === 'string' ? t : '') || '').trim(),
                sortOrder:
                  t.sortOrder !== undefined ? Number(t.sortOrder) : index + 1,
              }))
              .filter((t: any) => Boolean(t.text)),
          });
        }
      }

      const validUntilDate =
        dto.validUntil !== undefined
          ? dto.validUntil
            ? new Date(dto.validUntil)
            : null
          : dto.validTill !== undefined
            ? dto.validTill
              ? new Date(dto.validTill)
              : null
            : undefined;


      const remarks =
        dto.remarks !== undefined
          ? dto.remarks
          : dto.notes !== undefined
            ? dto.notes
            : dto.termsAndNotes !== undefined
              ? dto.termsAndNotes
              : undefined;

      const updated = await tx.quotation.update({
        where: { id },
        data: {
          leadId: dto.leadId !== undefined ? dto.leadId : undefined,
          customerId: dto.customerId !== undefined ? dto.customerId : undefined,
          validUntil: validUntilDate,
          remarks: remarks,
          siteInchargeName:
            dto.siteInchargeName !== undefined
              ? (dto.siteInchargeName || '').trim() || null
              : dto.contactPerson !== undefined
                ? (dto.contactPerson || '').trim() || null
                : undefined,
          siteInchargeMobile:
            dto.siteInchargeMobile !== undefined
              ? (dto.siteInchargeMobile || '').trim() || null
              : dto.phone !== undefined
                ? (dto.phone || '').trim() || null
                : undefined,
          deliveryAddress:
            computedDeliveryAddress !== undefined
              ? (computedDeliveryAddress || '').trim() || null
              : undefined,
          address:
            computedAddressObj !== undefined
              ? computedAddressObj
              : undefined,
          paymentTerms:
            paymentTermInfo.paymentTerms !== undefined
              ? paymentTermInfo.paymentTerms
              : undefined,
          paymentTermDays:
            paymentTermInfo.paymentTermDays !== undefined
              ? paymentTermInfo.paymentTermDays
              : undefined,
          updatedById: userId,
          expectedTransportationCost: expectedTransportationCost,
          ...(totals
            ? {
                subtotal: totals.subtotal,
                discount: totals.discount,
                tax: totals.tax,
                total: totals.total,
                items: {
                  create: totals.processedItems.map((item: any) => ({
                    productId: item.productId,
                    description:
                      item.description ||
                      item.specification ||
                      item.productDetails ||
                      '',
                    quantity:
                      item.quantity !== undefined &&
                      item.quantity !== null &&
                      item.quantity !== ''
                        ? Number(item.quantity)
                        : Number(item.qty || 0),
                    unitPrice: item.unitPrice,
                    discount: item.discount || 0,
                    tax: item.tax || 0,
                    lineTotal: item.lineTotal,
                  })),
                },
              }
            : {}),
        },
        include: {
          workflowState: true,
          salesExecutive: SALES_EXECUTIVE_SELECT,
          items: { include: { product: true } },
          selectedTerms: { orderBy: { sortOrder: 'asc' } },
          lead: {
            include: {
              salesExecutive: SALES_EXECUTIVE_SELECT,
            },
          },
        },
      });

      let customer: any = null;
      if (updated.customerId) {
        customer = await tx.customer.findFirst({
          where: { id: updated.customerId },
        });
      }
      const updatedSalesMobile = this.resolveSalesMobile(updated);
      const siteInchargeName =
        dto.siteInchargeName ||
        dto.contactPerson ||
        updated.lead?.contactPerson ||
        customer?.contactPerson ||
        '';
      const siteInchargeMobile =
        dto.siteInchargeMobile ||
        dto.phone ||
        updated.lead?.phone ||
        customer?.phone ||
        '';

      const resolvedAddress =
        updated.address ||
        updated.lead?.address ||
        customer?.shippingAddress ||
        customer?.billingAddress ||
        (customer as any)?.address ||
        computedAddressObj ||
        null;
      const resolvedDeliveryAddress =
        updated.deliveryAddress ||
        computedDeliveryAddress ||
        (typeof resolvedAddress === 'string'
          ? resolvedAddress
          : (resolvedAddress as any)?.deliveryAddress ||
            [
              (resolvedAddress as any)?.line1 || (resolvedAddress as any)?.addressLine1,
              (resolvedAddress as any)?.city,
              (resolvedAddress as any)?.state || (resolvedAddress as any)?.stateName,
              (resolvedAddress as any)?.pincode,
            ]
              .filter(Boolean)
              .join(', ')) ||
        null;

      return {
        ...updated,
        customer,
        address: resolvedAddress,
        deliveryAddress: resolvedDeliveryAddress,
        contactPerson: siteInchargeName,
        siteInchargeName,
        siteInchargeMobile,
        phone: siteInchargeMobile,
        salesExecutiveMobile: updatedSalesMobile,
        salesExecutivePhone: updatedSalesMobile,
        salesExecutive: updated.salesExecutive
          ? {
              ...updated.salesExecutive,
              phoneNumber: updatedSalesMobile,
              phone: updatedSalesMobile,
              mobile: updatedSalesMobile,
            }
          : null,
      };
    });
  }

  async getTermsMaster() {
    let terms = await this.prisma.quotationTermMaster.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
    });

    if (!terms.length) {
      const defaultTerms = [
        { title: 'Payment Terms', sortOrder: 1, isActive: true },
        {
          title: 'Unloading at Client scope & breakage risk & responsibility',
          sortOrder: 2,
          isActive: true,
        },
        { title: 'Delivery timeline', sortOrder: 3, isActive: true },
        {
          title: 'Any Dispute Shall Be Subject To Ahmedabad Jurisdiction',
          sortOrder: 4,
          isActive: true,
        },
        {
          title: 'Manufacturer Test Report shall be provided',
          sortOrder: 5,
          isActive: true,
        },
        {
          title: 'Different Colour Options available at additional 10% cost',
          sortOrder: 6,
          isActive: true,
        },
      ];
      await this.prisma.quotationTermMaster.createMany({
        data: defaultTerms,
      });
      terms = await this.prisma.quotationTermMaster.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
      });
    }

    return terms;
  }

  async processAction(
    id: string,
    actionName: string,
    remarks?: string,
    userId?: string,
    role?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const quotation = await tx.quotation.findFirst({
        where: { id },
        include: { workflowState: true },
      });
      if (!quotation) throw new NotFoundException('Quotation not found');

      const result = await this.workflowService.processAction(
        {
          entityId: id,
          entityType: 'QUOTATION',
          workflowCode: 'QUOTATION',
          currentStateId: quotation.workflowStateId!,
          actionName,
          userId: userId || 'SYSTEM',
          remarks,
        },
        tx,
      );

      const updatedQuotation = await tx.quotation.update({
        where: { id },
        data: {
          workflowStateId: result.nextStateId,
          ...(actionName === 'APPROVE'
            ? { approvedById: userId || 'SYSTEM', approvedAt: new Date() }
            : {}),
        },
        include: {
          workflowState: true,
          salesExecutive: SALES_EXECUTIVE_SELECT,
          lead: {
            include: {
              salesExecutive: SALES_EXECUTIVE_SELECT,
            },
          },
        },
      });
      const actionSalesMobile = this.resolveSalesMobile(updatedQuotation);
      return {
        ...updatedQuotation,
        salesExecutiveMobile: actionSalesMobile,
        salesExecutivePhone: actionSalesMobile,
        salesExecutive: updatedQuotation.salesExecutive
          ? {
              ...updatedQuotation.salesExecutive,
              phoneNumber: actionSalesMobile,
              phone: actionSalesMobile,
              mobile: actionSalesMobile,
            }
          : null,
      };
    });
  }

  async duplicateVersion(id: string, userId: string, role?: string) {
    return this.prisma.$transaction(async (tx) => {
      const scope = getSalesScope(userId, role, 'Quotation');
      const original = await tx.quotation.findFirst({
        where: { id, ...scope },
        include: { items: true, workflowState: true },
      });

      if (!original) throw new NotFoundException('Quotation not found');

      const supersededState = await tx.workflowState.findFirst({
        where: { workflow: { code: 'QUOTATION' }, code: 'SUPERSEDED' },
      });

      if (supersededState && original.workflowState?.code !== 'SUPERSEDED') {
        // Log history of superseding
        await tx.workflowHistory.create({
          data: {
            entityId: id,
            entityType: 'QUOTATION',
            fromStatus: original.workflowState?.name || 'Unknown',
            toStatus: supersededState.name,
            action: 'DUPLICATE',
            remarks: 'Duplicated to create a new version',
            userId: userId,
          },
        });
        await tx.quotation.update({
          where: { id },
          data: { workflowStateId: supersededState.id },
        });
      }

      const initialState = await tx.workflowState.findFirst({
        where: { workflow: { code: 'QUOTATION' }, isInitial: true },
      });

      const rootId = original.parentQuotationId || original.id;
      const latest = await tx.quotation.findFirst({
        where: { OR: [{ id: rootId }, { parentQuotationId: rootId }] },
        orderBy: { version: 'desc' },
      });
      const newVersion = (latest?.version || original.version) + 1;
      const baseNumber = original.quotationNumber.replace(/-V\d+$/, '');
      const quotationNumber = `${baseNumber}-V${newVersion}`;

      const created = await tx.quotation.create({
        data: {
          quotationNumber,
          version: newVersion,
          parentQuotationId: rootId,
          companyId: original.companyId,
          leadId: original.leadId,
          customerId: original.customerId,
          validUntil: original.validUntil,
          subtotal: original.subtotal,
          discount: original.discount,
          tax: original.tax,
          total: original.total,
          remarks: original.remarks,
          deliveryAddress: (original as any).deliveryAddress,
          address: (original as any).address,
          siteInchargeName: (original as any).siteInchargeName,
          siteInchargeMobile: (original as any).siteInchargeMobile,
          paymentTerms: (original as any).paymentTerms,
          paymentTermDays: (original as any).paymentTermDays,
          expectedTransportationCost: (original as any).expectedTransportationCost,
          workflowStateId: initialState?.id,
          createdById: userId,
          items: {
            create: original.items.map((item) => ({
              productId: item.productId,
              description: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discount: item.discount,
              tax: item.tax,
              lineTotal: item.lineTotal,
            })),
          },
        },
        include: {
          workflowState: true,
          items: true,
          salesExecutive: SALES_EXECUTIVE_SELECT,
          lead: {
            include: {
              salesExecutive: SALES_EXECUTIVE_SELECT,
            },
          },
        },
      });
      const dupSalesMobile = this.resolveSalesMobile(created);
      const resolvedAddress =
        created.address ||
        created.lead?.address ||
        null;
      const resolvedDeliveryAddress =
        created.deliveryAddress ||
        (typeof resolvedAddress === 'string'
          ? resolvedAddress
          : (resolvedAddress as any)?.deliveryAddress ||
            [
              (resolvedAddress as any)?.line1 || (resolvedAddress as any)?.addressLine1,
              (resolvedAddress as any)?.city,
              (resolvedAddress as any)?.state || (resolvedAddress as any)?.stateName,
              (resolvedAddress as any)?.pincode,
            ]
              .filter(Boolean)
              .join(', ')) ||
        null;

      return {
        ...created,
        address: resolvedAddress,
        deliveryAddress: resolvedDeliveryAddress,
        salesExecutiveMobile: dupSalesMobile,
        salesExecutivePhone: dupSalesMobile,
        salesExecutive: created.salesExecutive
          ? {
              ...created.salesExecutive,
              phoneNumber: dupSalesMobile,
              phone: dupSalesMobile,
              mobile: dupSalesMobile,
            }
          : null,
      };
    });
  }

  async convertToSalesOrder(id: string, userId: string, role?: string) {
    return this.prisma.$transaction(async (tx) => {
      // Lock the quotation row to prevent race conditions
      await tx.$queryRawUnsafe(
        'SELECT id FROM "Quotation" WHERE id = $1 FOR UPDATE',
        id,
      );

      const scope = getSalesScope(userId, role, 'Quotation');
      const quotation = await tx.quotation.findFirst({
        where: { id, ...scope },
        include: { items: true, workflowState: true, lead: true },
      });

      if (!quotation) throw new NotFoundException('Quotation not found');

      const allowedCodes = [
        'APPROVED',
        'SENT',
        'SEND',
        'NEGOTIATION',
        'NEW',
        'DRAFT',
        'INTERNAL_REVIEW',
        'QUOTATION_SENT',
        'QUOTATION_APPROVED',
        'CREATED',
        'PENDING',
      ];
      if (!allowedCodes.includes(quotation.workflowState?.code || '')) {
        throw new BadRequestException(
          'Only active quotations can be converted to Sales Orders',
        );
      }

      // If not yet in APPROVED state, auto-approve quotation as part of conversion
      if (quotation.workflowState?.code !== 'APPROVED') {
        const approvedState = await tx.workflowState.findFirst({
          where: { workflow: { code: 'QUOTATION' }, code: 'APPROVED' },
        });
        if (approvedState) {
          await tx.quotation.update({
            where: { id },
            data: {
              workflowStateId: approvedState.id,
              approvedById: userId,
              approvedAt: new Date(),
            },
          });
        }
      }
      const rootId = quotation.parentQuotationId || quotation.id;
      const newerVersion = await tx.quotation.findFirst({
        where: {
          OR: [{ id: rootId }, { parentQuotationId: rootId }],
          version: { gt: quotation.version },
        },
      });
      if (newerVersion)
        throw new BadRequestException(
          'Only the latest quotation version can be converted',
        );
      const existingOrder = await tx.salesOrder.findFirst({
        where: {
          OR: [{ sourceQuotationId: id }, { quotationId: id }],
        },
      });
      if (existingOrder) {
        throw new BadRequestException(
          'Quotation has already been converted to a Sales Order.',
        );
      }

      let customerId =
        quotation.customerId ||
        quotation.lead?.convertedCustomerId ||
        quotation.lead?.customerId;
      if (!customerId) {
        if (!quotation.lead) {
          throw new BadRequestException(
            'Quotation must be linked to a valid Customer before conversion.',
          );
        }
        const cleanGstin = quotation.lead.gstNumber?.trim()
          ? quotation.lead.gstNumber.trim()
          : null;
        const companyId =
          quotation.companyId || quotation.lead.companyId || undefined;

        const isGenericEmail = (email?: string | null) => {
          if (!email) return true;
          const lower = email.trim().toLowerCase();
          return (
            lower === 'info@thehimalaya.co.in' ||
            lower.endsWith('@thehimalaya.co.in') ||
            lower.endsWith('@himalayaerp.com') ||
            lower.startsWith('info@') ||
            lower.startsWith('sales@') ||
            lower.startsWith('support@') ||
            lower.startsWith('admin@') ||
            lower.startsWith('contact@')
          );
        };

        let existingCustomer: any = null;

        // 1. Strict match by GSTIN if valid
        if (cleanGstin && cleanGstin.length >= 10) {
          existingCustomer = await tx.customer.findFirst({
            where: {
              companyId,
              deletedAt: null,
              gstin: cleanGstin,
            },
          });
        }

        // 2. Strict match by Company Name (case-insensitive)
        if (!existingCustomer && quotation.lead.companyName?.trim()) {
          existingCustomer = await tx.customer.findFirst({
            where: {
              companyId,
              deletedAt: null,
              companyName: {
                equals: quotation.lead.companyName.trim(),
                mode: 'insensitive' as const,
              },
            },
          });
        }

        // 3. Match by specific non-generic email only
        if (!existingCustomer && quotation.lead.email && !isGenericEmail(quotation.lead.email)) {
          existingCustomer = await tx.customer.findFirst({
            where: {
              companyId,
              deletedAt: null,
              email: quotation.lead.email.trim().toLowerCase(),
            },
          });
        }
        if (existingCustomer) {
          customerId = existingCustomer.id;
        } else {
          if (!companyId)
            throw new BadRequestException(
              'Lead company is required for customer creation.',
            );
          const customerCode = await this.sequenceService.generateNextWithTx(
            tx,
            'customer_number',
            'CUST-',
          );
          try {
            const customer = await tx.customer.create({
              data: {
                customerCode,
                companyId,
                companyName: quotation.lead.companyName,
                contactPerson: quotation.lead.contactPerson,
                email: quotation.lead.email,
                phone: quotation.lead.phone,
                gstin: cleanGstin,
                billingAddress: quotation.lead.address || undefined,
                status: 'ACTIVE',
                createdById: userId,
              },
            });
            customerId = customer.id;
          } catch (err: any) {
            if (err.code === 'P2002') {
              const fallbackCustomer = await tx.customer.findFirst({
                where: {
                  companyId,
                  deletedAt: null,
                  OR: [
                    ...(cleanGstin ? [{ gstin: cleanGstin }] : []),
                    { customerCode },
                    {
                      companyName: {
                        equals: quotation.lead.companyName,
                        mode: 'insensitive' as const,
                      },
                    },
                  ],
                },
              });
              if (fallbackCustomer) {
                customerId = fallbackCustomer.id;
              } else {
                throw err;
              }
            } else {
              throw err;
            }
          }
        }
        await tx.lead.update({
          where: { id: quotation.lead.id },
          data: {
            customerId,
            convertedCustomerId: customerId,
            convertedAt: new Date(),
            convertedById: userId,
          },
        });
        await tx.quotation.update({ where: { id }, data: { customerId } });
      }

      if (!customerId) {
        throw new BadRequestException(
          'A valid Customer is required to create a Sales Order.',
        );
      }

      const soInitialState = await tx.workflowState.findFirst({
        where: { workflow: { code: 'SALES_ORDER' }, isInitial: true },
      });

      const orderNumber = await this.sequenceService.generateSalesOrderNumber(
        new Date(),
        tx,
      );
      const products = await tx.product.findMany({
        where: { id: { in: quotation.items.map((item) => item.productId) } },
        select: {
          id: true,
          name: true,
          sku: true,
          unit: true,
          category: true,
          productType: true,
          dispatchCategory: true,
          isTrading: true,
        },
      });
      const productById = new Map(
        products.map((product) => [product.id, product]),
      );

      // Classify quotation items authoritatively from Product Master (Plant Head Products)
      // Trading products (Dispatch 2 - Sahad Dispatch) bypass factory production and route directly to Dispatch 2.
      const hasAnyTrading = quotation.items.some((item) => {
        const prod = productById.get(item.productId);
        return isTradingProduct(prod, item);
      });
      const hasAnyManufacturing = quotation.items.some((item) => {
        const prod = productById.get(item.productId);
        return !isTradingProduct(prod, item);
      });
      const isPureTrading = hasAnyTrading && !hasAnyManufacturing;

      let resolvedWorkflowStateId = soInitialState?.id;
      let resolvedOrderStatus: SalesOrderStatus = SalesOrderStatus.DRAFT;
      let resolvedConfirmedAt: Date | undefined = undefined;
      let resolvedRemarks: string | undefined = undefined;

      if (isPureTrading) {
        const readyDispatchState = await tx.workflowState.findFirst({
          where: { workflow: { code: 'SALES_ORDER' }, code: 'READY_FOR_DISPATCH' },
        });
        if (readyDispatchState) resolvedWorkflowStateId = readyDispatchState.id;
        resolvedOrderStatus = SalesOrderStatus.READY_FOR_DISPATCH;
        resolvedConfirmedAt = new Date();
        resolvedRemarks = 'Direct to Dispatch 2 (Sahad Dispatch)';
      } else if (hasAnyTrading) {
        // Mixed order: confirm immediately so trading items appear in Dispatch 2 right away,
        // while manufacturing items remain routable to Plant Head.
        const confirmedState = await tx.workflowState.findFirst({
          where: { workflow: { code: 'SALES_ORDER' }, code: 'CONFIRMED' },
        });
        if (confirmedState) resolvedWorkflowStateId = confirmedState.id;
        resolvedOrderStatus = SalesOrderStatus.CONFIRMED;
        resolvedConfirmedAt = new Date();
      }

      const qtnAny = quotation as any;
      const freightCost = Number(
        qtnAny.expectedTransportationCost ??
          qtnAny.transportCharge ??
          qtnAny.freightAmount ??
          0,
      );

      const termDays =
        quotation.paymentTermDays ||
        (quotation.paymentTerms
          ? parseInt(
              String(quotation.paymentTerms).match(/\d+/)?.[0] || '15',
              10,
            )
          : 15);
      const paymentTermsStr = quotation.paymentTerms || `${termDays} Days`;
      const termStartDate =
        (quotation as any).paymentTermStartDate ||
        quotation.createdAt ||
        new Date();
      const termDueDate = new Date(
        new Date(termStartDate).getTime() + termDays * 86400000,
      );

      // Snapshot exactly from quotation items
      const salesOrder = await tx.salesOrder.create({
        data: {
          orderNumber,
          customerId: customerId as string,
          quotationId: id,
          sourceQuotationId: id,
          shippingAddress: (quotation as any).deliveryAddress || (quotation as any).address || quotation.lead?.address || (quotation as any).shippingAddress || undefined,
          billingAddress: (quotation as any).deliveryAddress || (quotation as any).address || quotation.lead?.address || (quotation as any).billingAddress || undefined,
          salesExecutiveId:
            quotation.salesExecutiveId ||
            quotation.createdById ||
            quotation.lead?.salesExecutiveId ||
            quotation.lead?.createdById ||
            userId,
          workflowStateId: resolvedWorkflowStateId,
          status: resolvedOrderStatus,
          ...(resolvedConfirmedAt ? { confirmedAt: resolvedConfirmedAt } : {}),
          ...(resolvedRemarks ? { remarks: resolvedRemarks } : {}),
          createdById: userId,
          paymentTerms: paymentTermsStr,
          paymentTermDays: termDays,
          paymentTermsDays: termDays,
          paymentTermStartDate: termStartDate,
          paymentDueDate: termDueDate,
          paidAmount: 0,
          outstandingAmount: quotation.total,
          paymentStatus: 'PENDING',
          subtotal: quotation.subtotal,
          discountAmount: quotation.discount,
          taxAmount: quotation.tax,
          taxableAmount:
            Number(quotation.subtotal) - Number(quotation.discount),
          freightAmount: freightCost,
          totalAmount: quotation.total,
          items: {
            create: quotation.items.map((item) => ({
              productId: item.productId,
              productNameSnapshot:
                productById.get(item.productId)?.name ||
                item.description ||
                'Unknown Product',
              productCodeSnapshot: productById.get(item.productId)?.sku,
              orderedQuantity: item.quantity,
              unit: productById.get(item.productId)?.unit || 'NOS',
              unitPrice: item.unitPrice,
              discountAmount: item.discount,
              taxableAmount: (Number(item.quantity) * Number(item.unitPrice)) - Number(item.discount || 0),
              taxRate: Number(item.tax || 0),
              taxAmount: ((Number(item.quantity) * Number(item.unitPrice)) - Number(item.discount || 0)) * (Number(item.tax || 0) / 100),
              lineTotal: item.lineTotal,
            })),
          },
        },
      });

      const convertedState = await tx.workflowState.findFirst({
        where: { workflow: { code: 'QUOTATION' }, code: 'CONVERTED_TO_SO' },
      });

      if (convertedState) {
        await tx.workflowHistory.create({
          data: {
            entityId: id,
            entityType: 'QUOTATION',
            fromStatus: quotation.workflowState?.name || 'Unknown',
            toStatus: convertedState.name,
            action: 'CONVERT',
            remarks: `Converted to Sales Order ${orderNumber}`,
            userId: userId,
          },
        });
        await tx.quotation.update({
          where: { id },
          data: { workflowStateId: convertedState.id },
        });
      }

      return salesOrder;
    });
  }

  async deleteQuotation(id: string, reason: string = 'Deleted by user') {
    return this.prisma.$transaction(async (tx) => {
      const quotation = await tx.quotation.findFirst({
        where: { id },
      });
      if (!quotation) {
        throw new NotFoundException(`Quotation ${id} not found`);
      }
      const now = new Date();
      // Soft-delete the quotation
      const updatedQuotation = await tx.quotation.update({
        where: { id },
        data: {
          deletedAt: now,
          remarks: quotation.remarks
            ? `${quotation.remarks} | Deletion: ${reason}`
            : `Deleted: ${reason}`,
        },
      });

      // Cascade soft-delete to linked sales orders
      await tx.salesOrder.updateMany({
        where: { quotationId: id, deletedAt: null },
        data: {
          deletedAt: now,
          remarks: `Deleted via Quotation ${quotation.quotationNumber}: ${reason}`,
        },
      });

      return updatedQuotation;
    });
  }

  async restoreQuotation(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const quotation = await tx.quotation.findFirst({
        where: { id },
      });
      if (!quotation) {
        throw new NotFoundException(`Quotation ${id} not found`);
      }

      const updatedQuotation = await tx.quotation.update({
        where: { id },
        data: {
          deletedAt: null,
        },
      });

      // Restore linked sales orders
      await tx.salesOrder.updateMany({
        where: { quotationId: id, deletedAt: { not: null } },
        data: {
          deletedAt: null,
        },
      });

      return updatedQuotation;
    });
  }
}

