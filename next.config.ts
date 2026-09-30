import type { NextConfig } from "next";

/**
 * Both warehouses are in Florida, so the app keeps East Coast time. Vercel runs
 * in UTC; without this, "today" would start at 8pm the evening before.
 */
process.env.TZ = process.env.TZ || "America/New_York";

const nextConfig: NextConfig = {};

export default nextConfig;
