import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const readme = readFileSync("README.md", "utf8");
if (!/^# Runwise [^\r\n]+/.test(readme)) throw Error("Missing Runwise version heading");
writeFileSync("README.md", readme.replace(/^# Runwise [^\r\n]+/, "# Runwise " + version));
