Zira's MCP server launcher for Claude Code. Paths use `${CLAUDE_PLUGIN_ROOT}`, never `${__dirname}`:
Claude Code unpacks this bundle into the plugin's `.mcpb-cache/<hash>/` (2.1.296) or a shared
`plugins/mcpb/<hash>/` outside the plugin (2.1.347). The source is `servers/zira-mcpb/`;
`servers/zira.mcpb` is its ZIP, rebuilt by `scripts/build-mcpb.mjs`.
