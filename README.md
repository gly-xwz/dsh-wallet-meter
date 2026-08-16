# dsh-wallet-meter

**DeepSeek Harness 侧边栏钱包计量器** · Sidebar balance & token meter for DeepSeek Harness.

A resident capsule at the sidebar foot showing your official DeepSeek balance and per-session token usage (official vs third-party bucketed), plus a draggable floating window. Deliberately **not** rendered inside the chat dialog.

## Features

- **Sidebar capsule** (`sidebar.footer.action`) — `¥2.86 · 官 18.8M | 三方 800K`; rail mode collapses to balance only.
- **Detail panel** — per-currency balance (top-up / granted split), official & third-party token totals with per-model rows, recent sessions ranked by token usage, manual refresh.
- **Floating window** — detach from the detail panel; draggable, position & mode remembered in `localStorage` (survives page reloads).
- **Durable** — bundle plugin: loads automatically at every page boot; the token ledger persists to `$DSH_HOME/storages/wallet-meter.json`.
- **Balance** — official `GET https://api.deepseek.com/user/balance` via native fetch, key resolved from the `credentials` seam (`DEEPSEEK_API_KEY`), 60s auto refresh with boot retries.
- **No chat footprint** — zero prompt injection, no model tools registered.

## Install

```sh
dsh plugin --profile web add dsh-wallet-meter
```

Restart `dsh web`, then open the app. A wallet capsule appears at the sidebar foot (beside Settings).

## Update

```sh
dsh plugin --profile web update dsh-wallet-meter
```

## Remove

```sh
dsh plugin --profile web remove dsh-wallet-meter
```

## Data & trust

| Item | Behavior |
| --- | --- |
| Token accounting | Listens to the `llm/stream` waterfall (`{ global: true }`), buckets per session × provider (`deepseek-official` vs everything else) × model. |
| Balance | `DEEPSEEK_API_KEY` from the credentials seam is only sent as the `Authorization` header of the official balance request. |
| Storage | Token ledger at `$DSH_HOME/storages/wallet-meter.json`; float mode/position in browser `localStorage`. |
| Model surface | No tools, no prompt injection, zero token cost. |

## License

MIT
