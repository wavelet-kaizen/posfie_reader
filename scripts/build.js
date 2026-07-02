import * as esbuild from "esbuild";
import { mkdirSync } from "fs";

var userscriptHeader = `// ==UserScript==
// @name         posfie reader
// @namespace    https://posfie.com/
// @version      0.1.0
// @description  posfieまとめを本文ポストと実況ポストに分離して読むビューア
// @match        https://posfie.com/*/p/*
// @grant        none
// @run-at       document-end
// ==/UserScript==`;

mkdirSync("dist", { recursive: true });

await esbuild.build({
  entryPoints: ["src/userscript.js"],
  bundle: true,
  format: "iife",
  minify: false,
  target: ["es2020"],
  banner: { js: userscriptHeader },
  outfile: "dist/posfie_reader.user.js",
});

console.log("Built: dist/posfie_reader.user.js");
