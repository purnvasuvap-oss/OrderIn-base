import { showDebugTools } from "./debugTools";

describe("showDebugTools", () => {
  it("is on in development", () => {
    expect(showDebugTools(true, "")).toBe(true);
  });
  it("is off in production unless ?debug=1", () => {
    expect(showDebugTools(false, "")).toBe(false);
    expect(showDebugTools(false, "?tab=x")).toBe(false);
    expect(showDebugTools(false, "?debug=1")).toBe(true);
    expect(showDebugTools(false, "?debug=true")).toBe(false);
  });
});
