import { useInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2, Wrench } from "lucide-react";
import { useState } from "react";

import { CareLinkForm } from "@/components/care/CareLinkForm";
import { CareRepairCard } from "@/components/care/CareRepairCard";
import { CareSignInPrompt } from "@/components/care/CareSignInPrompt";
import { CareSkeleton } from "@/components/care/CareSkeleton";
import { CareUnavailable } from "@/components/care/CareUnavailable";
import { careErrorText } from "@/components/care/careErrorText";
import { useCareCopy } from "@/components/care/useCareCopy";
import { useCareEntries } from "@/components/care/useCareEntries";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { StoreLayout } from "@/components/StoreLayout";
import { Button } from "@/components/ui/button";
import { listMyCareRepairs } from "@/lib/care/api";
import type { CareCopyKey } from "@/lib/care/copy";
import {
  CARE_REPAIR_FILTERS,
  type CareRepairCounts,
  type CareRepairFilter,
} from "@/lib/care/types";
import { STORE_NAME } from "@/lib/storeConfig";

export const Route = createFileRoute("/my-repairs")({
  head: () => ({
    meta: [
      { title: `My repairs — ${STORE_NAME}` },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: MyRepairsPage,
});

const COUNT_KEY: Record<CareRepairFilter, keyof CareRepairCounts> = {
  all: "total",
  active: "active",
  awaiting_approval: "awaiting_approval",
  ready_for_pickup: "ready_for_pickup",
  completed: "completed",
};

function MyRepairsPage() {
  const entries = useCareEntries();
  const { loading } = useCustomerAuth();
  let content;
  if (!entries.ready || loading) content = <CareSkeleton />;
  else if (!entries.portalOn) content = <CareUnavailable />;
  else if (!entries.signedIn) content = <CareSignInPrompt />;
  else content = <MyRepairs requestsOn={entries.requestsOn} />;
  return <StoreLayout>{content}</StoreLayout>;
}

function MyRepairs({ requestsOn }: { requestsOn: boolean }) {
  const { copy } = useCareCopy();
  const [filter, setFilter] = useState<CareRepairFilter>("all");
  const list = useInfiniteQuery({
    queryKey: ["care-repairs", "list", filter],
    initialPageParam: 0,
    retry: 0,
    queryFn: ({ pageParam }) => listMyCareRepairs(filter, pageParam),
    getNextPageParam: (last, pages) => {
      const total = last.summary?.[COUNT_KEY[filter]] ?? 0;
      const loaded = pages.reduce((sum, page) => sum + page.rows.length, 0);
      return last.rows.length >= last.pageSize && loaded < total ? pages.length : undefined;
    },
  });
  const summary = list.data?.pages[0]?.summary ?? null;
  const rows = list.data?.pages.flatMap((page) => page.rows) ?? [];

  return (
    <div className="store-page-shell mx-auto max-w-3xl px-4 py-8 sm:py-12">
      <h1 className="store-page-title text-2xl font-semibold tracking-tight">{copy["mine.title"]}</h1>

      <div
        className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]"
        role="toolbar"
        aria-label={copy["mine.title"]}
      >
        {CARE_REPAIR_FILTERS.map((item) => {
          const count = summary ? summary[COUNT_KEY[item]] : null;
          const selected = item === filter;
          return (
            <button
              key={item}
              type="button"
              aria-pressed={selected}
              onClick={() => setFilter(item)}
              className={`flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                selected
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card hover:border-foreground/30"
              }`}
            >
              {copy[`mine.filter.${item}` as CareCopyKey] as string}
              {count !== null ? <span className="tabular-nums opacity-70">{count}</span> : null}
            </button>
          );
        })}
      </div>

      <div className="mt-5 grid gap-3" aria-busy={list.isPending}>
        {list.isPending ? (
          [0, 1, 2].map((index) => (
            <div
              key={index}
              className="h-24 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"
            />
          ))
        ) : list.isError ? (
          <div className="rounded-xl border border-border p-5">
            <p role="alert" className="text-sm text-destructive">
              {careErrorText(copy, list.error, copy["mine.loadFailed"])}
            </p>
            <Button
              type="button"
              variant="outline"
              className="mt-3 h-10"
              onClick={() => void list.refetch()}
            >
              {copy["error.retry"]}
            </Button>
          </div>
        ) : rows.length ? (
          <>
            {rows.map((repair) => (
              <CareRepairCard key={repair.reference} repair={repair} />
            ))}
            {list.hasNextPage ? (
              <Button
                type="button"
                variant="outline"
                className="h-11 justify-self-center"
                disabled={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                {list.isFetchingNextPage ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                {copy["mine.loadMore"]}
              </Button>
            ) : null}
          </>
        ) : (
          <div className="flex flex-col items-center rounded-xl border border-dashed border-border px-5 py-10 text-center">
            <Wrench
              className="h-8 w-8 text-muted-foreground/50"
              aria-hidden="true"
              strokeWidth={1.6}
            />
            <p className="mt-3 font-medium">{copy["mine.empty"]}</p>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">{copy["mine.emptyBody"]}</p>
            {requestsOn ? (
              <Button asChild className="mt-4 h-11">
                <Link to="/repairs/new">{copy["hub.requestAction"]}</Link>
              </Button>
            ) : null}
          </div>
        )}
      </div>

      <div className="mt-8">
        <CareLinkForm />
      </div>
    </div>
  );
}
