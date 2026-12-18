import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api.ts';
import {
  EmptyState,
  ErrorBanner,
  LoadingRows,
  SuccessBanner,
} from '../components/UiPrimitives.tsx';
import {
  formatPkr,
  formatQuantity,
  pkrToPaisa,
  todayPktDate,
  type AuthenticatedEmployee,
} from '../../shared/types.ts';

export function MenuAndInventoryPanel({
  employee,
  mode,
}: {
  employee: AuthenticatedEmployee;
  mode: 'menu' | 'inventory' | 'suppliers';
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Menu state
  const [categories, setCategories] = useState<
    Array<{ id: number; name: string; description: string | null }>
  >([]);
  const [menuItems, setMenuItems] = useState<
    Array<{
      id: number;
      categoryId: number;
      name: string;
      description: string;
      pricePaisa: number;
      dietaryTags: string | null;
      isAvailable: boolean;
      isFeatured: boolean;
    }>
  >([]);
  const [newDish, setNewDish] = useState({
    categoryId: '',
    name: '',
    description: '',
    pricePkr: '',
    dietaryTags: '',
    isFeatured: false,
  });
  const [newCatName, setNewCatName] = useState('');

  // Inventory state
  const [invData, setInvData] = useState<{
    items: Array<{
      id: number;
      sku: string;
      name: string;
      unit: string;
      currentMilliUnits: number;
      minStockMilliUnits: number;
      unitCostPaisa: number;
      isLowStock: boolean;
    }>;
    recipes: Array<{
      id: number;
      menuItemId: number;
      inventoryItemId: number;
      quantityMilliUnits: number;
      menuItemName: string;
      ingredientName: string;
      unit: string;
    }>;
    menuItems: Array<{ id: number; name: string }>;
    suppliers: Array<{
      id: number;
      name: string;
      contactPerson: string | null;
      phone: string;
      email: string | null;
    }>;
    purchases: Array<{
      id: number;
      supplierName: string;
      ingredientName: string;
      unit: string;
      quantityMilliUnits: number;
      totalCostPaisa: number;
      invoiceNumber: string | null;
      purchasedAt: string;
    }>;
    movements: Array<{
      id: number;
      ingredientName: string;
      unit: string;
      movementType: string;
      deltaMilliUnits: number;
      reason: string;
      createdAt: string;
    }>;
  } | null>(null);

  const [newIng, setNewIng] = useState({
    sku: '',
    name: '',
    unit: 'kg',
    currentUnits: '0',
    minUnits: '5',
    unitCostPkr: '0',
  });
  const [recipeForm, setRecipeForm] = useState({
    menuItemId: '',
    inventoryItemId: '',
    qtyUnits: '',
  });
  const [moveForm, setMoveForm] = useState({
    inventoryItemId: '',
    movementType: 'wastage',
    qtyUnits: '',
    reason: '',
  });
  const [supplierForm, setSupplierForm] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    email: '',
    address: '',
  });
  const [purchaseForm, setPurchaseForm] = useState({
    supplierId: '',
    inventoryItemId: '',
    qtyUnits: '',
    totalCostPkr: '',
    invoiceNumber: '',
    purchasedAt: todayPktDate(),
  });

  const canWriteMenu =
    employee.role === 'owner_admin' || employee.permissions.includes('menu.write');
  const canWriteInventory =
    employee.role === 'owner_admin' ||
    employee.permissions.includes('inventory.write');

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      if (mode === 'menu') {
        const res = await apiFetch<{
          categories: typeof categories;
          items: typeof menuItems;
        }>('/api/menu', { requireAuth: true });
        setCategories(res.categories);
        setMenuItems(res.items);
        if (!newDish.categoryId && res.categories[0]) {
          setNewDish((d) => ({ ...d, categoryId: String(res.categories[0].id) }));
        }
      } else {
        const res = await apiFetch<NonNullable<typeof invData>>('/api/inventory', {
          requireAuth: true,
        });
        setInvData(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load module data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [mode]);

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/menu/categories', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({ name: newCatName }),
      });
      setNewCatName('');
      setSuccess('Menu category added.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add category.');
    }
  }

  async function handleAddDish(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/menu/items', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          categoryId: Number(newDish.categoryId),
          name: newDish.name,
          description: newDish.description,
          pricePaisa: pkrToPaisa(newDish.pricePkr),
          dietaryTags: newDish.dietaryTags,
          isFeatured: newDish.isFeatured,
        }),
      });
      setNewDish({
        categoryId: categories[0] ? String(categories[0].id) : '',
        name: '',
        description: '',
        pricePkr: '',
        dietaryTags: '',
        isFeatured: false,
      });
      setSuccess('Menu dish published.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create dish.');
    }
  }

  async function toggleDishAvailability(id: number, current: boolean) {
    try {
      await apiFetch(`/api/menu/items/${id}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ isAvailable: !current }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update availability.');
    }
  }

  async function handleAddIngredient(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/inventory/items', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          sku: newIng.sku,
          name: newIng.name,
          unit: newIng.unit,
          currentMilliUnits: Math.round(Number(newIng.currentUnits) * 1000),
          minStockMilliUnits: Math.round(Number(newIng.minUnits) * 1000),
          unitCostPaisa: pkrToPaisa(newIng.unitCostPkr),
        }),
      });
      setNewIng({
        sku: '',
        name: '',
        unit: 'kg',
        currentUnits: '0',
        minUnits: '5',
        unitCostPkr: '0',
      });
      setSuccess('Ingredient added to inventory.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add ingredient.');
    }
  }

  async function handleSaveRecipe(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/inventory/recipes', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          menuItemId: Number(recipeForm.menuItemId),
          inventoryItemId: Number(recipeForm.inventoryItemId),
          quantityMilliUnits: Math.round(Number(recipeForm.qtyUnits) * 1000),
        }),
      });
      setRecipeForm({ menuItemId: '', inventoryItemId: '', qtyUnits: '' });
      setSuccess('Recipe ingredient quantity configured.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save recipe.');
    }
  }

  async function handleMovement(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/inventory/movements', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          inventoryItemId: Number(moveForm.inventoryItemId),
          movementType: moveForm.movementType,
          quantityMilliUnits: Math.round(Number(moveForm.qtyUnits) * 1000),
          reason: moveForm.reason,
        }),
      });
      setMoveForm({
        inventoryItemId: '',
        movementType: 'wastage',
        qtyUnits: '',
        reason: '',
      });
      setSuccess('Stock adjustment / wastage recorded.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record movement.');
    }
  }

  async function handleAddSupplier(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/inventory/suppliers', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify(supplierForm),
      });
      setSupplierForm({
        name: '',
        contactPerson: '',
        phone: '',
        email: '',
        address: '',
      });
      setSuccess('Supplier added.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add supplier.');
    }
  }

  async function handleRecordPurchase(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/inventory/purchases', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          supplierId: Number(purchaseForm.supplierId),
          inventoryItemId: Number(purchaseForm.inventoryItemId),
          quantityMilliUnits: Math.round(Number(purchaseForm.qtyUnits) * 1000),
          totalCostPaisa: pkrToPaisa(purchaseForm.totalCostPkr),
          invoiceNumber: purchaseForm.invoiceNumber,
          purchasedAt: purchaseForm.purchasedAt,
        }),
      });
      setPurchaseForm({
        supplierId: '',
        inventoryItemId: '',
        qtyUnits: '',
        totalCostPkr: '',
        invoiceNumber: '',
        purchasedAt: todayPktDate(),
      });
      setSuccess('Purchase recorded and inventory stock incremented.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record purchase.');
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-3xl font-semibold text-[#231F20]">
        {mode === 'menu'
          ? 'Menu Catalog Management'
          : mode === 'inventory'
          ? 'Inventory, Recipes & Wastage'
          : 'Suppliers & Stock Purchases'}
      </h1>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {loading ? (
        <LoadingRows rows={6} />
      ) : mode === 'menu' ? (
        <div className="grid lg:grid-cols-12 gap-6">
          {canWriteMenu && (
            <div className="lg:col-span-4 space-y-5">
              <form
                onSubmit={handleAddCategory}
                className="bg-white border border-[#E5DDD0] rounded-md p-5 space-y-3"
              >
                <h2 className="font-serif text-lg font-semibold">Add Category</h2>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Category name"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    className="flex-1 px-3 py-1.5 text-sm border border-[#D8CFC0] rounded"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 text-xs font-medium bg-[#6E1E2B] text-white rounded"
                  >
                    Add
                  </button>
                </div>
              </form>

              <form
                onSubmit={handleAddDish}
                className="bg-white border border-[#E5DDD0] rounded-md p-5 space-y-3"
              >
                <h2 className="font-serif text-lg font-semibold">Add Menu Dish</h2>
                <select
                  required
                  value={newDish.categoryId}
                  onChange={(e) =>
                    setNewDish({ ...newDish, categoryId: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded bg-white"
                >
                  <option value="">Select Category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  placeholder="Dish name"
                  value={newDish.name}
                  onChange={(e) => setNewDish({ ...newDish, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded"
                />
                <textarea
                  rows={2}
                  required
                  placeholder="Culinary description"
                  value={newDish.description}
                  onChange={(e) =>
                    setNewDish({ ...newDish, description: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    required
                    min={1}
                    placeholder="Price (PKR)"
                    value={newDish.pricePkr}
                    onChange={(e) =>
                      setNewDish({ ...newDish, pricePkr: e.target.value })
                    }
                    className="px-3 py-2 text-sm border border-[#D8CFC0] rounded tabular-nums"
                  />
                  <input
                    type="text"
                    placeholder="Tags (e.g., Halal)"
                    value={newDish.dietaryTags}
                    onChange={(e) =>
                      setNewDish({ ...newDish, dietaryTags: e.target.value })
                    }
                    className="px-3 py-2 text-sm border border-[#D8CFC0] rounded"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={newDish.isFeatured}
                    onChange={(e) =>
                      setNewDish({ ...newDish, isFeatured: e.target.checked })
                    }
                  />
                  Feature on Public Home Page
                </label>
                <button
                  type="submit"
                  className="w-full py-2 text-xs font-medium bg-[#6E1E2B] text-white rounded"
                >
                  Save Menu Dish
                </button>
              </form>
            </div>
          )}

          <div className={canWriteMenu ? 'lg:col-span-8' : 'lg:col-span-12'}>
            {menuItems.length === 0 ? (
              <EmptyState
                title="Menu Empty"
                description="Add menu items using the form or load the demonstration culinary catalog from Owner Settings."
              />
            ) : (
              <div className="bg-white border border-[#E5DDD0] rounded-md overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E5DDD0] text-left text-xs text-[#5C5450] bg-[#FAF7F2]">
                      <th className="py-3 px-4 font-medium">Dish</th>
                      <th className="py-3 px-4 font-medium">Category</th>
                      <th className="py-3 px-4 font-medium text-right">Price</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      {canWriteMenu && (
                        <th className="py-3 px-4 font-medium text-right">Toggle</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE8DC]">
                    {menuItems.map((m) => (
                      <tr key={m.id}>
                        <td className="py-3 px-4">
                          <div className="font-medium">{m.name}</div>
                          <div className="text-xs text-[#5C5450]">{m.dietaryTags}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#5C5450]">
                          {categories.find((c) => c.id === m.categoryId)?.name ?? ''}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-medium">
                          {formatPkr(m.pricePaisa)}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <span
                            className={
                              m.isAvailable ? 'text-emerald-800' : 'text-rose-700'
                            }
                          >
                            {m.isAvailable ? 'Available' : '86 / Unavailable'}
                          </span>
                        </td>
                        {canWriteMenu && (
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                toggleDishAvailability(m.id, m.isAvailable)
                              }
                              className="px-2.5 py-1 text-xs border border-[#D8CFC0] rounded hover:border-[#6E1E2B]"
                            >
                              {m.isAvailable ? 'Mark Unavailable' : 'Make Available'}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : mode === 'inventory' && invData ? (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-3 gap-6">
            {canWriteInventory && (
              <>
                <form
                  onSubmit={handleAddIngredient}
                  className="bg-white border border-[#E5DDD0] rounded-md p-5 space-y-3"
                >
                  <h2 className="font-serif text-lg font-semibold">Add Ingredient</h2>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="SKU (ING-...)"
                      value={newIng.sku}
                      onChange={(e) => setNewIng({ ...newIng, sku: e.target.value })}
                      className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded"
                    />
                    <select
                      value={newIng.unit}
                      onChange={(e) => setNewIng({ ...newIng, unit: e.target.value })}
                      className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded bg-white"
                    >
                      <option value="kg">kg</option>
                      <option value="g">g</option>
                      <option value="L">L</option>
                      <option value="ml">ml</option>
                      <option value="pcs">pcs</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="Ingredient Name"
                    value={newIng.name}
                    onChange={(e) => setNewIng({ ...newIng, name: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Opening Qty"
                      value={newIng.currentUnits}
                      onChange={(e) =>
                        setNewIng({ ...newIng, currentUnits: e.target.value })
                      }
                      className="px-2 py-1.5 text-xs border border-[#D8CFC0] rounded tabular-nums"
                    />
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Min Alert"
                      value={newIng.minUnits}
                      onChange={(e) =>
                        setNewIng({ ...newIng, minUnits: e.target.value })
                      }
                      className="px-2 py-1.5 text-xs border border-[#D8CFC0] rounded tabular-nums"
                    />
                    <input
                      type="number"
                      placeholder="Cost PKR"
                      value={newIng.unitCostPkr}
                      onChange={(e) =>
                        setNewIng({ ...newIng, unitCostPkr: e.target.value })
                      }
                      className="px-2 py-1.5 text-xs border border-[#D8CFC0] rounded tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2 text-xs font-medium bg-[#6E1E2B] text-white rounded"
                  >
                    Add Ingredient
                  </button>
                </form>

                <form
                  onSubmit={handleSaveRecipe}
                  className="bg-white border border-[#E5DDD0] rounded-md p-5 space-y-3"
                >
                  <h2 className="font-serif text-lg font-semibold">
                    Configure Dish Recipe
                  </h2>
                  <p className="text-xs text-[#5C5450]">
                    POS orders deduct stock only for items with configured recipes.
                  </p>
                  <select
                    required
                    value={recipeForm.menuItemId}
                    onChange={(e) =>
                      setRecipeForm({ ...recipeForm, menuItemId: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded bg-white"
                  >
                    <option value="">Select Menu Item</option>
                    {invData.menuItems.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      required
                      value={recipeForm.inventoryItemId}
                      onChange={(e) =>
                        setRecipeForm({
                          ...recipeForm,
                          inventoryItemId: e.target.value,
                        })
                      }
                      className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded bg-white"
                    >
                      <option value="">Select Ingredient</option>
                      {invData.items.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name} ({i.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.001"
                      min="0.001"
                      required
                      placeholder="Qty per dish"
                      value={recipeForm.qtyUnits}
                      onChange={(e) =>
                        setRecipeForm({ ...recipeForm, qtyUnits: e.target.value })
                      }
                      className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2 text-xs font-medium bg-[#231F20] text-white rounded"
                  >
                    Save Recipe Line
                  </button>
                </form>

                <form
                  onSubmit={handleMovement}
                  className="bg-white border border-[#E5DDD0] rounded-md p-5 space-y-3"
                >
                  <h2 className="font-serif text-lg font-semibold">
                    Wastage & Stock Adjustment
                  </h2>
                  <select
                    required
                    value={moveForm.inventoryItemId}
                    onChange={(e) =>
                      setMoveForm({ ...moveForm, inventoryItemId: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded bg-white"
                  >
                    <option value="">Select Ingredient</option>
                    {invData.items.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({formatQuantity(i.currentMilliUnits, i.unit)})
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={moveForm.movementType}
                      onChange={(e) =>
                        setMoveForm({ ...moveForm, movementType: e.target.value })
                      }
                      className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded bg-white"
                    >
                      <option value="wastage">Wastage (-)</option>
                      <option value="adjustment">Manual Adjustment (+/-)</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      required
                      placeholder="Quantity"
                      value={moveForm.qtyUnits}
                      onChange={(e) =>
                        setMoveForm({ ...moveForm, qtyUnits: e.target.value })
                      }
                      className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded tabular-nums"
                    />
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="Reason (e.g., Spoilage, prep audit)"
                    value={moveForm.reason}
                    onChange={(e) =>
                      setMoveForm({ ...moveForm, reason: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded"
                  />
                  <button
                    type="submit"
                    className="w-full py-2 text-xs font-medium bg-[#6E1E2B] text-white rounded"
                  >
                    Record Movement
                  </button>
                </form>
              </>
            )}
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E5DDD0] rounded-md p-5 overflow-x-auto">
              <h2 className="font-serif text-xl font-semibold mb-3">
                Current Stock Levels
              </h2>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#E5DDD0] text-left text-[#5C5450]">
                    <th className="py-2 font-medium">SKU</th>
                    <th className="py-2 font-medium">Ingredient</th>
                    <th className="py-2 font-medium text-right">Stock</th>
                    <th className="py-2 font-medium text-right">Min Alert</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE8DC]">
                  {invData.items.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2 font-mono">{item.sku}</td>
                      <td className="py-2 font-medium">
                        {item.name}
                        {item.isLowStock && (
                          <span className="ml-2 text-rose-700 font-semibold">
                            (Low Stock)
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatQuantity(item.currentMilliUnits, item.unit)}
                      </td>
                      <td className="py-2 text-right tabular-nums text-[#5C5450]">
                        {formatQuantity(item.minStockMilliUnits, item.unit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white border border-[#E5DDD0] rounded-md p-5 overflow-x-auto">
              <h2 className="font-serif text-xl font-semibold mb-3">
                Configured Recipes & Recent Movements
              </h2>
              {invData.recipes.length === 0 ? (
                <p className="text-xs text-[#5C5450] mb-4">
                  No dish recipes configured yet. Add a recipe above to enable
                  automatic POS stock deduction.
                </p>
              ) : (
                <div className="space-y-1.5 mb-5 text-xs">
                  {invData.recipes.map((r) => (
                    <div
                      key={r.id}
                      className="flex justify-between py-1 border-b border-[#EFE8DC]"
                    >
                      <span>
                        <strong>{r.menuItemName}</strong> &rarr; {r.ingredientName}
                      </span>
                      <span className="tabular-nums font-medium">
                        {formatQuantity(r.quantityMilliUnits, r.unit)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="text-xs font-semibold text-[#5C5450] mb-2">
                Recent Stock Movements
              </div>
              <div className="space-y-1.5 text-xs max-h-56 overflow-y-auto">
                {invData.movements.map((m) => (
                  <div
                    key={m.id}
                    className="flex justify-between py-1 border-b border-[#EFE8DC]"
                  >
                    <div>
                      <span className="font-medium">{m.ingredientName}</span> ·{' '}
                      <span className="capitalize">
                        {m.movementType.replace(/_/g, ' ')}
                      </span>
                      <div className="text-[11px] text-[#5C5450]">{m.reason}</div>
                    </div>
                    <span
                      className={`tabular-nums font-medium ${
                        m.deltaMilliUnits < 0 ? 'text-rose-700' : 'text-emerald-800'
                      }`}
                    >
                      {m.deltaMilliUnits > 0 ? '+' : ''}
                      {formatQuantity(m.deltaMilliUnits, m.unit)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        invData && (
          /* SUPPLIERS & PURCHASES */
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-5">
              <form
                onSubmit={handleAddSupplier}
                className="bg-white border border-[#E5DDD0] rounded-md p-5 space-y-3"
              >
                <h2 className="font-serif text-lg font-semibold">Add Supplier</h2>
                <input
                  type="text"
                  required
                  placeholder="Supplier Company Name"
                  value={supplierForm.name}
                  onChange={(e) =>
                    setSupplierForm({ ...supplierForm, name: e.target.value })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-[#D8CFC0] rounded"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Contact Person"
                    value={supplierForm.contactPerson}
                    onChange={(e) =>
                      setSupplierForm({
                        ...supplierForm,
                        contactPerson: e.target.value,
                      })
                    }
                    className="px-3 py-1.5 text-xs border border-[#D8CFC0] rounded"
                  />
                  <input
                    type="tel"
                    required
                    placeholder="Phone"
                    value={supplierForm.phone}
                    onChange={(e) =>
                      setSupplierForm({ ...supplierForm, phone: e.target.value })
                    }
                    className="px-3 py-1.5 text-xs border border-[#D8CFC0] rounded"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2 text-xs font-medium bg-[#231F20] text-white rounded"
                >
                  Save Supplier
                </button>
              </form>

              <form
                onSubmit={handleRecordPurchase}
                className="bg-white border border-[#E5DDD0] rounded-md p-5 space-y-3"
              >
                <h2 className="font-serif text-lg font-semibold">
                  Record Stock Purchase
                </h2>
                <select
                  required
                  value={purchaseForm.supplierId}
                  onChange={(e) =>
                    setPurchaseForm({ ...purchaseForm, supplierId: e.target.value })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-[#D8CFC0] rounded bg-white"
                >
                  <option value="">Select Supplier</option>
                  {invData.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  required
                  value={purchaseForm.inventoryItemId}
                  onChange={(e) =>
                    setPurchaseForm({
                      ...purchaseForm,
                      inventoryItemId: e.target.value,
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-[#D8CFC0] rounded bg-white"
                >
                  <option value="">Select Ingredient</option>
                  {invData.items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.unit})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="Quantity"
                    value={purchaseForm.qtyUnits}
                    onChange={(e) =>
                      setPurchaseForm({ ...purchaseForm, qtyUnits: e.target.value })
                    }
                    className="px-3 py-1.5 text-xs border border-[#D8CFC0] rounded tabular-nums"
                  />
                  <input
                    type="number"
                    min="0"
                    required
                    placeholder="Total Cost (PKR)"
                    value={purchaseForm.totalCostPkr}
                    onChange={(e) =>
                      setPurchaseForm({
                        ...purchaseForm,
                        totalCostPkr: e.target.value,
                      })
                    }
                    className="px-3 py-1.5 text-xs border border-[#D8CFC0] rounded tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Invoice #"
                    value={purchaseForm.invoiceNumber}
                    onChange={(e) =>
                      setPurchaseForm({
                        ...purchaseForm,
                        invoiceNumber: e.target.value,
                      })
                    }
                    className="px-3 py-1.5 text-xs border border-[#D8CFC0] rounded"
                  />
                  <input
                    type="date"
                    required
                    value={purchaseForm.purchasedAt}
                    onChange={(e) =>
                      setPurchaseForm({
                        ...purchaseForm,
                        purchasedAt: e.target.value,
                      })
                    }
                    className="px-3 py-1.5 text-xs border border-[#D8CFC0] rounded"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2 text-xs font-medium bg-[#6E1E2B] text-white rounded"
                >
                  Record Purchase & Add Stock
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 space-y-5">
              <div className="bg-white border border-[#E5DDD0] rounded-md p-5 overflow-x-auto">
                <h2 className="font-serif text-xl font-semibold mb-3">
                  Registered Suppliers
                </h2>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#E5DDD0] text-left text-[#5C5450]">
                      <th className="py-2 font-medium">Supplier</th>
                      <th className="py-2 font-medium">Contact</th>
                      <th className="py-2 font-medium">Phone</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE8DC]">
                    {invData.suppliers.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2 font-medium">{s.name}</td>
                        <td className="py-2 text-[#5C5450]">
                          {s.contactPerson || '—'}
                        </td>
                        <td className="py-2 tabular-nums">{s.phone}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-white border border-[#E5DDD0] rounded-md p-5 overflow-x-auto">
                <h2 className="font-serif text-xl font-semibold mb-3">
                  Purchase History
                </h2>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#E5DDD0] text-left text-[#5C5450]">
                      <th className="py-2 font-medium">Date</th>
                      <th className="py-2 font-medium">Supplier</th>
                      <th className="py-2 font-medium">Ingredient</th>
                      <th className="py-2 font-medium text-right">Qty</th>
                      <th className="py-2 font-medium text-right">Total Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE8DC]">
                    {invData.purchases.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 tabular-nums">{p.purchasedAt}</td>
                        <td className="py-2">{p.supplierName}</td>
                        <td className="py-2 font-medium">{p.ingredientName}</td>
                        <td className="py-2 text-right tabular-nums">
                          {formatQuantity(p.quantityMilliUnits, p.unit)}
                        </td>
                        <td className="py-2 text-right tabular-nums font-medium">
                          {formatPkr(p.totalCostPaisa)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
}
