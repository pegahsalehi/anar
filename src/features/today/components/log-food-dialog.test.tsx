import userEvent from "@testing-library/user-event";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LogFoodDialog } from "@/features/today/components/log-food-dialog";
import type { LogFoodMutationState, TodayFoodOption } from "@/features/today/types";

const actions = vi.hoisted(() => ({
  addFoodLogAction: vi.fn(),
  getLogFoodOptionsAction: vi.fn(),
}));

vi.mock("@/features/today/actions", () => actions);

describe("LogFoodDialog combobox", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    actions.addFoodLogAction.mockImplementation(async (): Promise<LogFoodMutationState> => ({
      status: "idle",
      message: null,
      fieldErrors: {},
    }));
    actions.getLogFoodOptionsAction.mockResolvedValue({
      foods: foodOptions(),
      error: null,
    });
  });

  it("searches saved foods only after the combobox opens", async () => {
    const user = userEvent.setup();
    const { rerender } = renderDialog({ isOpen: false, initialFoods: foodOptions().slice(0, 1) });

    expect(actions.getLogFoodOptionsAction).not.toHaveBeenCalled();

    rerender(
      <LogFoodDialog
        initialFoods={foodOptions().slice(0, 1)}
        isOpen
        onOpenChange={vi.fn()}
        selectedFoodId={foodOptions()[0].id}
      />,
    );

    expect(actions.getLogFoodOptionsAction).not.toHaveBeenCalled();

    await user.click(screen.getByRole("combobox", { name: "Search saved foods" }));

    await waitFor(() =>
      expect(actions.getLogFoodOptionsAction).toHaveBeenCalledWith(""),
    );
  });

  it("shows the initial selected food as faded pristine text", () => {
    renderDialog();

    const search = screen.getByRole("combobox", { name: "Search saved foods" });

    expect(search).toHaveValue("Egg");
    expect(search).toHaveClass("text-muted-foreground", "font-normal");
  });

  it("clears the initial food name on first focus so typing starts a new query", async () => {
    const user = userEvent.setup();
    renderDialog();

    const search = screen.getByRole("combobox", { name: "Search saved foods" });
    await user.click(search);

    expect(search).toHaveValue("");

    await user.type(search, "fried");

    expect(search).toHaveValue("fried");
    expect(search).toHaveClass("text-foreground", "font-medium");
    expect(screen.getByRole("button", { name: "Log food" })).toBeDisabled();
  });

  it("restores the previous faded food when an untouched empty field blurs", async () => {
    const user = userEvent.setup();
    renderDialog();

    const search = screen.getByRole("combobox", { name: "Search saved foods" });
    await user.click(search);
    expect(search).toHaveValue("");

    fireEvent.blur(search);

    expect(search).toHaveValue("Egg");
    expect(search).toHaveClass("text-muted-foreground", "font-normal");
  });

  it("does not submit the stale selected food after a new query is typed", async () => {
    const user = userEvent.setup();
    const { container } = renderDialog();

    const search = screen.getByRole("combobox", { name: "Search saved foods" });
    await user.click(search);
    await user.type(search, "fried");

    expect(container.querySelector<HTMLInputElement>('input[name="foodId"]')?.value).toBe("");
    expect(screen.getByRole("button", { name: "Log food" })).toBeDisabled();
  });

  it("runs limited remote search and ranks exact and prefix matches first", async () => {
    const user = userEvent.setup();
    renderDialog({ initialFoods: foodOptions().slice(0, 1) });

    const search = screen.getByRole("combobox", { name: "Search saved foods" });
    await user.click(search);
    await user.clear(search);
    await user.type(search, "egg");
    await waitFor(() =>
      expect(actions.getLogFoodOptionsAction).toHaveBeenLastCalledWith("egg"),
    );

    const optionNames = within(screen.getByRole("listbox"))
      .getAllByRole("option")
      .map((option) => option.textContent);

    expect(optionNames).toEqual([
      "Egg",
      "Egg Sandwich",
      "Fried Egg",
      "Vegetable Egg Bowl",
    ]);
    expect(screen.queryByRole("option", { name: "Walnut" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Chicken Breast" })).not.toBeInTheDocument();
  });

  it("updates the preview from the selected remote result without a second image request", async () => {
    const user = userEvent.setup();
    actions.getLogFoodOptionsAction.mockResolvedValue({
      foods: foodOptions().map((food) =>
        food.name === "Fried Egg" ? { ...food, imageUrl: "/signed/fried-egg.webp" } : food,
      ),
      error: null,
    });
    renderDialog({ initialFoods: [{ ...foodOptions()[0], imageUrl: "/signed/egg.webp" }] });

    const search = screen.getByRole("combobox", { name: "Search saved foods" });
    await user.click(search);
    await user.clear(search);
    await user.type(search, "fried");
    await waitFor(() =>
      expect(actions.getLogFoodOptionsAction).toHaveBeenLastCalledWith("fried"),
    );

    expect(screen.getByText("Egg")).toBeInTheDocument();
    expect(screen.getByAltText("Egg image")).toHaveAttribute("src", "/signed/egg.webp");

    await user.click(screen.getByRole("option", { name: "Fried Egg" }));

    expect(screen.getByText("Fried Egg")).toBeInTheDocument();
    expect(screen.getByAltText("Fried Egg image")).toHaveAttribute(
      "src",
      "/signed/fried-egg.webp",
    );
    expect(search).toHaveValue("Fried Egg");
    expect(search).toHaveClass("text-foreground", "font-medium");
  });

  it("does not clear a user-selected food on later focus", async () => {
    const user = userEvent.setup();
    renderDialog();

    const search = screen.getByRole("combobox", { name: "Search saved foods" });
    await user.click(search);
    await user.type(search, "fried");
    await waitFor(() =>
      expect(actions.getLogFoodOptionsAction).toHaveBeenLastCalledWith("fried"),
    );
    await user.click(screen.getByRole("option", { name: "Fried Egg" }));

    await user.click(screen.getByRole("textbox", { name: /Consumed grams/i }));
    await user.click(search);

    expect(search).toHaveValue("Fried Egg");
  });

  it("clears the pristine food when keyboard focus reaches the field", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.tab();
    await user.tab();

    const search = screen.getByRole("combobox", { name: "Search saved foods" });

    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
  });

  it("supports arrow navigation, Enter selection, and Escape closing the list without closing the dialog", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    renderDialog({ onOpenChange });

    const search = screen.getByRole("combobox", { name: "Search saved foods" });
    await user.click(search);
    await user.clear(search);
    await user.type(search, "egg");
    await waitFor(() =>
      expect(actions.getLogFoodOptionsAction).toHaveBeenLastCalledWith("egg"),
    );

    const firstActive = search.getAttribute("aria-activedescendant");
    await user.keyboard("{ArrowDown}");
    expect(search.getAttribute("aria-activedescendant")).not.toBe(firstActive);

    await user.keyboard("{Enter}");
    expect(search).toHaveValue("Egg Sandwich");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    await user.keyboard("{ArrowDown}");
    expect(search).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Log food" })).toBeInTheDocument();
  });

  it("exposes combobox and listbox ARIA attributes", async () => {
    const user = userEvent.setup();
    renderDialog();

    const search = screen.getByRole("combobox", { name: "Search saved foods" });
    await user.click(search);
    const listbox = screen.getByRole("listbox");

    expect(search).toHaveAttribute("aria-autocomplete", "list");
    expect(search).toHaveAttribute("aria-expanded", "true");
    expect(search).toHaveAttribute("aria-controls", listbox.id);
    expect(search).toHaveAttribute("aria-activedescendant");
    expect(within(listbox).getByRole("option", { name: "Egg" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("shows no-match and create-food states without breaking long result labels", async () => {
    const user = userEvent.setup();
    renderDialog();

    const search = screen.getByRole("combobox", { name: "Search saved foods" });
    await user.clear(search);
    await user.type(search, "very long");

    const longName = screen.getByText(/Very Long Food Name/);
    expect(longName).toHaveClass("truncate");

    await user.clear(search);
    await user.type(search, "dragonfruit");

    expect(screen.getByText("No saved foods found.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create new food" })).toHaveAttribute(
      "href",
      "/foods/new",
    );
  });

  it("shows an empty-library message and create-food link when no saved foods exist", async () => {
    actions.getLogFoodOptionsAction.mockResolvedValue({ foods: [], error: null });

    renderDialog({ initialFoods: [], selectedFoodId: null });

    expect(screen.getByText(/No foods are available yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create new food" })).toHaveAttribute(
      "href",
      "/foods/new",
    );
  });

  it("shows loading and error states and retries without resetting grams", async () => {
    const user = userEvent.setup();
    let resolveSearch: (value: { foods: TodayFoodOption[]; error: string | null }) => void =
      () => {};
    actions.getLogFoodOptionsAction
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveSearch = resolve;
        }),
      )
      .mockResolvedValueOnce({ foods: foodOptions(), error: null });

    renderDialog({ initialFoods: foodOptions().slice(0, 1) });

    await user.click(screen.getByRole("combobox", { name: "Search saved foods" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Loading saved foods...");
    resolveSearch({ foods: [], error: "Saved foods could not be loaded. Please try again." });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Saved foods could not be loaded. Please try again.",
    );

    const gramsInput = screen.getByRole("textbox", { name: /Consumed grams/i });
    await user.clear(gramsInput);
    await user.type(gramsInput, "75");
    await user.click(screen.getByRole("button", { name: "Retry" }));

    await user.click(screen.getByRole("combobox", { name: "Search saved foods" }));
    expect(await screen.findByRole("option", { name: "Egg" })).toBeInTheDocument();
    expect(gramsInput).toHaveValue("75");
    expect(actions.getLogFoodOptionsAction).toHaveBeenCalledTimes(2);
  });

  it("submits the existing Log Food action only with a valid selected food and grams amount", async () => {
    const user = userEvent.setup();
    const { container } = renderDialog({ initialFoods: foodOptions() });

    const search = screen.getByRole("combobox", { name: "Search saved foods" });
    await user.click(search);
    await user.clear(search);
    await user.type(search, "fried");
    await waitFor(() =>
      expect(actions.getLogFoodOptionsAction).toHaveBeenLastCalledWith("fried"),
    );
    expect(screen.getByRole("button", { name: "Log food" })).toBeDisabled();

    await user.click(screen.getByRole("option", { name: "Fried Egg" }));
    const gramsInput = screen.getByRole("textbox", { name: /Consumed grams/i });
    await user.clear(gramsInput);
    await user.type(gramsInput, "120");

    expect(screen.getByRole("button", { name: "Log food" })).toBeEnabled();
    expect(container.querySelector<HTMLInputElement>('input[name="foodId"]')?.value).toBe(
      foodOptions()[1].id,
    );
    expect(container.querySelector<HTMLInputElement>('input[name="grams"]')?.value).toBe("120");

    fireEvent.submit(container.querySelector("form") as HTMLFormElement);
    await waitFor(() => expect(actions.addFoodLogAction).toHaveBeenCalled());
  });

  it("shows the initial 100 grams as a faded effective default", () => {
    const { container } = renderDialog();

    const gramsInput = screen.getByRole("textbox", { name: /Consumed grams/i });

    expect(gramsInput).toHaveValue("100");
    expect(gramsInput).toHaveClass("text-muted-foreground", "font-normal");
    expect(container.querySelector<HTMLInputElement>('input[name="grams"]')?.value).toBe("100");
  });

  it("clears pristine grams on first focus and types a replacement without appending", async () => {
    const user = userEvent.setup();
    const { container } = renderDialog();
    const gramsInput = screen.getByRole("textbox", { name: /Consumed grams/i });

    await user.click(gramsInput);
    expect(gramsInput).toHaveValue("");

    await user.type(gramsInput, "75");

    expect(gramsInput).toHaveValue("75");
    expect(gramsInput).toHaveClass("text-foreground", "font-medium");
    expect(container.querySelector<HTMLInputElement>('input[name="grams"]')?.value).toBe("75");
  });

  it("restores the faded 100 grams when pristine-cleared grams blur empty", async () => {
    const user = userEvent.setup();
    const { container } = renderDialog();
    const gramsInput = screen.getByRole("textbox", { name: /Consumed grams/i });

    await user.click(gramsInput);
    expect(gramsInput).toHaveValue("");

    fireEvent.blur(gramsInput);

    expect(gramsInput).toHaveValue("100");
    expect(gramsInput).toHaveClass("text-muted-foreground", "font-normal");
    expect(container.querySelector<HTMLInputElement>('input[name="grams"]')?.value).toBe("100");
  });

  it("submits 100 grams when the untouched default is focused, cleared, and left empty", async () => {
    const user = userEvent.setup();
    const { container } = renderDialog();
    const gramsInput = screen.getByRole("textbox", { name: /Consumed grams/i });

    await user.click(gramsInput);
    expect(gramsInput).toHaveValue("");
    expect(screen.getByRole("button", { name: "Log food" })).toBeEnabled();

    fireEvent.submit(container.querySelector("form") as HTMLFormElement);

    await waitFor(() => expect(actions.addFoodLogAction).toHaveBeenCalled());
    const submittedFormData = actions.addFoodLogAction.mock.calls.at(-1)?.[1] as FormData;
    expect(submittedFormData.get("grams")).toBe("100");
  });

  it("keeps user-entered grams on later focus and still supports decimal values", async () => {
    const user = userEvent.setup();
    const { container } = renderDialog();
    const gramsInput = screen.getByRole("textbox", { name: /Consumed grams/i });

    await user.click(gramsInput);
    await user.type(gramsInput, "75.5");
    await user.click(screen.getByRole("combobox", { name: "Search saved foods" }));
    await user.click(gramsInput);

    expect(gramsInput).toHaveValue("75.5");
    expect(container.querySelector<HTMLInputElement>('input[name="grams"]')?.value).toBe("75.5");
    expect(screen.getByRole("button", { name: "Log food" })).toBeEnabled();
  });

  it.each(["0", "-5", "10001"])(
    "keeps existing invalid gram validation behavior for %s",
    async (grams) => {
      const user = userEvent.setup();
      renderDialog();
      const gramsInput = screen.getByRole("textbox", { name: /Consumed grams/i });

      await user.click(gramsInput);
      await user.type(gramsInput, grams);

      expect(screen.getByRole("button", { name: "Log food" })).toBeDisabled();
    },
  );
});

function renderDialog({
  initialFoods = foodOptions(),
  isOpen = true,
  onOpenChange = vi.fn(),
  selectedFoodId = foodOptions()[0]?.id ?? null,
}: Partial<{
  initialFoods: TodayFoodOption[];
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  selectedFoodId: string | null;
}> = {}) {
  return render(
    <LogFoodDialog
      initialFoods={initialFoods}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      selectedFoodId={selectedFoodId}
    />,
  );
}

function foodOptions(): TodayFoodOption[] {
  return [
    food("00000000-0000-4000-8000-000000000001", "Egg", true, 155),
    food("00000000-0000-4000-8000-000000000002", "Fried Egg", false, 196),
    food("00000000-0000-4000-8000-000000000003", "Egg Sandwich", false, 210),
    food("00000000-0000-4000-8000-000000000004", "Vegetable Egg Bowl", false, 180),
    food("00000000-0000-4000-8000-000000000005", "Walnut", false, 654),
    food("00000000-0000-4000-8000-000000000006", "Chicken Breast", false, 165),
    food("00000000-0000-4000-8000-000000000007", "Greek Yogurt", false, 97),
    food(
      "00000000-0000-4000-8000-000000000008",
      "Very Long Food Name With Many Words That Should Stay Inside The Mobile Dialog",
      false,
      240,
    ),
  ];
}

function food(
  id: string,
  name: string,
  isFavorite: boolean,
  calories: number,
): TodayFoodOption {
  return {
    id,
    name,
    imageUrl: null,
    is_favorite: isFavorite,
    calories_per_100g: calories,
    protein_per_100g: 10,
    carbohydrates_per_100g: 12,
    fat_per_100g: 5,
  };
}
