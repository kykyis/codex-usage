export function diffTokens(source) {
  return source.split("\n").map((line, i) => ({
    text: (i ? "\n" : "") + line,
    kind:
      line.startsWith("+++") || line.startsWith("---") || line.startsWith("@@")
        ? "diff-header"
        : line.startsWith("+")
          ? "diff-add"
          : line.startsWith("-")
            ? "diff-remove"
            : undefined
  }));
}
export function tokenize(source) {
  const pattern =
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\/|\b(?:await|async|const|let|var|return|if|else|new|throw|function|true|false|null|undefined)\b|\b\d+(?:\.\d+)?\b/g;
  const tokens = [];
  let offset = 0;

  for (const match of source.matchAll(pattern)) {
    if (match.index > offset) {
      tokens.push({ text: source.slice(offset, match.index) });
    }

    const text = match[0];
    const kind = /^["'`]/.test(text)
      ? "string"
      : text.startsWith("/")
        ? "comment"
        : /^\d/.test(text)
          ? "number"
          : "keyword";

    tokens.push({ text, kind });
    offset = match.index + text.length;
  }

  if (offset < source.length) {
    tokens.push({ text: source.slice(offset) });
  }

  return tokens;
}
// Display-only layout for a deliberately narrow subset of single-line scripts.
// Leave ambiguous syntax untouched; Copy always uses the saved source.
export function formatScript(source) {
  if (unsupportedScriptLayout(source)) {
    return source;
  }

  let depth = 0,
    quote = "",
    out = "";

  for (const ch of source) {
    if (quote) {
      out += ch;

      if (ch === quote) {
        quote = "";
      }

      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }

    if ("([{".includes(ch)) {
      depth++;
      out += ch;
      continue;
    }

    if (")]}".includes(ch)) {
      depth--;

      if (depth < 0) {
        return source;
      }

      out += ch;
      continue;
    }

    out += ch;

    out += layoutSeparator(ch, depth);
  }

  return quote || depth !== 0 ? source : out.trimEnd();
}

function unsupportedScriptLayout(source) {
  return source.includes("\n") || source.length > 32000 || ["`", "/", "\\"].some((ch) => source.includes(ch));
}

function layoutSeparator(ch, depth) {
  if (ch === ";" && depth === 0) {
    return "\n";
  }

  if (ch === "," && depth > 0) {
    return "\n" + "  ".repeat(Math.min(depth, 12));
  }

  return "";
}
