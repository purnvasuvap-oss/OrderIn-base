// GENERATED from shared/customer/review/googleReview.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi } from "vitest";
vi.mock("../firebaseConfig", () => ({ db: {} }));
vi.mock("../config/appRestaurant", () => ({ APP_RESTAURANT_ID: "r1" }));
const data = vi.hoisted(() => ({ value: null }));
vi.mock("firebase/firestore", () => ({ doc: () => ({}), getDoc: async () => ({ exists: () => data.value !== null, data: () => data.value }) }));
import { googleReviewUrl, loadGooglePlaceId, validPlaceId } from "./googleReview";

describe("Google review link (TODO F6)", () => {
  it("builds Google's write-a-review link", () => {
    expect(googleReviewUrl("ChIJN1t_tDeuEmsRUsoyG83frY4")).toBe("https://search.google.com/local/writereview?placeid=ChIJN1t_tDeuEmsRUsoyG83frY4");
  });
  it("accepts only real-looking place IDs", async () => {
    expect(validPlaceId("ChIJN1t_tDeuEmsRUsoyG83frY4")).toBe(true);
    expect(validPlaceId("javascript:alert(1)")).toBe(false);
    expect(validPlaceId("")).toBe(false);
    data.value = { googlePlaceId: " ChIJN1t_tDeuEmsRUsoyG83frY4 " };
    expect(await loadGooglePlaceId()).toBe("ChIJN1t_tDeuEmsRUsoyG83frY4");
    data.value = { googlePlaceId: "bad id!" };
    expect(await loadGooglePlaceId()).toBeNull();
    data.value = null;
    expect(await loadGooglePlaceId()).toBeNull();
  });
});
