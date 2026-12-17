import { createInterface } from "node:readline";

export class ProtocolError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export async function serve(dispatch, { input = process.stdin, output = process.stdout } = {}) {
  const send = (message) => output.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");

  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    let request;

    try {
      request = JSON.parse(line);
    } catch {
      send({ id: null, error: { code: -32700, message: "Parse error" } });
      continue;
    }

    if (!request || request.jsonrpc !== "2.0" || typeof request.method !== "string") {
      send({ id: null, error: { code: -32600, message: "Invalid request" } });
      continue;
    }

    if (!Object.hasOwn(request, "id")) {
      continue;
    }

    try {
      send({ id: request.id, result: await dispatch(request.method, request.params) });
    } catch (error) {
      const safe =
        error instanceof ProtocolError
          ? { code: error.code, message: error.message }
          : { code: -32603, message: "Internal error" };

      send({ id: request.id, error: safe });
    }
  }
}
