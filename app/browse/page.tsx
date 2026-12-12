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
        <div className="mx-auto w-full max-w-[1500px] px-4 pt-16 sm:px-6 lg:px-10">
          <div className="h-12 w-80 rounded-xl skeleton" />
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
