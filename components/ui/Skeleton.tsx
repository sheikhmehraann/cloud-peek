import { cn } from "@/lib/cn";

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-lg", className)} aria-hidden="true" />;
}

export function RailSkeleton() {
  return (
    <section className="mt-11">
      <div className="mb-4 flex items-center justify-between px-[var(--page-gutter)]">
        <div>
          <Skeleton className="h-2.5 w-28" />
          <Skeleton className="mt-2.5 h-7 w-52" />
        </div>
        <Skeleton className="hidden h-8 w-20 rounded-full sm:block" />
      </div>
      <div className="flex gap-3.5 overflow-hidden px-[var(--page-gutter)]">
        {Array.from({ length: 7 }).map((_, index) => (
          <div key={index} className="w-[42vw] shrink-0 sm:w-[26vw] md:w-[20vw] lg:w-[172px]">
            <Skeleton className="aspect-[2/3] rounded-[0.7rem]" />
            <Skeleton className="mt-2.5 h-3.5 w-3/4" />
          </div>
        ))}
      </div>
    </section>
  );
}

export function GridSkeleton({ count = 12 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-3.5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index}>
          <Skeleton className="aspect-[2/3] rounded-[0.7rem]" />
          <Skeleton className="mt-2.5 h-3.5 w-3/4" />
          <Skeleton className="mt-2 h-2.5 w-1/2" />
        </div>
      ))}
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-8 md:flex-row md:items-end">
      <Skeleton className="aspect-[2/3] w-44 shrink-0 rounded-xl md:w-60" />
      <div className="flex-1 space-y-4">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-14 w-2/3" />
        <Skeleton className="h-3.5 w-1/3" />
        <Skeleton className="h-24 w-full max-w-2xl" />
        <Skeleton className="h-12 w-56 rounded-full" />
      </div>
    </div>
  );
}
