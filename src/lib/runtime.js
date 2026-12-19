export function waitUntil(promise) {
  Promise.resolve(promise).catch(() => {});
}

export const secrets = {
  get(name) {
    return typeof process !== "undefined" ? process.env?.[name] ?? null : null;
  },
};
