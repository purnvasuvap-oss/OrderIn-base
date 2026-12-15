// GENERATED from shared/staff/useRestaurantName.test.js by scripts/sync-shared.js. Do not edit this copy.

import { pickRestaurantName } from "./useRestaurantName";

describe("pickRestaurantName (staff)", () => {
  it("uses the white-label name first, then Restaurant_name", () => {
    expect(pickRestaurantName({ branding: { displayName: " Crimson Kitchen " }, Restaurant_name: "OrderIn" })).toBe("Crimson Kitchen");
    expect(pickRestaurantName({ branding: { displayName: "" }, Restaurant_name: "Olive Café" })).toBe("Olive Café");
    expect(pickRestaurantName({ name: "Old field" })).toBe("Old field");
    expect(pickRestaurantName({})).toBe("");
  });
});
