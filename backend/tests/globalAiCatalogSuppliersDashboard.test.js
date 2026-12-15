jest.mock('../src/utils/ssrfGuard', () => ({ safeExternalFetch: jest.fn() }));

const env = require('../src/config/env');
const {
  AiAgentLog,
  Campaign,
  Order,
  Payment,
  QuoteRequest,
  SupplierInvoice,
  Supply,
  WorkshopSetting,
} = require('../src/models');
const {
  suggestLineDestination,
  buildCleanSupplyFromInvoiceLine,
  assistSupplierInvoiceWithElena,
} = require('../src/services/supplierInvoiceService');
const {
  detectDeterministicCatalogAction,
} = require('../src/services/aiInventoryAnalystService');
const {
  runDashboardCopilot,
} = require('../src/services/aiDashboardCopilotService');

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Proveedores y facturas Pritonic (#9747 y #9769) + Elena IA (AG-04)', () => {
  const catalogSupplies = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      sku: 'FIL-PLACF-BLK-1KG',
      name: 'Filamento PLA-CF Reforzado Carbono 1 kg',
      supply_type: 'FILAMENTO',
      polymer: 'PLA+',
      color_name: 'Negro Carbono',
      stock_qty: 5,
      is_active: true,
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      sku: 'FIL-PLA-BLK-1KG',
      name: 'Filamento PLA+ Negro Mate 1 kg',
      supply_type: 'FILAMENTO',
      polymer: 'PLA+',
      color_name: 'Negro Mate',
      stock_qty: 12,
      is_active: true,
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      sku: 'FIL-ASA-WHT-1KG',
      name: 'Filamento ASA Blanco Solar UV 1 kg',
      supply_type: 'FILAMENTO',
      polymer: 'ASA',
      color_name: 'Blanco',
      stock_qty: 4,
      is_active: true,
    },
    {
      id: '44444444-4444-4444-8444-444444444444',
      sku: 'FIL-PLA-PNK-OLD',
      name: 'Filamento PLA+ Rosado Antiguo 1 kg',
      supply_type: 'FILAMENTO',
      polymer: 'PLA+',
      color_name: 'Rosado',
      stock_qty: 0,
      is_active: false, // Archivado: nunca debe vincularse
    },
  ];

  test('no mezcla colores distintos en PLA+ Negro Mate ni vincula a insumos archivados', () => {
    const lineRosado = {
      sku: 'Pritonic2026-780',
      description:
        'Filamento PLA+ Pritonic -- 1 kg -- 1.75 mm -- Resistente, estable y fácil de imprimir Pritonic 2026: Rosado Promo: 3 - 3dpaintcr',
    };
    const lineNegro = {
      sku: 'PRAL01',
      description:
        'Filamento PLA+ Pritonic -- 1 kg -- 1.75 mm -- Resistente, estable y fácil de imprimir Pritonic 2026: Negro Promo: 3 - 3dpaintcr',
    };
    const lineBlanco = {
      sku: 'PRAL02',
      description:
        'Filamento PLA+ Pritonic -- 1 kg -- 1.75 mm -- Resistente, estable y fácil de imprimir Pritonic 2026: Blanco Promo: 3 - 3dpaintcr',
    };
    const lineEnvio = {
      sku: 'ENV-01',
      description: 'Envío Correos de Costa Rica GAM',
    };

    expect(suggestLineDestination(lineRosado, catalogSupplies)).toEqual({
      action: 'CREATE_SUPPLY',
      supplyId: null,
    });
    expect(suggestLineDestination(lineNegro, catalogSupplies)).toEqual({
      action: 'LINK_SUPPLY',
      supplyId: '22222222-2222-4222-8222-222222222222', // PLA+ Negro Mate (NO PLA-CF)
    });
    expect(suggestLineDestination(lineBlanco, catalogSupplies)).toEqual({
      action: 'CREATE_SUPPLY',
      supplyId: null, // No existe PLA+ Blanco activo (solo ASA Blanco)
    });
    expect(suggestLineDestination(lineEnvio, catalogSupplies)).toEqual({
      action: 'EXPENSE_ONLY',
      supplyId: null,
    });
  });

  test('buildCleanSupplyFromInvoiceLine limpia nombres largos de Pritonic y extrae color y precio', () => {
    const clean = buildCleanSupplyFromInvoiceLine(
      {
        sku: 'Pritonic2026-780',
        description:
          'Filamento PLA+ Pritonic -- 1 kg -- 1.75 mm -- Resistente, estable y fácil de imprimir Pritonic 2026: Rosado Promo: 3 - 3dpaintcr',
        unitCostCrc: 9072,
      },
      1
    );

    expect(clean).toMatchObject({
      name: 'Filamento PLA+ Rosado 1 kg (Pritonic)',
      supply_type: 'FILAMENTO',
      polymer: 'PLA+',
      color_name: 'Rosado',
      diameter_mm: 1.75,
      cost_crc: 9072,
      price_crc: 13200,
    });
  });

  test('assistSupplierInvoiceWithElena corrige facturas en borrador mal vinculadas y registra AG-04', async () => {
    jest.replaceProperty(env, 'geminiApiKey', '');
    jest.spyOn(WorkshopSetting, 'findByPk').mockResolvedValue({ ai_commercial_paused: false, ai_monthly_budget_usd: 15 });
    jest.spyOn(AiAgentLog, 'sum').mockResolvedValue(0);
    const logSpy = jest.spyOn(AiAgentLog, 'create').mockResolvedValue({});

    jest.spyOn(SupplierInvoice, 'findByPk').mockResolvedValue({
      id: '97470000-0000-4000-8000-000000009747',
      supplier_name: 'Pritonic',
      supplier_tax_id: null,
      invoice_number: '9747',
      currency: 'USD',
      subtotal_crc: 36288,
      tax_crc: 4717,
      total_crc: 41005,
      status: 'BORRADOR',
      extracted_items: [
        {
          index: 0,
          sku: 'Pritonic2026-780',
          description: 'Filamento PLA+ Pritonic -- 1 kg -- Rosado',
          qty: 1,
          unitCostCrc: 9072,
          action: 'LINK_SUPPLY',
          supplyId: '22222222-2222-4222-8222-222222222222', // mal vinculado antes a Negro
        },
        {
          index: 1,
          sku: 'PRAL01',
          description: 'Filamento PLA+ Pritonic -- 1 kg -- Negro',
          qty: 1,
          unitCostCrc: 9072,
          action: 'LINK_SUPPLY',
          supplyId: '22222222-2222-4222-8222-222222222222',
        },
        {
          index: 2,
          sku: 'PRAL02',
          description: 'Filamento PLA+ Pritonic -- 1 kg -- Blanco',
          qty: 2,
          unitCostCrc: 9072,
          action: 'LINK_SUPPLY',
          supplyId: '22222222-2222-4222-8222-222222222222', // mal vinculado antes a Negro
        },
      ],
    });
    jest.spyOn(Supply, 'findAll').mockResolvedValue(catalogSupplies.filter((s) => s.is_active));

    const res = await assistSupplierInvoiceWithElena({
      invoiceId: '97470000-0000-4000-8000-000000009747',
      instruction: 'Revisá y corregí los vínculos por color',
      actorId: 'admin-1',
      actorRole: 'admin',
    });

    expect(res.changedIndices).toEqual([0, 2]);
    expect(res.items[0].action).toBe('CREATE_SUPPLY');
    expect(res.items[1]).toMatchObject({
      action: 'LINK_SUPPLY',
      supplyId: '22222222-2222-4222-8222-222222222222',
    });
    expect(res.items[2].action).toBe('CREATE_SUPPLY');
    expect(res.summary).toMatchObject({
      linkedCount: 1,
      createCount: 2,
      totalUnits: 4,
    });
    expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({ agent_code: 'AG-04' }));
  });
});

