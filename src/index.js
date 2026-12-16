const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const readline = require('readline');
const yaml = require('js-yaml');
const mineflayer = require('mineflayer');
const minecraftData = require('minecraft-data');
const { ping } = require('minecraft-protocol');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const dashboardPage = require('./web/main');
const pkg = require('../package.json');
function applyEnvFlags(node, trail = []) {
  for (const [key, value] of Object.entries(node)) {
    const next = [...trail, key];
    if (typeof value === 'boolean') {
      const raw = (process.env[next.join('_').replace(/-/g, '_').toUpperCase()] || '').toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(raw)) node[key] = true;
      else if (['false', '0', 'no', 'off'].includes(raw)) node[key] = false;
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      applyEnvFlags(value, next);
    }
  }
}

function collectFlags(node, trail = [], out = {}) {
  for (const [key, value] of Object.entries(node)) {
    const next = [...trail, key];
    if (typeof value === 'boolean') out[next.join('.')] = value;
    else if (value && typeof value === 'object' && !Array.isArray(value)) collectFlags(value, next, out);
  }
  return out;
}

const KEYS = {
  name: 'name',
  accounts: 'accounts',
  serverHost: 'server.host',
  serverPort: 'server.port',
  serverVersion: 'server.version',
  serverViewDistance: 'server.view-distance',
  serverConnectTimeout: 'server.connect-timeout',
  serverKeepaliveTimeout: 'server.keepalive-timeout',
  dashboardHost: 'dashboard.host',
  dashboardPort: 'dashboard.port',
  dashboardRefreshInterval: 'dashboard.refresh-interval',
  dashboardSelfPingInterval: 'dashboard.self-ping-interval',
  positionEnabled: 'position.enabled',
  positionX: 'position.x',
  positionY: 'position.y',
  positionZ: 'position.z',
  startupCommandsDelay: 'startup-commands.delay',
  startupCommandsGap: 'startup-commands.gap',
  startupCommandsList: 'startup-commands.list',
  autoAuthEnabled: 'utils.auto-auth.enabled',
  autoAuthPassword: 'utils.auto-auth.password',
  autoAuthRegisterTrigger: 'utils.auto-auth.register-trigger',
  autoAuthLoginTrigger: 'utils.auto-auth.login-trigger',
  autoAuthRegisterCommand: 'utils.auto-auth.register-command',
  autoAuthLoginCommand: 'utils.auto-auth.login-command',
  antiAfkEnabled: 'utils.anti-afk.enabled',
  antiAfkSneak: 'utils.anti-afk.sneak',
  antiAfkInterval: 'utils.anti-afk.interval',
  antiAfkJumpDuration: 'utils.anti-afk.jump-duration',
  antiAfkJjumpDuration: 'utils.anti-afk.jump-duration',
  chatLog: 'utils.chat-log',
  autoReconnect: 'utils.auto-reconnect',
  autoReconnectDelay: 'utils.auto-reconnect-delay',
  maxReconnectDelay: 'utils.max-reconnect-delay',
  reconnectBackoffStep: 'utils.reconnect-backoff-step',
  serverWatchEnabled: 'utils.server-watch.enabled',
  serverWatchInterval: 'utils.server-watch.interval',
  serverWatchTimeout: 'utils.server-watch.timeout',
  serverWatchMaxTries: 'utils.server-watch.max-tries',
  serverWatchOfflinePattern: 'utils.server-watch.offline-pattern',
  periodicRejoinEnabled: 'utils.periodic-rejoin.enabled',
  periodicRejoinMinInterval: 'utils.periodic-rejoin.min-interval',
  periodicRejoinMaxInterval: 'utils.periodic-rejoin.max-interval',
  periodicRejoinReason: 'utils.periodic-rejoin.reason',
  circleWalkEnabled: 'movement.circle-walk.enabled',
  circleWalkRadius: 'movement.circle-walk.radius',
  circleWalkSpeed: 'movement.circle-walk.speed',
  circleWalkAngleStep: 'movement.circle-walk.angle-step',
  lookAroundEnabled: 'movement.look-around.enabled',
  lookAroundInterval: 'movement.look-around.interval',
  lookAroundPitchRange: 'movement.look-around.pitch-range',
  randomJumpEnabled: 'movement.random-jump.enabled',
  randomJumpInterval: 'movement.random-jump.interval',
  randomJumpDuration: 'movement.random-jump.jump-duration',
  modulesAvoidMobs: 'modules.avoid-mobs',
  modulesCombat: 'modules.combat',
  modulesBeds: 'modules.beds',
  modulesChat: 'modules.chat',
  avoidMobsSafeDistance: 'avoid-mobs.safe-distance',
  avoidMobsInterval: 'avoid-mobs.interval',
  avoidMobsBackDuration: 'avoid-mobs.back-duration',
  combatAttackMobs: 'combat.attack-mobs',
  combatAttackRange: 'combat.attack-range',
  combatAttackInterval: 'combat.attack-interval',
  combatAutoEat: 'combat.auto-eat',
  combatEatBelow: 'combat.eat-below',
  bedsNightStart: 'beds.night-start',
  bedsNightEnd: 'beds.night-end',
  bedsSearchDistance: 'beds.search-distance',
  bedsInterval: 'beds.interval',
  chatRespond: 'chat.respond',
  chatCommandsEnabled: 'chat.commands-enabled',
  chatCommandsPlayers: 'chat.commands-players',
  chatGreetings: 'chat.greetings',
  chatReply: 'chat.reply',
  discordEnabled: 'discord.enabled',
  discordWebhook: 'discord.webhook',
  discordEventsConnect: 'discord.events.connect',
  discordEventsDisconnect: 'discord.events.disconnect',
  discordColorsConnect: 'discord.colors.connect',
  discordColorsDisconnect: 'discord.colors.disconnect'
};

