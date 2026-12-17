import { PRODUCTS, isProductAvailableAtStage, STAGES } from './config';
import type { InventoryItem, Store } from './types';

/** Инвентарь со всеми товарами (qty=0, avgCost=0, цена = базовая розничная). */
export function createEmptyInventory(): Record<string, InventoryItem> {
  const inventory: Record<string, InventoryItem> = {};
  for (const product of PRODUCTS) {
    inventory[product.id] = {
      qty: 0,
      avgCost: 0,
      price: product.baseRetailPrice,
    };
  }
  return inventory;
}

export function cloneInventory(
  inventory: Record<string, InventoryItem>,
): Record<string, InventoryItem> {
  const copy: Record<string, InventoryItem> = {};
  for (const [productId, item] of Object.entries(inventory)) {
    copy[productId] = { ...item };
  }
  return copy;
}

export function totalStockQty(store: Store): number {
  let total = 0;
  for (const item of Object.values(store.inventory)) total += item.qty;
  return total;
}

/** Пересчёт средней себестоимости при поставке (метод средней цены). */
export function computeNewAvgCost(
  oldQty: number,
  oldAvgCost: number,
  addedQty: number,
  unitCost: number,
): number {
  const newQty = oldQty + addedQty;
  if (newQty <= 0) return 0;
  return Math.round((oldQty * oldAvgCost + addedQty * unitCost) / newQty);
}

export function createStore(
  id: string,
  name: string,
  stage: Store['stage'],
  cash: number,
  openedDay: number,
): Store {
  return {
    id,
    name,
    stage,
    cash,
    inventory: createEmptyInventory(),
    capacity: STAGES[stage].capacity,
    openedDay,
  };
}

/** Сумма остатков по себестоимости, копейки. */
export function inventoryValueAtCost(store: Store): number {
  let value = 0;
  for (const item of Object.values(store.inventory)) {
    value += item.qty * item.avgCost;
  }
  return value;
}

/** Список доступных товаров в магазине (по этапу магазина). */
export function availableProductsForStore(store: Store) {
  return PRODUCTS.filter((p) => isProductAvailableAtStage(p, store.stage));
}
