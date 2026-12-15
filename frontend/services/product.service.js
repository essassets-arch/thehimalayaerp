/**
 * Product Service — Frontend API layer.
 * All mutations go to the backend; state is synced via ERPContext.syncData().
 */
import { apiClient } from '../lib/apiClient';
import { ERPSuccess, ERPError } from '../engine/utils/errors';

export const productService = {
  /**
   * Add a new product to the catalog
   */
  addProduct: async (productData) => {
    try {
      const payload = {
        ...productData,
        ...(productData?.unitPrice === undefined && (productData?.sellingPrice !== undefined || productData?.price !== undefined)
          ? { unitPrice: Number(productData.sellingPrice ?? productData.price) || 0 }
          : {}),
        ...(productData?.gstRate === undefined && productData?.tax !== undefined
          ? { gstRate: Number(productData.tax) || 0 }
          : {}),
      };
      const result = await apiClient.post('/products', payload);
      return ERPSuccess(result);
    } catch (err) {
      return ERPError(err.message, 'API_ERROR');
    }
  },

  /**
   * Update an existing product's details
   */
  updateProduct: async (productId, productData) => {
    try {
      const payload = {
        ...productData,
        ...(productData?.unitPrice === undefined && (productData?.sellingPrice !== undefined || productData?.price !== undefined)
          ? { unitPrice: Number(productData.sellingPrice ?? productData.price) || 0 }
          : {}),
        ...(productData?.gstRate === undefined && productData?.tax !== undefined
          ? { gstRate: Number(productData.tax) || 0 }
          : {}),
      };
      const result = await apiClient.patch(`/products/${productId}`, payload);
      return ERPSuccess(result);
    } catch (err) {
      return ERPError(err.message, 'API_ERROR');
    }
  },

  /**
   * Delete a single product
   */
  deleteProduct: async (productId) => {
    try {
      const result = await apiClient.delete(`/products/${productId}`);
      return ERPSuccess(result);
    } catch (err) {
      return ERPError(err.message, 'API_ERROR');
    }
  },

  /**
   * Delete multiple products in bulk
   */
  deleteProducts: async (productIds) => {
    try {
      const ids = Array.isArray(productIds) ? productIds : [];
      const results = await Promise.all(ids.map((id) => apiClient.delete(`/products/${id}`)));
      return ERPSuccess(results);
    } catch (err) {
      return ERPError(err.message, 'API_ERROR');
    }
  }
};
