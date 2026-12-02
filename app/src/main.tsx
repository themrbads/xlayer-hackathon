import { createRoot } from "react-dom/client";
import App from "./App";

// dark is the app's look; light only when the person chose it (the inline script in app/index.html does this before paint too)
try { document.documentElement.dataset.theme = localStorage.getItem("lk-theme") === "light" ? "light" : "dark"; } catch { document.documentElement.dataset.theme = "dark"; }
createRoot(document.getElementById("root")!).render(<App />);
