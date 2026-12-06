// This app's restaurant: VITE_RESTAURANT_ID only, no built-in default (TODO B2).
// Missing = "not-configured" and the entry file shows the not-set-up screen.
import { APP_ENV } from "./appEnv";

export const APP_RESTAURANT_ID = APP_ENV.restaurantId;
