// The headless regression harness can use the original DOM renderer.
export let web;
export function installView(view) {
  web = view;
}
