// GENERATED from shared/ui/a11y.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { activateOnKey } from "./a11y";

describe("activateOnKey", () => {
  it("Enter and Space click; other keys and inner controls do not", () => {
    const onClick = vi.fn();
    render(
      <div role="button" tabIndex={0} onClick={onClick} onKeyDown={activateOnKey}>
        Card <input aria-label="qty" />
      </div>,
    );
    const card = screen.getByRole("button");
    fireEvent.keyDown(card, { key: "Enter" });
    fireEvent.keyDown(card, { key: " " });
    fireEvent.keyDown(card, { key: "a" });
    fireEvent.keyDown(screen.getByLabelText("qty"), { key: "Enter" });
    expect(onClick).toHaveBeenCalledTimes(2);
  });
});
