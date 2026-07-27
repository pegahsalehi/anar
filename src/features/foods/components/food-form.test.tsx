import userEvent from "@testing-library/user-event";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FoodForm } from "@/features/foods/components/food-form";
import { prepareFoodImageForUpload } from "@/features/foods/image-processing";
import type { FoodRow } from "@/features/foods/types";
import { DEFAULT_FOOD_IMAGE_SRC } from "@/lib/food-image";

vi.mock("@/features/foods/image-processing", () => ({
  acceptedFoodImageInputTypes: ["image/jpeg", "image/png", "image/webp", "image/avif"],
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
      "image/jpeg,image/png,image/webp,image/avif",
    );
    expect(screen.getByText(/JPEG, PNG, WebP, or AVIF/)).toBeInTheDocument();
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
      file: imageFile,
      thumbnailFile: thumbnailFile(),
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
          "HEIC images are not supported yet. Please convert this image to JPEG, PNG, or WebP and try again.",
      });
    const { container } = render(<FoodForm action={vi.fn()} submitLabel="Save food" />);
    const upload = container.querySelector('input[type="file"]') as HTMLInputElement;

    await user.upload(upload, new File(["avif"], "food.avif", { type: "image/avif" }));
    expect(
      await screen.findByText(/This AVIF image cannot be processed by this browser/),
    ).toBeInTheDocument();

    await user.upload(upload, new File(["heic"], "food.heic", { type: "application/octet-stream" }));
    expect(await screen.findByText(/HEIC images are not supported yet/)).toBeInTheDocument();
  });

  it("blocks submission while image preparation is still running", async () => {
    const user = userEvent.setup();
    let resolvePreparation: (value: {
      ok: true;
      file: File;
      thumbnailFile: File;
      wasCompressed: boolean;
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

    expect(await screen.findByText("Preparing image...")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save food" })).toBeDisabled();

    resolvePreparation({ ok: true, file: imageFile, thumbnailFile: thumbnailFile(), wasCompressed: false });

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
        file: validImage,
        thumbnailFile: thumbnailFile(),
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

function thumbnailFile() {
  return new File(["thumb"], "food-thumb.webp", { type: "image/webp" });
}
