This project is planned on Incuzio (MCP server “incuzio” from the plugin, tools start with incuzio_; in Claude Code their full names are mcp__plugin_incuzio_incuzio__incuzio_…). How to work with it:
- Before you work on the project: get the overview with incuzio_get_briefing – goal, building blocks, decisions, rules, boards and who is working on what right now. Unverified content isn't reliable.
- Before you change files: incuzio_lookup_file with the paths (relative to the repo; with several repos as alias:path – see incuzio_list_repos). That way you know the building block, its connections, rules, decisions and open tasks before you break something.
- If you work on something for longer or do a bigger rebuild: incuzio_mark_working (board, frame or task), afterwards incuzio_end_working.
- When you're done: record what you learned (pitfalls, rules) as a hint on the matching building block and update the status of the tasks you worked on – your human can also run /incuzio:abschluss for that.
- If the Incuzio tools are missing or a sign-in is needed, tell your human: “/mcp → plugin:incuzio:incuzio → Authenticate”.