function nest(flat) {
  const out = {};
  for (const [key, value] of Object.entries(flat)) {
    if (!Object.hasOwn(KEYS, key)) {
      console.warn(`[Config] Unknown key ignored: ${key}`);
      continue;
    }
    const parts = KEYS[key].split('.');
    const last = parts.pop();
    let node = out;
    for (const part of parts) node = node[part] ??= {};
    node[last] = value;
  }
  return out;
}

function pick(node, dotted) {
  return dotted.split('.').reduce((cur, part) => (cur == null ? cur : cur[part]), node);
}

const rawConfig = yaml.load(fs.readFileSync(path.join(__dirname, '..', 'config.yml'), 'utf8'));
const config = nest(rawConfig);
applyEnvFlags(config);
let features = collectFlags(config);
const { server, dashboard, position, utils, movement, modules, combat, beds, chat, discord } = config;
const avoid = config['avoid-mobs'];
const startup = config['startup-commands'];
const watch = utils['server-watch'];
const maxChecks = watch['max-tries'] ?? 30;
const checkInterval = watch.interval ?? 300000;
const offlinePattern = new RegExp(watch['offline-pattern'], 'i');
const greetingWords = ((chat && chat.greetings) || []).filter(Boolean);
const greeting = greetingWords.length ? new RegExp(`\\b(${greetingWords.join('|')})\\b`, 'i') : null;
const account = config.accounts && config.accounts[0];

if (!account || !account.username) {
  console.error('[Config] config.yml needs at least one account with a username');
  process.exit(1);
}

const PORT = process.env.PORT || dashboard.port;
const serverHost = process.env.SERVER_HOST || server.host;
const serverPort = Number(process.env.SERVER_PORT) || server.port;
const LOG_LIMIT = 100;
const MAX_BODY = 1024;
const state = {
  connected: false,
  paused: false,
  startedAt: Date.now(),
  connectedAt: null,
  attempts: 0,
  serverOnline: null,
  serverCheckedAt: null,
  failedChecks: 0,
  lastDisconnect: null,
  lastKick: null
};
const logs = [];
const sockets = new Set();
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

let bot = null;
let busy = false;
let manualToken = 0;
let timers = [];
let reconnectTimer = null;
let reconnectGen = 0;
let connectTimer = null;

const log = (tag, message) => {
  const line = `[${tag}] ${message}`;
  console.log(line);
  const stored = `${new Date().toISOString()} ${line.slice(0, 500)}`;
  logs.push(stored);
  if (logs.length > LOG_LIMIT) logs.shift();
  if (sockets.size) {
    sendAll(JSON.stringify({ type: 'log', line: stored }));
    pushState();
  }
};
const uptime = () => Math.floor((Date.now() - state.startedAt) / 1000);
const round = (value) => Math.round(value * 10) / 10;
const span = (ms) => {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h ? `${h}h ${m}m` : m ? `${m}m ${total % 60}s` : `${total}s`;
};

function sendJson(res, code, body, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

const MASK = '********';

function publicConfig() {
  const copy = {};
  for (const key of Object.keys(rawConfig)) {
    const value = Object.hasOwn(KEYS, key) ? pick(config, KEYS[key]) : rawConfig[key];
    copy[key] = JSON.parse(JSON.stringify(value ?? null));
  }
  if ('serverHost' in copy) copy.serverHost = serverHost;
  if ('serverPort' in copy) copy.serverPort = serverPort;
  if ('dashboardPort' in copy) copy.dashboardPort = Number(PORT);
  (copy.accounts || []).forEach((entry) => { if (entry.password) entry.password = MASK; });
  if ('autoAuthPassword' in copy) copy.autoAuthPassword = (process.env.AUTH_PASSWORD || copy.autoAuthPassword) ? MASK : '';
  if ('discordWebhook' in copy) copy.discordWebhook = (process.env.DISCORD_WEBHOOK_URL || copy.discordWebhook) ? MASK : '';
  return copy;
}

let shownConfig = publicConfig();

function sendHtml(res, code, html, head) {
  res.writeHead(code, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY'
  });
  res.end(head ? undefined : html);
}

