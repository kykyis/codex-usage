# UI architecture

The browser source lives in src/ui. The app owns host messaging and polling, renderer owns DOM updates, chart owns SVG, preferences owns local storage. Shared filter configuration lives in src/shared/usage-config.mjs.

npm run build compiles core TypeScript and generates dist/ui/index.html using the existing TypeScript dev dependency and an explicit local module manifest. No network access or external assets are needed at runtime. The MCP server reads only this generated package asset for its UI resource. The package includes the asset and shared configuration. Browser sources and transitional re-exports are excluded from the release package.

The UI runtime tests execute the generated script with controlled DOM and host fixtures. CI also exercises the packaged server outside the source checkout. These checks do not replace manual Codex Desktop lifecycle and visual acceptance or performance comparison.
