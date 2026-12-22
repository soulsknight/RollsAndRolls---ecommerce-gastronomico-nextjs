'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  Edit3,
  Globe,
  Loader2,
  MapPin,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  Trash2,
  Truck,
  UserCheck,
  X
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { ThermalTicket } from '@/components/shared/ThermalTicket';
import { adminApi } from '@/lib/api/admin';
import { catalogApi } from '@/lib/api/catalog';
import { ordersApi } from '@/lib/api/orders';
import { isValidChileanRut } from '@/lib/chilean-validators';
import type {
  CartItem,
  CatalogOptionsDto,
  CategoryDto,
  DeliveryType,
  ManualPaymentMethodCode,
  OrderChannel,
  OrderDto,
  OrderHistoryRowDto,
  ProductDto
} from '@/types/api';
import { useAdminShell } from './AdminContext';
import { formatCLP, formatSantiagoTime, ORDER_STATUS_META } from './admin-labels';
import {
  buildPosCartSignature,
  EDITABLE_MANUAL_CHANNELS,
  formatRutTyping,
  fromSantiagoDatetimeLocalValue,
  getChannelBadgeMeta,
  getPaymentLabel,
  getSantiagoDateKey,
  isProductCustomizableInPos,
  loadPosOperatorProfile,
  MANUAL_PAYMENT_METHODS,
  MANUAL_POS_CHANNELS,
  mapHistoryRowToOrderDto,
  mapOrderItemToPosCartLine,
  savePosOperatorProfile,
  summarizeOrderCustomizations,
  toSantiagoDatetimeLocalValue,
  type ChannelIconKey,
  type ManualPosChannel,
  type PosCartLine
} from './ops-helpers';
import { PosItemBuilder, type PosBuilderCommitPayload } from './PosItemBuilder';

