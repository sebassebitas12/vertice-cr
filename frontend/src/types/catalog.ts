export interface ProductVariant {
  label?: string;
  polymer?: string;
  priceCrc?: number;
  hours?: number;
}

export interface Product3D {
  id: string;
  slug: string;
  sku: string | null;
  name: string;
  description: string;
  category: string;
  defaultPolymer: string;
  basePriceCrc: number;
  unitCostCrc: number;
  estHours: number;
  stockMode: string;
  stockQty: number;
  imageUrl: string | null;
  galleryUrls: string[];
  variants: ProductVariant[];
  isFeatured: boolean;
  isPublished: boolean;
  createdAt: string;
}

export interface AvailableFilamentOption {
  id: string;
  sku: string;
  polymer: string | null;
  colorName: string | null;
  inStock: boolean;
  stockQty: number;
}

export interface ItemReview {
  id: string;
  rating: number;
  comment: string;
  authorName: string;
  isVerifiedPurchase: boolean;
  createdAt: string;
}

export interface ItemQuestion {
  id: string;
  questionText: string;
  answerText: string | null;
  createdAt: string;
  answeredAt: string | null;
}

export interface Product3DDetail extends Product3D {
  availableFilaments: AvailableFilamentOption[];
  reviews: ItemReview[];
  questions: ItemQuestion[];
}

export interface Supply {
  id: string;
  sku: string;
  name: string;
  supplyType: string;
  polymer: string | null;
  colorName: string | null;
  diameterMm: number | null;
  costCrc: number;
  priceCrc: number;
  stockQty: number;
  minStock: number;
  supplierSkuAliases: string[];
  imageUrl: string | null;
  galleryUrls: string[];
  isActive: boolean;
  createdAt: string;
}

export interface ExchangeRate {
  source: string;
  buyRate: number;
  sellRate: number;
  fetchedAt: string;
  isFallback: boolean;
}

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  roles: string[];
  mfaEnabled?: boolean;
}

export interface CartItem {
  key: string;
  kind: 'PRODUCT_3D' | 'SUPPLY';
  id: string;
  slugOrSku: string;
  name: string;
  imageUrl: string | null;
  polymer: string | null;
  colorName?: string | null;
  unitPriceCrc: number;
  quantity: number;
  maxStock: number | null;
  unavailable?: boolean;
}

export interface QuoteRequestSummary {
  id: string;
  code: string;
  status: string;
  description: string;
  desiredPolymer: string | null;
  quantity: number;
  createdAt: string;
}

export interface AdvisorProductCard {
  kind: 'PRODUCT_3D' | 'SUPPLY';
  id: string;
  slugOrSku: string;
  href: string;
  name: string;
  category: string;
  polymer: string | null;
  priceCrc: number;
  isReadyStock: boolean;
  stockQty: number | null;
  imageUrl: string | null;
}

export interface AdvisorSuggestedFilters {
  tab: 'all' | 'piezas' | 'insumos';
  category: string | null;
  polymer: string | null;
  availability: 'in_stock' | 'on_demand' | null;
  query: string | null;
}

export interface AdvisorPolicySnippet {
  id: string;
  title: string;
  content: string;
}

export interface AdvisorResponse {
  agentCode: string;
  mode: 'llm' | 'tools_engine';
  answer: string;
  recommendedPolymer: string | null;
  suggestedFilters: AdvisorSuggestedFilters;
  products: AdvisorProductCard[];
  policySnippets: AdvisorPolicySnippet[];
  suggestCustomQuote: boolean;
  quotePrefill: { q: string; polymer: string | null } | null;
  meta: {
    stepsCount: number;
    toolsUsed: string[];
    latencyMs: number;
  };
}
