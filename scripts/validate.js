#!/usr/bin/env node

/**
 * Validates data consistency across tools, quests, quizzes, and design-system.
 * Checks for missing files, bad categories, duplicates, orphans, fake screenshots, and case mismatches,
 * and JavaScript syntax errors in inline scripts.
 *
 * Usage: node scripts/validate.js
 */

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const rootDir = path.join(__dirname, "..");
const issues = [];

function check(dir, jsonFile, key, label) {
  const dataPath = path.join(rootDir, "data", jsonFile);
  if (!fs.existsSync(dataPath)) {
    console.log(`${label}: ${jsonFile} not found, skipping.`);
    return;
  }
  const data = JSON.parse(fs.readFileSync(dataPath, "utf-8"));
  const categories = (data.categories || []).map((c) => c.id);
  const items = data[key] || [];
  const ids = items.map((t) => t.id);

  // Duplicate IDs
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dupes.length) issues.push(`DUPLICATE ${label} IDS: ${dupes.join(", ")}`);

  // Missing files + bad categories
  items.forEach((t) => {
    if (!fs.existsSync(path.join(rootDir, dir, t.id + ".html")))
      issues.push(`MISSING HTML: ${dir}/${t.id}.html`);
    if (!fs.existsSync(path.join(rootDir, dir, t.id + ".png")))
      issues.push(`MISSING PNG: ${dir}/${t.id}.png`);
    if (categories.length && !categories.includes(t.category))
      issues.push(`BAD CATEGORY: ${t.id} -> ${t.category}`);

    // Required fields
    const required = ["id", "name", "shortDescription", "longDescription", "category", "tags", "techStack", "difficulty", "status"];
    required.forEach((f) => {
      if (t[f] === undefined || t[f] === null) issues.push(`MISSING FIELD: ${t.id}.${f}`);
    });
  });

  // Orphan HTML
  const dirPath = path.join(rootDir, dir);
  if (fs.existsSync(dirPath)) {
    fs.readdirSync(dirPath)
      .filter((f) => f.endsWith(".html"))
      .forEach((f) => {
        const id = f.replace(".html", "");
        if (!items.some((t) => t.id === id)) issues.push(`ORPHAN: ${dir}/${f}`);
      });

    // Orphan PNGs
    fs.readdirSync(dirPath)
      .filter((f) => f.endsWith(".png"))
      .forEach((f) => {
        const id = f.replace(/\.png$/, "");
        if (!items.some((t) => t.id === id)) issues.push(`ORPHAN PNG: ${dir}/${f}`);
      });

    // Case-mismatch PNGs
    fs.readdirSync(dirPath)
      .filter((f) => f.endsWith(".png"))
      .forEach((f) => {
        if (f !== f.toLowerCase()) issues.push(`CASE MISMATCH PNG: ${dir}/${f}`);
      });

    // Suspect screenshots
    fs.readdirSync(dirPath)
      .filter((f) => f.endsWith(".png"))
      .forEach((f) => {
        const stat = fs.statSync(path.join(dirPath, f));
        if (stat.size < 500) issues.push(`FAKE PNG: ${dir}/${f} (${stat.size} bytes)`);
      });
  }

  console.log(`  ${items.length} ${label.toLowerCase()}`);
}

// Compiles inline classic scripts to catch syntax errors. Page code is never run.
function checkScripts(dir) {
  const dirPath = path.join(rootDir, dir);
  if (!fs.existsSync(dirPath)) return;

  // Comments are matched too, so that commented-out scripts are ignored.
  const pattern = /<!--[\s\S]*?-->|<script\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/script\s*>/gi;
  const jsTypes = ["", "text/javascript", "application/javascript"];

  fs.readdirSync(dirPath)
    .filter((f) => f.endsWith(".html"))
    .forEach((f) => {
      const html = fs.readFileSync(path.join(dirPath, f), "utf-8");
      let count = 0;

      for (const match of html.matchAll(pattern)) {
        const [, attrs, code] = match;
        if (attrs === undefined) continue;
        count++;

        const type = attrs.match(/(?:^|\s)type\s*=\s*["']?([^"'\s>]*)/i);
        if (/(?:^|\s)src\s*=/i.test(attrs)) continue;
        if (!jsTypes.includes(type ? type[1].toLowerCase() : "")) continue;

        const file = `${dir}/${f}`;
        const startLine = html.slice(0, match.index).split("\n").length;
        try {
          // The browser HTML parser reads a raw NUL as U+FFFD, so compile what it runs.
          const source = code.replace(/\0/g, "\uFFFD");
          new vm.Script(source, { filename: file, lineOffset: startLine - 1 });
        } catch (error) {
          const line = (error.stack.split("\n")[0].match(/:(\d+)$/) || [])[1] || startLine;
          issues.push(`SYNTAX ERROR: ${file} (script ${count}, about line ${line}): ${error.message}`);
        }
      }
    });
}

console.log("Validating One File Tools...\n");
check("tools", "tools.json", "tools", "Tools");
check("quests", "quests.json", "quests", "Quests");
check("quizzes", "quizzes.json", "quizzes", "Quizzes");
check("design-system", "design-system.json", "designs", "Design System");
check("instruments", "instruments.json", "instruments", "Instruments");
["tools", "quests", "quizzes", "design-system", "instruments"].forEach(checkScripts);

console.log("");
if (issues.length === 0) {
  console.log("All clean. No issues found.");
} else {
  console.log(`${issues.length} issue(s) found:\n`);
  issues.forEach((i) => console.log("  " + i));
}

process.exit(issues.length > 0 ? 1 : 0);
