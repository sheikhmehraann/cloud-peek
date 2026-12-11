import type { Metadata } from "next";
import { ProvidersClient } from "@/components/providers/ProvidersClient";

export const metadata: Metadata = {
  title: "Providers & plugins",
  description: "Manage Cloud Peek providers, sandboxed web plugins and repositories.",
};

export default function ProvidersPage() {
  return <ProvidersClient />;
}
