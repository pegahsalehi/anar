import userEvent from "@testing-library/user-event";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FoodForm } from "@/features/foods/components/food-form";
import { prepareFoodImageForUpload } from "@/features/foods/image-processing";
import type { FoodMutationState, FoodRow } from "@/features/foods/types";
import { DEFAULT_FOOD_IMAGE_SRC } from "@/lib/food-image";

vi.mock("@/features/foods/image-processing", () => ({
  acceptedFoodImageInputTypes: [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/avif",
    "image/heic",
    "image/heif",
    ".heic",
    ".heif",
  ],
  formatFoodImageFileSize: (size: number) => `${size} B`,
  prepareFoodImageForUpload: vi.fn(),
}));

const prepareFoodImageForUploadMock = vi.mocked(prepareFoodImageForUpload);

describe("FoodForm image preview", () => {
  beforeEach(() => {
    prepareFoodImageForUploadMock.mockReset();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:food-preview"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
  });

  it("shows the shared fallback image when no image is selected", () => {
    const { container } = render(<FoodForm action={vi.fn()} submitLabel="Save food" />);

    expect(screen.getByAltText("Create food preview")).toHaveAttribute(
      "src",
      DEFAULT_FOOD_IMAGE_SRC,
    );
    expect(screen.getByText("Choose image")).toBeInTheDocument();
    expect(container.querySelector('input[type="file"]')).toHaveAttribute(
      "accept",
      "image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,.heic,.heif",
    );
    expect(screen.getByText(/JPEG, PNG, WebP, AVIF, HEIC, or HEIF/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove image" })).not.toBeInTheDocument();

    const formData = new FormData(container.querySelector("form") ?? undefined);
    expect(formData.get("imageAction")).toBe("keep");
    expect(Array.from(formData.values())).not.toContain(DEFAULT_FOOD_IMAGE_SRC);
  });

  it("replaces the fallback with a local preview when an image is selected", async () => {
    const user = userEvent.setup();
    const imageFile = new File(["image"], "walnuts.png", { type: "image/png" });
    prepareFoodImageForUploadMock.mockResolvedValue({
      ok: true,
      ...preparedImageResult(imageFile, thumbnailFile()),
      wasCompressed: false,
    });
    const { container } = render(<FoodForm action={vi.fn()} submitLabel="Save food" />);
    const upload = container.querySelector('input[type="file"]') as HTMLInputElement;

    await user.upload(upload, imageFile);

    await waitFor(() => {
      expect(screen.getByAltText("Create food preview")).toHaveAttribute(
        "src",
        "blob:food-preview",
      );
    });
    expect(new FormData(container.querySelector("form") ?? undefined).get("imageAction")).toBe(
      "replace",
    );
  });

  it("returns to the fallback when an uploaded image is removed", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <FoodForm
        action={vi.fn()}
        food={food()}
        imageUrl="/signed/existing-food.webp"
        submitLabel="Save food"
      />,
    );

    expect(screen.getByAltText("Edit food preview")).toHaveAttribute(
      "src",
      "/signed/existing-food.webp",
    );

    await user.click(screen.getByRole("button", { name: "Remove image" }));

    expect(screen.getByAltText("Edit food preview")).toHaveAttribute(
      "src",
      DEFAULT_FOOD_IMAGE_SRC,
    );
    expect(new FormData(container.querySelector("form") ?? undefined).get("imageAction")).toBe(
      "remove",
    );
    expect(Array.from(new FormData(container.querySelector("form") ?? undefined).values())).not.toContain(
      DEFAULT_FOOD_IMAGE_SRC,
    );
  });

  it("shows specific image errors without clearing entered nutrition values", async () => {
    const user = userEvent.setup();
    const imageFile = new File(["not-image"], "download.jpg", { type: "image/jpeg" });
    prepareFoodImageForUploadMock.mockResolvedValue({
      ok: false,
      error: "This file is not a valid image or is corrupted. Please choose another file.",
    });
    const { container } = render(<FoodForm action={vi.fn()} submitLabel="Save food" />);

    await user.type(screen.getByLabelText("Food name"), "Walnuts");
    await user.type(
      container.querySelector('input[name="caloriesPer100g"]') as HTMLInputElement,
      "654",
    );
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, imageFile);

    expect(
      await screen.findByText("This file is not a valid image or is corrupted. Please choose another file."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Food name")).toHaveValue("Walnuts");
    expect(container.querySelector('input[name="caloriesPer100g"]')).toHaveValue("654");
    expect(screen.getByAltText("Create food preview")).toHaveAttribute("src", DEFAULT_FOOD_IMAGE_SRC);
  });

  it("surfaces AVIF and HEIC-specific preparation failures", async () => {
    const user = userEvent.setup({ applyAccept: false });
    prepareFoodImageForUploadMock
      .mockResolvedValueOnce({
        ok: false,
        error:
          "This AVIF image cannot be processed by this browser. Please save it as JPEG, PNG, or WebP and try again.",
      })
      .mockResolvedValueOnce({
        ok: false,
        error:
          "This HEIC/HEIF image cannot be processed by this browser. If possible, choose a JPEG version or convert it to JPEG, PNG, or WebP and try again.",
      });
    const { container } = render(<FoodForm action={vi.fn()} submitLabel="Save food" />);
    const upload = container.querySelector('input[type="file"]') as HTMLInputElement;

    await user.upload(upload, new File(["avif"], "food.avif", { type: "image/avif" }));
    expect(
      await screen.findByText(/This AVIF image cannot be processed by this browser/),
    ).toBeInTheDocument();

    await user.upload(upload, new File(["heic"], "food.heic", { type: "application/octet-stream" }));
    expect(await screen.findByText(/This HEIC\/HEIF image cannot be processed/)).toBeInTheDocument();
  });

  it("blocks submission while image preparation is still running", async () => {
    const user = userEvent.setup();
    let resolvePreparation: (value: {
      ok: true;
      original: File;
      thumbnail: File;
      wasCompressed: boolean;
      metrics: {
        originalBytes: number;
        thumbnailBytes: number;
        sourceWidth: number;
        sourceHeight: number;
        outputWidth: number;
        outputHeight: number;
        encodeAttempts: number;
      };
    }) => void =
      () => {};
    const imageFile = new File(["image"], "walnuts.png", { type: "image/png" });
    prepareFoodImageForUploadMock.mockReturnValue(
      new Promise((resolve) => {
        resolvePreparation = resolve;
      }),
    );
    const { container } = render(<FoodForm action={vi.fn()} submitLabel="Save food" />);

    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, imageFile);

    expect(await screen.findByText("Reading image...")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save food" })).toBeDisabled();

    resolvePreparation({ ok: true, ...preparedImageResult(imageFile, thumbnailFile()), wasCompressed: false });

    await waitFor(() => expect(screen.getByRole("button", { name: "Save food" })).toBeEnabled());
  });

  it("allows selecting a valid image after a failed image selection", async () => {
    const user = userEvent.setup();
    const validImage = new File(["webp"], "valid.webp", { type: "image/webp" });
    prepareFoodImageForUploadMock
      .mockResolvedValueOnce({
        ok: false,
        error: "This file is not a valid image or is corrupted. Please choose another file.",
      })
      .mockResolvedValueOnce({
        ok: true,
        ...preparedImageResult(validImage, thumbnailFile()),
        wasCompressed: false,
      });
    const { container } = render(<FoodForm action={vi.fn()} submitLabel="Save food" />);
    const upload = container.querySelector('input[type="file"]') as HTMLInputElement;

    await user.upload(upload, new File(["bad"], "bad.jpg", { type: "image/jpeg" }));
    expect(
      await screen.findByText("This file is not a valid image or is corrupted. Please choose another file."),
    ).toBeInTheDocument();

    await user.upload(upload, validImage);

    await waitFor(() => {
      expect(screen.getByAltText("Create food preview")).toHaveAttribute("src", "blob:food-preview");
    });
    expect(screen.queryByText(/not a valid image/)).not.toBeInTheDocument();
    expect(prepareFoodImageForUploadMock).toHaveBeenCalledTimes(2);
  });

  it("submits prepared original and thumbnail files when DataTransfer is unavailable", async () => {
    const user = userEvent.setup();
    const originalDataTransfer = globalThis.DataTransfer;
    Object.defineProperty(globalThis, "DataTransfer", {
      configurable: true,
      value: undefined,
    });
    const rawCameraFile = new File(["raw-camera-image"], "camera.jpg", { type: "image/jpeg" });
    const preparedOriginal = new File(["prepared-original"], "camera.webp", { type: "image/webp" });
    const preparedThumbnail = thumbnailFile();
    const action = foodFormActionMock();
    prepareFoodImageForUploadMock.mockResolvedValue({
      ok: true,
      ...preparedImageResult(preparedOriginal, preparedThumbnail),
      wasCompressed: true,
    });
    const { container } = render(<FoodForm action={action} submitLabel="Save food" />);

    await fillValidFoodForm(user, container);
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [rawCameraFile] },
    });
    await screen.findByText(/Ready to upload/);
    await user.click(screen.getByRole("button", { name: "Save food" }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    const submittedFormData = action.mock.calls[0][1] as FormData;
    expect(submittedFormData.get("image")).toBe(preparedOriginal);
    expect(submittedFormData.get("thumbnail")).toBe(preparedThumbnail);
    expect(submittedFormData.get("image")).not.toBe(rawCameraFile);

    if (originalDataTransfer) {
      Object.defineProperty(globalThis, "DataTransfer", {
        configurable: true,
        value: originalDataTransfer,
      });
    } else {
      Reflect.deleteProperty(globalThis, "DataTransfer");
    }
  });

  it("submits the latest prepared files after selecting a replacement image", async () => {
    const user = userEvent.setup();
    const firstPreparedOriginal = new File(["first"], "first.webp", { type: "image/webp" });
    const firstPreparedThumbnail = thumbnailFile("first-thumb.webp");
    const secondPreparedOriginal = new File(["second"], "second.webp", { type: "image/webp" });
    const secondPreparedThumbnail = thumbnailFile("second-thumb.webp");
    const action = foodFormActionMock();
    prepareFoodImageForUploadMock
      .mockResolvedValueOnce({
        ok: true,
        ...preparedImageResult(firstPreparedOriginal, firstPreparedThumbnail),
        wasCompressed: true,
      })
      .mockResolvedValueOnce({
        ok: true,
        ...preparedImageResult(secondPreparedOriginal, secondPreparedThumbnail),
        wasCompressed: true,
      });
    const { container } = render(<FoodForm action={action} submitLabel="Save food" />);
    const upload = container.querySelector('input[type="file"]') as HTMLInputElement;

    await fillValidFoodForm(user, container);
    await user.upload(upload, new File(["raw-first"], "first.jpg", { type: "image/jpeg" }));
    await screen.findByText(/Ready to upload/);
    await user.upload(upload, new File(["raw-second"], "second.jpg", { type: "image/jpeg" }));
    await screen.findByText("Resized preview - Final size: 6 B. Thumbnail: 5 B. Ready to upload.");
    await user.click(screen.getByRole("button", { name: "Save food" }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    const submittedFormData = action.mock.calls[0][1] as FormData;
    expect(submittedFormData.get("image")).toBe(secondPreparedOriginal);
    expect(submittedFormData.get("thumbnail")).toBe(secondPreparedThumbnail);
    expect(submittedFormData.get("image")).not.toBe(firstPreparedOriginal);
  });

  it("removing an image clears prepared files before submitting", async () => {
    const user = userEvent.setup();
    const preparedOriginal = new File(["image"], "replacement.webp", { type: "image/webp" });
    const preparedThumbnail = thumbnailFile();
    const action = foodFormActionMock();
    prepareFoodImageForUploadMock.mockResolvedValue({
      ok: true,
      ...preparedImageResult(preparedOriginal, preparedThumbnail),
      wasCompressed: true,
    });
    const { container } = render(
      <FoodForm
        action={action}
        food={food()}
        imageUrl="/signed/existing-food.webp"
        submitLabel="Save food"
      />,
    );

    await user.upload(
      container.querySelector('input[type="file"]') as HTMLInputElement,
      new File(["raw"], "replacement.jpg", { type: "image/jpeg" }),
    );
    await screen.findByText(/Ready to upload/);
    await user.click(screen.getByRole("button", { name: "Remove image" }));
    await user.click(screen.getByRole("button", { name: "Save food" }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    const submittedFormData = action.mock.calls[0][1] as FormData;
    expect(submittedFormData.get("imageAction")).toBe("remove");
    expect(submittedFormData.get("image")).toBeNull();
    expect(submittedFormData.get("thumbnail")).toBeNull();
  });

  it("preserves entered values and prepared image after a transient save failure", async () => {
    const user = userEvent.setup();
    const preparedOriginal = new File(["image"], "walnuts.webp", { type: "image/webp" });
    const action = foodFormActionMock({
      status: "error",
      message: "Original image upload failed. Please try again.",
      fieldErrors: {},
    });
    prepareFoodImageForUploadMock.mockResolvedValue({
      ok: true,
      ...preparedImageResult(preparedOriginal, thumbnailFile()),
      wasCompressed: true,
    });
    const { container } = render(<FoodForm action={action} submitLabel="Save food" />);

    await fillValidFoodForm(user, container);
    await user.upload(
      container.querySelector('input[type="file"]') as HTMLInputElement,
      new File(["raw"], "walnuts.jpg", { type: "image/jpeg" }),
    );
    await screen.findByText(/Ready to upload/);
    await user.click(screen.getByRole("button", { name: "Save food" }));

    expect(await screen.findByText("Original image upload failed. Please try again.")).toBeInTheDocument();
    expect(screen.getByLabelText("Food name")).toHaveValue("Walnuts");
    expect(screen.getByAltText("Create food preview")).toHaveAttribute("src", "blob:food-preview");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Save food" })).toBeEnabled();
    });
  });

  it("locks the save button immediately to prevent duplicate submissions", async () => {
    const user = userEvent.setup();
    const action = vi.fn(
      (_previousState: FoodMutationState, _formData: FormData) =>
        new Promise<FoodMutationState>(() => {
          // Keep the action pending so duplicate clicks exercise the local lock.
        }),
    );
    prepareFoodImageForUploadMock.mockResolvedValue({
      ok: true,
      ...preparedImageResult(new File(["image"], "walnuts.webp", { type: "image/webp" }), thumbnailFile()),
      wasCompressed: true,
    });
    const { container } = render(<FoodForm action={action} submitLabel="Save food" />);

    await fillValidFoodForm(user, container);
    await user.upload(
      container.querySelector('input[type="file"]') as HTMLInputElement,
      new File(["raw"], "walnuts.jpg", { type: "image/jpeg" }),
    );
    await screen.findByText(/Ready to upload/);
    await user.click(screen.getByRole("button", { name: "Save food" }));
    await user.click(screen.getByRole("button", { name: "Saving..." }));

    expect(action).toHaveBeenCalledTimes(1);
  });

});

function food(): FoodRow {
  return {
    id: "food-1",
    user_id: "user-1",
    name: "Feta cheese Coop",
    image_path: "user-1/feta.webp",
    thumbnail_path: "user-1/thumbs/feta.webp",
    calories_per_100g: 260,
    protein_per_100g: 14,
    carbohydrates_per_100g: 2,
    fat_per_100g: 21,
    notes: null,
    is_favorite: false,
    deleted_at: null,
    created_at: "2026-07-22T08:00:00.000Z",
    updated_at: "2026-07-22T08:00:00.000Z",
  };
}

async function fillValidFoodForm(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement,
) {
  await user.type(screen.getByLabelText("Food name"), "Walnuts");
  await user.type(container.querySelector('input[name="caloriesPer100g"]') as HTMLInputElement, "654");
  await user.type(container.querySelector('input[name="proteinPer100g"]') as HTMLInputElement, "15.2");
  await user.type(
    container.querySelector('input[name="carbohydratesPer100g"]') as HTMLInputElement,
    "13.7",
  );
  await user.type(container.querySelector('input[name="fatPer100g"]') as HTMLInputElement, "65.2");
}

function foodFormActionMock(result: FoodMutationState = foodMutationState()) {
  return vi.fn(async (_previousState: FoodMutationState, _formData: FormData) => result);
}

function foodMutationState(): FoodMutationState {
  return {
    status: "idle" as const,
    message: null,
    fieldErrors: {},
  };
}

function preparedImageResult(original: File, thumbnail: File) {
  return {
    original,
    thumbnail,
    metrics: {
      originalBytes: original.size,
      thumbnailBytes: thumbnail.size,
      sourceWidth: 1600,
      sourceHeight: 1200,
      outputWidth: 1600,
      outputHeight: 1200,
      encodeAttempts: 1,
    },
  };
}

function thumbnailFile(name = "food-thumb.webp") {
  return new File(["thumb"], name, { type: "image/webp" });
}
