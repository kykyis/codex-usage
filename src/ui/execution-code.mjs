import { diffTokens, tokenize, formatScript } from "./execution-syntax.mjs";

function codeBlock(labelText, text, loaded, language, preferences = {}) {
  const box = document.createElement("div");

  box.className = "execution-code";
  const bar = document.createElement("div");

  bar.className = "row execution-code-bar";
  const label = document.createElement("small");

  label.textContent = labelText;
  bar.append(label);
  const pre = document.createElement("pre");

  pre.textContent = text;

  if (loaded) {
    if ((language === "json" || language === "js" || language === "diff") && text.length <= 32000) {
      const toggle = document.createElement("button");

      toggle.textContent = "Formatted";
      let formatted = preferences.formatted !== false;

      toggle.textContent = formatted ? "Formatted" : "Raw";
      const paint = () => {
        pre.replaceChildren();

        if (!formatted) {
          pre.textContent = text;

          return;
        }

        let source = language === "js" ? formatScript(text) : text;

        if (language === "json") {
          try {
            source = JSON.stringify(JSON.parse(text), null, 2);
          } catch {}
        }

        let line = document.createElement("span");

        line.className = "syntax-line";
        pre.append(line);

        for (const token of language === "diff" ? diffTokens(source) : tokenize(source)) {
          const parts = token.text.split("\n");

          for (let i = 0; i < parts.length; i++) {
            if (i) {
              line = document.createElement("span");
              line.className = "syntax-line";
              pre.append(line);
            }

            const span = document.createElement("span");

            span.className = token.kind ? "syntax-" + token.kind : "";
            span.textContent = parts[i];
            line.append(span);
          }
        }
      };

      toggle.onclick = () => {
        formatted = !formatted;
        preferences.formatted = formatted;
        toggle.textContent = formatted ? "Formatted" : "Raw";
        paint();
      };
      bar.append(toggle);
      paint();
    }

    const wrap = document.createElement("button");

    wrap.textContent = "Wrap";
    pre.dataset.wrap = String(preferences.wrap !== false);
    wrap.setAttribute("aria-pressed", pre.dataset.wrap);
    wrap.onclick = () => {
      const on = pre.dataset.wrap !== "false";

      preferences.wrap = !on;
      pre.dataset.wrap = String(!on);
      wrap.setAttribute("aria-pressed", String(!on));
    };
    bar.append(wrap);
    const copy = document.createElement("button");

    copy.textContent = "Copy";
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = "Copied";
      } catch {
        copy.textContent = "Copy unavailable";
      }
    };
    bar.append(copy);
  }

  box.append(bar, pre);

  return box;
}

export function detailBlock(event, text, loaded, detail, preferences = new Map()) {
  const block = (label, content, ready, language) => {
    const key = event.id + ":" + label;

    if (!preferences.has(key)) {
      preferences.set(key, {});
    }

    return codeBlock(label, content, ready, language, preferences.get(key));
  };
  const script = event.title === "Grouped tool call";

  if (!loaded || !Number.isInteger(detail?.argumentLength)) {
    return block(
      script ? "Script" : event.kind === "call_output" ? "Output" : event.kind === "message" ? "Message" : "Details",
      text,
      loaded
    );
  }

  const container = document.createElement("div");

  appendArguments(container, event, text, detail, script, block);
  appendOutput(container, event, text, detail, block);

  if (!detail.argumentLength && !detail.hasOutput) {
    container.append(block("Details", "No saved content", false));
  }

  return container;
}

function appendArguments(container, event, text, detail, script, block) {
  if (detail.argumentLength > 0) {
    const args = text.slice(0, detail.argumentLength);
    let shell;

    if (event.kind === "shell" && args.length === detail.argumentLength) {
      try {
        shell = JSON.parse(args);
      } catch {}
    }

    if (typeof shell?.command === "string") {
      container.append(block("Command · Shell", shell.command, true));

      if (shell.cwd) {
        container.append(block("Working directory", shell.cwd, true));
      }
    } else {
      container.append(
        block(
          script ? "Script" : event.kind === "file_change" ? "Changes" : "Arguments",
          args,
          true,
          script ? "js" : detail.argumentFormat === "json" ? "json" : null
        )
      );

      if (event.kind === "file_change" && args.length === detail.argumentLength) {
        appendDiffs(container, args, block);
      }
    }
  }
}

function appendOutput(container, event, text, detail, block) {
  if (detail.hasOutput && text.length >= detail.outputStart) {
    const output = text.slice(detail.outputStart);

    if (event.kind === "file_change" && (detail.stdoutLength != null || detail.stderrLength != null)) {
      const boundary = detail.stdoutLength ?? 0;

      if (detail.stdoutLength != null) {
        container.append(block("Stdout", output.slice(0, boundary), true));
      }

      if (detail.stderrLength != null && output.length >= boundary) {
        container.append(block("Stderr", output.slice(boundary), true));
      }
    } else {
      container.append(
        block(
          event.kind === "message" ? "Message" : "Output",
          output,
          true,
          event.outputFormat === "json" ? "json" : null
        )
      );
    }
  }
}

function appendDiffs(container, args, block) {
  let changes;

  try {
    changes = JSON.parse(args);
  } catch {}

  if (!Array.isArray(changes)) {
    return;
  }

  for (const [i, change] of changes.entries()) {
    if (typeof change?.diff === "string") {
      container.append(
        block("Diff · " + (typeof change.path === "string" ? change.path : String(i + 1)), change.diff, true, "diff")
      );
    }
  }
}
