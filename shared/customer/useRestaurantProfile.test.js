import { pickRestaurantName, pickRestaurantProfile } from "./useRestaurantProfile";

describe("pickRestaurantName (diner)", () => {
  it("uses the white-label name first, then Restaurant_name", () => {
    expect(pickRestaurantName({ branding: { displayName: "Crimson Kitchen" }, Restaurant_name: "OrderIn" })).toBe("Crimson Kitchen");
    expect(pickRestaurantName({ Restaurant_name: " Olive Café " })).toBe("Olive Café");
    expect(pickRestaurantProfile({ branding: { displayName: "Crimson Kitchen" } }).name).toBe("Crimson Kitchen");
    expect(pickRestaurantName({})).toBe("");
  });
});
