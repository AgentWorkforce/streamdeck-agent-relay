# Agent Relay Sessions for Stream Deck

See what the coding agents on your Mac are doing, one Stream Deck button for each
session, and press a button to open its session.

You need macOS 13 or later and the Stream Deck app 7.1 or later. You do not need an
Agent Relay account or the Agent Relay app.

## Install

1. Download `com.agentrelay.sessions.streamDeckPlugin` from the
   [latest release](https://github.com/AgentWorkforce/streamdeck-agent-relay/releases/latest).
2. Double-click it and confirm in the Stream Deck app.
3. Drag **Agent Session** onto as many buttons as you like, for example two rows of four.

**The plugin downloads and runs a program.** Unless a recent enough copy is already
there, it downloads `agent-relay-node` (about 45 MB) the first time, from the
[Agent Relay releases on GitHub](https://github.com/AgentWorkforce/relay/releases). It
checks the file's SHA-256 and keeps it in `~/.agentworkforce/relay/observe`. This program
finds the sessions; for this plugin it only reads. If Agent Relay is already running on
your Mac and reports what sessions are doing, the plugin reads from that instead.
Removing the plugin does not remove the folder; you can delete it yourself.

## What a button shows

The agent's logo, the session's title, and the time since its last update. An agent without
a logo gets a tile with its first two letters. The project is shown only for a session
without a title.

| Button                       | State                                                 |
| ---------------------------- | ----------------------------------------------------- |
| Blue, a light runs around it | Working                                               |
| The same, with a half circle | In progress; it may be waiting for something          |
| Orange and pulsing, **!**    | **Needs you:** an approval                            |
| Orange and pulsing, **>_**   | **Needs you:** your input                             |
| Orange and pulsing, **?**    | **Needs you:** it asked you a question                |
| Orange, speech bubble        | **Your turn:** it finished its turn, maybe with a question |
| Grey, speech bubble          | The same, but you opened it here or an hour has passed |
| Green, check mark            | Done                                                  |
| Red, cross                   | Failed                                                |
| Red, square                  | Interrupted                                           |
| Grey, dash                   | Unknown                                               |

- **The edge is a clock** unless the session is working: one part lights up for every five
  minutes since the last update, and all twelve after an hour. It pulses softly when
  the agent cannot go on without you.
- **An outlined square**: a free button. Before the first list of sessions it says
  **STARTING**, **INSTALLING** (the download) or **NO RELAY** (the sessions cannot be
  read; the plugin keeps trying).
- **+2** on the last button: two more sessions have no button.
- **!** on the last button: the plugin is not connected to Agent Relay. The sessions stay
  where they were, with the state Unknown.

Sessions are placed from the top left. A session keeps its button until it ends, and
a free button goes to a session that has none. If you switch to a page with Agent Session
buttons in other places, the sessions are placed again. Chats that an app has merely loaded,
without reporting anything about them, get no button.

## What a press does

- A chat in the Codex or Claude desktop app opens there.
- A Claude session in Apple's Terminal: its tab comes to the front. macOS asks for a
  permission for this: turn on the Stream Deck app in **System Settings > Privacy &
  Security > Accessibility**.

Otherwise nothing opens, and the button briefly says why:

| Notice                   | Meaning                                                               |
| ------------------------ | --------------------------------------------------------------------- |
| No access                | The Accessibility permission is missing                               |
| Ambiguous                | More than one Claude session is open in Terminal, or two tabs match    |
| No match                 | No Terminal tab was found for it, or it runs in another terminal app    |
| In terminal              | Another agent in a terminal, such as Codex; not supported             |
| No terminal, No window, No tabs | There is nothing to bring to the front                         |
| Stale                    | The session changed or ended in the meantime                          |
| Unavailable              | It could not be opened                                                |

A warning triangle means that Agent Relay did not answer or the app did not open.

Terminal tabs are found by their titles, so Terminal must show the working directory and
the active process name there. For now, this works only while one Claude session is open in
Terminal.

## Privacy

Apart from the download above, this plugin's own code sends nothing off your computer. It
reads session titles, projects and states, and shows them on your Stream Deck. The Stream
Deck app stores which session is on which button, by the session's id, and logs whether the
plugin is connected.

## Development

You need a Mac with Node.js 24 and Xcode's command line tools (`xcode-select --install`).

```sh
npm ci
npm test
npm run build      # fills com.agentrelay.sessions.sdPlugin
npm run validate   # Elgato's checks
npm run pack       # builds, then writes dist/com.agentrelay.sessions.streamDeckPlugin
```

To try your build, double-click the packed file.

`src/plugin.js` talks to the Stream Deck app, `src/deck.js` keeps the buttons up to date,
and `src/card.js` draws them. The app draws SVG with Qt, which ignores some of it, such as an
`<svg>` inside another and lists of fonts, so look at changes in the app and not only in a
browser. The sessions come only from `watchSessions()` in
[`@agent-relay/core-bridge`](https://www.npmjs.com/package/@agent-relay/core-bridge). Do not
bundle that package into one file: it reads its version from its own `package.json` to
choose which release to download, so the build copies it whole.

To release, set the version in `package.json` (`1.2.3`), `package-lock.json` and
`manifest.json` (`1.2.3.0`), then push the tag `v1.2.3`. The release workflow builds the
plugin and attaches it to a GitHub release.

## License

[Apache-2.0](LICENSE), except for the logos in `src/logos`. Those are trademarks of their
owners, used only to show which agent a session belongs to; no endorsement is implied. See
[their notices](src/logos/LICENSE.txt).
