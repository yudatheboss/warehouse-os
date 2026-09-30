/* A small starting product list, loaded once into an empty products table by
   migration 2 in db.ts. After that the app is the list: products are added
   through Products or the import screen. Replace these with your own. */

export type SeedProduct = {
  modelNumber: string;
  name: string;
  category: string;
  /* Counted by the piece: what one piece is called and how many come in a
     pack supplied. Applied by migration 9 (the columns came after migration 2). */
  pieceName?: string;
  packSize?: number;
  notes?: string;
};

export const SAMPLE_PRODUCTS: SeedProduct[] = [
  { modelNumber: "ESP-100", name: "Example Espresso Machine (black)", category: "Espresso Machines" },
  { modelNumber: "ESP-101", name: "Example Espresso Machine (silver)", category: "Espresso Machines" },
  { modelNumber: "DRIP-12", name: "Example 12-cup Drip Coffee Maker", category: "Drip Coffee Makers" },
  { modelNumber: "PODS", name: "Example Coffee Pods", category: "Coffee Pods", pieceName: "pod" },
];
