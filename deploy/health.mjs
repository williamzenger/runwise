import { get } from "node:http";
const request = get(
  "http://127.0.0.1:8780/readyz",
  { headers: { host: new URL(process.env.APP_ORIGIN).host } },
  (res) => {
    res.resume();
    process.exitCode = res.statusCode === 200 ? 0 : 1;
  },
);
request.setTimeout(12000, () => request.destroy());
request.on("error", () => {
  process.exitCode = 1;
});
