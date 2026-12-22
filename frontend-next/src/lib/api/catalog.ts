import { apiFetch, apiUpload, buildQueryString } from './client';
import type {
  BranchProductDto,
  CatalogOptionsDto,
  CatalogOptionsResponse,
  CategoryDto,
  ModifierGroupDto,
  ModifierOptionDto,
  ModifierSelectionType,
  ProductDto,
  ProductModifierGroupDto,
  ProductOptionsJson,
  PublicCatalogResponse,
  UploadedMediaPayload
} from '@/types/api';

export const catalogApi = {
  getCatalog(branchId?: string | null) {
    return apiFetch<PublicCatalogResponse>(`/products${buildQueryString({ branchId })}`, {
      cache: 'no-store'
    });
  },

  getCatalogOptions() {
    return apiFetch<CatalogOptionsResponse>('/products/options');
  },

  updateCatalogOptions(body: {
    catalogOptions: CatalogOptionsDto;
    syncProducts?: boolean;
    applyNewAddonsToAll?: boolean;
  }) {
    return apiFetch<{ message: string; catalogOptions: CatalogOptionsDto }>('/products/options', {
      method: 'PUT',
      body
    });
  },

  uploadProductMedia(file: File, productId?: string | null) {
    const formData = new FormData();
    formData.append('file', file);
    if (productId) {
      formData.append('productId', productId);
    }
    return apiUpload<{
      message: string;
      media: UploadedMediaPayload;
      productId?: string;
    }>('/products/media/upload', formData);
  },

  createCategory(body: { name: string; slug?: string; sortOrder?: number | null }) {
    return apiFetch<{ message: string; category: CategoryDto }>('/products/categories', {
      method: 'POST',
      body
    });
  },

  updateCategory(id: string, body: { name?: string; sortOrder?: number | null }) {
    return apiFetch<{ message: string; category: CategoryDto }>(
      `/products/categories/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body
      }
    );
  },

  deleteCategory(id: string) {
    return apiFetch<{ message: string }>(`/products/categories/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },

  createProduct(body: {
    categoryId: string;
    name: string;
    description?: string;
    price: number;
    imageUrl?: string;
    isFeaturedSlide?: boolean;
    isAvailable?: boolean;
    allowIngredientSwap?: boolean;
    discountBadge?: string | null;
    oldPrice?: number | string | null;
    optionsJson?: ProductOptionsJson | null;
    modifierGroupIds?: string[];
  }) {
    return apiFetch<{ message: string; product: ProductDto }>('/products', {
      method: 'POST',
      body
    });
  },

  updateProduct(
    id: string,
    body: Partial<{
      categoryId: string;
      name: string;
      description: string;
      price: number;
      imageUrl: string;
      isFeaturedSlide: boolean;
      isAvailable: boolean;
      allowIngredientSwap: boolean;
      discountBadge: string | null;
      oldPrice: number | string | null;
      optionsJson: ProductOptionsJson | null;
      modifierGroupIds: string[];
    }>
  ) {
    return apiFetch<{ message: string; product: ProductDto }>(`/products/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body
    });
  },

  toggleProductAvailability(
    id: string,
    body: {
      isAvailable?: boolean;
      customPrice?: number | null;
      isPaused?: boolean;
      branchId?: string | null;
    }
  ) {
    return apiFetch<{
      message: string;
      branchProduct?: BranchProductDto;
      product?: ProductDto;
    }>(`/products/${encodeURIComponent(id)}/availability`, {
      method: 'PATCH',
      body
    });
  },

  deleteProduct(id: string) {
    return apiFetch<{ message: string; archived?: boolean }>(`/products/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },

  listModifierGroups(includeUnavailable = true) {
    return apiFetch<{ modifierGroups: ModifierGroupDto[] }>(
      `/products/modifier-groups${buildQueryString({ includeUnavailable })}`
    );
  },

  getModifierGroup(groupId: string) {
    return apiFetch<{ modifierGroup: ModifierGroupDto }>(
      `/products/modifier-groups/${encodeURIComponent(groupId)}`
    );
  },

  createModifierGroup(body: {
    name: string;
    selectionType?: ModifierSelectionType;
    minSelect?: number;
    maxSelect?: number;
    sortOrder?: number;
    options?: Array<{ name: string; priceDelta?: number; isAvailable?: boolean; sortOrder?: number }>;
  }) {
    return apiFetch<{ message: string; modifierGroup: ModifierGroupDto }>('/products/modifier-groups', {
      method: 'POST',
      body
    });
  },

  updateModifierGroup(
    groupId: string,
    body: Partial<{
      name: string;
      selectionType: ModifierSelectionType;
      minSelect: number;
      maxSelect: number;
      sortOrder: number;
    }>
  ) {
    return apiFetch<{ message: string; modifierGroup: ModifierGroupDto }>(
      `/products/modifier-groups/${encodeURIComponent(groupId)}`,
      {
        method: 'PUT',
        body
      }
    );
  },

  deleteModifierGroup(groupId: string) {
    return apiFetch<{ message: string }>(`/products/modifier-groups/${encodeURIComponent(groupId)}`, {
      method: 'DELETE'
    });
  },

  createModifierOption(
    groupId: string,
    body: { name: string; priceDelta?: number; isAvailable?: boolean; sortOrder?: number }
  ) {
    return apiFetch<{ message: string; modifierOption: ModifierOptionDto }>(
      `/products/modifier-groups/${encodeURIComponent(groupId)}/options`,
      {
        method: 'POST',
        body
      }
    );
  },

  updateModifierOption(
    optionId: string,
    body: Partial<{ name: string; priceDelta: number; isAvailable: boolean; sortOrder: number }>
  ) {
    return apiFetch<{ message: string; modifierOption: ModifierOptionDto }>(
      `/products/modifier-options/${encodeURIComponent(optionId)}`,
      {
        method: 'PUT',
        body
      }
    );
  },

  deleteModifierOption(optionId: string) {
    return apiFetch<{ message: string }>(`/products/modifier-options/${encodeURIComponent(optionId)}`, {
      method: 'DELETE'
    });
  },

  getProductModifierGroups(productId: string) {
    return apiFetch<{ modifierGroups: ProductModifierGroupDto[] }>(
      `/products/${encodeURIComponent(productId)}/modifier-groups`
    );
  },

  replaceProductModifierGroups(
    productId: string,
    body: { groupIds?: string[]; groups?: Array<{ groupId: string; sortOrder?: number }> }
  ) {
    return apiFetch<{ message: string; modifierGroups: ProductModifierGroupDto[] }>(
      `/products/${encodeURIComponent(productId)}/modifier-groups`,
      {
        method: 'PUT',
        body
      }
    );
  },

  attachProductModifierGroup(productId: string, groupId: string, sortOrder?: number) {
    return apiFetch<{ message: string; assignment: ProductModifierGroupDto }>(
      `/products/${encodeURIComponent(productId)}/modifier-groups/${encodeURIComponent(groupId)}`,
      {
        method: 'POST',
        body: sortOrder !== undefined ? { sortOrder } : {}
      }
    );
  },

  detachProductModifierGroup(productId: string, groupId: string) {
    return apiFetch<{ message: string }>(
      `/products/${encodeURIComponent(productId)}/modifier-groups/${encodeURIComponent(groupId)}`,
      {
        method: 'DELETE'
      }
    );
  }
};
