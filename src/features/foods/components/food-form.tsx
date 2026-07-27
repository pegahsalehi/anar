"use client";

import {
  startTransition,
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";
import { ImagePlus, Save, X } from "lucide-react";
import {
  getNutrientInputStyleVariables,
  nutrientPalette,
  type NutrientVariant,
} from "@/components/nutrition/nutrient-theme";
import type { FoodFormValues, FoodMutationState, FoodRow } from "@/features/foods/types";
import { initialFoodMutationState } from "@/features/foods/types";
import {
  acceptedFoodImageInputTypes,
  formatFoodImageFileSize,
  prepareFoodImageForUpload,
} from "@/features/foods/image-processing";
import { DEFAULT_FOOD_IMAGE_SRC } from "@/lib/food-image";
import { getFoodNumberValidationError } from "@/features/foods/validation";
import { cn } from "@/lib/utils";

type FoodFormAction = (
  previousState: FoodMutationState,
  formData: FormData,
) => Promise<FoodMutationState>;

type FoodFormProps = {
  action: FoodFormAction;
  food?: FoodRow;
  imageUrl?: string | null;
  submitLabel: string;
};

type RegisteredFoodFormValues = FoodFormValues & {
  image: FileList;
};

type NutritionFieldName =
  | "caloriesPer100g"
  | "proteinPer100g"
  | "carbohydratesPer100g"
  | "fatPer100g";

type ImageProcessingState =
  | { status: "idle" }
  | { status: "processing"; stage: ImagePreparationStage }
  | { status: "ready"; fileSize: number; thumbnailSize: number; wasCompressed: boolean };

type ImagePreparationStage = "reading" | "decoding" | "resizing" | "thumbnail";

type PreparedImageState = {
  original: File;
  thumbnail: File;
  previewUrl: string;
  wasCompressed: boolean;
};

type FoodFieldErrorName = keyof FoodMutationState["fieldErrors"];

const neutralInputClassName =
  "mt-1.5 min-h-11 w-full rounded-md border border-[rgb(var(--field-neutral-border))] bg-surface-soft px-3 text-foreground shadow-sm outline-none transition hover:border-[rgb(var(--field-neutral-border-hover))] focus:border-primary focus:ring-4 focus:ring-primary/15 sm:mt-2 sm:min-h-12";

const neutralTextareaClassName =
  "mt-1.5 min-h-20 w-full resize-y rounded-md border border-[rgb(var(--field-neutral-border))] bg-surface-soft px-3 py-2.5 text-foreground shadow-sm outline-none transition hover:border-[rgb(var(--field-neutral-border-hover))] focus:border-primary focus:ring-4 focus:ring-primary/15 sm:mt-2 sm:min-h-28 sm:py-3";

export function FoodForm({ action, food, imageUrl, submitLabel }: FoodFormProps) {
  const [state, formAction, isActionPending] = useActionState(action, initialFoodMutationState);
  const [isSubmitLocked, setIsSubmitLocked] = useState(false);
  const [imageAction, setImageAction] = useState<"keep" | "remove" | "replace">("keep");
  const [existingPreviewUrl, setExistingPreviewUrl] = useState<string | null>(imageUrl ?? null);
  const [preparedImage, setPreparedImage] = useState<PreparedImageState | null>(null);
  const [clientFieldErrors, setClientFieldErrors] = useState<FoodMutationState["fieldErrors"]>(
    {},
  );
  const [imageProcessing, setImageProcessing] = useState<ImageProcessingState>({
    status: "idle",
  });
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const preparedPreviewUrlRef = useRef<string | null>(null);
  const submitLockRef = useRef(false);
  const { register, resetField, watch } = useForm<RegisteredFoodFormValues>({
    defaultValues: {
      name: food?.name ?? "",
      caloriesPer100g: food ? String(food.calories_per_100g) : "",
      proteinPer100g: food ? String(food.protein_per_100g) : "",
      carbohydratesPer100g: food ? String(food.carbohydrates_per_100g) : "",
      fatPer100g: food ? String(food.fat_per_100g) : "",
      notes: food?.notes ?? "",
      isFavorite: food?.is_favorite ?? false,
    },
  });

  const imageRegistration = register("image");
  const caloriesRegistration = register("caloriesPer100g");
  const proteinRegistration = register("proteinPer100g");
  const carbohydratesRegistration = register("carbohydratesPer100g");
  const fatRegistration = register("fatPer100g");
  const selectedFiles = watch("image");
  const selectedFile = selectedFiles?.[0] ?? null;
  const title = useMemo(() => (food ? "Edit food" : "Create food"), [food]);

  const replacePreparedImage = useCallback((nextPreparedImage: PreparedImageState | null) => {
    if (preparedPreviewUrlRef.current) {
      URL.revokeObjectURL(preparedPreviewUrlRef.current);
    }

    preparedPreviewUrlRef.current = nextPreparedImage?.previewUrl ?? null;
    setPreparedImage(nextPreparedImage);
  }, []);

  useEffect(() => {
    return () => {
      if (preparedPreviewUrlRef.current) {
        URL.revokeObjectURL(preparedPreviewUrlRef.current);
        preparedPreviewUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isActionPending) {
      submitLockRef.current = false;
      setIsSubmitLocked(false);
    }
  }, [isActionPending, state]);

  const resetImageSelection = useCallback(() => {
    resetField("image");
    if (imageInputRef.current) {
      imageInputRef.current.value = "";
    }
    replacePreparedImage(null);
    setExistingPreviewUrl(imageUrl ?? null);
    setImageAction("keep");
  }, [imageUrl, replacePreparedImage, resetField]);

  useEffect(() => {
    if (!selectedFile) {
      return;
    }

    let isCurrentSelection = true;
    const abortController = new AbortController();

    setImageProcessing({ status: "processing", stage: "reading" });
    setClientFieldErrors((currentErrors) => removeFieldError(currentErrors, "image"));

    async function prepareSelectedImage() {
      try {
        const result = await prepareFoodImageForUpload(selectedFile, {
          signal: abortController.signal,
          onStageChange: (stage) => {
            if (isCurrentSelection) {
              setImageProcessing({ status: "processing", stage });
            }
          },
        });

        if (!isCurrentSelection) {
          return;
        }

        if (!result.ok) {
          resetImageSelection();
          setClientFieldErrors((currentErrors) => ({
            ...currentErrors,
            image: result.error,
          }));
          setImageProcessing({ status: "idle" });
          return;
        }

        const nextPreviewUrl = URL.createObjectURL(result.original);
        replacePreparedImage({
          original: result.original,
          thumbnail: result.thumbnail,
          previewUrl: nextPreviewUrl,
          wasCompressed: result.wasCompressed,
        });
        setExistingPreviewUrl(null);
        setImageAction("replace");
        setImageProcessing({
          status: "ready",
          fileSize: result.original.size,
          thumbnailSize: result.thumbnail.size,
          wasCompressed: result.wasCompressed,
        });
      } catch (error) {
        if (!isCurrentSelection) {
          return;
        }

        resetImageSelection();
        setClientFieldErrors((currentErrors) => ({
          ...currentErrors,
          image:
            error instanceof Error
              ? error.message
              : "Image could not be prepared. Please choose another image.",
        }));
        setImageProcessing({ status: "idle" });
      }
    }

    prepareSelectedImage();

    return () => {
      isCurrentSelection = false;
      abortController.abort();
    };
  }, [replacePreparedImage, resetImageSelection, selectedFile]);

  function removeImage() {
    resetField("image");
    if (imageInputRef.current) {
      imageInputRef.current.value = "";
    }
    replacePreparedImage(null);
    setExistingPreviewUrl(null);
    setImageProcessing({ status: "idle" });
    setClientFieldErrors((currentErrors) => removeFieldError(currentErrors, "image"));
    setImageAction(food?.image_path ? "remove" : "keep");
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitLockRef.current) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const nextErrors: FoodMutationState["fieldErrors"] = {};

    validateNutritionField(nextErrors, "caloriesPer100g", formData.get("caloriesPer100g"));
    validateNutritionField(nextErrors, "proteinPer100g", formData.get("proteinPer100g"));
    validateNutritionField(
      nextErrors,
      "carbohydratesPer100g",
      formData.get("carbohydratesPer100g"),
    );
    validateNutritionField(nextErrors, "fatPer100g", formData.get("fatPer100g"));

    if (imageProcessing.status === "processing") {
      nextErrors.image = "Image is still being prepared. Please wait.";
    }

    if (imageAction === "replace" && !preparedImage) {
      nextErrors.image = "Image could not be prepared on this device. Please choose another image.";
    }

    setClientFieldErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      setIsSubmitLocked(false);
      return;
    }

    formData.delete("image");
    formData.delete("thumbnail");

    if (imageAction === "replace" && preparedImage) {
      formData.append("image", preparedImage.original);
      formData.append("thumbnail", preparedImage.thumbnail);
    }

    submitLockRef.current = true;
    setIsSubmitLocked(true);
    startTransition(() => {
      formAction(formData);
    });
  }

  function handleNutritionInputChange(
    field: NutritionFieldName,
    event: ChangeEvent<HTMLInputElement>,
    onChange: (event: ChangeEvent<HTMLInputElement>) => void,
  ) {
    onChange(event);

    const error = getFoodNumberValidationError(event.currentTarget.value);
    setClientFieldErrors((currentErrors) =>
      error
        ? { ...currentErrors, [field]: error }
        : removeFieldError(currentErrors, field),
    );
  }

  function getFieldError(field: FoodFieldErrorName) {
    return clientFieldErrors[field] ?? state.fieldErrors[field];
  }

  const previewImageSrc = preparedImage?.previewUrl ?? existingPreviewUrl ?? DEFAULT_FOOD_IMAGE_SRC;
  const isSaving = isActionPending || isSubmitLocked;

  return (
    <form
      className="grid min-w-0 gap-4 rounded-md border border-border bg-card p-4 shadow-sm sm:gap-5 sm:p-5"
      onSubmit={handleSubmit}
    >
      <input name="imageAction" type="hidden" value={imageAction} />
      {state.message ? (
        <p className="rounded-md bg-coral/10 px-3 py-2 text-sm text-coral" role="alert">
          {state.message}
        </p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[15.5rem_1fr] lg:gap-5">
        <div className="space-y-2.5 sm:space-y-3">
          <div className="relative aspect-[16/9] max-h-[12.5rem] min-h-[8.75rem] overflow-hidden rounded-md border border-soft-border bg-surface-soft sm:aspect-[4/3] sm:max-h-none lg:aspect-square">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt={`${title} preview`} className="h-full w-full object-cover" src={previewImageSrc} />
            <div className="absolute inset-x-3 bottom-3 flex gap-2">
              <label className="inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-soft-border bg-card/95 px-3 py-2 text-sm font-semibold text-foreground shadow-sm transition hover:border-[rgb(var(--field-neutral-border-hover))] hover:bg-card focus-within:ring-4 focus-within:ring-primary/15 sm:px-4">
              <ImagePlus aria-hidden="true" className="h-4 w-4" />
              Choose image
              <input
                {...imageRegistration}
                accept={acceptedFoodImageInputTypes.join(",")}
                className="sr-only"
                onChange={(event) => {
                  imageRegistration.onChange(event);
                  replacePreparedImage(null);
                  setImageProcessing({ status: "idle" });
                  setClientFieldErrors((currentErrors) =>
                    removeFieldError(currentErrors, "image"),
                  );
                }}
                onClick={(event) => {
                  event.currentTarget.value = "";
                }}
                ref={(element) => {
                  imageRegistration.ref(element);
                  imageInputRef.current = element;
                }}
                type="file"
              />
              </label>
              {preparedImage || existingPreviewUrl ? (
                <button
                  aria-label="Remove image"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border bg-card/95 text-muted-foreground shadow-sm transition hover:border-coral hover:bg-card hover:text-coral focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-coral/15"
                  onClick={removeImage}
                  type="button"
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            JPEG, PNG, WebP, AVIF, HEIC, or HEIF. Large images are resized automatically.
          </p>
          {imageProcessing.status === "processing" ? (
            <p className="text-xs leading-5 text-muted-foreground">
              {formatImagePreparationStage(imageProcessing.stage)}
            </p>
          ) : null}
          {imageProcessing.status === "ready" ? (
            <p className="text-xs leading-5 text-muted-foreground">
              {imageProcessing.wasCompressed ? "Resized preview" : "Selected image"} - Final
              size: {formatFoodImageFileSize(imageProcessing.fileSize)}. Thumbnail:{" "}
              {formatFoodImageFileSize(imageProcessing.thumbnailSize)}. Ready to upload.
            </p>
          ) : null}
          {getFieldError("image") ? (
            <p className="text-sm text-coral" role="alert">
              {getFieldError("image")}
            </p>
          ) : null}
        </div>

        <div className="grid gap-3.5 sm:gap-4">
          <FieldError message={getFieldError("name")}>
            <label className="block">
              <span className="text-sm font-semibold">Food name</span>
              <input
                className={neutralInputClassName}
                placeholder="Walnuts"
                type="text"
                {...register("name")}
              />
            </label>
          </FieldError>
          <p className="text-xs font-semibold leading-5 text-muted-foreground">
            Enter values per 100 g
          </p>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
            <NutritionInputField
              error={getFieldError("caloriesPer100g")}
              field="caloriesPer100g"
              label="Calories"
              onValueChange={handleNutritionInputChange}
              placeholder="654"
              registration={caloriesRegistration}
              unit="cal"
              variant="calories"
            />
            <NutritionInputField
              error={getFieldError("proteinPer100g")}
              field="proteinPer100g"
              label="Protein"
              onValueChange={handleNutritionInputChange}
              placeholder="15.2"
              registration={proteinRegistration}
              unit="g"
              variant="protein"
            />
            <NutritionInputField
              error={getFieldError("carbohydratesPer100g")}
              field="carbohydratesPer100g"
              label="Carbs"
              onValueChange={handleNutritionInputChange}
              placeholder="13.7"
              registration={carbohydratesRegistration}
              unit="g"
              variant="carbs"
            />
            <NutritionInputField
              error={getFieldError("fatPer100g")}
              field="fatPer100g"
              label="Fat"
              onValueChange={handleNutritionInputChange}
              placeholder="65.2"
              registration={fatRegistration}
              unit="g"
              variant="fat"
            />
          </div>
          <label className="flex min-h-11 w-fit items-center gap-2.5 rounded-md border border-[rgb(var(--field-neutral-border))] bg-surface-soft px-3 text-sm font-semibold transition hover:border-[rgb(var(--field-neutral-border-hover))] focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15">
            <input className="h-5 w-5 accent-primary" type="checkbox" {...register("isFavorite")} />
            <span>Mark as favorite</span>
          </label>
          <FieldError message={getFieldError("notes")}>
            <label className="block">
              <span className="text-sm font-semibold">Notes · Optional</span>
              <textarea
                className={neutralTextareaClassName}
                placeholder="Brand, ingredients, preparation, or other details"
                {...register("notes")}
              />
            </label>
          </FieldError>
        </div>
      </div>
      <div className="flex flex-col items-end gap-2 sm:flex-row sm:items-center sm:justify-end">
        <SubmitButton disabled={imageProcessing.status === "processing"} pending={isSaving}>
          {submitLabel}
        </SubmitButton>
      </div>
    </form>
  );
}

function NutritionInputField({
  error,
  field,
  label,
  onValueChange,
  placeholder,
  registration,
  unit,
  variant,
}: {
  error?: string;
  field: NutritionFieldName;
  label: string;
  onValueChange: (
    field: NutritionFieldName,
    event: ChangeEvent<HTMLInputElement>,
    onChange: (event: ChangeEvent<HTMLInputElement>) => void,
  ) => void;
  placeholder: string;
  registration: UseFormRegisterReturn<NutritionFieldName>;
  unit: "cal" | "g";
  variant: NutrientVariant;
}) {
  const errorId = `${field}-error`;

  return (
    <label className="block">
      <span
        className="text-[0.78rem] font-semibold sm:text-sm"
        style={{ color: nutrientPalette[variant].color }}
      >
        {label}
      </span>
      <span
        className={cn(
          "mt-1.5 flex min-h-11 w-full items-center gap-1.5 rounded-md border px-2 transition focus-within:ring-4 sm:mt-2 sm:min-h-12 sm:px-3",
          error
            ? "border-coral bg-coral/5 focus-within:border-coral focus-within:ring-coral/15"
            : "border-[var(--nutrient-input-border)] bg-[var(--nutrient-input-bg)] focus-within:border-[var(--nutrient-input-border-focus)] focus-within:ring-[var(--nutrient-input-ring)]",
        )}
        style={getNutrientInputStyleVariables(variant)}
      >
        <input
          {...registration}
          aria-describedby={error ? errorId : undefined}
          aria-invalid={Boolean(error)}
          className="min-w-0 flex-1 bg-transparent py-2 text-sm font-medium text-foreground outline-none placeholder:text-muted-foreground sm:py-2.5"
          inputMode="decimal"
          onChange={(event) => onValueChange(field, event, registration.onChange)}
          placeholder={placeholder}
          type="text"
        />
        <span className="shrink-0 text-[0.7rem] font-semibold text-muted-foreground">
          {unit}
        </span>
      </span>
      {error ? (
        <span className="mt-1.5 block text-xs text-coral sm:mt-2 sm:text-sm" id={errorId} role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}

function FieldError({
  children,
  message,
}: {
  children: ReactNode;
  message?: string;
}) {
  return (
    <div>
      {children}
      {message ? (
        <p className="mt-2 text-sm text-coral" role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}

function SubmitButton({
  children,
  disabled = false,
  pending = false,
}: {
  children: ReactNode;
  disabled?: boolean;
  pending?: boolean;
}) {
  return (
    <button
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-soft transition sm:min-h-12 sm:px-5 sm:py-3",
        "hover:bg-[#49C995] active:bg-[#38B982] disabled:cursor-not-allowed disabled:opacity-70",
      )}
      disabled={pending || disabled}
      type="submit"
    >
      <Save aria-hidden="true" className="h-4 w-4 sm:h-5 sm:w-5" />
      {pending ? "Saving..." : children}
    </button>
  );
}

function formatImagePreparationStage(stage: ImagePreparationStage) {
  if (stage === "reading") {
    return "Reading image...";
  }

  if (stage === "decoding") {
    return "Decoding image...";
  }

  if (stage === "resizing") {
    return "Resizing image...";
  }

  return "Preparing thumbnail...";
}

function validateNutritionField(
  errors: FoodMutationState["fieldErrors"],
  field: NutritionFieldName,
  value: FormDataEntryValue | null,
) {
  const error = getFoodNumberValidationError(value);

  if (error) {
    errors[field] = error;
  }
}

function removeFieldError(
  errors: FoodMutationState["fieldErrors"],
  field: FoodFieldErrorName,
) {
  const nextErrors = { ...errors };
  delete nextErrors[field];
  return nextErrors;
}