function currentStatus() {
  if (state.paused) return 'stopped';
  return state.connected ? 'connected' : 'disconnected';
}

function liveState() {
  const live = bot && state.connected ? bot : null;
  const pos = live && live.entity ? live.entity.position : null;
  return {
    status: currentStatus(),
    startedAt: state.startedAt,
    connectedAt: state.connectedAt,
    reconnectAttempts: state.attempts,
    server: {
      online: state.serverOnline,
      checkedAt: state.serverCheckedAt,
      failedChecks: state.failedChecks,
      maxChecks
    },
    player: live ? {
      position: pos ? [round(pos.x), round(pos.y), round(pos.z)] : null,
      health: live.health,
      food: live.food,
      latency: live.player ? live.player.ping : null,
      dimension: live.game ? live.game.dimension : null,
      playersOnline: Object.keys(live.players).length
    } : null,
    lastDisconnect: state.lastDisconnect,
    lastKick: state.lastKick
  };
}

function details() {
  const live = liveState();
  return {
    name: config.name,
    version: pkg.version,
    now: Date.now(),
    ...live,
    account: { username: account.username, type: account.type },
    server: { host: serverHost, port: serverPort, version: server.version, ...live.server },
    autoReconnect: !!utils['auto-reconnect'],
    config: shownConfig,
    features,
    logs
  };
}

function wsFrame(opcode, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const size = body.length;
  let head;
  if (size < 126) {
    head = Buffer.from([0x80 | opcode, size]);
  } else if (size < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x80 | opcode;
    head[1] = 126;
    head.writeUInt16BE(size, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(size), 2);
  }
  return Buffer.concat([head, body]);
}

function writeFrame(socket, frame) {
  if (socket.destroyed) return;
  if (socket.writableLength > 1048576) return socket.destroy();
  socket.write(frame);
}

function sendAll(text) {
  const frame = wsFrame(1, text);
  for (const socket of sockets) writeFrame(socket, frame);
}

let pushTimer = null;
let lastState = '';
let liveTimers = [];

function pushState() {
  if (pushTimer || !sockets.size) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    if (!sockets.size) return;
    const body = JSON.stringify(liveState());
    if (body === lastState) return;
    lastState = body;
    sendAll(`{"type":"state","now":${Date.now()},"data":${body}}`);
  }, 200);
}

function heartbeat() {
  const ping = wsFrame(9, Buffer.alloc(0));
  for (const socket of sockets) {
    if (!socket.alive) {
      socket.destroy();
      continue;
    }
    socket.alive = false;
    writeFrame(socket, ping);
  }
}

function startLive() {
  if (liveTimers.length) return;
  liveTimers = [setInterval(pushState, dashboard['refresh-interval']), setInterval(heartbeat, 30000)];
}

function stopLive() {
  liveTimers.forEach(clearInterval);
  liveTimers = [];
  clearTimeout(pushTimer);
  pushTimer = null;
  lastState = '';
}

function wsRead(socket, chunk) {
  socket.wsBuffer = socket.wsBuffer ? Buffer.concat([socket.wsBuffer, chunk]) : chunk;
  while (socket.wsBuffer.length >= 2) {
    const buf = socket.wsBuffer;
    const opcode = buf[0] & 0x0f;
    let size = buf[1] & 0x7f;
    let offset = 2;
    if (!(buf[1] & 0x80) || size === 127) return socket.destroy();
    if (size === 126) {
      if (buf.length < 4) return;
      size = buf.readUInt16BE(2);
      offset = 4;
    }
    if (size > 1024) return socket.destroy();
    if (buf.length < offset + 4 + size) return;
    const mask = buf.subarray(offset, offset + 4);
    const payload = Buffer.from(buf.subarray(offset + 4, offset + 4 + size));
    for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    socket.wsBuffer = buf.subarray(offset + 4 + size);
    socket.alive = true;
    if (opcode === 0x8) {
      writeFrame(socket, wsFrame(8, Buffer.alloc(0)));
      return socket.end();
    }
    if (opcode === 0x9) writeFrame(socket, wsFrame(0xa, payload));
    else if (opcode === 0x1 && payload.toString() === 'sync') writeFrame(socket, wsFrame(1, JSON.stringify({ type: 'snapshot', data: details() })));
  }
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function acceptSocket(req, socket) {
  let pathname;
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch {
    pathname = '';
  }
  const key = req.headers['sec-websocket-key'];
  const upgrade = String(req.headers.upgrade || '').toLowerCase();
  if (pathname !== '/ws' || !key || upgrade !== 'websocket' || !sameOrigin(req)) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  socket.setTimeout(0);
  socket.alive = true;
  socket.wsBuffer = null;
  sockets.add(socket);
  const drop = () => {
    sockets.delete(socket);
    socket.destroy();
    if (!sockets.size) stopLive();
  };
  socket.on('data', (chunk) => wsRead(socket, chunk));
  socket.on('close', drop);
  socket.on('error', drop);
  socket.on('end', drop);
  writeFrame(socket, wsFrame(1, JSON.stringify({ type: 'snapshot', data: details() })));
  startLive();
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) return reject(Object.assign(new Error('payload too large'), { code: 413 }));
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}'));
      } catch {
        reject(Object.assign(new Error('invalid json'), { code: 400 }));
      }
    });
    req.on('error', reject);
  });
}

