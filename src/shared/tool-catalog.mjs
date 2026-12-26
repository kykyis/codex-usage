// Shared semantic classification; no DOM or Node dependencies.
const agents = new Map(
  Object.entries({
    spawn_agent: "Spawn agent",
    send_input: "Send agent input",
    resume_agent: "Resume agent",
    close_agent: "Close agent",
    wait_agent: "Wait for agent",
    send_message: "Send agent message",
    followup_task: "Follow up agent",
    interrupt_agent: "Interrupt agent",
    list_agents: "List agents",
    list_agent_models: "List agent models"
  })
);
const providers = new Map(
  Object.entries({
    github: "GitHub",
    writing_style: "Writing Style",
    plugin_management: "Plugin Management",
    codex_app: "Codex App",
    context7: "Context7",
    jetbrains: "JetBrains",
    cua_repl: "Computer Use",
    usage: "Usage"
  })
);
const builtins = new Map(
  Object.entries({
    exec: ["script", "Script"],
    wait: ["script", "Wait for script"],
    exec_command: ["shell", "Shell command"],
    shell_command: ["shell", "Shell command"],
    write_stdin: ["shell", "Process input"],
    apply_patch: ["file_change", "Apply patch"],
    view_image: ["call", "View image"],
    update_plan: ["call", "Update plan"],
    request_user_input: ["call", "Request user input"],
    request_user_input_async: ["call", "Request user input"],
    send_message_to_user_async: ["call", "Send user message"],
    tool_search: ["call", "Tool search"],
    web_search: ["web", "Web search"],
    list_mcp_resources: ["call", "List resources"],
    list_mcp_resource_templates: ["call", "List resource templates"],
    read_mcp_resource: ["call", "Read resource"],
    request_plugin_install: ["call", "Request plugin install"]
  })
);

export function classifyTool(event) {
  const name = event.toolName;
  const ns = event.toolNamespace;
  const external = event.kind === "mcp" || (event.kind === "call" && typeof ns === "string" && ns.startsWith("mcp__"));

  if (external) {
    return classifyExternal(event, name, ns);
  }

  if (event.kind === "agent_operation") {
    return {
      category: "agent_operation",
      label: name === "wait" ? "Wait for agents" : (agents.get(name) ?? event.title),
      identity: name
    };
  }

  if (event.kind !== "call") {
    return { category: event.kind, label: event.title, identity: name };
  }

  return classifyCall(event, name, ns);
}

function classifyCall(event, name, ns) {
  const legacy = ns == null && typeof name === "string" && name.startsWith("collaboration.") ? name.slice(14) : name;

  if ((ns == null || ns === "collaboration") && agents.has(legacy)) {
    return { category: "agent_operation", label: agents.get(legacy), identity: legacy };
  }

  const entry = builtinEntry(event, name, ns);

  if (entry) {
    return { category: entry[0], label: entry[1], identity: name };
  }

  return {
    category: "unknown",
    label: ns && name ? ns + "." + name : (name ?? event.title ?? "Tool call"),
    identity: name
  };
}
export function isAgentOperation(event) {
  return classifyTool(event).category === "agent_operation";
}

// Observed unqualified and explicit legacy functions.* names only. External namespaces never qualify.
export function codeModeOperation(event) {
  if (event.kind !== "call" || event.toolNamespace != null) {
    return null;
  }

  const name =
    event.toolName === "functions.wait" ? "wait" : event.toolName === "functions.exec" ? "exec" : event.toolName;

  return ["exec", "wait"].includes(name) ? name : null;
}

function classifyExternal(event, name, ns) {
  const server = event.toolServer ?? ns?.slice(5);
  const prefix = server === "codex_apps" && typeof name === "string" ? name.split(".")[0] : null;
  const wrapped = prefix && providers.has(prefix) && name.startsWith(prefix + ".");

  return {
    category: "mcp",
    label: wrapped ? name.slice(prefix.length + 1) : (name ?? event.title ?? "MCP tool"),
    provider: providers.get(wrapped ? prefix : server) ?? server ?? null,
    identity: name
  };
}

function builtinEntry(event, name, ns) {
  const operation = codeModeOperation(event);

  if (operation) {
    return builtins.get(operation);
  }

  if (ns == null) {
    return builtins.get(name);
  }

  if (ns === "clock" && name === "sleep") {
    return ["call", "Sleep"];
  }

  if (ns === "web" && name === "run") {
    return ["web", "Web tool"];
  }

  return null;
}
