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
    <div className="mx-auto w-full max-w-[1500px] px-4 pt-16 sm:px-6 lg:px-10">
      <div className="mx-auto h-12 w-72 rounded-xl skeleton" />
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