const actions = {
  join: () => joinServer(),
  disconnect: () => leaveServer(),
  reconnect: () => reconnectServer()
};

const clean = (text) => String(text == null ? '' : text).replace(/[\u0000-\u001f\u007f\u00a7]+/g, ' ').trim();

function parseBool(value) {
  const text = String(value || '').toLowerCase();
  if (['true', 'on', '1', 'yes'].includes(text)) return true;
  if (['false', 'off', '0', 'no'].includes(text)) return false;
  return null;
}

const TELLRAW_PREFIX = '/tellraw @a ';
let outboxAt = 0;

function tellraw(items) {
  const commands = [];
  let current = [];
  const flush = () => {
    if (!current.length) return;
    commands.push(`${TELLRAW_PREFIX}${JSON.stringify(current)}`);
    current = [];
  };
  for (const [label, value, color] of items) {
    const pieces = [];
    if (label) pieces.push({ text: `${clean(label).slice(0, 60)} `, color: 'gray' });
    pieces.push({ text: clean(value).slice(0, 140), color });
    const next = current.length ? [...current, { text: ' | ', color: 'dark_gray' }, ...pieces] : pieces;
    if (current.length && TELLRAW_PREFIX.length + JSON.stringify(next).length > 250) {
      flush();
      current = [...pieces];
    } else {
      current = next;
    }
  }
  flush();
  return commands;
}

function announce(groups) {
  if (!bot || !state.connected) return;
  const target = bot;
  groups.flatMap((items) => tellraw(items)).forEach((command) => {
    const at = Math.max(Date.now(), outboxAt);
    outboxAt = at + 300;
    setTimeout(() => {
      if (bot === target && state.connected) target.chat(command);
    }, at - Date.now());
  });
}

function statusItems() {
  const live = liveState();
  const p = live.player;
  const items = [['Uptime', span(Date.now() - state.startedAt), 'aqua']];
  if (state.connectedAt) items.push(['Connected', span(Date.now() - state.connectedAt), 'green']);
  else items.push(['Attempt', String(state.attempts), 'gold']);
  if (p) {
    if (p.health != null) items.push(['Health', `${p.health}/20`, 'red']);
    if (p.food != null) items.push(['Food', `${p.food}/20`, 'gold']);
    if (p.latency != null) items.push(['Ping', `${p.latency}ms`, 'light_purple']);
    items.push(['Players', String(p.playersOnline), 'yellow']);
    if (p.position) items.push(['Pos', p.position.map(Math.floor).join(', '), '#FF69B4']);
    if (p.dimension) items.push(['Dim', String(p.dimension).replace('minecraft:', ''), '#87CEEB']);
  }
  items.push(['Version', String(server.version), '#FFA500']);
  return items;
}

function runStatus() {
  const items = statusItems();
  const plain = items.map(([label, value]) => `${label} ${value}`).join(' | ');
  announce([items]);
  return { ok: true, result: state.connected ? plain : `${currentStatus()} | ${plain}` };
}

function parseGo(text) {
  const parts = text.replace(/,/g, ' ').split(/\s+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return null;
  const here = bot.entity.position.floored();
  const coords = [];
  for (const [index, axis] of ['x', 'y', 'z'].entries()) {
    const token = parts[index];
    const relative = /^~(-?\d+(?:\.\d+)?)?$/.exec(token);
    if (relative) coords.push(Math.floor(here[axis] + (relative[1] ? Number(relative[1]) : 0)));
    else if (/^-?\d+(?:\.\d+)?$/.test(token)) coords.push(Math.floor(Number(token)));
    else return null;
  }
  const action = (parts[3] || '').toLowerCase();
  if (action && action !== 'punch' && action !== 'mine') return null;
  return { x: coords[0], y: coords[1], z: coords[2], action };
}

function withTimeout(promise, ms, onTimeout) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        onTimeout();
        reject(new Error('Timed out'));
      }, ms);
    })
  ]).finally(() => clearTimeout(timer));
}

