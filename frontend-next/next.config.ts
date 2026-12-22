import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendInternalUrl = (process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');

const nextConfig: NextConfig = {
  outputFileTracingRoot: __dirname,
  images: {
    unoptimized: true
  },
  async redirects() {
    return [
      { source: '/index.html', destination: '/', permanent: false },
      { source: '/admin-login.html', destination: '/admin/login', permanent: false },
      { source: '/admin.html', destination: '/admin', permanent: false },
      { source: '/perfil.html', destination: '/perfil', permanent: false },
      { source: '/login.html', destination: '/perfil', permanent: false },
      { source: '/checkout.html', destination: '/checkout', permanent: false },
      { source: '/pedidos.html', destination: '/pedidos', permanent: false },
      { source: '/locales.html', destination: '/locales', permanent: false },
      { source: '/contacto.html', destination: '/contacto', permanent: false },
      { source: '/faq.html', destination: '/faq', permanent: false }
    ];
  },
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${backendInternalUrl}/api/:path*`
      }
    ];
  }
};

export default nextConfig;
