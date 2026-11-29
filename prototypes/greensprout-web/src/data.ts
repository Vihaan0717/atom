export interface Product {
  id: string;
  name: string;
  category: 'Lettuce' | 'Leafy Greens' | 'Herbs';
  weightGrams: number;
  illustrativePriceInr: number;
  description: string;
  harvestCycleDays: number;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  cadence: string;
  deliveriesPerMonth: number;
  illustrativePriceInr: number;
  contents: string;
  note: string;
}

export const PRODUCTS: Product[] = [
  {
    id: 'butterhead-lettuce',
    name: 'Butterhead Lettuce',
    category: 'Lettuce',
    weightGrams: 200,
    illustrativePriceInr: 110,
    description: 'Soft, sweet leaves grown in temperature-monitored NFT channels in Hyderabad.',
    harvestCycleDays: 35,
  },
  {
    id: 'romaine-crunch',
    name: 'Romaine Crunch',
    category: 'Lettuce',
    weightGrams: 250,
    illustrativePriceInr: 125,
    description: 'Crisp upright heads suited for salads and wraps, harvested with roots intact.',
    harvestCycleDays: 40,
  },
  {
    id: 'lollo-rosso',
    name: 'Lollo Rosso',
    category: 'Lettuce',
    weightGrams: 180,
    illustrativePriceInr: 130,
    description: 'Frilly, ruby-tipped gourmet lettuce grown without soil-borne pathogens.',
    harvestCycleDays: 38,
  },
  {
    id: 'baby-spinach',
    name: 'Hydroponic Baby Spinach',
    category: 'Leafy Greens',
    weightGrams: 200,
    illustrativePriceInr: 95,
    description: 'Tender, triple-rinsed leaves cultivated in controlled EC/pH nutrient solution.',
    harvestCycleDays: 28,
  },
  {
    id: 'italian-basil',
    name: 'Sweet Italian Basil',
    category: 'Herbs',
    weightGrams: 75,
    illustrativePriceInr: 80,
    description: 'Aromatic culinary basil harvested fresh to order for Hyderabad households.',
    harvestCycleDays: 30,
  },
];

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'starter-greens',
    name: 'Starter Greens Box',
    cadence: 'Weekly (400g total)',
    deliveriesPerMonth: 4,
    illustrativePriceInr: 699,
    contents: '2x Lettuce heads + 1x Herb pack per week',
    note: 'Illustrative sample pricing only — not an owner-approved quotation.',
  },
  {
    id: 'family-salad-box',
    name: 'Family Salad Box',
    cadence: 'Weekly (850g total)',
    deliveriesPerMonth: 4,
    illustrativePriceInr: 1299,
    contents: '3x Lettuce heads + 1x Baby Spinach + 1x Herb pack per week',
    note: 'Illustrative sample pricing only — not an owner-approved quotation.',
  },
  {
    id: 'chef-custom-pack',
    name: 'Chef Custom Pack',
    cadence: 'Bi-weekly (1.2kg total)',
    deliveriesPerMonth: 2,
    illustrativePriceInr: 999,
    contents: 'Custom mix of Lollo Rosso, Romaine, Spinach, and Basil',
    note: 'Illustrative sample pricing only — not an owner-approved quotation.',
  },
];
