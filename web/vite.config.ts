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
  // 多页入口：学习站 index.html、文档中心 notes.html，以及各模块专页。
  // 不写这一段，npm run build 只会产出 index.html，其余页面在生产包 404。
  build: {
    rollupOptions: {
      input: {
        main: "index.html",
        notes: "notes.html",
        career: "career.html",
        app: "app.html",
        purchase: "purchase.html",
        llm: "llm.html",
        mcp: "mcp.html",
        rag: "rag.html",
        opa: "opa.html",
      },
    },
  },
});