function PosChannelIcon({ iconKey }: { iconKey: ChannelIconKey }) {
  switch (iconKey) {
    case 'local':
      return <Store className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'whatsapp':
      return <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'instagram':
      return <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'phone':
      return <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    default:
      return <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

interface TodaySaleEntry {
  id: string;
  orderNumber: number;
  createdAt: string;
  channel: OrderChannel;
  customerName: string;
  customerPhone: string;
  orderStatus: OrderDto['orderStatus'];
  paymentMethod: string;
  deliveryType: DeliveryType;
  totalAmount: number;
  branchId: string | null;
  orderForTicket: OrderDto;
  historyRow?: OrderHistoryRowDto;
  rawOrder?: OrderDto;
}

export function ManualPosView() {
  const { tenant } = useBootstrap();
  const { showToast } = useToast();
  const {
    user,
    hasAdminRole,
    isTenantAdminUser,
    branches,
    selectedBranchId,
    refreshSidebarCounts
  } = useAdminShell();

  const defaultGlobalBranchId = useMemo(
    () => (branches.find((b) => b.isOpen) ?? branches[0])?.id ?? '',
    [branches]
  );

  const [posLocalBranchId, setPosLocalBranchId] = useState<string>('');

  useEffect(() => {
    if (!posLocalBranchId && defaultGlobalBranchId) {
      setPosLocalBranchId(defaultGlobalBranchId);
    }
  }, [defaultGlobalBranchId, posLocalBranchId]);

  const effectivePosBranchId = useMemo(() => {
    if (!isTenantAdminUser) {
      return user.branchId || '';
    }
    return selectedBranchId || posLocalBranchId || defaultGlobalBranchId;
  }, [defaultGlobalBranchId, isTenantAdminUser, posLocalBranchId, selectedBranchId, user.branchId]);

  const activeBranchObj = useMemo(
    () => branches.find((b) => b.id === effectivePosBranchId) ?? null,
    [branches, effectivePosBranchId]
  );

  // Operator Profile
  const [operatorName, setOperatorName] = useState('');
  const [operatorRut, setOperatorRut] = useState('');

  useEffect(() => {
    const profile = loadPosOperatorProfile();
    setOperatorName(profile.name);
    setOperatorRut(profile.rut);
  }, []);

  const handleOperatorNameChange = (value: string) => {
    setOperatorName(value);
    savePosOperatorProfile({ name: value, rut: operatorRut });
  };

  const handleOperatorRutChange = (value: string) => {
    const formatted = formatRutTyping(value);
    setOperatorRut(formatted);
    savePosOperatorProfile({ name: operatorName, rut: formatted });
  };

  const rutValidationState = useMemo(() => {
    const trimmed = operatorRut.trim();
    if (!trimmed) {
      return { status: 'empty' as const, message: '' };
    }
    if (isValidChileanRut(trimmed)) {
      return { status: 'valid' as const, message: 'RUT válido' };
    }
    return { status: 'invalid' as const, message: 'RUT inválido: revisa el dígito verificador' };
  }, [operatorRut]);

  // Catalog state for selected branch
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [customBuilderEnabled, setCustomBuilderEnabled] = useState(true);
  const [catalogOptions, setCatalogOptions] = useState<CatalogOptionsDto | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);

  // Product cascade + combobox state
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [itemQtyInput, setItemQtyInput] = useState(1);
  const [comboboxOpen, setComboboxOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const comboboxContainerRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const builderSectionRef = useRef<HTMLDivElement | null>(null);

  // Active Item Builder state
  const [builderProduct, setBuilderProduct] = useState<ProductDto | null>(null);
  const [builderQty, setBuilderQty] = useState(1);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [builderInitialValue, setBuilderInitialValue] =
    useState<Partial<PosBuilderCommitPayload> | null>(null);

  // Cart & Form state
  const [cart, setCart] = useState<PosCartLine[]>([]);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editingOrderNumber, setEditingOrderNumber] = useState<number | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [soldAtLocal, setSoldAtLocal] = useState(() => toSantiagoDatetimeLocalValue(new Date()));
  const [channel, setChannel] = useState<ManualPosChannel>('PRESENCIAL');
  const [deliveryType, setDeliveryType] = useState<DeliveryType>('PICKUP');
  const [deliveryFeeInput, setDeliveryFeeInput] = useState<string>('1500');
  const [streetAndNumber, setStreetAndNumber] = useState('');
  const [apartmentOrFloor, setApartmentOrFloor] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<ManualPaymentMethodCode>('EFECTIVO');
  const [generalNotes, setGeneralNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Today's POS sales
  const [todaySales, setTodaySales] = useState<TodaySaleEntry[]>([]);
  const [todaySalesLoading, setTodaySalesLoading] = useState(false);
  const [todaySalesError, setTodaySalesError] = useState<string | null>(null);

  // Thermal ticket state
  const [ticketOrder, setTicketOrder] = useState<OrderDto | null>(null);
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [ticketAutoPrint, setTicketAutoPrint] = useState(false);
  const [ticketPrintSeq, setTicketPrintSeq] = useState(0);

  const catalogReqSeqRef = useRef(0);
  const salesReqSeqRef = useRef(0);
  const prevTopbarBranchRef = useRef<string | undefined>(undefined);

  const branchDeliveryBaseFee = useMemo(() => {
    const raw = activeBranchObj?.deliveryBaseFee;
    if (raw === null || raw === undefined) {
      return 1500;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 1500;
  }, [activeBranchObj?.deliveryBaseFee]);

  // Sync default delivery fee when active branch changes (unless editing an existing sale)
  useEffect(() => {
    if (editingOrderId) {
      return;
    }
    setDeliveryFeeInput(String(branchDeliveryBaseFee));
  }, [branchDeliveryBaseFee, editingOrderId]);

  const loadBranchCatalog = useCallback(async (branchId: string) => {
    const seq = ++catalogReqSeqRef.current;
    setCatalogLoading(true);
    try {
      const res = await catalogApi.getCatalog(branchId || undefined);
      if (seq !== catalogReqSeqRef.current) {
        return;
      }
      setCategories(Array.isArray(res.categories) ? res.categories : []);
      setProducts(Array.isArray(res.products) ? res.products : []);
      setCustomBuilderEnabled(res.customBuilderEnabled !== false);
      setCatalogOptions(res.catalogOptions ?? null);
    } catch (err) {
      if (seq !== catalogReqSeqRef.current) {
        return;
      }
      const msg = err instanceof Error ? err.message : 'Error cargando carta de la sucursal.';
      showToast(msg, 'error');
    } finally {
      if (seq === catalogReqSeqRef.current) {
        setCatalogLoading(false);
      }
    }
  }, [showToast]);

  const loadTodaySales = useCallback(async (branchId: string) => {
    const seq = ++salesReqSeqRef.current;
    setTodaySalesLoading(true);
    setTodaySalesError(null);
    const todayKey = getSantiagoDateKey(new Date());

    try {
      if (hasAdminRole) {
        const res = await adminApi.getOrderHistory({
          branchId: branchId || undefined,
          dateFrom: todayKey,
          dateTo: todayKey,
          limit: 60
        });
        if (seq !== salesReqSeqRef.current) {
          return;
        }
        const entries: TodaySaleEntry[] = (res.orders || [])
          .filter((row) => EDITABLE_MANUAL_CHANNELS.has(String(row.channel || '').toUpperCase()))
          .map((row) => ({
            id: row.id,
            orderNumber: row.orderNumber,
            createdAt: row.createdAt,
            channel: row.channel,
            customerName: row.customerName || 'Cliente Local',
            customerPhone: row.customerPhone || '',
            orderStatus: row.orderStatus,
            paymentMethod: row.paymentMethod,
            deliveryType: row.deliveryType,
            totalAmount: row.totalAmount,
            branchId: row.branchId,
            orderForTicket: mapHistoryRowToOrderDto(row, branches),
            historyRow: row
          }));
        setTodaySales(entries);
      } else {
        const res = await ordersApi.getAdminOrders(branchId || undefined);
        if (seq !== salesReqSeqRef.current) {
          return;
        }
        const entries: TodaySaleEntry[] = (res.orders || [])
          .filter(
            (ord) =>
              EDITABLE_MANUAL_CHANNELS.has(String(ord.channel || '').toUpperCase()) &&
              getSantiagoDateKey(ord.createdAt) === todayKey
          )
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .map((ord) => ({
            id: ord.id,
            orderNumber: ord.orderNumber,
            createdAt: ord.createdAt,
            channel: ord.channel,
            customerName: String(ord.addressSnapshotJson?.customerName || 'Cliente Local'),
            customerPhone: String(ord.addressSnapshotJson?.customerPhone || ''),
            orderStatus: ord.orderStatus,
            paymentMethod: ord.paymentMethod,
            deliveryType: ord.deliveryType,
            totalAmount: ord.totalAmount,
            branchId: ord.branchId,
            orderForTicket: ord,
            rawOrder: ord
          }));
        setTodaySales(entries);
      }
    } catch (err) {
      if (seq !== salesReqSeqRef.current) {
        return;
      }
      const msg = err instanceof Error ? err.message : 'Error cargando ventas del día.';
      setTodaySalesError(msg);
    } finally {
      if (seq === salesReqSeqRef.current) {
        setTodaySalesLoading(false);
      }
    }
  }, [branches, hasAdminRole]);

  // Reload catalog & sales whenever effectivePosBranchId resolves/changes
  useEffect(() => {
    if (!effectivePosBranchId) {
      return;
    }
    void loadBranchCatalog(effectivePosBranchId);
    void loadTodaySales(effectivePosBranchId);
  }, [effectivePosBranchId, loadBranchCatalog, loadTodaySales]);

  // Close builder & reset cart when topbar branch filter changes
  const resetPosForm = useCallback(
    (preserveCustomer = false) => {
      setCart([]);
      setEditingOrderId(null);
      setEditingOrderNumber(null);
      setBuilderProduct(null);
      setEditingLineId(null);
      setBuilderInitialValue(null);
      setSelectedProductId('');
      setProductSearch('');
      setItemQtyInput(1);
      setSoldAtLocal(toSantiagoDatetimeLocalValue(new Date()));
      setChannel('PRESENCIAL');
      setDeliveryType('PICKUP');
      setDeliveryFeeInput(String(branchDeliveryBaseFee));
      setPaymentMethod('EFECTIVO');
      setGeneralNotes('');
      if (!preserveCustomer) {
        setCustomerName('');
        setCustomerPhone('');
        setCustomerEmail('');
        setStreetAndNumber('');
        setApartmentOrFloor('');
        setDeliveryNotes('');
      }
    },
    [branchDeliveryBaseFee]
  );

  useEffect(() => {
    if (prevTopbarBranchRef.current === undefined) {
      prevTopbarBranchRef.current = selectedBranchId;
      return;
    }
    if (prevTopbarBranchRef.current !== selectedBranchId) {
      prevTopbarBranchRef.current = selectedBranchId;
      resetPosForm(false);
    }
  }, [resetPosForm, selectedBranchId]);

  // Outside click closes combobox
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (
        comboboxContainerRef.current &&
        !comboboxContainerRef.current.contains(event.target as Node)
      ) {
        setComboboxOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products
      .filter((p) => p.isAvailable)
      .filter((p) => (!selectedCategoryId ? true : p.categoryId === selectedCategoryId))
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.description && p.description.toLowerCase().includes(q))
        );
      })
      .slice(0, 60);
  }, [productSearch, products, selectedCategoryId]);

  useEffect(() => {
    if (highlightedIndex >= filteredProducts.length) {
      setHighlightedIndex(0);
    }
  }, [filteredProducts.length, highlightedIndex]);

  useEffect(() => {
    if (comboboxOpen && optionRefs.current[highlightedIndex]) {
      optionRefs.current[highlightedIndex]?.scrollIntoView({ block: 'nearest' });
    }
  }, [comboboxOpen, highlightedIndex]);

  const addOrMergeCartLine = useCallback(
    (payload: PosBuilderCommitPayload, qty: number, editLineId: string | null) => {
      const clampedQty = Math.max(1, Math.min(50, Math.round(Number(qty) || 1)));

      if (editLineId) {
        setCart((prev) =>
          prev.map((line) =>
            line.lineId === editLineId
              ? {
                  ...line,
                  basePrice: payload.basePrice,
                  unitExtraPrice: payload.unitExtraPrice,
                  unitPrice: payload.unitPrice,
                  quantity: clampedQty,
                  selectedModifiers: payload.selectedModifiers,
                  rollBreakdown: payload.rollBreakdown,
                  includedExtras: payload.includedExtras,
                  selectedFillings: payload.selectedFillings,
                  selectedAddons: payload.selectedAddons,
                  notes: payload.notes
                }
              : line
          )
        );
        return;
      }

      const incomingSig = buildPosCartSignature({
        productId: payload.productId,
        selectedModifiers: payload.selectedModifiers,
        rollBreakdown: payload.rollBreakdown,
        includedExtras: payload.includedExtras,
        selectedFillings: payload.selectedFillings,
        selectedAddons: payload.selectedAddons,
        notes: payload.notes
      });

      setCart((prev) => {
        const existingIdx = prev.findIndex((line) => buildPosCartSignature(line) === incomingSig);
        if (existingIdx >= 0) {
          return prev.map((line, idx) =>
            idx === existingIdx
              ? { ...line, quantity: Math.min(50, line.quantity + clampedQty) }
              : line
          );
        }
        const newLine: PosCartLine = {
          lineId: `pos-line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          productId: payload.productId,
          productName: payload.productName,
          basePrice: payload.basePrice,
          unitExtraPrice: payload.unitExtraPrice,
          unitPrice: payload.unitPrice,
          quantity: clampedQty,
          selectedModifiers: payload.selectedModifiers,
          rollBreakdown: payload.rollBreakdown,
          includedExtras: payload.includedExtras,
          selectedFillings: payload.selectedFillings,
          selectedAddons: payload.selectedAddons,
          notes: payload.notes
        };
        return [...prev, newLine];
      });
    },
    []
  );

  const openOrAddProduct = useCallback(
    (product: ProductDto, qtyOverride?: number) => {
      const qty = Math.max(1, Math.min(50, Math.round(Number(qtyOverride ?? itemQtyInput) || 1)));
      const customizable = isProductCustomizableInPos(product, customBuilderEnabled, catalogOptions);

      if (!customizable) {
        const price = Number(product.price) || 0;
        addOrMergeCartLine(
          {
            productId: product.id,
            productName: product.name,
            basePrice: price,
            unitExtraPrice: 0,
            unitPrice: price,
            selectedModifiers: [],
            rollBreakdown: [],
            includedExtras: [],
            selectedFillings: [],
            selectedAddons: [],
            notes: ''
          },
          qty,
          null
        );
        setSelectedProductId('');
        setProductSearch('');
        setItemQtyInput(1);
        showToast(`${qty}x ${product.name} agregado a la comanda.`, 'success');
        return;
      }

      setBuilderProduct(product);
      setBuilderQty(qty);
      setEditingLineId(null);
      setBuilderInitialValue(null);
      window.setTimeout(() => {
        builderSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    },
    [addOrMergeCartLine, catalogOptions, customBuilderEnabled, itemQtyInput, showToast]
  );

  const handleSelectComboboxProduct = (product: ProductDto) => {
    setSelectedProductId(product.id);
    setProductSearch(product.name);
    setComboboxOpen(false);
    openOrAddProduct(product);
  };

  const handleEditCartLine = (line: PosCartLine) => {
    const prod = products.find((p) => p.id === line.productId);
    if (!prod) {
      showToast('El producto ya no está disponible en la carta actual.', 'warning');
      return;
    }
    setBuilderProduct(prod);
    setBuilderQty(line.quantity);
    setEditingLineId(line.lineId);
    setBuilderInitialValue({
      selectedModifiers: line.selectedModifiers,
      rollBreakdown: line.rollBreakdown,
      includedExtras: line.includedExtras,
      selectedFillings: line.selectedFillings,
      selectedAddons: line.selectedAddons,
      notes: line.notes
    });
    window.setTimeout(() => {
      builderSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
  };

  const handleBuilderConfirm = (
    payload: PosBuilderCommitPayload,
    options: { addAnother: boolean }
  ) => {
    addOrMergeCartLine(payload, builderQty, editingLineId);
    showToast(
      editingLineId
        ? `Ítem "${payload.productName}" actualizado.`
        : `${builderQty}x ${payload.productName} agregado a la comanda.`,
      'success'
    );
    setBuilderProduct(null);
    setEditingLineId(null);
    setBuilderInitialValue(null);
    setSelectedProductId('');
    setProductSearch('');
    setItemQtyInput(1);
    if (options.addAnother) {
      setComboboxOpen(true);
    }
  };

  const cartSubtotal = useMemo(
    () => cart.reduce((acc, line) => acc + line.unitPrice * line.quantity, 0),
    [cart]
  );

  const effectiveDeliveryFee = useMemo(() => {
    if (deliveryType !== 'DELIVERY') {
      return 0;
    }
    if (deliveryFeeInput.trim() !== '') {
      const parsed = Number(deliveryFeeInput);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return Math.round(parsed);
      }
    }
    return branchDeliveryBaseFee;
  }, [branchDeliveryBaseFee, deliveryFeeInput, deliveryType]);

  const posTotalAmount = Math.max(0, cartSubtotal + effectiveDeliveryFee);

  const handleSubmitOrder = async (printAfterSave: boolean) => {
    if (isSubmitting) {
      return;
    }

    if (!effectivePosBranchId) {
      showToast('Debes seleccionar la sucursal de operación antes de registrar la venta.', 'warning');
      return;
    }

    if (rutValidationState.status === 'invalid') {
      showToast('El RUT del responsable no es válido. Revisa el dígito verificador.', 'warning');
      return;
    }

    if (cart.length === 0) {
      if (builderProduct) {
        showToast(
          'Confirma el producto abierto en el armador antes de enviar la comanda.',
          'warning'
        );
      } else {
        showToast('Agrega al menos un producto a la comanda actual.', 'warning');
      }
      return;
    }

    const cleanCustomerName = customerName.trim();
    if (!cleanCustomerName) {
      showToast('Ingresa el nombre del cliente para identificar el pedido.', 'warning');
      return;
    }

    const cleanStreet = streetAndNumber.trim();
    if (deliveryType === 'DELIVERY' && !cleanStreet) {
      showToast('Debes ingresar la dirección de entrega cuando la modalidad es DELIVERY.', 'warning');
      return;
    }

    const cartPayloadItems: CartItem[] = cart.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      ...(line.selectedModifiers.length > 0 ? { selectedModifiers: line.selectedModifiers } : {}),
      ...(line.rollBreakdown.length > 0 ? { rollBreakdown: line.rollBreakdown } : {}),
      ...(line.includedExtras.length > 0 ? { includedExtras: line.includedExtras } : {}),
      ...(line.selectedFillings.length > 0 ? { selectedFillings: line.selectedFillings } : {}),
      ...(line.selectedAddons.length > 0 ? { selectedAddons: line.selectedAddons } : {}),
      ...(line.notes ? { notes: line.notes } : {})
    }));

    const soldAtIso = soldAtLocal ? fromSantiagoDatetimeLocalValue(soldAtLocal) : null;

    savePosOperatorProfile({ name: operatorName, rut: operatorRut });

    setIsSubmitting(true);
    try {
      let savedOrder: OrderDto;
      if (editingOrderId) {
        const res = await adminApi.updateManualOrder(editingOrderId, {
          items: cartPayloadItems,
          channel,
          paymentMethod,
          deliveryType,
          deliveryFee: deliveryType === 'DELIVERY' ? effectiveDeliveryFee : 0,
          customerName: cleanCustomerName,
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim(),
          streetAndNumber: deliveryType === 'DELIVERY' ? cleanStreet : '',
          apartmentOrFloor: deliveryType === 'DELIVERY' ? apartmentOrFloor.trim() : '',
          deliveryNotes: deliveryType === 'DELIVERY' ? deliveryNotes.trim() : '',
          notes: generalNotes.trim(),
          soldAt: soldAtIso,
          registeredByName: operatorName.trim(),
          registeredByRut: operatorRut.trim()
        });
        savedOrder = res.order;
        showToast(res.message || `Venta #${savedOrder.orderNumber} actualizada.`, 'success');
      } else {
        const res = await adminApi.createManualOrder({
          branchId: effectivePosBranchId,
          items: cartPayloadItems,
          channel,
          paymentMethod,
          deliveryType,
          deliveryFee: deliveryType === 'DELIVERY' ? effectiveDeliveryFee : 0,
          customerName: cleanCustomerName,
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim(),
          streetAndNumber: deliveryType === 'DELIVERY' ? cleanStreet : '',
          apartmentOrFloor: deliveryType === 'DELIVERY' ? apartmentOrFloor.trim() : '',
          deliveryNotes: deliveryType === 'DELIVERY' ? deliveryNotes.trim() : '',
          notes: generalNotes.trim(),
          soldAt: soldAtIso,
          registeredByName: operatorName.trim(),
          registeredByRut: operatorRut.trim(),
          sendToKitchen: true
        });
        savedOrder = res.order;
        showToast(
          res.message || `Pedido #${savedOrder.orderNumber} enviado a cocina.`,
          res.emailError ? 'warning' : 'success'
        );
      }

      resetPosForm(false);
      await Promise.all([loadTodaySales(effectivePosBranchId), refreshSidebarCounts()]);

      if (printAfterSave) {
        setTicketOrder(savedOrder);
        setTicketAutoPrint(true);
        setTicketModalOpen(false);
        setTicketPrintSeq((prev) => prev + 1);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al registrar la venta manual.';
      showToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStartEditSale = (entry: TodaySaleEntry) => {
    if (!hasAdminRole) {
      return;
    }

    if (entry.branchId && isTenantAdminUser && !selectedBranchId) {
      setPosLocalBranchId(entry.branchId);
    }

    const src = entry.historyRow;
    const rawOrd = entry.rawOrder;

    const restoredItems = (src?.items || rawOrd?.items || []).map((item, idx) => {
      const matchedProduct = products.find((p) => p.id === item.productId) ?? null;
      return mapOrderItemToPosCartLine(item, matchedProduct, `edit-${item.id}-${idx}`);
    });

    setCart(restoredItems);
    setEditingOrderId(entry.id);
    setEditingOrderNumber(entry.orderNumber);
    setBuilderProduct(null);
    setEditingLineId(null);
    setBuilderInitialValue(null);

    const rawChannel = String(entry.channel || 'PRESENCIAL').toUpperCase();
    const normalizedChannel: ManualPosChannel =
      rawChannel === 'WHATSAPP' || rawChannel === 'INSTAGRAM' || rawChannel === 'TELEFONO'
        ? rawChannel
        : 'PRESENCIAL';
    setChannel(normalizedChannel);

    const nextDeliveryType = entry.deliveryType === 'DELIVERY' ? 'DELIVERY' : 'PICKUP';
    setDeliveryType(nextDeliveryType);
    const rawSavedFee = src?.deliveryFee ?? rawOrd?.deliveryFee;
    const parsedSavedFee =
      rawSavedFee !== null && rawSavedFee !== undefined ? Number(rawSavedFee) : NaN;
    const hasValidSavedFee = Number.isFinite(parsedSavedFee) && parsedSavedFee >= 0;
    setDeliveryFeeInput(
      String(
        nextDeliveryType === 'DELIVERY' && hasValidSavedFee ? parsedSavedFee : branchDeliveryBaseFee
      )
    );

    setCustomerName(src?.customerName || String(rawOrd?.addressSnapshotJson?.customerName || ''));
    setCustomerPhone(src?.customerPhone || String(rawOrd?.addressSnapshotJson?.customerPhone || ''));
    setCustomerEmail(src?.customerEmail || String(rawOrd?.addressSnapshotJson?.customerEmail || ''));
    setStreetAndNumber(
      nextDeliveryType === 'DELIVERY'
        ? src?.streetAndNumber || String(rawOrd?.addressSnapshotJson?.streetAndNumber || '')
        : ''
    );
    setApartmentOrFloor(
      nextDeliveryType === 'DELIVERY'
        ? src?.apartmentOrFloor || String(rawOrd?.addressSnapshotJson?.apartmentOrFloor || '')
        : ''
    );
    setDeliveryNotes(
      nextDeliveryType === 'DELIVERY'
        ? src?.deliveryNotes || String(rawOrd?.addressSnapshotJson?.deliveryNotes || '')
        : ''
    );
    setGeneralNotes(src?.customerNotes || rawOrd?.customerNotes || '');
    setSoldAtLocal(toSantiagoDatetimeLocalValue(entry.createdAt));

    const pay = String(entry.paymentMethod || 'EFECTIVO').toUpperCase();
    if (
      pay === 'EFECTIVO' ||
      pay === 'DEBITO' ||
      pay === 'CREDITO' ||
      pay === 'TRANSFERENCIA' ||
      pay === 'MERCADOPAGO'
    ) {
      setPaymentMethod(pay);
    } else {
      setPaymentMethod('EFECTIVO');
    }

    const regName = src?.registeredByName || rawOrd?.registeredByName;
    const regRut = src?.registeredByRut || rawOrd?.registeredByRut;
    if (regName) {
      setOperatorName(regName);
    }
    if (regRut) {
      setOperatorRut(formatRutTyping(regRut));
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-6">
      {/* Main POS Form Card */}
      <section
        aria-label="Estación de caja para ventas manuales"
        className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] pb-4">
          <div>
            <h2 className="text-lg font-extrabold text-[var(--text-main)]">
              {editingOrderId && editingOrderNumber
                ? `Editar Comanda #${editingOrderNumber}`
                : 'Estación de Caja · Registrar Venta'}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Ingresa pedidos presenciales, WhatsApp, Instagram o teléfono directo a cocina.
            </p>
          </div>

          <button
            type="button"
            onClick={() => resetPosForm(false)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Vaciar Formulario</span>
          </button>
        </div>

        {/* 1. Branch & Operator Turn Profile */}
        <div className="mt-5 grid grid-cols-1 gap-4 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4 md:grid-cols-3">
          {isTenantAdminUser && !selectedBranchId ? (
            <div>
              <label
                htmlFor="pos-branch-select"
                className="mb-1 block text-xs font-bold text-[var(--text-main)]"
              >
                Sucursal de operación *
              </label>
              <select
                id="pos-branch-select"
                value={effectivePosBranchId}
                disabled={Boolean(editingOrderId)}
                onChange={(e) => {
                  setPosLocalBranchId(e.target.value);
                  resetPosForm(true);
                }}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-semibold text-[var(--text-main)] disabled:opacity-60"
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.commune || branch.name}
                    {branch.isOpen ? '' : ' (Pausada)'}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <p className="mb-1 text-xs font-bold text-[var(--text-main)]">Sucursal activa</p>
              <div className="inline-flex min-h-[44px] w-full items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-bold text-[var(--text-main)]">
                <MapPin className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />
                <span className="truncate">
                  {activeBranchObj?.commune || activeBranchObj?.name || user.branchCommune || 'Local'}
                </span>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="pos-operator-name"
              className="mb-1 block text-xs font-bold text-[var(--text-main)]"
            >
              Nombre del Responsable
            </label>
            <input
              id="pos-operator-name"
              type="text"
              maxLength={80}
              value={operatorName}
              onChange={(e) => handleOperatorNameChange(e.target.value)}
              placeholder="Ej: Camila Rojas"
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
            />
          </div>

          <div>
            <label
              htmlFor="pos-operator-rut"
              className="mb-1 block text-xs font-bold text-[var(--text-main)]"
            >
              RUT del Responsable
            </label>
            <input
              id="pos-operator-rut"
              type="text"
              inputMode="numeric"
              value={operatorRut}
              onChange={(e) => handleOperatorRutChange(e.target.value)}
              placeholder="12.345.678-9"
              aria-invalid={rutValidationState.status === 'invalid'}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
            />
            <p
              aria-live="polite"
              className={`mt-1 min-h-[16px] text-[11px] font-bold ${
                rutValidationState.status === 'valid'
                  ? 'text-[var(--color-success)]'
                  : rutValidationState.status === 'invalid'
                    ? 'text-[var(--color-danger)]'
                    : 'text-[var(--text-muted)]'
              }`}
            >
              {rutValidationState.message}
            </p>
          </div>
        </div>

        {/* 2. Product Cascade & Builder */}
        <div className="mt-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[var(--text-main)]">
              Armar y Agregar Productos a la Comanda
            </h3>
            {catalogLoading && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Cargando carta...
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            {/* Category Select */}
            <div className="lg:col-span-3">
              <label
                htmlFor="pos-category-select"
                className="mb-1 block text-xs font-bold text-[var(--text-main)]"
              >
                Categoría
              </label>
              <select
                id="pos-category-select"
                value={selectedCategoryId}
                onChange={(e) => {
                  setSelectedCategoryId(e.target.value);
                  setProductSearch('');
                  setSelectedProductId('');
                  setComboboxOpen(false);
                }}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
              >
                <option value="">Todas las categorías</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Searchable Product Combobox */}
            <div ref={comboboxContainerRef} className="relative lg:col-span-5">
              <label
                htmlFor="pos-product-search"
                className="mb-1 block text-xs font-bold text-[var(--text-main)]"
              >
                Producto / Promo
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  id="pos-product-search"
                  type="text"
                  role="combobox"
                  aria-expanded={comboboxOpen}
                  aria-controls="pos-product-listbox"
                  aria-activedescendant={
                    comboboxOpen && filteredProducts[highlightedIndex]
                      ? `pos-combo-opt-${filteredProducts[highlightedIndex]?.id}`
                      : undefined
                  }
                  value={productSearch}
                  onFocus={() => setComboboxOpen(true)}
                  onChange={(e) => {
                    setProductSearch(e.target.value);
                    setSelectedProductId('');
                    setComboboxOpen(true);
                    setHighlightedIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      if (!comboboxOpen) {
                        setComboboxOpen(true);
                        return;
                      }
                      setHighlightedIndex((prev) =>
                        filteredProducts.length === 0 ? 0 : (prev + 1) % filteredProducts.length
                      );
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      if (!comboboxOpen) {
                        setComboboxOpen(true);
                        return;
                      }
                      setHighlightedIndex((prev) =>
                        filteredProducts.length === 0
                          ? 0
                          : (prev - 1 + filteredProducts.length) % filteredProducts.length
                      );
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      if (comboboxOpen && filteredProducts[highlightedIndex]) {
                        handleSelectComboboxProduct(filteredProducts[highlightedIndex]!);
                      } else if (selectedProductId) {
                        const prod = products.find((p) => p.id === selectedProductId);
                        if (prod) {
                          openOrAddProduct(prod);
                        }
                      } else {
                        setComboboxOpen(true);
                      }
                    } else if (e.key === 'Escape') {
                      setComboboxOpen(false);
                    }
                  }}
                  placeholder="Escribe para buscar roll, promo o bebida..."
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] pl-9 pr-12 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                />
                <button
                  type="button"
                  aria-label="Desplegar productos"
                  onClick={() => setComboboxOpen((prev) => !prev)}
                  className="absolute right-0 top-1/2 inline-flex h-11 w-11 min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {comboboxOpen && (
                <div
                  id="pos-product-listbox"
                  role="listbox"
                  aria-label="Resultados de productos"
                  className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-1 shadow-[var(--shadow-lg)]"
                >
                  {filteredProducts.length === 0 ? (
                    <p className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                      No hay productos disponibles con ese criterio.
                    </p>
                  ) : (
                    filteredProducts.map((prod, idx) => {
                      const highlighted = idx === highlightedIndex;
                      const isCustom = isProductCustomizableInPos(
                        prod,
                        customBuilderEnabled,
                        catalogOptions
                      );
                      return (
                        <button
                          key={prod.id}
                          id={`pos-combo-opt-${prod.id}`}
                          ref={(el) => {
                            optionRefs.current[idx] = el;
                          }}
                          type="button"
                          role="option"
                          aria-selected={highlighted}
                          onMouseEnter={() => setHighlightedIndex(idx)}
                          onClick={() => handleSelectComboboxProduct(prod)}
                          className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-3 py-2 text-left text-xs transition-colors ${
                            highlighted
                              ? 'bg-[var(--color-primary)]/12 text-[var(--text-main)]'
                              : 'text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate font-bold">{prod.name}</p>
                            {prod.category?.name && (
                              <p className="truncate text-[11px] text-[var(--text-muted)]">
                                {prod.category.name}
                                {isCustom ? ' · Armable' : ''}
                              </p>
                            )}
                          </div>
                          <span className="shrink-0 font-extrabold text-[var(--color-primary-text)]">
                            {formatCLP(prod.price)}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Qty Input */}
            <div className="lg:col-span-2">
              <label
                htmlFor="pos-item-qty"
                className="mb-1 block text-xs font-bold text-[var(--text-main)]"
              >
                Cantidad
              </label>
              <input
                id="pos-item-qty"
                type="number"
                min={1}
                max={50}
                value={itemQtyInput}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(50, Number(e.target.value) || 1));
                  setItemQtyInput(val);
                  if (builderProduct) {
                    setBuilderQty(val);
                  }
                }}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm font-bold text-[var(--text-main)]"
              />
            </div>

            {/* Armar / Agregar Button */}
            <div className="flex items-end lg:col-span-2">
              <button
                type="button"
                onClick={() => {
                  const prod =
                    products.find((p) => p.id === selectedProductId && p.isAvailable) ||
                    filteredProducts[0] ||
                    null;
                  if (!prod) {
                    showToast('Selecciona un producto disponible de la lista.', 'warning');
                    setComboboxOpen(true);
                    return;
                  }
                  openOrAddProduct(prod);
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-xs font-bold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Armar / Agregar</span>
              </button>
            </div>
          </div>

          {/* Embedded PosItemBuilder */}
          {builderProduct && (
            <div ref={builderSectionRef}>
              <PosItemBuilder
                product={builderProduct}
                customBuilderEnabled={customBuilderEnabled}
                catalogOptions={catalogOptions}
                quantity={builderQty}
                editingLineId={editingLineId}
                initialValue={builderInitialValue}
                onConfirm={handleBuilderConfirm}
                onCancel={() => {
                  setBuilderProduct(null);
                  setEditingLineId(null);
                  setBuilderInitialValue(null);
                }}
              />
            </div>
          )}
        </div>

        {/* 3. Cart Table (Comanda Actual) */}
        <div className="mt-6">
          <h3 className="mb-2.5 text-sm font-extrabold uppercase tracking-wide text-[var(--text-main)]">
            Comanda Actual ({cart.reduce((acc, l) => acc + l.quantity, 0)} ítem(s))
          </h3>

          {cart.length === 0 ? (
            <div className="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] px-4 py-6 text-center text-xs text-[var(--text-muted)]">
              La comanda está vacía. Busca un producto arriba para armar o agregar a la orden.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-[var(--radius-sm)] border border-[var(--border-color)]">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead className="bg-[var(--bg-elevated)] text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-3 py-2.5">Producto y Desglose de Cocina</th>
                    <th className="px-3 py-2.5">Precio Unitario</th>
                    <th className="px-3 py-2.5">Cantidad</th>
                    <th className="px-3 py-2.5">Subtotal</th>
                    <th className="px-3 py-2.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)] bg-[var(--bg-surface)]">
                  {cart.map((line) => {
                    const parsed = summarizeOrderCustomizations({
                      selectedModifiers: line.selectedModifiers,
                      rollBreakdown: line.rollBreakdown,
                      includedExtras: line.includedExtras,
                      selectedFillings: line.selectedFillings,
                      selectedAddons: line.selectedAddons,
                      notes: line.notes
                    });

                    const lineProduct = products.find((p) => p.id === line.productId);
                    const canEditLine = lineProduct
                      ? isProductCustomizableInPos(lineProduct, customBuilderEnabled, catalogOptions)
                      : false;

                    return (
                      <tr key={line.lineId} className="align-top">
                        <td className="px-3 py-3">
                          <p className="text-sm font-bold text-[var(--text-main)]">
                            {line.productName}
                          </p>
                          {parsed.modifierLines.length > 0 && (
                            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                              {parsed.modifierLines.join(' · ')}
                            </p>
                          )}
                          {parsed.rollBlocks.length > 0 && (
                            <ul className="mt-1 space-y-0.5 text-xs text-[var(--text-main)]">
                              {parsed.rollBlocks.map((b) => (
                                <li key={b.groupId}>
                                  <span className="font-bold text-[var(--color-primary-text)]">
                                    {b.prefix}:
                                  </span>{' '}
                                  {b.detailText}
                                </li>
                              ))}
                            </ul>
                          )}
                          {parsed.includedLines.length > 0 && (
                            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                              Incluido: {parsed.includedLines.join(', ')}
                            </p>
                          )}
                          {parsed.upgradeOrLegacyLines.length > 0 && (
                            <p className="mt-0.5 text-xs text-[var(--text-main)]">
                              {parsed.upgradeOrLegacyLines.join(', ')}
                            </p>
                          )}
                          {parsed.addonLines.length > 0 && (
                            <p className="mt-0.5 text-xs font-medium text-[var(--color-secondary-text)]">
                              Agregados: {parsed.addonLines.join(', ')}
                            </p>
                          )}
                          {parsed.notes && (
                            <p className="mt-1 text-xs font-semibold text-[var(--color-warning)]">
                              Nota: {parsed.notes}
                            </p>
                          )}
                        </td>

                        <td className="px-3 py-3 font-bold text-[var(--text-main)]">
                          {formatCLP(line.unitPrice)}
                        </td>

                        <td className="px-3 py-3">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Disminuir cantidad de ${line.productName}`}
                              onClick={() =>
                                setCart((prev) =>
                                  prev.flatMap((item) => {
                                    if (item.lineId !== line.lineId) return [item];
                                    if (item.quantity <= 1) return [];
                                    return [{ ...item, quantity: item.quantity - 1 }];
                                  })
                                )
                              }
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                            >
                              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <span className="min-w-[26px] text-center text-sm font-extrabold text-[var(--text-main)]">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={line.quantity >= 50}
                              aria-label={`Aumentar cantidad de ${line.productName}`}
                              onClick={() =>
                                setCart((prev) =>
                                  prev.map((item) =>
                                    item.lineId === line.lineId
                                      ? { ...item, quantity: Math.min(50, item.quantity + 1) }
                                      : item
                                  )
                                )
                              }
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>

                        <td className="px-3 py-3 text-sm font-extrabold text-[var(--text-main)]">
                          {formatCLP(line.unitPrice * line.quantity)}
                        </td>

                        <td className="px-3 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {canEditLine && (
                              <button
                                type="button"
                                onClick={() => handleEditCartLine(line)}
                                className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-2.5 text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                              >
                                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Armado</span>
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Eliminar ${line.productName}`}
                              onClick={() =>
                                setCart((prev) => prev.filter((item) => item.lineId !== line.lineId))
                              }
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] text-[var(--color-danger)] hover:opacity-90"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 4. Customer, Delivery, Channel & Payment Metadata */}
        <div className="mt-6 space-y-5 border-t border-[var(--border-color)] pt-5">
          <h3 className="text-sm font-extrabold uppercase tracking-wide text-[var(--text-main)]">
            Datos del Cliente y Canal de Atención
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="pos-customer-name"
                className="mb-1 block text-xs font-bold text-[var(--text-main)]"
              >
                Nombre del Cliente *
              </label>
              <input
                id="pos-customer-name"
                type="text"
                maxLength={80}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Ej: Juan Pérez"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div>
              <label
                htmlFor="pos-customer-phone"
                className="mb-1 block text-xs font-bold text-[var(--text-main)]"
              >
                Teléfono WhatsApp (opcional)
              </label>
              <input
                id="pos-customer-phone"
                type="tel"
                maxLength={30}
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+56 9 1234 5678"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div>
              <label
                htmlFor="pos-customer-email"
                className="mb-1 block text-xs font-bold text-[var(--text-main)]"
              >
                Correo electrónico (opcional)
              </label>
              <input
                id="pos-customer-email"
                type="email"
                maxLength={120}
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="cliente@correo.cl"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div>
              <label
                htmlFor="pos-sold-at"
                className="mb-1 block text-xs font-bold text-[var(--text-main)]"
              >
                Fecha y Hora de Recepción
              </label>
              <input
                id="pos-sold-at"
                type="datetime-local"
                value={soldAtLocal}
                onChange={(e) => setSoldAtLocal(e.target.value)}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
              />
            </div>
          </div>

          {/* Pills Grid */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Channel Pills */}
            <div>
              <p className="mb-1.5 text-xs font-bold text-[var(--text-main)]">Canal de Venta</p>
              <div role="group" aria-label="Canal de venta" className="flex flex-wrap gap-2">
                {MANUAL_POS_CHANNELS.map((ch) => {
                  const active = channel === ch;
                  const meta = getChannelBadgeMeta(ch);
                  return (
                    <button
                      key={ch}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setChannel(ch)}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border px-3 text-xs font-bold transition-colors ${
                        active
                          ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                          : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <PosChannelIcon iconKey={meta.iconKey} />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Delivery Pills */}
            <div>
              <p className="mb-1.5 text-xs font-bold text-[var(--text-main)]">Modalidad</p>
              <div role="group" aria-label="Modalidad de entrega" className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={deliveryType === 'PICKUP'}
                  onClick={() => setDeliveryType('PICKUP')}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border px-3.5 text-xs font-bold transition-colors ${
                    deliveryType === 'PICKUP'
                      ? 'border-[var(--color-secondary)] bg-[var(--color-secondary)] text-[var(--color-secondary-foreground)]'
                      : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                  <span>RETIRO ($0)</span>
                </button>

                <button
                  type="button"
                  aria-pressed={deliveryType === 'DELIVERY'}
                  onClick={() => setDeliveryType('DELIVERY')}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border px-3.5 text-xs font-bold transition-colors ${
                    deliveryType === 'DELIVERY'
                      ? 'border-[var(--color-secondary)] bg-[var(--color-secondary)] text-[var(--color-secondary-foreground)]'
                      : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <Truck className="h-4 w-4" aria-hidden="true" />
                  <span>
                    DELIVERY (
                    {formatCLP(
                      deliveryType === 'DELIVERY' ? effectiveDeliveryFee : branchDeliveryBaseFee
                    )}
                    )
                  </span>
                </button>
              </div>
            </div>

            {/* Payment Method Pills */}
            <div>
              <p className="mb-1.5 text-xs font-bold text-[var(--text-main)]">Medio de Pago</p>
              <div role="group" aria-label="Medio de pago" className="flex flex-wrap gap-2">
                {MANUAL_PAYMENT_METHODS.map((method) => {
                  const active = paymentMethod === method;
                  return (
                    <button
                      key={method}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPaymentMethod(method)}
                      className={`inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border px-3 text-xs font-bold transition-colors ${
                        active
                          ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                          : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      {getPaymentLabel(method)}
                    </button>
                  );
                })}
                {paymentMethod === 'MERCADOPAGO' && (
                  <button
                    type="button"
                    aria-pressed={true}
                    onClick={() => setPaymentMethod('MERCADOPAGO')}
                    className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--color-primary)] bg-[var(--color-primary)] px-3 text-xs font-bold text-[var(--color-primary-foreground)]"
                  >
                    Mercado Pago
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Conditional Delivery Fields */}
          {deliveryType === 'DELIVERY' && (
            <div className="grid grid-cols-1 gap-4 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="pos-delivery-street"
                  className="mb-1 block text-xs font-bold text-[var(--text-main)]"
                >
                  Dirección de Entrega *
                </label>
                <input
                  id="pos-delivery-street"
                  type="text"
                  maxLength={160}
                  value={streetAndNumber}
                  onChange={(e) => setStreetAndNumber(e.target.value)}
                  placeholder="Ej: Av. Miguel Ramírez 1420"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                />
              </div>

              <div>
                <label
                  htmlFor="pos-delivery-apt"
                  className="mb-1 block text-xs font-bold text-[var(--text-main)]"
                >
                  Depto / Casa / Oficina
                </label>
                <input
                  id="pos-delivery-apt"
                  type="text"
                  maxLength={80}
                  value={apartmentOrFloor}
                  onChange={(e) => setApartmentOrFloor(e.target.value)}
                  placeholder="Ej: Depto 402"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                />
              </div>

              <div>
                <label
                  htmlFor="pos-delivery-fee"
                  className="mb-1 block text-xs font-bold text-[var(--text-main)]"
                >
                  Costo de despacho ($ CLP)
                </label>
                <input
                  id="pos-delivery-fee"
                  type="number"
                  min={0}
                  step={100}
                  value={deliveryFeeInput}
                  onChange={(e) => setDeliveryFeeInput(e.target.value)}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-bold text-[var(--text-main)]"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-4">
                <label
                  htmlFor="pos-delivery-notes"
                  className="mb-1 block text-xs font-bold text-[var(--text-main)]"
                >
                  Referencia / Notas motorista
                </label>
                <input
                  id="pos-delivery-notes"
                  type="text"
                  maxLength={200}
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                  placeholder="Ej: Portón café, llamar al llegar"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                />
              </div>
            </div>
          )}

          {/* General Kitchen Notes */}
          <div>
            <label
              htmlFor="pos-general-notes"
              className="mb-1 block text-xs font-bold text-[var(--text-main)]"
            >
              Nota General para Cocina / Alergias (opcional)
            </label>
            <input
              id="pos-general-notes"
              type="text"
              maxLength={250}
              value={generalNotes}
              onChange={(e) => setGeneralNotes(e.target.value)}
              placeholder="Ej: Alergia al sésamo, incluir 3 pares de palillos..."
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
            />
          </div>
        </div>

        {/* 5. Totals & Submit Actions Bar */}
        <div className="mt-6 flex flex-col gap-4 border-t border-[var(--border-color)] pt-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-baseline gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Total a Cobrar
              </p>
              <p className="text-2xl font-black text-[var(--color-primary-text)]">
                {formatCLP(posTotalAmount)}
              </p>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Subtotal: {formatCLP(cartSubtotal)}
              {deliveryType === 'DELIVERY' ? ` + Despacho: ${formatCLP(effectiveDeliveryFee)}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {editingOrderId && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => resetPosForm(false)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-4 text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-60"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span>Cancelar Edición</span>
              </button>
            )}

            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleSubmitOrder(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-primary)] bg-[var(--bg-surface)] px-4 text-xs font-bold text-[var(--color-primary-text)] hover:bg-[var(--bg-elevated)] disabled:opacity-60"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              <span>{editingOrderId ? 'Guardar y Reimprimir' : 'Enviar e Imprimir Comanda'}</span>
            </button>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleSubmitOrder(false)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-xs font-bold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : editingOrderId ? (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {editingOrderId && editingOrderNumber
                  ? `Guardar Cambios (#${editingOrderNumber})`
                  : 'Enviar a Cocina'}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Today's POS Sales Table */}
      <section
        aria-label="Comandas registradas hoy en caja"
        className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:p-6"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-extrabold text-[var(--text-main)]">
                Comandas registradas hoy en Caja
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {hasAdminRole
                  ? 'Puedes reimprimir comandas térmicas o corregir ventas manuales del turno.'
                  : 'Vista operativa de comandas manuales registradas hoy (impresión térmica).'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={todaySalesLoading}
            onClick={() => void loadTodaySales(effectivePosBranchId)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${todaySalesLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Actualizar</span>
          </button>
        </div>

        {todaySalesError && (
          <div
            role="alert"
            className="mb-4 flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-3 py-2.5 text-xs font-semibold text-[var(--color-danger)]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{todaySalesError}</span>
          </div>
        )}

        {todaySalesLoading && todaySales.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs font-semibold text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--color-primary-text)]" aria-hidden="true" />
            <span>Cargando comandas del día...</span>
          </div>
        ) : todaySales.length === 0 ? (
          <p className="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] px-4 py-8 text-center text-xs text-[var(--text-muted)]">
            No se han registrado ventas manuales hoy en esta sucursal.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-[var(--radius-sm)] border border-[var(--border-color)]">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead className="bg-[var(--bg-elevated)] text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-3 py-2.5">Hora</th>
                  <th className="px-3 py-2.5">Pedido</th>
                  <th className="px-3 py-2.5">Canal</th>
                  <th className="px-3 py-2.5">Cliente</th>
                  <th className="px-3 py-2.5">Estado</th>
                  <th className="px-3 py-2.5">Medio de Pago</th>
                  <th className="px-3 py-2.5">Modalidad</th>
                  <th className="px-3 py-2.5">Total</th>
                  <th className="px-3 py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)] bg-[var(--bg-surface)]">
                {todaySales.map((entry) => {
                  const channelMeta = getChannelBadgeMeta(entry.channel);
                  const statusMeta = ORDER_STATUS_META[entry.orderStatus];
                  const canEditSale =
                    hasAdminRole &&
                    EDITABLE_MANUAL_CHANNELS.has(String(entry.channel || '').toUpperCase());

                  return (
                    <tr key={entry.id} className="hover:bg-[var(--bg-main)]/60">
                      <td className="px-3 py-2.5 font-semibold text-[var(--text-muted)]">
                        {formatSantiagoTime(entry.createdAt)}
                      </td>
                      <td className="px-3 py-2.5 font-extrabold text-[var(--color-primary-text)]">
                        #{entry.orderNumber}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${channelMeta.badgeClass}`}
                        >
                          <PosChannelIcon iconKey={channelMeta.iconKey} />
                          {channelMeta.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-[var(--text-main)]">{entry.customerName}</p>
                        {entry.customerPhone && (
                          <p className="text-[11px] text-[var(--text-muted)]">{entry.customerPhone}</p>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            statusMeta?.badgeClass || ''
                          }`}
                        >
                          {statusMeta?.label || entry.orderStatus}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-[var(--text-main)]">
                        {getPaymentLabel(entry.paymentMethod)}
                      </td>
                      <td className="px-3 py-2.5 font-bold text-[var(--text-muted)]">
                        {entry.deliveryType === 'DELIVERY' ? 'DELIVERY' : 'RETIRO'}
                      </td>
                      <td className="px-3 py-2.5 font-extrabold text-[var(--text-main)]">
                        {formatCLP(entry.totalAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setTicketOrder(entry.orderForTicket);
                              setTicketAutoPrint(false);
                              setTicketModalOpen(true);
                            }}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-2.5 text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                          >
                            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Comanda</span>
                          </button>

                          {canEditSale && (
                            <button
                              type="button"
                              onClick={() => handleStartEditSale(entry)}
                              className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-primary)]/40 bg-[var(--color-primary)]/10 px-2.5 text-xs font-bold text-[var(--color-primary-text)] hover:bg-[var(--color-primary)]/20"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Editar</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ThermalTicket
        order={ticketOrder}
        tenantName={tenant.name}
        isModalOpen={ticketModalOpen}
        onCloseModal={() => {
          setTicketModalOpen(false);
          setTicketAutoPrint(false);
          setTicketOrder(null);
        }}
        autoPrint={ticketAutoPrint}
        printTriggerKey={ticketPrintSeq}
      />
    </div>
  );
}
