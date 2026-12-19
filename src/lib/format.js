export const money = (n, digits = 2) => {
  const v = Number(n) || 0;
  return `${v < 0 ? "-" : ""}$${Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
};

export const signedMoney = (n) => `${Number(n) >= 0 ? "+" : ""}${money(n)}`;

export const fmtTime = (ts) => (ts ? `${new Date(ts).toISOString().slice(11, 16)} UTC` : "—");

export const fmtDate = (ts) => (ts ? new Date(ts).toISOString().slice(0, 10) : "—");

export const fmtDateShort = (ts) =>
  ts ? new Date(ts).toISOString().slice(5, 10).replace("-", "/") : "—";

export const num = (n, digits = 2) => (Number.isFinite(Number(n)) ? Number(n).toFixed(digits) : "—");
