import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import GlobalError from "@/app/global-error";

describe("GlobalError", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a recovery UI and calls reset from Try again", async () => {
    const user = userEvent.setup();
    const reset = vi.fn();
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(<GlobalError error={new Error("ChunkLoadError: Loading chunk failed")} reset={reset} />);

    expect(screen.getByRole("heading", { name: "This page could not be loaded." })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Today" })).toHaveAttribute("href", "/today");

    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("logs useful client diagnostics without rendering technical details", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(new Error("private stack details"), {
      digest: "NEXT_DIGEST",
      stack: "stack trace",
    });

    render(<GlobalError error={error} reset={vi.fn()} />);

    await waitFor(() => {
      expect(consoleError).toHaveBeenCalledWith(
        "Unhandled client error",
        expect.objectContaining({
          name: "Error",
          message: "private stack details",
          digest: "NEXT_DIGEST",
          pathname: expect.any(String),
          userAgent: expect.any(String),
        }),
      );
    });
    expect(screen.queryByText("private stack details")).not.toBeInTheDocument();
    expect(screen.queryByText("stack trace")).not.toBeInTheDocument();
  });
});
