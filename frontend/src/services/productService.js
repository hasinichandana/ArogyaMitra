import api from './api';

export const productService = {
  async lookupBarcode(barcode) {
    return api.get(`/products/barcode/${encodeURIComponent(barcode)}`);
  },

  async searchProducts(query = '') {
    return api.get('/products/search', { params: { q: query } });
  },

  async createManualProduct(payload) {
    return api.post('/products', payload);
  },

  async compareProducts(productIds) {
    return api.post('/products/compare', { product_ids: productIds });
  },

  async getComparisons() {
    return api.get('/products/comparisons');
  },
};
