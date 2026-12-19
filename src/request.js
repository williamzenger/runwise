let authorize;
export let portalRole = "local";
export function configureApi(fn, role = "local") {
  portalRole = role;
  authorize = fn;
}
export async function apiFetch(path, options) {
  if (!authorize) return fetch(path, options);
  return fetch(path, { ...options, headers: { ...options?.headers, ...(await authorize()) } });
}
