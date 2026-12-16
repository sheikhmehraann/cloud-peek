import { Suspense } from "react";
import type { Metadata } from "next";
import { SearchClient } from "@/components/search/SearchClient";
import { GridSkeleton } from "@/components/ui/Skeleton";

export const metadata: Metadata = {
  title: "Search",
  description: "Search across every installed Cloud Peek provider.",
};

function SearchFallback() {
  return (
    <div className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)] pt-10 sm:pt-14">
      <div className="skeleton h-3 w-28 rounded" />
      <div className="skeleton mt-4 h-14 w-80 rounded-xl" />
      <div className="mt-12">
        <GridSkeleton count={12} />
      </div>
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<SearchFallback />}>
      <SearchClient />
    </Suspense>
  );
}
