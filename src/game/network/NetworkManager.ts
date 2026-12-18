import { io, type Socket } from 'socket.io-client';
import type { ArmorSkinId, ChatMessage, DamageType, DifficultyMode, HeroCostumeId, HeroId, RoomState } from '../types';

export interface RemotePlayerSnapshot {
  pos: [number, number, number];
  rotY: number;
  vel: [number, number, number];
  action: string;
  animTime: number;
  hp: number;
  maxHp: number;
  stamina: number;
  energy: number;
  dead: boolean;
  revivesLeft: number;
  skinId: ArmorSkinId;
  heroId?: HeroId;
  costumeVariant?: HeroCostumeId;
}

export interface EnemySyncSnapshot {
  id: number;
  type: string;
  name: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  hp: number;
  maxHp: number;
  aiState: string;
  action: string;
  bossPhase: number;
  isUnblockable: boolean;
  bossUltimateCharge: number;
  isElite: boolean;
}

export interface HostWorldSync {
  wave: number;
  waveBreakTimer: number;
  crumbleStage: number;
  currentSafeRadius: number;
  enemies: EnemySyncSnapshot[];
  pickups: Array<{ id: number; active: boolean }>;
  matchResult?: 'victory' | 'defeat';
}

export class NetworkManager {
  private socket: Socket | null = null;
  public connected = false;
  public myId = '';
  public room: RoomState | null = null;
  public pingMs = 0;
  private pingTimer: number | null = null;

  public onRoomUpdated?: (room: RoomState | null) => void;
  public onGameStarted?: (room: RoomState) => void;
  public onReturnedToLobby?: (room: RoomState) => void;
  public onPlayerLeft?: (data: { playerId: string; name: string }) => void;
  public onRemotePlayerState?: (data: { playerId: string; state: RemotePlayerSnapshot }) => void;
  public onRemotePlayerAction?: (data: { playerId: string; action: { kind: string; emote?: string; heroId?: HeroId } }) => void;
  public onWorldStateSync?: (world: HostWorldSync) => void;
  public onEnemyHitClaim?: (data: {
    attackerId: string;
    hit: {
      enemyId: number;
      damage: number;
      heavy: boolean;
      isGrab: boolean;
      knockX: number;
      knockZ: number;
      damageType?: DamageType;
    };
  }) => void;
  public onPvpHitReceived?: (data: { attackerId: string; damage: number; knockback: [number, number, number]; heavy: boolean }) => void;
  public onTeammateRevived?: (data: { reviverId: string; targetId: string }) => void;
  public onChatMessage?: (msg: ChatMessage) => void;
  public onPingUpdated?: (ms: number) => void;

  public connect(): Promise<string> {
    if (this.socket && this.connected) return Promise.resolve(this.myId);

    return new Promise((resolve) => {
      if (!this.socket) {
        this.socket = io(window.location.origin, {
          transports: ['websocket', 'polling'],
          reconnection: true,
        });

        this.socket.on('connect', () => {
          this.connected = true;
          this.myId = this.socket?.id || '';
          this.startPingLoop();
          resolve(this.myId);
        });

        this.socket.on('disconnect', () => {
          this.connected = false;
        });

        this.socket.on('room_updated', (room: RoomState) => {
          this.room = room;
          this.onRoomUpdated?.(room);
        });

        this.socket.on('game_started', (room: RoomState) => {
          this.room = room;
          this.onGameStarted?.(room);
        });

        this.socket.on('returned_to_lobby', (room: RoomState) => {
          this.room = room;
          this.onReturnedToLobby?.(room);
        });

        this.socket.on('player_left', (data: { playerId: string; name: string }) => {
          this.onPlayerLeft?.(data);
        });

        this.socket.on('remote_player_state', (data: { playerId: string; state: RemotePlayerSnapshot }) => {
          this.onRemotePlayerState?.(data);
        });

        this.socket.on('remote_player_action', (data: { playerId: string; action: { kind: string; emote?: string; heroId?: HeroId } }) => {
          this.onRemotePlayerAction?.(data);
        });

        this.socket.on('world_state_sync', (world: HostWorldSync) => {
          this.onWorldStateSync?.(world);
        });

        this.socket.on('enemy_hit_claim', (data) => {
          this.onEnemyHitClaim?.(data);
        });

        this.socket.on('pvp_hit_received', (data) => {
          this.onPvpHitReceived?.(data);
        });

        this.socket.on('teammate_revived', (data) => {
          this.onTeammateRevived?.(data);
        });

        this.socket.on('chat_emote_broadcast', (msg: ChatMessage) => {
          this.onChatMessage?.(msg);
        });

        this.socket.on('pong_check', (clientTime: number) => {
          this.pingMs = Math.max(1, Math.round(performance.now() - clientTime));
          this.onPingUpdated?.(this.pingMs);
        });
      } else {
        this.socket.connect();
      }
    });
  }

