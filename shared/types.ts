export type Kind = 'side' | 'drink' | 'sauce';
export interface Variant { id: number; name: string; price: number }
export interface Option { id: number; name: string; price: number; image: string | null; maxQty: number; available: boolean; variants: Variant[] }
export interface Group { id: number; name: string; kind: Kind; options: Option[] }
export interface Rule { portionId: number | null; groupId: number; min: number; max: number; included: number }
export interface Portion { id: number; name: string; description: string; serving: string; price: number; fill: number }
export interface Product {
  id: number; categoryId: number; name: string; description: string; image: string | null; prepMinutes: number | null;
  featured: boolean; popular: boolean; available: boolean; dietary?: string; allergens?: string; portions: Portion[]; rules: Rule[]; groups: Group[];
}
export interface Selection { optionId: number; variantId?: number; qty: number }
export interface LineConfig { productId: number; portionId: number; selections: Selection[]; quantity: number }
export interface PricedChoice { optionId: number; kind: Kind; name: string; variantName: string | null; qty: number; unitPrice: number; charged: number }
export interface PricedLine {
  productId: number; productName: string; portionName: string; basePrice: number; extras: number;
  unitPrice: number; quantity: number; lineTotal: number; choices: PricedChoice[]; errors: string[];
}
export interface Restaurant {
  name: string; tagline: string; currency: string; heroImage: string | null; acceptingOrders: boolean;
  paymentMethods: string[]; mobileMoneyInstructions: string;
  areas: { area: string; fee: number; etaMinutes: number | null }[];
  open: boolean; pickupEnabled: boolean; phone: string; email: string; address: string; logo: string | null;
  promotions: { code: string; type: 'percent' | 'fixed'; value: number; minSubtotal: number; firstOrderOnly: boolean }[];
}
export interface Menu { restaurant: Restaurant; categories: { id: number; name: string }[]; products: Product[] }
