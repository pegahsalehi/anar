"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ImagePlus, Plus } from "lucide-react";
import { FoodImage } from "@/components/foods/food-image";
import { PageHeader } from "@/components/layout/page-header";
import { DailySummary } from "@/components/nutrition/daily-summary";
import { FoodLogItem } from "@/components/nutrition/food-log-item";
import { StreakCard } from "@/components/nutrition/streak-card";
import { IllustratedEmptyState } from "@/components/ui/illustrated-empty-state";
import type { TodayDashboardData } from "@/features/today/types";
import { formatCalories } from "@/lib/format";
import { cn } from "@/lib/utils";

type TodayDashboardProps = {
  data: TodayDashboardData;
};

const LogFoodDialog = dynamic(
  () => import("@/features/today/components/log-food-dialog").then((mod) => mod.LogFoodDialog),
  { loading: () => null, ssr: false },
);

export function TodayDashboard({ data }: TodayDashboardProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedFoodId, setSelectedFoodId] = useState<string | null>(null);

  function openLogDialog(foodId?: string) {
    setSelectedFoodId(foodId ?? data.foods[0]?.id ?? null);
    setIsDialogOpen(true);
  }

  return (
    <div className="space-y-5 sm:space-y-7">
      <PageHeader
        compactMobile
        eyebrow={data.displayDate}
        eyebrowClassName="text-[#45B385]"
        title="Today’s plate, your progress."
        description="Log what you eat, see what’s adding up, and keep your rhythm going."
        action={
          <AddFoodButton onClick={() => openLogDialog()} />
        }
      />

      {data.error ? (
        <p className="rounded-md border border-coral/25 bg-coral/10 px-4 py-3 text-sm text-coral" role="alert">
          {data.error}
        </p>
      ) : null}

      <div className="space-y-4 sm:space-y-5">
        <StreakCard {...data.streak} />
        <section aria-labelledby="today-nutrition-title" className="space-y-2.5 pt-1 sm:space-y-3 sm:pt-2">
          <SectionHeading id="today-nutrition-title">Today&rsquo;s nutrition</SectionHeading>
          <DailySummary progress={data.progress} />
        </section>
      </div>

      <section className="space-y-2.5 pt-1 sm:space-y-3 sm:pt-2">
        <div className="flex items-center justify-between gap-4">
          <SectionHeading>Today&rsquo;s foods</SectionHeading>
          <span className="text-sm text-muted-foreground">
            {data.logs.length} {data.logs.length === 1 ? "entry" : "entries"}
          </span>
        </div>
        {data.logs.length > 0 ? (
          <>
            <div className="grid gap-2.5 sm:gap-3">
              {data.logs.map((log) => (
                <FoodLogItem key={log.id} log={log} />
              ))}
            </div>
            <div className="flex justify-end">
              <AddFoodButton className="w-full sm:w-auto" onClick={() => openLogDialog()} />
            </div>
          </>
        ) : (
          <IllustratedEmptyState
            mobileCompact
            action={
              <AddFoodButton onClick={() => openLogDialog()} />
            }
            title="Nothing logged yet"
            description="Add the first food for today and your totals will update here."
            illustrationSrc="/images/empty-states/healthy-food-bowl.png"
          />
        )}
      </section>

      <section className="space-y-2.5 pt-1 sm:space-y-3 sm:pt-2">
        <div className="flex items-center justify-between gap-4">
          <SectionHeading>Quick access</SectionHeading>
          <Link className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href="/foods">
            Manage library
          </Link>
        </div>
        {data.quickFoods.length > 0 ? (
          <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
            {data.quickFoods.map((food) => (
              <button
                className="flex min-w-0 items-center gap-2 rounded-md border border-border bg-card p-2 text-left text-xs shadow-sm transition hover:border-primary/70 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-20 sm:gap-3 sm:p-3 sm:text-sm"
                key={food.id}
                onClick={() => openLogDialog(food.id)}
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
            ))}
          </div>
        ) : (
          <IllustratedEmptyState
            mobileCompact
            action={
              <Link
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground shadow-soft transition hover:bg-[#49C995] active:bg-[#38B982] sm:min-h-12 sm:gap-2 sm:px-5 sm:py-3 sm:text-base"
                href="/foods/new"
              >
                <ImagePlus aria-hidden="true" className="h-5 w-5" />
                Create food
              </Link>
            }
            title="Your library is empty"
            description="Create reusable foods first, then log them here by grams."
            illustrationSrc="/images/empty-states/nutrition-book.png"
          />
        )}
      </section>

      <LogFoodDialog
        foodCount={data.foodCount}
        initialFoods={data.foods}
        isOpen={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        selectedFoodId={selectedFoodId}
      />
    </div>
  );
}

function SectionHeading({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2
      className="flex items-center gap-2 text-base font-semibold leading-tight text-foreground sm:text-lg"
      id={id}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
      <span>{children}</span>
    </h2>
  );
}

function AddFoodButton({
  className,
  onClick,
}: {
  className?: string;
  onClick: () => void;
}) {
  return (
    <button
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground shadow-soft transition hover:bg-[#49C995] active:bg-[#38B982] disabled:cursor-not-allowed disabled:opacity-70 sm:min-h-12 sm:gap-2 sm:px-5 sm:py-3",
        className,
      )}
      onClick={onClick}
      type="button"
    >
      <Plus aria-hidden="true" className="h-5 w-5" />
      Add food
    </button>
  );
}
