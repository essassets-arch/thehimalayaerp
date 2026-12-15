import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  UseGuards,
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Put,
  Delete,
  Param,
  Query,
  ForbiddenException,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@Controller('products')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @RequirePermissions(
    'admin.products.create',
    'products.create',
    'store.materials.create',
    'store.create',
    'inventory.inventory.create',
    'products.read',
    'inventory.stock.read',
    'production.productionworkflow.create',
    'production.productionworkflow.read',
    'production.floor.create',
    'production.floor.read',
  )
  @Post()
  create(@CurrentUser() user: any, @Body() createProductDto: CreateProductDto) {
    return this.productsService.create(user.companyId, createProductDto);
  }

  @RequirePermissions(
    'production.testing.read',
    'production.testing.create',
    'production.productiontesting.read',
    'production.productiontesting.create',
    'admin.products.read',
    'products.read',
    'store.read',
    'store.materials.read',
    'store.rawinventory.read',
    'inventory.stock.read',
    'production.productionworkflow.read',
    'production.floor.read',
  )
  @Get('categories')
  getCategories(@CurrentUser() user: any, @Query('scope') scope?: string) {
    return this.productsService.getCategorySummary(user.companyId, scope);
  }

  @RequirePermissions(
    'production.testing.read',
    'production.testing.create',
    'production.productiontesting.read',
    'production.productiontesting.create',
    'admin.products.read',
    'products.read',
    'store.read',
    'store.materials.read',
    'store.rawinventory.read',
    'inventory.stock.read',
    'production.productionworkflow.read',
    'production.floor.read',
  )
  @Get()
  findAll(
    @CurrentUser() user: any,
    @Query('search') search?: string,
    @Query('scope') scope?: string,
    @Query('type') type?: string,
    @Query('productType') productType?: string,
    @Query('category') category?: string,
    @Query('dispatchCategory') dispatchCategory?: string,
    @Query('dedupe') dedupe?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.productsService.findAll(
      user.companyId,
      search,
      scope,
      type,
      user.sub || user.id,
      user.role,
      {
        page,
        limit,
        pageSize,
        category,
        dispatchCategory,
        productType,
        dedupe,
      },
    );
  }

  @RequirePermissions(
    'admin.products.read',
    'products.read',
    'store.read',
    'store.materials.read',
    'store.rawinventory.read',
    'inventory.stock.read',
    'production.productionworkflow.read',
    'production.floor.read',
  )
  @Get(':id')
  findOne(@CurrentUser() user: any, @Param('id') id: string) {
    return this.productsService.findOne(user.companyId, id);
  }

  @RequirePermissions(
    'admin.products.update',
    'products.update',
    'store.materials.update',
    'store.update',
    'products.read',
    'inventory.stock.read',
    'production.productionworkflow.create',
    'production.productionworkflow.update',
    'production.productionworkflow.read',
    'production.floor.create',
    'production.floor.update',
    'production.floor.read',
  )
  @Patch(':id')
  @Put(':id')
  update(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() updateProductDto: UpdateProductDto,
  ) {
    return this.productsService.update(user.companyId, id, updateProductDto);
  }

  @RequirePermissions(
    'admin.products.create',
    'products.create',
  )
  @Post('bulk')
  bulkCreate(@CurrentUser() user: any, @Body() body: { items: any[] }) {
    return this.productsService.bulkCreate(user.companyId, body.items);
  }

  @RequirePermissions(
    'admin.products.create',
    'products.create',
  )
  @Post('import')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  async importProducts(
    @CurrentUser() user: any,
    @UploadedFile() file: any,
    @Body() body?: { items?: any[] },
  ) {
    if (Array.isArray(body?.items) && body.items.length > 0) {
      const res = await this.productsService.bulkCreate(user.companyId, body.items);
      return { success: true, inserted: res.count || 0, updated: 0 };
    }
    if (!file?.buffer) {
      throw new BadRequestException('CSV file or items array is required.');
    }
    const text = file.buffer.toString('utf8').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter((l: string) => l.trim().length > 0);
    if (lines.length < 2) {
      return { success: true, inserted: 0, updated: 0 };
    }
    const parseCsvLine = (line: string) => {
      const out: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === ',' && !inQuotes) {
          out.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      out.push(cur.trim());
      return out;
    };
    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const idx = (...names: string[]) => headers.findIndex((h) => names.some((n) => h === n || h.includes(n)));
    const iCode = idx('code', 'sku');
    const iName = idx('name', 'product');
    const iType = idx('type');
    const iFamily = idx('family', 'category');
    const iVariant = idx('variant');
    const iUnit = idx('unit', 'uom');
    const iBrand = idx('brand');
    const iGst = idx('gst');
    const iHsn = idx('hsn');
    const iDispatch = idx('dispatch');
    const items = lines
      .slice(1)
      .map((line: string) => {
        const cols = parseCsvLine(line);
        const name = iName >= 0 ? cols[iName] : cols[2] || cols[1] || cols[0];
        if (!name) return null;
        const sku = (iCode >= 0 ? cols[iCode] : cols[1]) || `SKU-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        return {
          name,
          sku,
          productType: iType >= 0 ? cols[iType] : undefined,
          category: iFamily >= 0 ? cols[iFamily] : undefined,
          variantDetails: iVariant >= 0 ? cols[iVariant] : undefined,
          unit: iUnit >= 0 ? cols[iUnit] : undefined,
          brand: iBrand >= 0 ? cols[iBrand] : undefined,
          gstRate: iGst >= 0 && cols[iGst] !== '' ? Number(cols[iGst]) : undefined,
          hsnCode: iHsn >= 0 ? cols[iHsn] : undefined,
          dispatchCategory: iDispatch >= 0 ? cols[iDispatch] : undefined,
        };
      })
      .filter(Boolean);
    const res = await this.productsService.bulkCreate(user.companyId, items);
    return { success: true, inserted: res.count || 0, updated: 0 };
  }

  @RequirePermissions(
    'admin.products.delete',
    'products.delete',
  )
  @Delete('catalog/clear-all')
  clearAllCatalogProducts(@CurrentUser() user: any) {
    throw new ForbiddenException(
      'Destructive bulk deletion of catalog products is permanently disabled in production to guarantee zero data loss.',
    );
  }

  @RequirePermissions(
    'admin.products.delete',
    'products.delete',
    'store.materials.delete',
    'store.delete',
  )
  @Delete('raw-materials/clear-all')
  clearAllRawMaterials(@CurrentUser() user: any) {
    throw new ForbiddenException(
      'Destructive bulk deletion of raw materials is permanently disabled in production to guarantee zero data loss.',
    );
  }

  @RequirePermissions(
    'admin.products.update',
    'admin.products.delete',
    'products.update',
    'products.delete',
    'products.read',
    'inventory.stock.read',
  )
  @Delete(':id')
  remove(@CurrentUser() user: any, @Param('id') id: string) {
    return this.productsService.remove(user.companyId, id);
  }
}

