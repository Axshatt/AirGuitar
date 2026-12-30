import type { NextConfig } from 'next';

const config: NextConfig = {
  // Keep production builds separate from a running development server.
  distDir: process.env.NODE_ENV === 'production' ? '.next-prod' : '.next',
  experimental: { webpackBuildWorker: false }
};

export default config;
