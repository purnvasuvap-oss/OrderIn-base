// Validation for a new restaurant's public profile (brief item 10).
// Name, address, phone, about and opening hours are required for every new
// restaurant; the customer apps show them on the About page and in headers.

export interface NewRestaurantInput {
  id: string;
  Restaurant_name: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  about: string;
  openingHours: string;
}

export const EMPTY_RESTAURANT: NewRestaurantInput = {
  id: '',
  Restaurant_name: '',
  address: '',
  city: '',
  phone: '',
  email: '',
  about: '',
  openingHours: '',
};

export const RESTAURANT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** orderin_restaurant_N with N one above the highest number in use. */
export function nextRestaurantId(existingIds: string[]): string {
  const max = existingIds.reduce((m, id) => {
    // Old IDs used the misspelling; count them so a new ID never collides.
    const match = /^orderin_(?:restaurant|restuarant)_(\d+)$/.exec(id); // cspell:disable-line
    return match ? Math.max(m, Number(match[1])) : m;
  }, 0);
  return `orderin_restaurant_${max + 1}`;
}

export type FieldErrors = Partial<Record<keyof NewRestaurantInput, string>>;

export function validateNewRestaurant(input: NewRestaurantInput, existingIds: string[] = []): FieldErrors {
  const errors: FieldErrors = {};
  const t = (v: string) => v.trim();
  if (!RESTAURANT_ID_PATTERN.test(t(input.id))) errors.id = 'Use 1–64 letters, numbers, _ or -.';
  else if (existingIds.includes(t(input.id))) errors.id = 'A restaurant with this ID already exists.';
  if (t(input.Restaurant_name).length < 2) errors.Restaurant_name = 'Enter the restaurant name.';
  if (t(input.address).length < 8) errors.address = 'Enter the full address.';
  const digits = input.phone.replace(/\D/g, '');
  if (!/^\+?[0-9 ()-]+$/.test(t(input.phone)) || digits.length < 10 || digits.length > 13) {
    errors.phone = 'Enter a phone number customers can call (10 digits, optional country code).';
  }
  if (t(input.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t(input.email))) errors.email = 'Enter a valid email or leave it empty.';
  if (t(input.about).length < 20) errors.about = 'Write at least a sentence (20+ characters) about the restaurant.';
  if (t(input.openingHours).length < 5) errors.openingHours = 'Enter opening hours, e.g. "Mon–Sun 11:00 AM – 11:00 PM".';
  return errors;
}

/** The Firestore document for a new restaurant. */
export function toRestaurantDoc(input: NewRestaurantInput) {
  return {
    Restaurant_name: input.Restaurant_name.trim(),
    address: input.address.trim(),
    city: input.city.trim(),
    phone: input.phone.trim(),
    email: input.email.trim(),
    about: input.about.trim(),
    openingHours: input.openingHours.trim(),
    status: 'Off',
    statusManagedBy: 'manual',
    statusReason: null,
    acceptingOrders: false,
  };
}
