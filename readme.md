# emuready-mcp

CLI tool and MCP (Model Context Protocol) server for querying [EmuReady](https://www.emuready.com) emulation compatibility data (PC & handheld/mobile listings, emulator settings, `.ini` configs, device compatibility scores, and Switch/3DS/Steam title IDs).

**No login or API key is required** for read-only queries.

## Quick Start

### Install from npm (Global or `npx`)

```fish
# Install both `emuready` and `emuready-mcp` globally via mise
mise use -g npm:emuready-mcp

# Or run zero-install via npx
npx -y emuready-mcp
npx -p emuready-mcp emuready stats
```

### From a Local Clone with `mise`

Trust the repo config once:

```fish
mise trust
```

Whenever you enter this directory in an activated shell:
- `mise.toml` automatically adds `bin/` to `PATH`, making `emuready` and `emuready-mcp` directly runnable without `npm link`.
- The `enter` hook runs `mise run --quiet build` incrementally (only installing/rebuilding when `package.json`, `tsconfig.json`, or `src/**/*.ts` changed).
- The `bin/emuready` and `bin/emuready-mcp` shims also auto-rebuild on stderr if `dist/` is missing or stale.

### Without `mise`

```fish
npm install
npm run build
```

Optional global install via `npm link`.

## CLI Usage

Every filter accepts either **human-readable names** (resolved via cached lookup tables) or **raw UUIDs / numeric IDs**.

```fish
# Run any EmuReady website URL directly
emuready from-url 'https://www.emuready.com/pc-listings?systemIds=%5B%2290d549f4-dcd8-493d-9ea2-5e0ddf6364bf%22%5D&emulatorIds=%5B%2243bfc023-ec22-422d-8324-048a8ec9f28f%22%5D&sortField=game.title&sortDirection=asc&performanceIds=%5B49%2C50%5D&limit=50&page=1'

# Equivalent query using readable names and performance range syntax
emuready pc-listings --system "Nintendo Switch" --emulator Eden --perf ">=great" --sort game.title --dir asc --limit 50

# Aggregate unique games (best performance round + OS/hardware per game) in text, CSV, or JSON
emuready pc-listings --system "Nintendo Switch" --emulator Eden --perf ">=great" --all --max-pages 25 --aggregated
emuready pc-listings --system "Nintendo Switch" --emulator Eden --perf ">=great" --all --max-pages 25 --aggregated --csv
emuready pc-listings --system "Nintendo Switch" --emulator Eden --perf ">=great" --all --max-pages 25 --aggregated --json

# Handheld / mobile device compatibility listings (also supports --aggregated)
emuready listings --system "Nintendo Switch" --emulator Eden --perf perfect,great --limit 25

# Full report details including all emulator settings, notes, and comments
emuready show 20021cde-e6e8-4ad1-8672-e1b45e867679 --comments

# Download generated .ini emulator config for a handheld listing
emuready config <listing-uuid> --out config.ini

# Aggregated per-system compatibility scores (0-100) for a handheld
emuready compat --brand Retroid --model "Pocket 5"

# Search games and look up Switch / 3DS / Steam IDs
emuready games --search "zelda" --system "Nintendo Switch"
emuready title-id "Breath of the Wild" --platform switch

# Browse reference catalogs & global stats
emuready systems
emuready emulators
emuready perf-scales
emuready devices --search "Retroid"
emuready cpus --search "7950X"
emuready gpus --search "4090"
emuready socs --search "Snapdragon 8"
emuready stats
```

### Output Formats & Global Flags

- `--json` — full structured JSON response
- `--jsonl` — newline-delimited JSON (one listing per line)
- `--csv` — CSV export (for `pc-listings`, `listings`, and `from-url`)
- `--aggregated` — on `pc-listings`, `listings`, and `from-url`: deduplicate to unique games and keep the best performance round (plus its OS/hardware data) per game; combine with `--all` (and `--max-pages`) to aggregate across all pages
- `--mode auto|mobile|web` — API surface routing (default: `auto`)
- `--no-cache` — bypass local 1-hour lookup cache (`~/.cache/emuready`)
- `--api-key <key>` — optional EmuReady API key (also read from `EMUREADY_API_KEY`)

## MCP Server (`emuready-mcp`)

Runs over **stdio** transport. Configure it in any MCP client (Claude Desktop, Cursor, Pi, etc.):

```json
{
  "mcpServers": {
    "emuready": {
      "command": "npx",
      "args": ["-y", "emuready-mcp"]
    }
  }
}
```

*(For a local clone instead of npm, point `"command"` to `"/path/to/emuready/bin/emuready-mcp"`.)*

### Registered Tools

| Tool | Description |
| :--- | :--- |
| `search_pc_listings` | Search PC compatibility reports with full website filter & sort parity |
| `search_listings` | Search handheld/mobile device compatibility reports |
| `get_listing_details` | Full PC or handheld report including emulator settings, notes, verifications, comments |
| `get_emulator_config` | Generate a ready-to-use `.ini` emulator config for a handheld listing |
| `get_device_compatibility` | Aggregated 0–100 per-system & per-emulator compatibility scores for a device |
| `search_games` | Search games, list popular games, or fetch a game by UUID |
| `lookup_game_ids` | Resolve Switch Title ID, 3DS Title ID, Steam App ID, or batch-lookup Steam App IDs |
| `list_reference_data` | Browse/search systems, emulators, performance scales, devices, CPUs, GPUs, SoCs, and stats |
| `query_from_url` | Parse and execute any `emuready.com` filter or detail URL directly |

## API Routing & Rate Limits

- **Hybrid `auto` mode (default):**
  - Uses EmuReady's official public integration API (`/api/mobile/trpc/*`, no origin checks or auth required) for reference tables, listing details, games, device compatibility, and `.ini` configs.
  - Uses `/api/trpc/*` (with `Origin: https://www.emuready.com`) when full website filter/sort parity is requested (e.g., `performanceIds`, multi-select arrays, or `sortField` on PC listings).
  - If `/api/trpc/*` ever returns `403`, automatically falls back to `/api/mobile/trpc/*` with client-side filtering/sorting and reports a warning in `meta.warnings`.
- **Rate limit:** EmuReady enforces `100 requests / 3 minutes` per IP. Core lookups (`systems`, `emulators`, `performanceScales`) are fetched in a single batched tRPC request and cached locally for 1 hour.
- **Environment variables:** `EMUREADY_API_MODE` (`auto` | `mobile` | `web`), `EMUREADY_API_KEY`, `EMUREADY_BASE_URL`, `EMUREADY_CACHE_DIR`.

## Development & Releases

```fish
npm test
npm run typecheck
npm run build
npm pack --dry-run
```

Releases are managed automatically via **release-please** (`.github/workflows/release.yml`) using Conventional Commits (`feat:`, `fix:`, etc.) and published to npm with **OIDC Trusted Publishing** (`--provenance`, no `NPM_TOKEN` secret required).
