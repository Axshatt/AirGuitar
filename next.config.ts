import type { NextConfig } from 'next';

const config: NextConfig = {
  // Keep local production builds separate from a running dev server; Vercel expects ".next".
  distDir: !process.env.VERCEL && process.env.NODE_ENV === 'production' ? '.next-prod' : '.next',
  experimental: { webpackBuildWorker: false }
};

export default config;
