import type { NextConfig } from "next";

/**
 * Both warehouses are in Florida, so the app keeps East Coast time. Vercel runs
 * in UTC; without this, "today" would start at 8pm the evening before.
 */
process.env.TZ = process.env.TZ || "America/New_York";

// `next dev` would otherwise append its own block to AGENTS.md on every start.
const nextConfig: NextConfig = { agentRules: false };

export default nextConfig;
