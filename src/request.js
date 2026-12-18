let authorize;
export function configureApi(fn) {
  authorize = fn;
}
export async function apiFetch(path, options) {
  if (!authorize) return fetch(path, options);
  return fetch(path, { ...options, headers: { ...options?.headers, ...(await authorize()) } });
}
