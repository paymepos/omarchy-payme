# PayMe for Omarchy

Today's PayMe revenue next to the PayMe logo in your Omarchy bar. A new payment flashes its amount in the bar, and a click opens a popup with:

- revenue today, over the last 7 days and over the last 30 days
- the 10 most recent payments, with time, card brand, card type (debit, credit, prepaid) and amount
- a button to open the PayMe dashboard

The amounts are the same gross figures the dashboard shows: tips and surcharges included, refunds not deducted.

## Install

```bash
omarchy plugin add https://github.com/paymepos/omarchy-payme.git --enable
```

Or copy this folder to `~/.config/omarchy/plugins/com.paymepos.revenue/` and run:

```bash
omarchy-shell shell rescanPlugins
omarchy plugin enable com.paymepos.revenue --section right
```

## Add your API key

1. In the PayMe dashboard, create an API key with the `client.api` role. The [PayMe API docs](https://www.paymepos.com/docs) explain keys, roles and endpoints.
2. Click the PayMe icon in the bar, paste the key and press Enter.

The plugin saves the key in your keyring through `secret-tool`, passing it on stdin, so it never shows up in a process list or a file. When PayMe rejects the key, the popup asks for a new one.

You can also store the key from a terminal. The command asks for the key, so it stays out of your shell history:

```bash
secret-tool store --label="PayMe API key" application payme-omarchy
```

Then middle-click the icon to load it.

A key that starts with `test_` talks to the PayMe test platform (`api.paymepos.dev`). Any other key talks to `api.paymepos.com`.

The plugin only reads payments. A `client.api` key can do more, such as refunds, so it stays in the keyring and never in `shell.json` or any other file.

## Use

| Action | Result |
|---|---|
| Left click | Open or close the popup |
| Middle or right click | Refresh now; reads the key again if it was missing or rejected |
| `r` in the popup | Refresh |
| `d` in the popup | Open the dashboard |
| `Esc` | Close the popup |

From a terminal or a keybinding:

```bash
omarchy-shell com.paymepos.revenue status
omarchy-shell com.paymepos.revenue refresh
omarchy-shell com.paymepos.revenue toggle
```

## Settings

Change these in Omarchy's bar settings, or in the widget's entry in `~/.config/omarchy/shell.json`.

| Setting | Default | What it does |
|---|---|---|
| `backgroundRefresh` | `true` | Check for new payments on a timer. When off, the plugin only asks PayMe when you open the popup or refresh. |
| `pollSeconds` | `30` | Seconds between checks for new payments, 15 to 300. |
| `notify` | `false` | Send a desktop notification for each new payment as well as the bar flash. |
| `hideAmounts` | `false` | Show only the icon in the bar and dots in the popup, for screen sharing. |
| `brandColors` | `true` | Draw the icon in PayMe blue. When off, it takes the bar's text colour like other icons. A missing or rejected key always turns it red. |
| `storeUuid` | empty | Show one store only. |

## Network and privacy

The plugin connects only to `https://api.paymepos.com` or `https://api.paymepos.dev`, and only with your key. It sends nothing anywhere else.

- Every poll interval it fetches the 10 newest payments (`GET /finance/v1/client/payments`).
- Every 5 minutes, and right after a new payment, it fetches the daily totals for the last 30 days (`GET /finance/v1/client/paymentAggregates/pending` and `/closed`).
- With background refresh on, that comes to about 2 to 3 requests a minute. After a failure the plugin backs off, up to 5 minutes between tries. A rejected key stops polling until you refresh by hand.
- With several monitors, only one bar instance talks to PayMe. The others mirror it.
- Requests run through `curl` over HTTPS only and never follow a redirect, so the key cannot travel to another address. `curl` gets the key on stdin, never on its command line, and ignores any `~/.curlrc`.
- Every request times out after 10 seconds. A response is cut off and refused once it passes 512 KB, whether or not the server announces its size.
- Text from PayMe, such as card names, is shown as plain text and never as markup.

## Requirements

- Omarchy with the Quickshell bar
- `curl` 8.4 or newer, already on Omarchy
- `secret-tool` (package `libsecret`) and a running keyring such as `gnome-keyring`; Omarchy ships both
- `notify-send` (package `libnotify`), only for notifications
- `xdg-open`, already on Omarchy

## Remove

```bash
omarchy plugin remove com.paymepos.revenue
secret-tool clear application payme-omarchy
```

## Development

```bash
npm test
omarchy plugin validate .
qmllint -I "$OMARCHY_PATH/shell" Panel.qml
```

`qmllint` exits 255 without a message on `BarWidget.qml`, as it does on every plugin with a Quickshell `IpcHandler`. It cannot type those handlers. To check the widget, load it in the shell or in a scratch `qs -p` config.

`lib/payme.js` holds all parsing, totals and formatting. It has no Qt dependency, so the Node tests in `tests/` load it directly. `BarWidget.qml` owns the API calls and `Panel.qml` only displays what it is given.

The shell's file watcher does not follow symlinks. Develop in a real folder under `~/.config/omarchy/plugins/`, or sync a copy there.

## License

MIT
