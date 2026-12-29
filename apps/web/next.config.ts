import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@classhub/shared', '@classhub/types', '@classhub/api'],
};

export default nextConfig;
