import type { Metadata } from "next";
import { SettingsClient } from "@/components/settings/SettingsClient";

export const metadata: Metadata = {
  title: "Settings",
  description: "Cloud Peek deployment status, local profile controls and health checks.",
};

export default function SettingsPage() {
  return <SettingsClient />;
}
