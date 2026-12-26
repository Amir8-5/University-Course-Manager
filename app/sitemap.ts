import type { MetadataRoute } from "next";
import { listSitemapEntries } from "@/lib/library/store";

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || "https://university-course-manager.vercel.app";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries = await listSitemapEntries().catch(() => []);
  return [
    {
      url: `${BASE_URL}/library`,
      changeFrequency: "daily",
      priority: 0.8,
    },
    ...entries.map((entry) => ({
      url: `${BASE_URL}/library/${entry.university}/${entry.codePrefix.toLowerCase()}`,
      lastModified: entry.lastModified ? new Date(entry.lastModified) : undefined,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];
}
