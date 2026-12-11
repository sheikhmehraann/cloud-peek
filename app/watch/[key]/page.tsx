import { Suspense } from "react";
import type { Metadata } from "next";
import { WatchClient } from "@/components/watch/WatchClient";

export const metadata: Metadata = {
  title: "Watch",
};

function WatchFallback() {
  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-20 pt-6 sm:px-6 lg:px-10">
      <div className="skeleton h-5 w-28 rounded" />
      <div className="skeleton mt-5 aspect-video w-full rounded-2xl" />
    </div>
  );
}

export default async function WatchPage({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;
  let mediaKey = key;
  try {
    mediaKey = decodeURIComponent(key);
  } catch {
    mediaKey = key;
  }
  return (
    <Suspense fallback={<WatchFallback />}>
      <WatchClient mediaKey={mediaKey} />
    </Suspense>
  );
}
