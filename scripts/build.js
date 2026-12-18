import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const template = join(root, "public/index.html");
const options = {
  absWorkingDir: root,
  bundle: true,
  entryPoints: ["src/main.js"],
  loader: { ".gz": "binary" },
  target: "es2022",
  charset: "utf8",
  write: false,
  outdir: "public",
};

async function standalone() {
  const { outputFiles } = await build(options);
  const files = Object.fromEntries(outputFiles.map((file) => [basename(file.path), file.text]));
  const license = await readFile(join(root, "assets/LICENSE-lucide.txt"), "utf8");
  const shell = await readFile(template, "utf8");
  const html = shell
    .replace("<head>", '<head><meta name="standalone" content="local">')
    .replace(
      /<link rel="stylesheet" href="\.\/main\.css"\s*\/?>/,
      () => "<style>" + files["main.css"] + "</style>",
    )
    .replace(
      '<script src="./main.js"></script>',
      () => "<!-- " + license + " -->\n<script>" + files["main.js"] + "</script>",
    );
  if (
    !files["main.js"] ||
    !files["main.css"] ||
    !html.includes(files["main.js"]) ||
    !html.includes(files["main.css"])
  ) {
    throw Error(
      "Could not embed the application in public/index.html. Check its script and link tags.",
    );
  }
  const destination = join(root, "dist/Runwise.html");
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, html);
  console.log("Built " + destination);
}

if (process.argv.includes("--serve"))
  await (await import("./server.js")).preview(options, template);
else await standalone();