  private startPingLoop() {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => {
      if (this.socket && this.connected) {
        this.socket.emit('ping_check', performance.now());
      }
    }, 2000);
  }

  public isHost(): boolean {
    if (!this.room) return true;
    return this.room.hostId === this.myId;
  }

  public async createRoom(params: {
    name: string;
    mode: 'coop' | 'versus';
    mapId: number;
    difficultyMode: DifficultyMode;
    skinId: ArmorSkinId;
    heroId?: HeroId;
    costumeVariant?: HeroCostumeId;
    unlockedMaxMap: number;
  }): Promise<{ ok: boolean; room?: RoomState; error?: string }> {
    await this.connect();
    return new Promise((resolve) => {
      this.socket?.emit('create_room', params, (res: { ok: boolean; room?: RoomState; error?: string }) => {
        if (res.ok && res.room) {
          this.room = res.room;
          this.onRoomUpdated?.(res.room);
        }
        resolve(res);
      });
    });
  }

  public async joinRoom(params: {
    code: string;
    name: string;
    skinId: ArmorSkinId;
    heroId?: HeroId;
    costumeVariant?: HeroCostumeId;
    unlockedMaxMap: number;
  }): Promise<{ ok: boolean; room?: RoomState; error?: string }> {
    await this.connect();
    return new Promise((resolve) => {
      this.socket?.emit('join_room', params, (res: { ok: boolean; room?: RoomState; error?: string }) => {
        if (res.ok && res.room) {
          this.room = res.room;
          this.onRoomUpdated?.(res.room);
        }
        resolve(res);
      });
    });
  }

  public leaveRoom() {
    this.socket?.emit('leave_room');
    this.room = null;
    this.onRoomUpdated?.(null);
  }

  public toggleReady() {
    this.socket?.emit('toggle_ready');
  }

  public changeSkin(skinId: ArmorSkinId) {
    this.socket?.emit('change_skin', skinId);
  }

  public changeHero(heroId: HeroId, costumeVariant: HeroCostumeId) {
    this.socket?.emit('change_hero', { heroId, costumeVariant });
  }

  public updateRoomConfig(cfg: { mode?: 'coop' | 'versus'; mapId?: number; difficultyMode?: DifficultyMode }) {
    this.socket?.emit('update_room_config', cfg);
  }

  public startGame(): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      this.socket?.emit('start_game', (res: { ok: boolean; error?: string }) => {
        resolve(res);
      });
    });
  }

  public returnToLobby() {
    this.socket?.emit('return_to_lobby');
  }

  public sendPlayerState(state: RemotePlayerSnapshot) {
    if (!this.room || !this.connected) return;
    this.socket?.emit('player_state', state);
  }

  public sendPlayerAction(action: { kind: string; emote?: string; heroId?: HeroId }) {
    if (!this.room || !this.connected) return;
    this.socket?.emit('player_action', action);
  }

  public sendHostWorldState(world: HostWorldSync) {
    if (!this.room || !this.connected || !this.isHost()) return;
    this.socket?.emit('host_world_state', world);
  }

  public sendEnemyHitRequest(hit: {
    enemyId: number;
    damage: number;
    heavy: boolean;
    isGrab: boolean;
    knockX: number;
    knockZ: number;
    damageType?: DamageType;
  }) {
    if (!this.room || !this.connected) return;
    this.socket?.emit('enemy_hit_request', hit);
  }

  public sendPvpHit(payload: { targetId: string; damage: number; knockback: [number, number, number]; heavy: boolean }) {
    if (!this.room || !this.connected) return;
    this.socket?.emit('pvp_hit', payload);
  }

  public sendReviveTeammate(targetId: string) {
    if (!this.room || !this.connected) return;
    this.socket?.emit('revive_teammate', targetId);
  }

  public sendChatEmote(text: string, senderName: string, emote?: string) {
    if (!this.room || !this.connected) return;
    this.socket?.emit('chat_emote', { text, senderName, emote });
  }
}

export const networkManager = new NetworkManager();
