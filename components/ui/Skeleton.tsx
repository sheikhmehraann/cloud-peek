import { cn } from "@/lib/cn";

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-xl", className)} aria-hidden="true" />;
}

export function RailSkeleton() {
  return (
    <section className="mt-10">
      <div className="mb-4 flex items-center justify-between px-4 sm:px-6 lg:px-10">
        <Skeleton className="h-6 w-44" />
        <Skeleton className="hidden h-4 w-20 sm:block" />
      </div>
      <div className="flex gap-3.5 overflow-hidden px-4 sm:px-6 lg:px-10">
        {Array.from({ length: 7 }).map((_, index) => (
          <div key={index} className="w-[42vw] shrink-0 sm:w-[28vw] md:w-[22vw] lg:w-[184px]">
            <Skeleton className="aspect-[2/3] rounded-2xl" />
            <Skeleton className="mt-2.5 h-4 w-3/4" />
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
          <Skeleton className="aspect-[2/3] rounded-2xl" />
          <Skeleton className="mt-2.5 h-4 w-3/4" />
          <Skeleton className="mt-2 h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-8 md:flex-row md:items-end">
      <Skeleton className="aspect-[2/3] w-44 shrink-0 rounded-2xl md:w-60" />
      <div className="flex-1 space-y-4">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-24 w-full max-w-2xl" />
        <Skeleton className="h-12 w-56 rounded-full" />
      </div>
    </div>
  );
}
