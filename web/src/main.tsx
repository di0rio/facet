import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/app.css";
import "./state/actions"; // wires the chat hooks before the first event

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
