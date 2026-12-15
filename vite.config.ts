import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Base path for the built assets.
// - GitHub Pages project sites are served at https://<user>.github.io/<repo>/, so the deploy workflow
//   (.github/workflows/deploy.yml) builds with VITE_BASE=/<repo>/.
// - Default "./" uses relative asset URLs, so `vite`, `vite preview` and any folder on any host work too.
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE || "./",
});
