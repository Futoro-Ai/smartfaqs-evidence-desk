import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "SciFact retrieval benchmark | SmartFAQs Evidence Desk",
  description: "Evidence Desk's SciFact retrieval results, ranking pipeline, and offline replay instructions.",
};

export default function BenchmarksLayout({ children }: LayoutProps<"/benchmarks">) {
  return children;
}
