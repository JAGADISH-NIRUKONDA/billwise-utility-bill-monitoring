import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api/tariffs': loadEnv(mode, '.', 'VITE_').VITE_API_BASE_URL || 'http://localhost:4000',
      '/api/consumption': loadEnv(mode, '.', 'VITE_').VITE_API_BASE_URL || 'http://localhost:4000',
      '/api/alerts': loadEnv(mode, '.', 'VITE_').VITE_API_BASE_URL || 'http://localhost:4000',
      '/api/notifications': loadEnv(mode, '.', 'VITE_').VITE_API_BASE_URL || 'http://localhost:4000',
      '/api/reminders': loadEnv(mode, '.', 'VITE_').VITE_API_BASE_URL || 'http://localhost:4000',
      '/api/analytics': loadEnv(mode, '.', 'VITE_').VITE_API_BASE_URL || 'http://localhost:4000',
      '/api/budgets': loadEnv(mode, '.', 'VITE_').VITE_API_BASE_URL || 'http://localhost:4000',
      '/api/carbon': loadEnv(mode, '.', 'VITE_').VITE_API_BASE_URL || 'http://localhost:4000',
      '/api/meters': loadEnv(mode, '.', 'VITE_').VITE_API_BASE_URL || 'http://localhost:4000',
    },
  },
}));
