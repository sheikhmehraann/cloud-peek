import { Suspense } from "react";
import type { Metadata } from "next";
import { BrowseClient } from "@/components/browse/BrowseClient";
import { GridSkeleton } from "@/components/ui/Skeleton";

export const metadata: Metadata = {
  title: "Browse",
  description: "Page through every movie and series in the worldwide catalogue.",
};

export default function BrowsePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)] pt-10 sm:pt-14">
          <div className="skeleton h-3 w-28 rounded" />
          <div className="skeleton mt-4 h-14 w-80 rounded-xl" />
          <div className="mt-10">
            <GridSkeleton count={18} />
          </div>
        </div>
      }
    >
      <BrowseClient />
    </Suspense>
  );
}
