import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Server } from 'socket.io';

interface ServerPlayer {
  id: string;
  name: string;
  ready: boolean;
  isHost: boolean;
  skinId: string;
  heroId?: string;
  costumeVariant?: string;
  unlockedMaxMap: number;
}

interface ServerRoom {
  code: string;
  mode: 'coop' | 'versus';
  mapId: number;
  difficultyMode: 'normal' | 'hard' | 'nightmare';
  hostId: string;
  started: boolean;
  players: ServerPlayer[];
}

const PORT = Number(process.env.PORT) || 3000;
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  pingInterval: 5000,
  pingTimeout: 10000,
});

const rooms = new Map<string, ServerRoom>();
const socketToRoom = new Map<string, string>();

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
  } while (rooms.has(code));
  return code;
}

function sanitizeName(name: unknown): string {
  if (typeof name !== 'string') return 'Fighter';
  const cleaned = name.trim().slice(0, 18);
  return cleaned || 'Fighter';
}

function leaveCurrentRoom(socketId: string) {
  const code = socketToRoom.get(socketId);
  if (!code) return;
  socketToRoom.delete(socketId);

  const room = rooms.get(code);
  if (!room) return;

  const idx = room.players.findIndex((p) => p.id === socketId);
  if (idx !== -1) {
    const [removed] = room.players.splice(idx, 1);
    io.to(code).emit('player_left', { playerId: socketId, name: removed.name });
  }

  if (room.players.length === 0) {
    rooms.delete(code);
    return;
  }

  if (room.hostId === socketId) {
    room.hostId = room.players[0].id;
    room.players.forEach((p, i) => {
      p.isHost = i === 0;
      if (p.isHost) p.ready = true;
    });
  }

  io.to(code).emit('room_updated', room);
}

