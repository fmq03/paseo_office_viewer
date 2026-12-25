import { build } from "esbuild";
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const resources = {};
for (const dir of ["cmaps", "standard_fonts"]) {
  const base = "node_modules/pdfjs-dist/" + dir;
  for (const file of readdirSync(base)) {
    if (/\.(bcmap|pfb|ttf)$/.test(file)) resources[file] = readFileSync(base + "/" + file, "base64");
  }
}
const worker = (await build({entryPoints:["node_modules/pdfjs-dist/build/pdf.worker.mjs"],
  format:"iife",bundle:true,minify:true,write:false,target:"chrome120",legalComments:"inline"})).outputFiles[0].text;
mkdirSync("client/generated", {recursive:true});
let output = "";
for (const format of ["docx", "pdf", "pptx", "doc", "ppt", "sheet"]) {
  const workers = {};
  if (["docx", "doc", "ppt", "sheet"].includes(format)) {
    const bundle = await build({
      entryPoints: ["reader/" + format + "-worker.ts"], format: "iife",
      platform: "browser", bundle: true, minify: true, write: false,
      target: "chrome120", legalComments: "inline", define: {"import.meta.url": '"about:blank"'},
    });
    workers["WORKER_" + format.toUpperCase() + "_SOURCE"] = JSON.stringify(bundle.outputFiles[0].text);
  }
  const result = await build({
    entryPoints: ["reader/" + format + (format === "docx" ? ".tsx" : ".ts")],
    bundle: true, write: false, outdir: "dist", platform: "browser", target: "chrome120",
    minify: true, legalComments: "inline", loader: {".svg":"dataurl", ".gif":"dataurl"},
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.url": '"about:blank"',
      ...workers,
      ...(format === "pdf" ? { PDF_RESOURCES: JSON.stringify(resources), WORKER_SOURCE: JSON.stringify(worker) } : {}),
      ...(format === "pptx" ? { WORKER_PPTX_SOURCE: JSON.stringify(readFileSync("node_modules/@file-viewer/pptx/dist/worker/pptx.worker.js", "utf8")) } : {}),
    },
  });
  const get = ext => result.outputFiles.find(f => f.path.endsWith(ext)).text;
  const html = '<style>' + get(".css").replace(/<\/style/gi, "<\\/style") +
    '</style><body><script>' + get(".js").replace(/<\/script/gi, "<\\/script") + '</script></body>';
  const data = gzipSync(html, {level:9}).toString("base64");
  console.log(format, Buffer.byteLength(html), "bytes inline,", data.length, "bytes packed");
  output += 'export const ' + format + ' = "' + data + '";\n';
}
writeFileSync("client/generated/readers.ts", output);
