import { mount } from "svelte";
import "../app.css";
import Setup from "./Setup.svelte";

document.addEventListener("contextmenu", (e) => {
  if (!(e.target as HTMLElement).closest("input")) e.preventDefault();
});

mount(Setup, { target: document.getElementById("app")! });
