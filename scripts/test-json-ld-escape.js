#!/usr/bin/env node

/**
 * Regression test for JSON-LD Generator script-tag escaping (issue #1142).
 * Executes the actual updateJsonLd() function embedded in tools/json-ld-generator.html.
 *
 * Usage: node scripts/test-json-ld-escape.js
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "tools", "json-ld-generator.html"), "utf8");
const fnMatch = html.match(/function updateJsonLd\(\)\s*\{[\s\S]*?\n\s*\}/);
assert.ok(fnMatch, "Could not locate updateJsonLd() in tools/json-ld-generator.html");

function renderSnippet(data) {
  const output = { textContent: "" };
  const run = new Function("generateStructuredJson", "jsonLdOutput", `${fnMatch[0]}\nupdateJsonLd();`);
  run(() => data, output);
  return output.textContent;
}

const openTag = '<script type="application/ld+json">\n';
const closeTag = "\n</script>";

const payloads = [
  "</script><script>alert(1)</script>",
  "<img src=x onerror=alert(1)>",
  "a < b && c > d",
  "line\u2028break \u2029",
];

for (const payload of payloads) {
  const data = { "@context": "https://schema.org", "@type": "Article", headline: payload };
  const snippet = renderSnippet(data);

  assert.ok(snippet.startsWith(openTag), "snippet must start with the JSON-LD script tag");
  assert.ok(snippet.endsWith(closeTag), "snippet must end with the closing script tag");
  assert.equal(snippet.split("</script>").length - 1, 1, "snippet must contain exactly one closing script tag");
  assert.ok(!snippet.includes("<script>"), "snippet must not contain injected script tags");
  assert.ok(!snippet.includes("<img"), "snippet must not contain injected HTML tags");

  const jsonText = snippet.slice(openTag.length, -closeTag.length);
  assert.ok(!jsonText.includes("<"), "serialized JSON-LD must escape all '<' characters");
  assert.deepEqual(JSON.parse(jsonText), data, "parsed JSON-LD must equal the original data");
}

console.log(`PASS: JSON-LD snippets escape '<' and preserve parsed data (${payloads.length} payloads)`);
