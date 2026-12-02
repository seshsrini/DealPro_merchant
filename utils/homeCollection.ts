import { Home, Truck } from 'lucide-react';

/**
 * Diagnostic centres don't deliver: they collect samples at the customer's home.
 * For a store in a diagnostics category, the store's "delivers" option (same
 * `delivers` / `delivery_radius_km` columns) is worded as Home Collection
 * everywhere it's shown. The consumer app uses the same rule (utils/homeCollection.ts).
 */
export const isHomeCollection = (storeCategory?: string | null): boolean =>
  /diagnos/i.test(storeCategory ?? '');

/** English wording for the store's delivery / home-collection option. */
export function serviceWording(storeCategory?: string | null) {
  const hc = isHomeCollection(storeCategory);
  return {
    hc,
    Icon: hc ? Home : Truck,
    title: hc ? 'Home Collection' : 'Delivery',
    check: hc ? 'We offer home sample collection' : 'We deliver to customers',
    range: hc ? 'Home Collection Range' : 'Delivery Range',
    badge: hc
      ? 'Customers will see "Home collection available" on your deals'
      : 'Customers will see "Delivery available" on your deals',
    note: hc
      ? 'Samples collected by you or your partner; DealFynd is not liable.'
      : 'Delivered by you or your delivery partner; DealFynd is not liable.',
    // Consumer-style deal preview
    citywide: hc ? 'City-wide home collection available' : 'City-wide delivery available',
    withinKm: (km: number) => (hc ? `Home collection available within ${km} km` : `Delivery available within ${km} km`),
    contactStore: hc ? 'Home collection available — contact store' : 'Delivery available — contact store',
    disclaimer: hc
      ? 'Samples collected by the merchant or their partner; DealFynd is not liable.'
      : 'Delivered by the merchant or their partner; DealFynd is not liable.',
    // Store list
    listLabel: (km?: number | null) =>
      `${hc ? 'Home collection' : 'Delivers'}${km ? (km >= 10 ? ' anywhere within city' : ` within ${km} km`) : ''}`,
  };
}
