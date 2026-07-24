"use client";

import { useActionState } from "react";
import { Heart } from "lucide-react";
import { toggleFavoriteFoodAction } from "@/features/foods/actions";
import { initialFoodActionState } from "@/features/foods/types";
import { cn } from "@/lib/utils";

type FavoriteFoodButtonProps = {
  foodId: string;
  isFavorite: boolean;
};

export function FavoriteFoodButton({ foodId, isFavorite }: FavoriteFoodButtonProps) {
  const [state, action, isPending] = useActionState(
    toggleFavoriteFoodAction.bind(null, foodId, !isFavorite),
    initialFoodActionState,
  );
  const label = isFavorite ? "Remove from favorites" : "Add to favorites";

  return (
    <form action={action} className="relative">
      <button
        aria-label={label}
        className="flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface-soft hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        disabled={isPending}
        type="submit"
      >
        <Heart
          aria-hidden="true"
          className={cn("h-[1.125rem] w-[1.125rem]", isFavorite && "fill-primary text-primary")}
        />
      </button>
      {state.status === "error" && state.message ? (
        <p
          className="absolute right-0 top-12 z-10 w-56 rounded-md border border-coral/20 bg-card px-3 py-2 text-xs font-medium text-coral shadow-soft"
          role="alert"
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
