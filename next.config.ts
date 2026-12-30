import type { NextConfig } from 'next';

const config: NextConfig = {
  // Keep dev, local builds, and Vercel builds from overwriting each other's chunks.
  distDir: process.env.VERCEL ? '.next' : process.env.NODE_ENV === 'production' ? '.next-prod' : '.next-dev',
  experimental: { webpackBuildWorker: false }
};

export default config;
