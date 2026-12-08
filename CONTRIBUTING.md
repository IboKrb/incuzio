# Contributing to Incuzio

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Issues

- **Bugs:** what you did, what you expected, what happened instead. Add your browser and OS, and the commit you run
  if you host Incuzio yourself. Screenshots help.
- **Ideas:** describe the problem first, then your idea for solving it.
- **Security issues:** please don't open a public issue. See [SECURITY.md](SECURITY.md).

## Pull requests

1. For larger changes, open an issue first so we can agree on the approach before you put in the work.
2. Fork the repository, create a branch and keep each pull request focused on one thing.
3. Before you open the pull request, run:

   ```bash
   npm run typecheck
   npm test
   ```

   If you changed the frontend, also run `npm run build`.
4. Add tests for new logic where it makes sense (`tests/`, run with `node --test`).
5. If you change REST endpoints (`server/api-catalog.ts`), MCP tools (`server/mcp.ts`) or the AGENTS.md template
   (`shared/agents-md.ts`), run `npm run docs` and commit the regenerated `API.md`, `MCP.md` and `codex/AGENTS.md`.
   Don't edit these files by hand.
6. In the description, say what changed and why.

## Things to keep in mind

- **The user interface is German.** Write new UI texts in German: simple, clear, short sentences. Code comments
  follow the surrounding code. Issues and pull requests can be in English or German.
- **Keep existing data working.** Don't rename stored identifiers such as the API key prefix `qb_`, the `qb-…`
  keys in `localStorage`, `secret.key` or the database file names. Existing installations depend on them.
- **Never commit secrets.** No `.env` files, keys or tokens, not even in tests or examples.

## License of contributions

Incuzio is published under the [PolyForm Noncommercial License 1.0.0](LICENSE) and is also offered under commercial
licenses. For that to work, the maintainer needs to be able to pass on your contribution under both.

By submitting a contribution (code, documentation, images or anything else) you agree that:

- you grant the maintainer of Incuzio (the licensor named in [LICENSE](LICENSE)) a perpetual, worldwide,
  non-exclusive, royalty-free, irrevocable license to use, copy, modify, distribute, sublicense and relicense your
  contribution, including under commercial terms;
- your contribution may be distributed to everyone under the project license;
- you confirm you have the right to do so: the contribution is your own work, or you have permission (for example
  from your employer) to submit it under these terms.

You keep the copyright to your contribution.

This is not legal advice. A formal Contributor License Agreement (CLA) may follow. If it does, we may ask you to sign
it before your contribution is merged.
