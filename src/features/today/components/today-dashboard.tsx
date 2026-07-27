import Link from "next/link";
import type { ReactNode } from "react";
import { ImagePlus } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { DailySummary } from "@/components/nutrition/daily-summary";
import { FoodLogItem } from "@/components/nutrition/food-log-item";
import { StreakCard } from "@/components/nutrition/streak-card";
import { IllustratedEmptyState } from "@/components/ui/illustrated-empty-state";
import {
  LogFoodLauncherButton,
  QuickFoodLauncherButton,
} from "@/features/today/components/log-food-launcher";
import type { TodayDashboardData } from "@/features/today/types";

type TodayDashboardProps = {
  data: TodayDashboardData;
};

export function TodayDashboard({ data }: TodayDashboardProps) {
  return (
    <div className="space-y-5 sm:space-y-7">
      <PageHeader
        compactMobile
        eyebrow={data.displayDate}
        eyebrowClassName="text-[#45B385]"
        title="Today’s plate, your progress."
        description="Log what you eat, see what’s adding up, and keep your rhythm going."
        action={<LogFoodLauncherButton initialFoods={data.foods} />}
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
              <LogFoodLauncherButton className="w-full sm:w-auto" initialFoods={data.foods} />
            </div>
          </>
        ) : (
          <IllustratedEmptyState
            mobileCompact
            action={
              <LogFoodLauncherButton initialFoods={data.foods} />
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
              <QuickFoodLauncherButton food={food} initialFoods={data.foods} key={food.id} />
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
