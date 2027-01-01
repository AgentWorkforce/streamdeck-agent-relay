// Started by the Stream Deck app, which it talks to over a local WebSocket.
import { watchSessions } from '@agent-relay/core-bridge';
import { createDeck } from './deck.js';

const ACTION = 'com.agentrelay.sessions.session';
const argument = (name) => process.argv[process.argv.indexOf(`-${name}`) + 1];
const plugin = argument('pluginUUID');

const socket = new WebSocket(`ws://127.0.0.1:${Number(argument('port'))}`);
const send = (message) => socket.send(JSON.stringify(message));

socket.onopen = () => {
  send({ event: argument('registerEvent'), uuid: plugin });
  const watcher = watchSessions();
  let core = '';
  watcher.onCore((state) => {
    const text = [state.state, state.source ?? state.reason, state.version, state.message].filter(Boolean).join(' ');
    if (text !== core) send({ event: 'logMessage', payload: { message: `Agent Relay: ${(core = text)}` } });
  });
  const deck = createDeck({
    watcher,
    send,
    save: (boards) => send({ event: 'setGlobalSettings', context: plugin, payload: { boards } }),
  });
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.event === 'didReceiveGlobalSettings') deck.restore(message.payload.settings?.boards);
    else if (message.action === ACTION) void deck.event(message);
  };
  send({ event: 'getGlobalSettings', context: plugin });
  // `observe` stops with us: its stdin closes.
  socket.onclose = () => {
    watcher.close();
    process.exit(0);
  };
};
socket.onerror = () => process.exit(1);
