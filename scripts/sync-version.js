import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const readme = readFileSync("README.md", "utf8");
const badge = /src="https:\/\/img\.shields\.io\/badge\/version-[^"]+" alt="Version [^"]+"/;
if (!badge.test(readme)) throw Error("Missing Runwise version badge");
const label = encodeURIComponent(version).replaceAll("-", "--");
writeFileSync(
  "README.md",
  readme.replace(
    badge,
    `src="https://img.shields.io/badge/version-${label}-2563eb?labelColor=172033" alt="Version ${version}"`,
  ),
);
