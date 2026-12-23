import { createFileRoute } from "@tanstack/react-router";

// The dashboard app is mounted once by the parent route in dashboard.tsx.
export const Route = createFileRoute("/dashboard/$")({ component: () => null });
