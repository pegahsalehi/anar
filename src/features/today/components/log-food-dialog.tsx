"use client";

import Link from "next/link";
import {
  type FocusEvent,
  type KeyboardEvent,
  type FormEvent,
  useActionState,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useFormStatus } from "react-dom";
import { Check, Plus, Utensils, X } from "lucide-react";
import { FoodImage } from "@/components/foods/food-image";
import {
  addFoodLogAction,
  getLogFoodOptionsAction,
} from "@/features/today/actions";
import {
  initialLogFoodMutationState,
  type TodayFoodOption,
} from "@/features/today/types";
import { formatCalories, formatDecimal } from "@/lib/format";

const FOOD_RESULT_LIMIT = 20;
const LOAD_FOODS_ERROR_MESSAGE = "Saved foods could not be loaded. Please try again.";
const SEARCH_DEBOUNCE_MS = 250;
const defaultGramsInput = "100";

type LogFoodDialogProps = {
  initialFoods: TodayFoodOption[];
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  selectedFoodId: string | null;
};
type FoodInputState = "pristine" | "cleared" | "edited" | "selected";
type GramsInputState = "pristine" | "cleared" | "edited";

export function LogFoodDialog({
  initialFoods,
  isOpen,
  onOpenChange,
  selectedFoodId,
}: LogFoodDialogProps) {
  const comboboxId = useId();
  const listboxId = useId();
  const [state, formAction] = useActionState(addFoodLogAction, initialLogFoodMutationState);
  const [foods, setFoods] = useState(initialFoods);
  const [foodId, setFoodId] = useState("");
  const [searchText, setSearchText] = useState("");
  const [foodInputState, setFoodInputState] = useState<FoodInputState>("pristine");
  const [gramsInput, setGramsInput] = useState(defaultGramsInput);
  const [gramsInputState, setGramsInputState] = useState<GramsInputState>("pristine");
  const [isLoadingFoods, setIsLoadingFoods] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isComboboxOpen, setIsComboboxOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const isMountedRef = useRef(false);
  const loadRequestIdRef = useRef(0);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      loadRequestIdRef.current += 1;
    };
  }, []);

  const loadFoodOptions = useCallback(
    (query: string) => {
      const requestId = loadRequestIdRef.current + 1;
      loadRequestIdRef.current = requestId;
      setIsLoadingFoods(true);
      setLoadError(null);

      void getLogFoodOptionsAction(query)
        .then((result) => {
          if (!isMountedRef.current || loadRequestIdRef.current !== requestId) {
            return;
          }

          if (result.error) {
            setLoadError(result.error);
            return;
          }

          setFoods((currentFoods) =>
            preserveSelectedFood(currentFoods, result.foods, foodId),
          );
        })
        .catch(() => {
          if (isMountedRef.current && loadRequestIdRef.current === requestId) {
            setLoadError(LOAD_FOODS_ERROR_MESSAGE);
          }
        })
        .finally(() => {
          if (isMountedRef.current && loadRequestIdRef.current === requestId) {
            setIsLoadingFoods(false);
          }
        });
    },
    [foodId],
  );

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const selectedFood =
        initialFoods.find((food) => food.id === selectedFoodId) ?? initialFoods[0] ?? null;

      setFoodId(selectedFood?.id ?? selectedFoodId ?? "");
      setSearchText(selectedFood?.name ?? "");
      setFoodInputState("pristine");
      setGramsInput(defaultGramsInput);
      setGramsInputState("pristine");
      setIsComboboxOpen(false);
      setActiveIndex(0);
      setFoods(initialFoods);
      setIsLoadingFoods(false);
      setLoadError(null);
    }

    wasOpenRef.current = isOpen;
  }, [initialFoods, isOpen, selectedFoodId]);

  useEffect(() => {
    if (!isOpen || foodId || foods.length === 0) {
      return;
    }

    const selectedFood =
      foods.find((food) => food.id === selectedFoodId) ?? foods[0] ?? null;

    if (selectedFood) {
      setFoodId(selectedFood.id);
      if (!searchText) {
        setSearchText(selectedFood.name);
        setFoodInputState("pristine");
      }
    }
  }, [foodId, foods, isOpen, searchText, selectedFoodId]);

  useEffect(() => {
    if (state.status === "success") {
      onOpenChange(false);
    }
  }, [onOpenChange, state.status]);

  const selectedFood = useMemo(
    () => foods.find((food) => food.id === foodId) ?? null,
    [foodId, foods],
  );
  const selectedImageUrl = selectedFood?.imageUrl ?? null;
  const normalizedSearchText = normalizeFoodSearch(searchText);
  const selectedFoodMatchesInput =
    Boolean(selectedFood) &&
    foodInputState !== "edited" &&
    normalizedSearchText.length > 0 &&
    normalizedSearchText === normalizeFoodSearch(selectedFood?.name ?? "");
  const effectiveGramsInput =
    gramsInputState === "cleared" && gramsInput.trim().length === 0
      ? defaultGramsInput
      : gramsInput;
  const gramsAreValid = isValidGramsInput(effectiveGramsInput);
  const canSubmit = selectedFoodMatchesInput && gramsAreValid && !isLoadingFoods;
  const rankedResults = useMemo(
    () => getRankedFoodResults(foods, searchText),
    [foods, searchText],
  );
  const visibleResults = rankedResults.slice(0, FOOD_RESULT_LIMIT);
  const activeFood = isComboboxOpen ? visibleResults[activeIndex] ?? null : null;
  const hasMoreResults =
    rankedResults.length >= FOOD_RESULT_LIMIT && normalizedSearchText.length > 0;
  const showEmptyLibrary = foods.length === 0 && !isLoadingFoods && !loadError;
  const showNoMatches =
    foods.length > 0 && !isLoadingFoods && !loadError && isComboboxOpen && visibleResults.length === 0;

  useEffect(() => {
    if (visibleResults.length === 0) {
      setActiveIndex(0);
      return;
    }

    setActiveIndex((currentIndex) => Math.min(currentIndex, visibleResults.length - 1));
  }, [visibleResults.length]);

  useEffect(() => {
    if (!isOpen || !isComboboxOpen) {
      return;
    }

    const timeoutId = globalThis.setTimeout(() => {
      loadFoodOptions(searchText);
    }, SEARCH_DEBOUNCE_MS);

    return () => globalThis.clearTimeout(timeoutId);
  }, [isComboboxOpen, isOpen, loadFoodOptions, searchText]);

  function optionId(food: TodayFoodOption) {
    return `${listboxId}-${food.id}`;
  }

  function selectFood(food: TodayFoodOption) {
    setFoodId(food.id);
    setSearchText(food.name);
    setFoodInputState("selected");
    setIsComboboxOpen(false);
    setActiveIndex(0);
  }

  function handleSearchFocus() {
    if (foodInputState === "pristine" && selectedFood) {
      setSearchText("");
      setFoodInputState("cleared");
      setActiveIndex(0);
    }

    setIsComboboxOpen(true);
  }

  function handleSearchBlur(event: FocusEvent<HTMLInputElement>) {
    const nextFocusedElement = event.relatedTarget;
    if (
      nextFocusedElement instanceof Node &&
      event.currentTarget.parentElement?.contains(nextFocusedElement)
    ) {
      return;
    }

    if (searchText.trim().length === 0 && selectedFood) {
      setSearchText(selectedFood.name);
      setFoodInputState("pristine");
    }

    setIsComboboxOpen(false);
  }

  function handleGramsFocus() {
    if (gramsInputState !== "pristine") {
      return;
    }

    setGramsInput("");
    setGramsInputState("cleared");
  }

  function handleGramsBlur() {
    if (gramsInputState === "cleared" && gramsInput.trim().length === 0) {
      setGramsInput(defaultGramsInput);
      setGramsInputState("pristine");
    }
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape" && isComboboxOpen) {
      event.preventDefault();
      event.stopPropagation();
      setIsComboboxOpen(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIsComboboxOpen(true);
      setActiveIndex((currentIndex) =>
        visibleResults.length === 0 ? 0 : Math.min(currentIndex + 1, visibleResults.length - 1),
      );
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setIsComboboxOpen(true);
      setActiveIndex((currentIndex) =>
        visibleResults.length === 0 ? 0 : Math.max(currentIndex - 1, 0),
      );
      return;
    }

    if (event.key === "Home" && isComboboxOpen) {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }

    if (event.key === "End" && isComboboxOpen) {
      event.preventDefault();
      setActiveIndex(Math.max(visibleResults.length - 1, 0));
      return;
    }

    if (event.key === "Enter" && isComboboxOpen && activeFood) {
      event.preventDefault();
      selectFood(activeFood);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    if (!canSubmit) {
      event.preventDefault();
    }
  }

  if (!isOpen) {
    return null;
  }

  return (
    <div
      aria-labelledby="log-food-dialog-title"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-foreground/20 px-4 py-4 sm:backdrop-blur-sm"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          onOpenChange(false);
        }
      }}
      role="dialog"
    >
      <div className="max-h-[calc(100svh-2rem)] w-full max-w-lg overflow-y-auto rounded-md border border-border bg-card p-5 shadow-soft">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-card-foreground" id="log-food-dialog-title">
              Log food
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Select a saved food and enter how many grams you consumed.
            </p>
          </div>
          <button
            aria-label="Close dialog"
            className="flex h-9 w-9 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => onOpenChange(false)}
            type="button"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        {showEmptyLibrary ? (
          <div className="mt-5 rounded-md border border-dashed border-border bg-muted p-4 text-sm text-muted-foreground">
            No foods are available yet. Create a food before logging today&apos;s intake.
          </div>
        ) : (
          <form action={formAction} className="mt-5 grid gap-3.5" onSubmit={handleFormSubmit}>
            {isLoadingFoods ? (
              <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground" role="status">
                Loading saved foods...
              </p>
            ) : null}
            {loadError ? (
              <div
                className="flex flex-col gap-3 rounded-md bg-coral/10 px-3 py-2 text-sm text-coral sm:flex-row sm:items-center sm:justify-between"
                role="alert"
              >
                <span>{loadError}</span>
                <button
                  className="inline-flex min-h-10 items-center justify-center rounded-md border border-coral/30 px-3 py-1.5 font-semibold text-coral transition hover:bg-coral/10"
                  onClick={() => loadFoodOptions(searchText)}
                  type="button"
                >
                  Retry
                </button>
              </div>
            ) : null}
            {state.message && state.status === "error" ? (
              <p className="rounded-md bg-coral/10 px-3 py-2 text-sm text-coral" role="alert">
                {state.message}
              </p>
            ) : null}
            <div className="grid min-w-0 gap-2">
              <label className="text-sm font-semibold text-foreground" htmlFor={comboboxId}>
                Food
              </label>
              <input name="foodId" type="hidden" value={selectedFoodMatchesInput ? foodId : ""} />
              <div className="relative min-w-0">
                <input
                  aria-activedescendant={activeFood ? optionId(activeFood) : undefined}
                  aria-autocomplete="list"
                  aria-controls={listboxId}
                  aria-expanded={isComboboxOpen}
                  aria-invalid={Boolean(state.fieldErrors.foodId)}
                  aria-label="Search saved foods"
                  className={[
                    "min-h-12 w-full rounded-md border border-[#DDE4E0] bg-[#F7F8F6] px-3 outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-4 focus:ring-primary/15",
                    foodInputState === "pristine"
                      ? "font-normal text-muted-foreground"
                      : "font-medium text-foreground",
                  ].join(" ")}
                  disabled={isLoadingFoods && foods.length === 0}
                  id={comboboxId}
                  onChange={(event) => {
                    setSearchText(event.currentTarget.value);
                    setFoodInputState("edited");
                    setIsComboboxOpen(true);
                    setActiveIndex(0);
                  }}
                  onBlur={handleSearchBlur}
                  onFocus={handleSearchFocus}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Search saved foods..."
                  role="combobox"
                  type="text"
                  value={searchText}
                />
                {isComboboxOpen ? (
                  <div
                    className="absolute left-0 right-0 top-[calc(100%+0.35rem)] z-10 max-h-64 min-w-0 overflow-y-auto rounded-md border border-[#DDE4E0] bg-card py-1 shadow-soft"
                    id={listboxId}
                    role={visibleResults.length > 0 ? "listbox" : undefined}
                  >
                    {visibleResults.map((food, index) => {
                      const isActive = index === activeIndex;
                      const isSelected = food.id === foodId;

                      return (
                        <button
                          aria-selected={isSelected}
                          className={[
                            "flex min-h-11 w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-sm transition",
                            isActive ? "bg-primary/10 text-foreground" : "text-card-foreground hover:bg-muted",
                          ].join(" ")}
                          id={optionId(food)}
                          key={food.id}
                          onClick={() => selectFood(food)}
                          onMouseDown={(event) => event.preventDefault()}
                          onMouseEnter={() => setActiveIndex(index)}
                          role="option"
                          type="button"
                        >
                          <span className="min-w-0 flex-1 truncate">{food.name}</span>
                          {isSelected ? (
                            <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
                          ) : null}
                        </button>
                      );
                    })}
                    {hasMoreResults ? (
                      <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
                        Refine your search to see more results.
                      </p>
                    ) : null}
                    {showNoMatches ? (
                      <div className="grid gap-3 px-3 py-3 text-sm text-muted-foreground">
                        <p>No saved foods found.</p>
                        <Link
                          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-3 py-2 font-semibold text-primary-foreground shadow-soft transition hover:bg-[#49C995]"
                          href="/foods/new"
                        >
                          <Utensils aria-hidden="true" className="h-4 w-4" />
                          Create new food
                        </Link>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {!selectedFoodMatchesInput && searchText.trim().length > 0 ? (
                <span className="text-sm text-muted-foreground">Choose a food from the results.</span>
              ) : null}
              {state.fieldErrors.foodId ? (
                <span className="text-sm text-coral" role="alert">
                  {state.fieldErrors.foodId}
                </span>
              ) : null}
            </div>

            {selectedFood ? (
              <div className="flex min-w-0 items-start gap-3 rounded-md border border-[#DDE4E0] bg-[#F7F8F6] p-3">
                <span className="h-12 w-12 shrink-0 overflow-hidden rounded-md">
                  <FoodImage alt={`${selectedFood.name} image`} src={selectedImageUrl} />
                </span>
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate font-medium text-card-foreground">{selectedFood.name}</p>
                  <p className="mt-0.5 text-xs font-medium text-muted-foreground">Per 100 g</p>
                  <dl className="mt-2 flex flex-wrap gap-1.5">
                    <CompactNutrition
                      label="Calories"
                      value={formatCalories(selectedFood.calories_per_100g)}
                    />
                    <CompactNutrition
                      label="Protein"
                      value={`${formatDecimal(selectedFood.protein_per_100g)} g`}
                    />
                    <CompactNutrition
                      label="Carbs"
                      value={`${formatDecimal(selectedFood.carbohydrates_per_100g)} g`}
                    />
                    <CompactNutrition
                      label="Fat"
                      value={`${formatDecimal(selectedFood.fat_per_100g)} g`}
                    />
                  </dl>
                </div>
              </div>
            ) : null}

            <label className="grid gap-2">
              <span className="text-sm font-semibold text-foreground">Consumed grams</span>
              <span className="flex min-h-12 items-center rounded-md border border-[#DDE4E0] bg-[#F7F8F6] px-3 transition focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15">
                <input name="grams" type="hidden" value={effectiveGramsInput} />
                <input
                  aria-invalid={Boolean(state.fieldErrors.grams)}
                  className={[
                    "min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground",
                    gramsInputState === "pristine"
                      ? "font-normal text-muted-foreground"
                      : "font-medium text-foreground",
                  ].join(" ")}
                  inputMode="decimal"
                  onBlur={handleGramsBlur}
                  onChange={(event) => {
                    setGramsInput(event.currentTarget.value);
                    setGramsInputState("edited");
                  }}
                  onFocus={handleGramsFocus}
                  placeholder="100"
                  type="text"
                  value={gramsInput}
                />
                <span className="shrink-0 text-sm font-semibold text-muted-foreground">g</span>
              </span>
              {state.fieldErrors.grams ? (
                <span className="text-sm text-coral" role="alert">
                  {state.fieldErrors.grams}
                </span>
              ) : null}
            </label>

            <LogFoodSubmitButton disabled={!canSubmit} />
          </form>
        )}

        {showEmptyLibrary ? (
          <Link
            className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-soft transition hover:bg-[#49C995]"
            href="/foods/new"
          >
            <Utensils aria-hidden="true" className="h-5 w-5" />
            Create new food
          </Link>
        ) : null}
      </div>
    </div>
  );
}

function CompactNutrition({ label, value }: { label: string; value: string }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-card px-2 py-1 text-[0.68rem] leading-4">
      <dt className="font-medium text-muted-foreground">{label}</dt>
      <dd className="font-semibold text-foreground">{value}</dd>
    </div>
  );
}

function LogFoodSubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();

  return (
    <button
      className="inline-flex min-h-12 items-center justify-center gap-2 rounded-md bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground shadow-soft transition hover:bg-[#49C995] active:bg-[#38B982] disabled:cursor-not-allowed disabled:opacity-70"
      disabled={pending || disabled}
      type="submit"
    >
      <Plus aria-hidden="true" className="h-5 w-5" />
      {pending ? "Logging..." : "Log food"}
    </button>
  );
}

function normalizeFoodSearch(value: string) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function getRankedFoodResults(foods: TodayFoodOption[], searchText: string) {
  const query = normalizeFoodSearch(searchText);

  return foods
    .map((food, index) => {
      const name = normalizeFoodSearch(food.name);
      const rank = getSearchRank(name, query);

      return rank === null ? null : { ...food, rank, originalIndex: index };
    })
    .filter((food): food is TodayFoodOption & { rank: number; originalIndex: number } => food !== null)
    .sort((left, right) => left.rank - right.rank || left.originalIndex - right.originalIndex);
}

function preserveSelectedFood(
  currentFoods: TodayFoodOption[],
  nextFoods: TodayFoodOption[],
  selectedFoodId: string,
) {
  const currentFoodById = new Map(currentFoods.map((food) => [food.id, food]));
  const mergedFoods = nextFoods.map((food) => {
    const currentFood = currentFoodById.get(food.id);

    return currentFood?.imageUrl && !food.imageUrl
      ? { ...food, imageUrl: currentFood.imageUrl }
      : food;
  });

  if (!selectedFoodId || mergedFoods.some((food) => food.id === selectedFoodId)) {
    return mergedFoods;
  }

  const selectedFood = currentFoodById.get(selectedFoodId);

  return selectedFood ? [selectedFood, ...mergedFoods] : mergedFoods;
}

function getSearchRank(name: string, query: string) {
  if (!query) {
    return 3;
  }

  if (name === query) {
    return 0;
  }

  if (name.startsWith(query)) {
    return 1;
  }

  if (name.includes(query)) {
    return 2;
  }

  return null;
}

function isValidGramsInput(value: string) {
  const grams = Number(value.trim());

  return Number.isFinite(grams) && grams > 0 && grams <= 10000;
}