io.on('connection', (socket) => {
  socket.on('create_room', (payload: {
    name?: string;
    mode?: 'coop' | 'versus';
    mapId?: number;
    difficultyMode?: 'normal' | 'hard' | 'nightmare';
    skinId?: string;
    heroId?: string;
    costumeVariant?: string;
    unlockedMaxMap?: number;
  }, cb?: (res: { ok: boolean; room?: ServerRoom; error?: string }) => void) => {
    leaveCurrentRoom(socket.id);
    const code = generateRoomCode();
    const player: ServerPlayer = {
      id: socket.id,
      name: sanitizeName(payload?.name),
      ready: true,
      isHost: true,
      skinId: typeof payload?.skinId === 'string' ? payload.skinId : 'iron_vanguard',
      heroId: typeof payload?.heroId === 'string' ? payload.heroId : 'bulwark',
      costumeVariant: payload?.costumeVariant === 'alternate' ? 'alternate' : 'standard',
      unlockedMaxMap: Math.max(1, Math.min(10, Number(payload?.unlockedMaxMap) || 1)),
    };
    const room: ServerRoom = {
      code,
      mode: payload?.mode === 'versus' ? 'versus' : 'coop',
      mapId: Math.max(1, Math.min(10, Number(payload?.mapId) || 1)),
      difficultyMode:
        payload?.difficultyMode === 'hard' || payload?.difficultyMode === 'nightmare'
          ? payload.difficultyMode
          : 'normal',
      hostId: socket.id,
      started: false,
      players: [player],
    };
    rooms.set(code, room);
    socketToRoom.set(socket.id, code);
    socket.join(code);
    cb?.({ ok: true, room });
    io.to(code).emit('room_updated', room);
  });

  socket.on('join_room', (payload: {
    code?: string;
    name?: string;
    skinId?: string;
    heroId?: string;
    costumeVariant?: string;
    unlockedMaxMap?: number;
  }, cb?: (res: { ok: boolean; room?: ServerRoom; error?: string }) => void) => {
    const code = String(payload?.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      cb?.({ ok: false, error: 'Room not found. Check the 6-character code.' });
      return;
    }
    if (room.players.length >= 4) {
      cb?.({ ok: false, error: 'Room is full (4/4 players).' });
      return;
    }
    if (room.started) {
      cb?.({ ok: false, error: 'Match already in progress.' });
      return;
    }

    leaveCurrentRoom(socket.id);
    const player: ServerPlayer = {
      id: socket.id,
      name: sanitizeName(payload?.name),
      ready: false,
      isHost: false,
      skinId: typeof payload?.skinId === 'string' ? payload.skinId : 'iron_vanguard',
      heroId: typeof payload?.heroId === 'string' ? payload.heroId : 'bulwark',
      costumeVariant: payload?.costumeVariant === 'alternate' ? 'alternate' : 'standard',
      unlockedMaxMap: Math.max(1, Math.min(10, Number(payload?.unlockedMaxMap) || 1)),
    };
    room.players.push(player);
    socketToRoom.set(socket.id, code);
    socket.join(code);
    cb?.({ ok: true, room });
    io.to(code).emit('room_updated', room);
  });

  socket.on('leave_room', () => {
    const code = socketToRoom.get(socket.id);
    if (code) socket.leave(code);
    leaveCurrentRoom(socket.id);
  });

  socket.on('toggle_ready', () => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    const p = room.players.find((pl) => pl.id === socket.id);
    if (p && !p.isHost) {
      p.ready = !p.ready;
      io.to(code).emit('room_updated', room);
    }
  });

  socket.on('change_skin', (skinId: string) => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    const p = room.players.find((pl) => pl.id === socket.id);
    if (p && typeof skinId === 'string') {
      p.skinId = skinId;
      io.to(code).emit('room_updated', room);
    }
  });

  socket.on('change_hero', (payload: { heroId?: string; costumeVariant?: string }) => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    const p = room.players.find((pl) => pl.id === socket.id);
    if (p && typeof payload?.heroId === 'string') {
      p.heroId = payload.heroId;
      p.costumeVariant = payload.costumeVariant === 'alternate' ? 'alternate' : 'standard';
      io.to(code).emit('room_updated', room);
    }
  });

  socket.on('update_room_config', (cfg: {
    mode?: 'coop' | 'versus';
    mapId?: number;
    difficultyMode?: 'normal' | 'hard' | 'nightmare';
  }) => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    if (cfg.mode === 'coop' || cfg.mode === 'versus') room.mode = cfg.mode;
    if (typeof cfg.mapId === 'number') {
      const hostMax = room.players.find((p) => p.isHost)?.unlockedMaxMap ?? 1;
      room.mapId = Math.max(1, Math.min(hostMax, cfg.mapId));
    }
    if (cfg.difficultyMode === 'normal' || cfg.difficultyMode === 'hard' || cfg.difficultyMode === 'nightmare') {
      room.difficultyMode = cfg.difficultyMode;
    }
    io.to(code).emit('room_updated', room);
  });

  socket.on('start_game', (cb?: (res: { ok: boolean; error?: string }) => void) => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id) {
      cb?.({ ok: false, error: 'Only the host can start the match.' });
      return;
    }
    if (room.mode === 'versus' && room.players.length < 2) {
      cb?.({ ok: false, error: 'Versus mode requires at least 2 players.' });
      return;
    }
    const allReady = room.players.every((p) => p.ready || p.isHost);
    if (!allReady) {
      cb?.({ ok: false, error: 'All players must be ready.' });
      return;
    }
    room.started = true;
    cb?.({ ok: true });
    io.to(code).emit('game_started', room);
  });

  socket.on('return_to_lobby', () => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    room.started = false;
    room.players.forEach((p) => {
      if (!p.isHost) p.ready = false;
    });
    io.to(code).emit('returned_to_lobby', room);
  });

  socket.on('player_state', (state: unknown) => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    socket.to(code).emit('remote_player_state', {
      playerId: socket.id,
      state,
    });
  });

  socket.on('player_action', (action: unknown) => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    socket.to(code).emit('remote_player_action', {
      playerId: socket.id,
      action,
    });
  });

  socket.on('host_world_state', (worldState: unknown) => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    socket.to(code).emit('world_state_sync', worldState);
  });

  socket.on('enemy_hit_request', (hitPayload: unknown) => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    io.to(room.hostId).emit('enemy_hit_claim', {
      attackerId: socket.id,
      hit: hitPayload,
    });
  });

  socket.on('pvp_hit', (payload: { targetId: string; damage: number; knockback: [number, number, number]; heavy: boolean }) => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    if (payload?.targetId) {
      io.to(payload.targetId).emit('pvp_hit_received', {
        attackerId: socket.id,
        ...payload,
      });
    }
  });

  socket.on('revive_teammate', (targetId: string) => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    io.to(code).emit('teammate_revived', { reviverId: socket.id, targetId });
  });

  socket.on('chat_emote', (msg: { text: string; emote?: string; senderName: string }) => {
    const code = socketToRoom.get(socket.id);
    if (!code) return;
    io.to(code).emit('chat_emote_broadcast', {
      playerId: socket.id,
      senderName: sanitizeName(msg?.senderName),
      text: String(msg?.text || '').slice(0, 80),
      emote: msg?.emote ? String(msg.emote).slice(0, 24) : undefined,
      ts: Date.now(),
    });
  });

  socket.on('ping_check', (clientTime: number) => {
    socket.emit('pong_check', clientTime);
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom(socket.id);
  });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

async function bootstrap() {
  const assetsDir = path.resolve(process.cwd(), 'assets');
  if (fs.existsSync(assetsDir)) {
    app.use('/assets', express.static(assetsDir));
  }

  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`IRON REALM server listening on http://localhost:${PORT}`);
  });
}

bootstrap();