async function performGo(target, spec, token) {
  const { x, y, z, action } = spec;
  target.pathfinder.setMovements(new Movements(target, minecraftData(server.version)));
  target.setControlState('sneak', false);
  try {
    const goal = action ? new goals.GoalNear(x, y, z, 3) : new goals.GoalBlock(x, y, z);
    await withTimeout(target.pathfinder.goto(goal), 120000, () => target.pathfinder.setGoal(null));
    if (token !== manualToken) return null;
    const here = target.entity.position;
    const point = here.offset(x - here.x, y - here.y, z - here.z);
    const where = `${x} ${y} ${z}`;
    if (!action) return [['Arrived at', where, 'green']];
    if (action === 'mine') {
      const block = target.blockAt(point);
      if (!block || block.name === 'air' || block.name.endsWith('_air')) return [['Nothing to mine at', where, 'red']];
      if (!block.diggable) return [[`Cannot mine ${block.name} at`, where, 'red']];
      await withTimeout(target.dig(block), 120000, () => target.stopDigging());
      return token === manualToken ? [[`Mined ${block.name} at`, where, 'green']] : null;
    }
    const center = point.offset(0.5, 0.5, 0.5);
    const victim = Object.values(target.entities).find((e) =>
      e !== target.entity && e.position && !['object', 'orb', 'global', 'other'].includes(e.type) && e.position.distanceTo(center) < 1.5
    );
    if (victim) {
      target.attack(victim);
      return [[`Punched ${victim.username || victim.name || 'entity'} at`, where, 'green']];
    }
    await target.lookAt(center, true);
    target.swingArm();
    return [['Punched the block at', where, 'green']];
  } finally {
    if (bot === target && state.connected && token === manualToken) applySneak(target);
  }
}

function startGo(text) {
  if (!bot || !state.connected) return { ok: false, result: 'Bot not connected' };
  const spec = parseGo(text);
  if (!spec) return { ok: false, result: 'Usage: go <x y z> [punch|mine], use ~ for relative coordinates' };
  const target = bot;
  const token = ++manualToken;
  busy = true;
  const where = `${spec.x} ${spec.y} ${spec.z}`;
  const plan = spec.action ? `${where} then ${spec.action}` : where;
  announce([[['Going to', plan, 'aqua']]]);
  performGo(target, spec, token)
    .then((items) => {
      if (items && token === manualToken) announce([items]);
    })
    .catch((err) => {
      if (token === manualToken) announce([[['', `Failed: ${err.message}`, 'red']]]);
    })
    .finally(() => {
      if (token === manualToken) busy = false;
    });
  return { ok: true, result: `going to ${plan}` };
}

function toggleNames() {
  return Object.keys(KEYS).filter((key) => typeof pick(config, KEYS[key]) === 'boolean');
}

function setPath(node, dotted, value) {
  const parts = dotted.split('.');
  const last = parts.pop();
  parts.reduce((cur, part) => cur[part], node)[last] = value;
}

function runSwitch(args) {
  const [rawName, rawValue] = args.split(/\s+/).filter(Boolean);
  const names = toggleNames();
  if (!rawName) {
    announce([names.map((item, index) => [index ? '' : 'Toggles', item, 'aqua'])]);
    return { ok: true, result: `Toggles: ${names.join(', ')}` };
  }
  const name = names.find((item) => item.toLowerCase() === rawName.toLowerCase());
  if (!name) return { ok: false, result: `Unknown toggle: ${clean(rawName).slice(0, 40)}. Use switch with no arguments to list them` };
  if (rawValue === undefined) {
    const now = pick(config, KEYS[name]);
    announce([[[name, String(now), now ? 'green' : 'red']]]);
    return { ok: true, result: `${name}=${now}` };
  }
  const value = parseBool(rawValue);
  if (value === null) return { ok: false, result: 'Value must be true or false' };
  setPath(config, KEYS[name], value);
  features = collectFlags(config);
  shownConfig = publicConfig();
  if (bot && state.connected) applySneak(bot);
  log('Switch', `${name}=${value}`);
  announce([[[name, String(value), value ? 'green' : 'red']]]);
  if (sockets.size) sendAll(JSON.stringify({ type: 'snapshot', data: details() }));
  return { ok: true, result: `${name}=${value}` };
}

function runHelp() {
  announce([[
    ['!status', 'bot details', 'aqua'],
    ['!go', '<x y z> [punch|mine]', 'green'],
    ['!switch', '<name> <true|false>', 'gold']
  ]]);
  return { ok: true, result: 'status, go <x y z> [punch|mine], switch <name> <true|false>, join, disconnect, reconnect, say <text>, cmd <command>' };
}

function runCommand(raw, source = 'api') {
  const input = clean(raw);
  const space = input.indexOf(' ');
  const name = (space < 0 ? input : input.slice(0, space)).toLowerCase();
  const args = space < 0 ? '' : input.slice(space + 1).trim();
  if (name === 'help') return runHelp();
  if (name === 'status') return runStatus();
  if (name === 'go') return startGo(args);
  if (name === 'switch') return runSwitch(args);
  if (source === 'chat') return { ok: false, result: 'Unknown command, try !help' };
  if (name === 'join') return { ok: true, result: joinServer() };
  if (name === 'disconnect') return { ok: true, result: leaveServer() };
  if (name === 'reconnect') return { ok: true, result: reconnectServer() };
  if (!bot || !state.connected) return { ok: false, result: 'Bot not connected' };
  if (name === 'say' && args) {
    bot.chat(args);
    return { ok: true, result: 'sent' };
  }
  if (name === 'cmd' && args) {
    bot.chat(`/${args}`);
    return { ok: true, result: 'sent' };
  }
  return { ok: false, result: 'Unknown command. Use help to list them' };
}