describe('Bruno global en Catálogo (AG-05) y Centro de Mando en Inicio (AG-06)', () => {
  const sampleSupplies = [
    {
      id: 'aaaa1111-1111-4111-8111-111111111111',
      sku: 'FIL-ASA-GRY-1KG',
      name: 'Filamento ASA Gris Automotriz 1 kg',
      supply_type: 'FILAMENTO',
      polymer: 'ASA',
      color_name: 'Gris',
      cost_crc: 11800,
      price_crc: 17200,
      stock_qty: 2,
      min_stock: 3,
    },
  ];
  const sampleProducts = [
    {
      id: 'bbbb2222-2222-4222-8222-222222222222',
      sku: 'P3D-BEY-01',
      name: 'Estuche Beyblade X 3-Slot Bicolor',
      category: 'Coleccionables y Gaming',
      default_polymer: 'PLA+',
      base_price_crc: 12500,
      unit_cost_crc: 5100,
      est_hours: 3.5,
    },
  ];

  test('Bruno pregunta si es Insumo o Pieza 3D cuando dicen "quiero agregar un producto" y luego abre el flujo correcto', () => {
    const ask = detectDeterministicCatalogAction({
      question: 'Quiero agregar un producto',
      conversation: [],
      supplies: sampleSupplies,
      products: sampleProducts,
    });
    expect(ask.actionType).toBe('ASK_ITEM_KIND');

    const followSupply = detectDeterministicCatalogAction({
      question: 'Es un insumo, una bobina PETG Azul Marino 1 kg costo 9800 precio 15900 stock 6',
      conversation: [{ role: 'assistant', content: ask.answer }],
      supplies: sampleSupplies,
      products: sampleProducts,
    });
    expect(followSupply.actionType).toBe('OPEN_CREATE_SUPPLY');
    expect(followSupply.supplyDraft).toMatchObject({
      supplyType: 'FILAMENTO',
      polymer: 'PETG',
      colorName: 'Azul Marino',
      costCrc: 9800,
      priceCrc: 15900,
      stockQty: 6,
    });

    const directProduct = detectDeterministicCatalogAction({
      question: 'Quiero agregar una pieza 3D soporte gamer para controles PS5 en PLA+ a 11500',
      conversation: [],
      supplies: sampleSupplies,
      products: sampleProducts,
    });
    expect(directProduct.actionType).toBe('OPEN_CREATE_PRODUCT');
    expect(directProduct.productDraft).toMatchObject({
      category: 'Coleccionables y Gaming',
      defaultPolymer: 'PLA+',
      basePriceCrc: 11500,
    });

    const kardex = detectDeterministicCatalogAction({
      question: 'Sumale 5 bobinas al ASA Gris Automotriz',
      conversation: [],
      supplies: sampleSupplies,
      products: sampleProducts,
    });
    expect(kardex.actionType).toBe('OPEN_KARDEX_ADJUST');
    expect(kardex.kardexAdjust).toMatchObject({
      supplyId: 'aaaa1111-1111-4111-8111-111111111111',
      qtyDelta: 5,
      reasonCode: 'SUPPLIER_RESTOCK',
    });
  });

  test('runDashboardCopilot arma prioridades reales en vivo y registra AG-06', async () => {
    jest.replaceProperty(env, 'deepseekApiKey', '');
    jest.replaceProperty(env, 'geminiApiKey', '');
    jest.spyOn(WorkshopSetting, 'findByPk').mockResolvedValue({ ai_commercial_paused: false, ai_monthly_budget_usd: 15 });
    jest.spyOn(AiAgentLog, 'sum').mockResolvedValue(0);
    const logSpy = jest.spyOn(AiAgentLog, 'create').mockResolvedValue({});

    jest.spyOn(Payment, 'findAll').mockResolvedValue([
      {
        amount_crc: 14800,
        created_at: new Date(Date.now() - 3 * 3600000).toISOString(),
        order: {
          id: 'cccc3333-3333-4333-8333-333333333333',
          order_code: 'VCR-2026-1042',
          total_crc: 14800,
          user: { full_name: 'Andrea Valverde' },
        },
      },
    ]);
    jest.spyOn(QuoteRequest, 'findAll').mockResolvedValue([
      {
        id: 'dddd4444-4444-4444-8444-444444444444',
        code: 'COT-2026-8F22',
        description: 'Soporte de escritorio para audífonos en PLA+ negro mate',
        created_at: new Date(Date.now() - 5 * 3600000).toISOString(),
        user: { full_name: 'Andrea Valverde' },
      },
    ]);
    jest.spyOn(Order, 'findAll').mockResolvedValue([]);
    jest.spyOn(SupplierInvoice, 'findAll').mockResolvedValue([
      {
        id: '97470000-0000-4000-8000-000000009747',
        supplier_name: 'Pritonic',
        invoice_number: '9747',
        total_crc: 130563,
        extracted_items: new Array(10).fill({}),
      },
    ]);
    jest.spyOn(Supply, 'findAll').mockResolvedValue(sampleSupplies);
    jest.spyOn(Campaign, 'count').mockResolvedValue(2);

    const res = await runDashboardCopilot({
      question: 'Abrime el SINPE pendiente más antiguo',
      actorId: 'admin-1',
      actorRole: 'admin',
    });

    expect(res.priorityActions.length).toBeGreaterThanOrEqual(3);
    expect(res.priorityActions[0]).toMatchObject({
      actionType: 'OPEN_ORDER',
      orderId: 'cccc3333-3333-4333-8333-333333333333',
    });
    expect(res.uiAction).toEqual({
      type: 'OPEN_ORDER',
      orderId: 'cccc3333-3333-4333-8333-333333333333',
      stage: 'sinpe',
    });
    expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({ agent_code: 'AG-06' }));
  });
});
