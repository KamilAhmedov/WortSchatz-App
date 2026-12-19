import { mount } from "svelte";
import "./app.css";
import App from "./App.svelte";

// the right-click menu of a web page has no place in a desktop app (inputs keep theirs)
window.addEventListener("contextmenu", (e) => {
  const el = e.target as HTMLElement;
  if (!el.closest("input, textarea, [contenteditable], .selectable")) e.preventDefault();
});

mount(App, { target: document.getElementById("app")! });