function handleCmd(req, res, url) {
  if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' }, { Allow: 'GET' });
  if (req.headers['sec-fetch-site'] === 'cross-site') return sendJson(res, 403, { ok: false, error: 'cross-site requests are not allowed' });
  const input = url.searchParams.get('input');
  if (!input || !input.trim() || input.length > 256) {
    return sendJson(res, 400, { ok: false, error: 'input is required (max 256 characters), for example ?input=status, ?input=say Hello or ?input=cmd time set day' });
  }
  const outcome = runCommand(input);
  log('Api', `Command: ${input.replace(/[\r\n]+/g, ' ').slice(0, 100)}`);
  sendJson(res, outcome.ok ? 200 : 409, { ok: outcome.ok, input, result: outcome.result });
}

async function handleApi(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' }, { Allow: 'POST' });
  try {
    const body = await readJson(req);
    const action = body && body.action;
    if (typeof action !== 'string' || !Object.hasOwn(actions, action)) {
      return sendJson(res, 400, { ok: false, error: 'action must be join, disconnect or reconnect' });
    }
    sendJson(res, 200, { ok: true, status: actions[action]() });
  } catch (err) {
    if (err.code === 413) res.once('finish', () => req.socket.destroy());
    sendJson(res, err.code || 400, { ok: false, error: err.message });
  }
}

const web = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    return sendJson(res, 400, { ok: false, error: 'bad request' });
  }
  const pathname = url.pathname;

  if (pathname === '/api/cmd') return handleCmd(req, res, url);
  if (pathname === '/api') return handleApi(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { ok: false, error: 'method not allowed' }, { Allow: 'GET, HEAD' });
  }
  if (pathname === '/') {
    return sendHtml(res, 200, dashboardPage.render(details()), req.method === 'HEAD');
  }
  if (pathname === '/health') return sendJson(res, 200, details());
  if (pathname === '/ping') return res.end('pong');
  sendJson(res, 404, { ok: false, error: 'not found' });
});

web.on('upgrade', acceptSocket);
web.listen(PORT, dashboard.host, () => log('Server', `Listening on port ${PORT}`));

const publicUrl = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
if (publicUrl) {
  setInterval(() => fetch(`${publicUrl}/ping`).catch((err) => log('KeepAlive', err.message)), dashboard['self-ping-interval']);
}

async function notify(text, event) {
  const url = process.env.DISCORD_WEBHOOK_URL || (discord && discord.webhook);
  if (!discord || !discord.enabled || !url) return;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: config.name,
        embeds: [{ description: text, color: discord.colors[event], timestamp: new Date().toISOString() }]
      })
    });
  } catch (err) {
    log('Discord', err.message);
  }
}

function every(name, task, delay) {
  if (!(delay > 0)) return;
  timers.push(setInterval(() => {
    if (!bot || !state.connected || busy) return;
    Promise.resolve().then(task).catch((err) => log(name, err.message));
  }, delay));
}

function stopTimers() {
  timers.forEach(clearInterval);
  timers = [];
  busy = false;
  manualToken++;
}

function pulse(target, control, duration) {
  target.setControlState(control, true);
  setTimeout(() => target.setControlState(control, false), duration);
}

function reconnectDelay() {
  return Math.min(
    utils['auto-reconnect-delay'] + state.attempts * utils['reconnect-backoff-step'],
    utils['max-reconnect-delay']
  );
}

function serverOnline() {
  return new Promise((resolve) => {
    let done = false;
    const finish = (online) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      state.serverOnline = online;
      state.serverCheckedAt = new Date().toISOString();
      resolve(online);
    };
    const timer = setTimeout(() => finish(false), watch.timeout);
    ping({ host: serverHost, port: serverPort }, (err, result) => {
      const version = result && result.version ? String(result.version.name) : '';
      finish(!err && !!result && !offlinePattern.test(version));
    });
  });
}

function cancelReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  reconnectGen++;
}

function scheduleReconnect(delay) {
  if (reconnectTimer || state.paused) return;
  const generation = reconnectGen;
  if (delay === undefined) {
    state.attempts++;
    delay = reconnectDelay();
    log('Bot', `Reconnecting in ${delay / 1000}s (attempt ${state.attempts})`);
  }
  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;
    if (watch.enabled) {
      if (!(await serverOnline())) {
        if (generation !== reconnectGen || state.paused) return;
        state.failedChecks++;
        if (maxChecks > 0 && state.failedChecks >= maxChecks) {
          state.paused = true;
          log('Watch', `Server still offline after ${maxChecks} checks, stopping. Use the join action to start again`);
          if (discord && discord.events && discord.events.disconnect) {
            notify(`Server offline after ${maxChecks} checks, bot stopped`, 'disconnect');
          }
          return;
        }
        log('Watch', `Server offline, check ${state.failedChecks}${maxChecks > 0 ? `/${maxChecks}` : ''}, next in ${checkInterval / 1000}s`);
        scheduleReconnect(checkInterval);
        return;
      }
      state.failedChecks = 0;
    }
    if (generation !== reconnectGen || state.paused) return;
    createBot();
  }, delay);
}

