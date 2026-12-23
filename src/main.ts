import "./styles.css";
import { ChoirApp } from "./ui/App.ts";

const root = document.getElementById("app");
if (root) {
  const app = new ChoirApp(root);
  app.init();
}
