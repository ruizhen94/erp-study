import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 前端跑在 5173，后端跑在 8000。
// 用代理转发 /api → 后端，浏览器同源，不需要后端加 CORS。
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