function joinServer() {
  if (state.connected && !state.paused) return 'already-connected';
  state.paused = false;
  cancelReconnect();
  state.attempts = 0;
  state.failedChecks = 0;
  log('Api', 'Join requested');
  createBot();
  return 'joining';
}

function reconnectServer() {
  state.paused = false;
  cancelReconnect();
  state.attempts = 0;
  state.failedChecks = 0;
  state.connected = false;
  state.connectedAt = null;
  log('Api', 'Reconnect requested');
  createBot();
  return 'reconnecting';
}

function leaveServer() {
  if (state.paused) return 'already-stopped';
  state.paused = true;
  cancelReconnect();
  const wasConnected = state.connected;
  state.connected = false;
  state.connectedAt = null;
  teardown();
  log('Api', 'Disconnect requested');
  if (wasConnected && discord && discord.events && discord.events.disconnect) {
    notify('Disconnected: requested through the API', 'disconnect');
  }
  return 'stopped';
}

function teardown() {
  stopTimers();
  clearTimeout(connectTimer);
  if (!bot) return;
  try {
    bot.removeAllListeners();
    bot.on('error', () => {});
    bot.end();
  } catch (err) {
    log('Cleanup', err.message);
  }
  bot = null;
}

function setupAuth(target) {
  const auth = utils['auto-auth'];
  const password = process.env.AUTH_PASSWORD || (auth && auth.password);
  if (!auth || !auth.enabled || !password) return;
  let done = false;
  target.on('messagestr', (message) => {
    if (done) return;
    const text = message.toLowerCase();
    if (text.includes(auth['register-trigger'])) {
      done = true;
      target.chat(auth['register-command'].replaceAll('{password}', password));
      log('Auth', 'Register sent');
    } else if (text.includes(auth['login-trigger'])) {
      done = true;
      target.chat(auth['login-command'].replaceAll('{password}', password));
      log('Auth', 'Login sent');
    }
  });
}

function applySneak(target) {
  if (target) target.setControlState('sneak', !!(utils['anti-afk'].enabled && utils['anti-afk'].sneak));
}

function scheduleRejoin(target) {
  const options = utils['periodic-rejoin'];
  if (!options) return;
  const low = Math.min(options['min-interval'], options['max-interval']);
  const high = Math.max(options['min-interval'], options['max-interval']);
  if (!Number.isFinite(low) || !Number.isFinite(high) || low <= 0) return;
  const minutes = Math.floor(Math.random() * (high - low + 1)) + low;
  timers.push(setTimeout(() => {
    if (bot !== target || !state.connected) return;
    if (options.enabled) target.quit(options.reason);
    else scheduleRejoin(target);
  }, minutes * 60000));
}

