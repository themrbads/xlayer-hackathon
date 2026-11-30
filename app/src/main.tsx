import { createRoot } from "react-dom/client";
import App from "./App";

try { const t = localStorage.getItem("lk-theme"); if (t) document.documentElement.dataset.theme = t; } catch { /* private mode */ }
createRoot(document.getElementById("root")!).render(<App />);
