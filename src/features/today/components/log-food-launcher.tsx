"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { Plus } from "lucide-react";
import { FoodImage } from "@/components/foods/food-image";
import type { TodayFoodOption } from "@/features/today/types";
import { formatCalories } from "@/lib/format";
import { cn } from "@/lib/utils";

type LogFoodLauncherProps = {
  className?: string;
  initialFoods: TodayFoodOption[];
  selectedFoodId?: string | null;
};

type QuickFoodLauncherProps = {
  food: TodayFoodOption;
  initialFoods: TodayFoodOption[];
};

const LogFoodDialog = dynamic(
  () => import("@/features/today/components/log-food-dialog").then((mod) => mod.LogFoodDialog),
  { loading: () => null, ssr: false },
);

export function LogFoodLauncherButton({
  className,
  initialFoods,
  selectedFoodId = null,
}: LogFoodLauncherProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  return (
    <>
      <button
        className={cn(
          "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground shadow-soft transition hover:bg-[#49C995] active:bg-[#38B982] disabled:cursor-not-allowed disabled:opacity-70 sm:min-h-12 sm:gap-2 sm:px-5 sm:py-3",
          className,
        )}
        onClick={() => setIsDialogOpen(true)}
        type="button"
      >
        <Plus aria-hidden="true" className="h-5 w-5" />
        Add food
      </button>
      {isDialogOpen ? (
        <LogFoodDialog
          initialFoods={initialFoods}
          isOpen={isDialogOpen}
          onOpenChange={setIsDialogOpen}
          selectedFoodId={selectedFoodId}
        />
      ) : null}
    </>
  );
}

export function QuickFoodLauncherButton({
  food,
  initialFoods,
}: QuickFoodLauncherProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  return (
    <>
      <button
        className="flex min-w-0 items-center gap-2 rounded-md border border-border bg-card p-2 text-left text-xs shadow-sm transition hover:border-primary/70 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-20 sm:gap-3 sm:p-3 sm:text-sm"
        onClick={() => setIsDialogOpen(true)}
        type="button"
      >
        <span className="h-10 w-10 shrink-0 overflow-hidden rounded-md sm:h-12 sm:w-12">
          <FoodImage alt={`${food.name} image`} src={food.imageUrl} />
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 font-medium leading-4 text-card-foreground sm:block sm:truncate sm:leading-5">
            {food.name}
          </span>
          <span className="mt-0.5 block text-[0.68rem] leading-4 text-muted-foreground sm:mt-1 sm:text-xs">
            {formatCalories(food.calories_per_100g)} per 100 g
          </span>
        </span>
      </button>
      {isDialogOpen ? (
        <LogFoodDialog
          initialFoods={initialFoods}
          isOpen={isDialogOpen}
          onOpenChange={setIsDialogOpen}
          selectedFoodId={food.id}
        />
      ) : null}
    </>
  );
}