function startModules(target) {
  const registry = minecraftData(server.version);
  const moves = new Movements(target, registry);
  const { GoalBlock } = goals;
  const anti = utils['anti-afk'];
  const walk = movement['circle-walk'];
  const look = movement['look-around'];
  const jump = movement['random-jump'];

  if (position.enabled) {
    target.pathfinder.setMovements(moves);
    target.pathfinder.setGoal(new GoalBlock(position.x, position.y, position.z));
  }

  applySneak(target);

  every('AntiAfk', () => {
    if (anti.enabled) pulse(target, 'jump', anti['jump-duration']);
  }, anti.interval);

  let angle = 0;
  every('CircleWalk', () => {
    if (!walk.enabled) return;
    const here = target.entity.position;
    const x = Math.floor(here.x + Math.cos(angle) * walk.radius);
    const z = Math.floor(here.z + Math.sin(angle) * walk.radius);
    target.pathfinder.setMovements(moves);
    target.pathfinder.setGoal(new GoalBlock(x, Math.floor(here.y), z));
    angle += (walk['angle-step'] * Math.PI) / 180;
  }, walk.speed);

  every('LookAround', () => {
    if (!look.enabled) return;
    target.look(Math.random() * Math.PI * 2, ((Math.random() - 0.5) * look['pitch-range'] * Math.PI) / 180, true);
  }, look.interval);

  every('RandomJump', () => {
    if (jump.enabled) pulse(target, 'jump', jump['jump-duration']);
  }, jump.interval);

  every('AvoidMobs', () => {
    if (!modules['avoid-mobs']) return;
    const near = Object.values(target.entities).some((e) =>
      e.position &&
      (e.type === 'mob' || (e.type === 'player' && e.username !== target.username)) &&
      target.entity.position.distanceTo(e.position) < avoid['safe-distance']
    );
    if (near) pulse(target, 'back', avoid['back-duration']);
  }, avoid.interval);

  every('Combat', () => {
    if (!modules.combat || !combat['attack-mobs']) return;
    const mob = Object.values(target.entities).find((e) =>
      e.type === 'mob' && e.position && target.entity.position.distanceTo(e.position) < combat['attack-range']
    );
    if (mob) target.attack(mob);
  }, combat['attack-interval']);

  let eating = false;
  target.on('health', async () => {
    if (!modules.combat || !combat['auto-eat'] || eating || target.food >= combat['eat-below']) return;
    const food = target.inventory.items().find((item) => registry.itemsByName[item.name]?.food);
    if (!food) return;
    eating = true;
    try {
      await target.equip(food, 'hand');
      await target.consume();
    } catch (err) {
      log('AutoEat', err.message);
    } finally {
      eating = false;
    }
  });

  every('Beds', async () => {
    if (!modules.beds) return;
    const time = target.time.timeOfDay;
    if (time < beds['night-start'] || time > beds['night-end'] || target.isSleeping) return;
    const bed = target.findBlock({ matching: (block) => target.isABed(block), maxDistance: beds['search-distance'] });
    if (bed) await target.sleep(bed).catch(() => {});
  }, beds.interval);

  const lastCommand = new Map();
  target.on('chat', (username, message) => {
    if (username === target.username) return;
    if (utils['chat-log']) log('Chat', `${username}: ${message}`);
    if (message.startsWith('!')) {
      if (!chat || chat['commands-enabled'] === false) return;
      const allowed = (chat['commands-players'] || []).map((name) => String(name).toLowerCase());
      if (allowed.length && !allowed.includes(username.toLowerCase())) return;
      const now = Date.now();
      if (now - (lastCommand.get(username) || 0) < 1000) return;
      if (lastCommand.size > 100) lastCommand.clear();
      lastCommand.set(username, now);
      const outcome = runCommand(message.slice(1), 'chat');
      if (!outcome.ok) announce([[['', outcome.result, 'red']]]);
      return;
    }
    if (modules.chat && chat && chat.respond && greeting && chat.reply && greeting.test(message)) {
      target.chat(chat.reply.replaceAll('{player}', username));
    }
  });

  scheduleRejoin(target);

  startup.list.forEach((command, index) => {
    timers.push(setTimeout(() => {
      if (bot === target && state.connected) target.chat(command);
    }, startup.delay + index * startup.gap));
  });
}

function createBot() {
  teardown();
  log('Bot', `Connecting to ${serverHost}:${serverPort}`);

  try {
    bot = mineflayer.createBot({
      username: account.username,
      password: account.password || undefined,
      auth: account.type,
      host: serverHost,
      port: serverPort,
      version: server.version,
      checkTimeoutInterval: server['keepalive-timeout'],
      viewDistance: server['view-distance'] || (position.enabled ? 'short' : 'tiny')
    });
  } catch (err) {
    log('Bot', `Failed to create bot: ${err.message}`);
    scheduleReconnect();
    return;
  }

  const current = bot;
  current.loadPlugin(pathfinder);
  setupAuth(current);

  connectTimer = setTimeout(() => {
    if (!state.connected) {
      log('Bot', `No spawn within ${server['connect-timeout'] / 1000}s`);
      scheduleReconnect();
    }
  }, server['connect-timeout']);

  current.once('spawn', () => {
    clearTimeout(connectTimer);
    state.connected = true;
    state.connectedAt = Date.now();
    state.attempts = 0;
    log('Bot', 'Spawned');
    startModules(current);
    if (discord && discord.events && discord.events.connect) {
      notify(`Connected to \`${serverHost}\``, 'connect');
    }
  });

  current.on('end', (reason) => {
    const after = state.connectedAt ? ` after ${span(Date.now() - state.connectedAt)} connected` : '';
    log('Bot', `Disconnected: ${reason || 'unknown'}${after}`);
    state.connected = false;
    state.connectedAt = null;
    state.lastDisconnect = { reason: reason || 'unknown', at: new Date().toISOString() };
    stopTimers();
    clearTimeout(connectTimer);
    if (discord && discord.events && discord.events.disconnect && reason !== utils['periodic-rejoin'].reason) {
      notify(`Disconnected: ${reason || 'unknown'}`, 'disconnect');
    }
    if (bot === current) teardown();
    if (utils['auto-reconnect']) scheduleReconnect();
  });

  current.on('kicked', (reason) => {
    const text = typeof reason === 'string' ? reason : JSON.stringify(reason);
    state.lastKick = { reason: text.slice(0, 500), at: new Date().toISOString() };
    log('Kick', text);
  });

  current.on('error', (err) => log('Bot', err.message));
}

readline.createInterface({ input: process.stdin, terminal: false }).on('line', (line) => {
  if (line.trim()) log('Console', runCommand(line).result);
});

process.on('uncaughtException', (err) => {
  log('Fatal', err.message);
  if (!state.connected && !state.paused && utils['auto-reconnect']) scheduleReconnect();
});

process.on('unhandledRejection', (reason) => log('Fatal', String(reason)));
['SIGINT', 'SIGTERM'].forEach((signal) => process.on(signal, () => process.exit(0)));

createBot();
