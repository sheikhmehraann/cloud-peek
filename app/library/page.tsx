import type { Metadata } from "next";
import { LibraryClient } from "@/components/library/LibraryClient";

export const metadata: Metadata = {
  title: "Library",
  description: "Your watch history, favourites and continue watching list.",
};

export default function LibraryPage() {
  return <LibraryClient />;
}
