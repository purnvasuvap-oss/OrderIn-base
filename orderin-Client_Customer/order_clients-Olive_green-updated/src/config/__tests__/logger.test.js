// GENERATED from shared/build/logger.test.js by scripts/sync-shared.js. Do not edit this copy.

// Source: shared/build/logger.test.js (synced next to src/config/logger.js).
import { describe, it, expect, vi } from "vitest";
import { createLogger, logger } from "../logger";

describe("logger (TODO E2)", () => {
  const sink = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

  it("is silent for debug/info in production, keeps warn/error", () => {
    const s = sink();
    const log = createLogger(false, s);
    log.debug("phone", "+910000000000");
    log.info("order", { id: 1 });
    log.warn("w");
    log.error("e");
    expect(s.debug).not.toHaveBeenCalled();
    expect(s.info).not.toHaveBeenCalled();
    expect(s.warn).toHaveBeenCalledWith("w");
    expect(s.error).toHaveBeenCalledWith("e");
  });

  it("prints everything in development", () => {
    const s = sink();
    createLogger(true, s).debug("x");
    expect(s.debug).toHaveBeenCalledWith("x");
    expect(typeof logger.debug).toBe("function");
  });
});
