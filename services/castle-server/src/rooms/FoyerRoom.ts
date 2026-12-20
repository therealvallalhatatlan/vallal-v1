import { Room, type Client } from "colyseus";
import { schema, t, type SchemaType } from "@colyseus/schema";

const FoyerPlayer = schema({
  name: t.string(),
  x: t.number(),
  y: t.number(),
  avatarSeed: t.number(),
  status: t.string(),
}, "FoyerPlayer");

const FoyerState = schema({
  players: t.map(FoyerPlayer),
}, "FoyerState");

type FoyerStateType = SchemaType<typeof FoyerState>;
type FoyerPlayerType = SchemaType<typeof FoyerPlayer>;

function cleanName(value: unknown) {
  if (typeof value !== "string") return "vendég";
  const normalized = value.replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim();
  return normalized.slice(0, 22) || "vendég";
}

function cleanChat(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 180);
}

function clamp(value: unknown, min: number, max: number, fallback: number) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

export class FoyerRoom extends Room<{ state: FoyerStateType }> {
  maxClients = 60;
  state = new FoyerState();
  private lastMove = new Map<string, number>();
  private lastChat = new Map<string, number>();

  onCreate() {
    this.onMessage("move", (client: Client, payload: { x?: number; y?: number }) => {
      const now = Date.now();
      if (now - (this.lastMove.get(client.sessionId) || 0) < 35) return;
      this.lastMove.set(client.sessionId, now);

      const player = this.state.players.get(client.sessionId);
      if (!player) return;

      player.x = clamp(payload?.x, 0.12, 0.88, player.x);
      player.y = clamp(payload?.y, 0.65, 0.91, player.y);
    });

    this.onMessage("status", (client: Client, payload: { status?: string }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      const allowed = ["Beszélgetnék", "Csak hallgatózom", "AFK"];
      if (typeof payload?.status === "string" && allowed.includes(payload.status)) {
        player.status = payload.status;
      }
    });

    this.onMessage("chat", (client: Client, payload: { text?: string }) => {
      const now = Date.now();
      if (now - (this.lastChat.get(client.sessionId) || 0) < 700) return;
      this.lastChat.set(client.sessionId, now);

      const text = cleanChat(payload?.text);
      const player = this.state.players.get(client.sessionId);
      if (!player || !text) return;

      this.broadcast("chat", {
        id: client.sessionId + "-" + now,
        name: player.name,
        text,
        at: now,
      });
    });
  }

  onJoin(client: Client, options: { name?: string; avatarSeed?: number }) {
    const player: FoyerPlayerType = new FoyerPlayer();
    player.name = cleanName(options?.name);
    player.x = 0.5;
    player.y = 0.83;
    player.avatarSeed = Math.trunc(clamp(options?.avatarSeed, 0, 4, 0));
    player.status = "Csak hallgatózom";
    this.state.players.set(client.sessionId, player);
  }

  onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
    this.lastMove.delete(client.sessionId);
    this.lastChat.delete(client.sessionId);
  }
}
