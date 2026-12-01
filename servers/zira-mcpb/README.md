Zira's MCP server launcher for Claude Code. Claude Code unpacks this bundle into the plugin's
`.mcpb-cache/<hash>/`, so `${__dirname}/../..` is the plugin root. The source is
`servers/zira-mcpb/`; `servers/zira.mcpb` is its ZIP, rebuilt by `scripts/build-mcpb.mjs`.
