import { pickDefaultOptionLabel } from "../pricing";

describe("pickDefaultOptionLabel", () => {
  it("Hibiscus Iced Tea: starts on the free option, not the paid first one (₹180, not ₹210)", () => {
    const group = { id: "size", label: "Size", options: [{ name: "Large", price: "30" }, { name: "Regular", price: "0" }] };
    expect(pickDefaultOptionLabel(group)).toBe("Regular");
  });

  it("Butter Chicken: never pre-selects 'Large +₹450'", () => {
    const group = { id: "spice", label: "Spice level", options: [{ name: "Large", price: 450 }, { name: "Half", price: 0 }] };
    expect(pickDefaultOptionLabel(group)).toBe("Half");
  });

  it("honours an option marked as default", () => {
    const group = { options: [{ name: "Mild", price: 0 }, { name: "Hot", price: 0, default: true }] };
    expect(pickDefaultOptionLabel(group)).toBe("Hot");
  });

  it("an optional group with only paid add-ons starts empty", () => {
    expect(pickDefaultOptionLabel({ options: [{ name: "Extra cheese", price: 40 }, { name: "Olives", price: 30 }] })).toBeNull();
  });

  it("a required group with only paid options starts on the cheapest", () => {
    expect(pickDefaultOptionLabel({ required: true, options: [{ name: "Full", price: 450 }, { name: "Half", price: 250 }] })).toBe("Half");
  });

  it("plain string options are free", () => {
    expect(pickDefaultOptionLabel({ options: ["Mild", "Medium", "Hot"] })).toBe("Mild");
    expect(pickDefaultOptionLabel({ options: [] })).toBeNull();
  });
});
