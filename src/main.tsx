import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/alegreya-sc/400.css";
import "@fontsource/alegreya-sc/700.css";
import "@fontsource/alegreya-sc/800.css";
import "@fontsource/alegreya/400.css";
import "@fontsource/alegreya/500.css";
import "@fontsource/alegreya/700.css";
import "@fontsource/alegreya/400-italic.css";
import "@fontsource/alegreya-sans/400.css";
import "@fontsource/alegreya-sans/500.css";
import "@fontsource/alegreya-sans/700.css";
import App from "./App";
import "./index.css";
import "./ui/phone.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
