"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  AudioLines,
  DoorClosed,
  DoorOpen,
  Info,
  MessageCircle,
  MicOff,
  MoreHorizontal,
  Send,
  Settings2,
  Users,
  Volume2,
  X,
} from "lucide-react";
import "./CastleLobby.css";

type PlayerView = {
  id: string;
  name: string;
  x: number;
  y: number;
  avatarSeed: number;
  status: string;
};

type ChatMessage = {
  id: string;
  name: string;
  text: string;
  at: number;
};

type RoomKey = "living-room" | "kitchen" | "ballroom" | "attic";

type ScenePort = {
  syncPlayers: (players: PlayerView[], localId: string | null) => void;
  moveTo: (x: number, y: number) => void;
  destroy: () => void;
};

declare global {
  interface Window {
    Phaser?: any;
    Colyseus?: any;
  }
}

const PHASER_CDN = "https://cdn.jsdelivr.net/npm/phaser@4.3.0/dist/phaser.min.js";
const COLYSEUS_CDN = "https://unpkg.com/@colyseus/sdk@0.18.10/dist/colyseus.js";
const COLYSEUS_URL = process.env.NEXT_PUBLIC_COLYSEUS_URL?.trim();

const ROOMS: { id: RoomKey; name: string; subtitle: string; marker: string }[] = [
  { id: "living-room", name: "Nappali", subtitle: "Kanapék · beszélgetés", marker: "01" },
  { id: "kitchen", name: "Konyha", subtitle: "Kötetlen találkozások", marker: "02" },
  { id: "ballroom", name: "Bálterem", subtitle: "Zene · tánc · rádió", marker: "03" },
  { id: "attic", name: "Padlás", subtitle: "Kisebb kör · csendesebb", marker: "04" },
];

const DEMO_PLAYERS: PlayerView[] = [
  { id: "demo-01", name: "későnkelő", x: 0.35, y: 0.78, avatarSeed: 1, status: "Csak hallgatózom" },
  { id: "demo-02", name: "szilvalekvár", x: 0.68, y: 0.76, avatarSeed: 2, status: "Beszélgetnék" },
  { id: "demo-03", name: "holdjáró", x: 0.43, y: 0.66, avatarSeed: 3, status: "AFK" },
  { id: "demo-04", name: "nulladik vendég", x: 0.59, y: 0.67, avatarSeed: 4, status: "Beszélgetnék" },
];

const DEMO_MESSAGES: ChatMessage[] = [
  { id: "m1", name: "későnkelő", text: "Ez a lépcső mindig ilyen hosszú volt?", at: Date.now() - 180000 },
  { id: "m2", name: "szilvalekvár", text: "A kandalló legalább működik.", at: Date.now() - 95000 },
  { id: "m3", name: "holdjáró", text: "Én még körülnézek egy kicsit.", at: Date.now() - 42000 },
];

function loadScript(src: string, globalName: "Phaser" | "Colyseus") {
  return new Promise<void>((resolve, reject) => {
    if (typeof window !== "undefined" && window[globalName]) {
      resolve();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>('script[data-castle-script="' + globalName + '"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(globalName + " betöltése nem sikerült.")), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.dataset.castleScript = globalName;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(globalName + " betöltése nem sikerült."));
    document.head.appendChild(script);
  });
}

function getLocalName() {
  try {
    return window.localStorage.getItem("vh_castle_nickname") || "";
  } catch {
    return "";
  }
}

function timeLabel(value: number) {
  return new Intl.DateTimeFormat("hu-HU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Budapest",
  }).format(new Date(value));
}

function makeScene(PhaserRuntime: any, onReady: (scene: ScenePort) => void, onMove: (x: number, y: number) => void, onDoor: (room: RoomKey) => void) {
  return class FoyerScene extends PhaserRuntime.Scene {
    world: any;
    art: any;
    playerObjects = new Map<string, any>();
    currentLocalId: string | null = null;
    currentPlayers: PlayerView[] = [];
    constructor() {
      super({ key: "CastleFoyer" });
    }

    create() {
      this.world = this.add.container(0, 0);
      this.art = this.add.graphics();
      this.world.add(this.art);
      this.drawFoyer();
      this.scale.on("resize", () => this.positionWorld());
      this.positionWorld();
      this.input.on("pointerdown", (pointer: any) => this.handlePointer(pointer));
      onReady(this as unknown as ScenePort);
    }

    positionWorld() {
      const width = this.scale.width || 1000;
      const height = this.scale.height || 620;
      const scale = Math.min(width / 1000, height / 620);
      this.world.setScale(scale);
      this.world.setPosition((width - 1000 * scale) / 2, (height - 620 * scale) / 2);
    }

    polygon(points: { x: number; y: number }[], fill: number, alpha = 1, stroke?: number, lineWidth = 1) {
      const g = this.art;
      g.fillStyle(fill, alpha);
      g.beginPath();
      g.moveTo(points[0].x, points[0].y);
      for (let index = 1; index < points.length; index += 1) g.lineTo(points[index].x, points[index].y);
      g.closePath();
      g.fillPath();
      if (typeof stroke === "number") {
        g.lineStyle(lineWidth, stroke, 0.9);
        g.strokePath();
      }
    }

    drawFoyer() {
      const g = this.art;
      g.clear();

      // Deep night behind the architecture.
      g.fillStyle(0x080a09, 1);
      g.fillRect(0, 0, 1000, 620);
      g.fillStyle(0x171918, 1);
      g.fillRect(74, 34, 852, 372);
      g.fillStyle(0x202221, 1);
      g.fillRect(93, 52, 814, 326);

      // Back wall and ceiling beams.
      g.fillStyle(0x111312, 1);
      g.fillRect(94, 52, 812, 42);
      g.lineStyle(2, 0x383a36, 0.8);
      for (let x = 132; x < 900; x += 96) {
        g.lineBetween(x, 54, x + 24, 92);
      }
      g.lineStyle(1, 0x484a44, 0.65);
      g.lineBetween(94, 94, 906, 94);
      g.lineBetween(94, 378, 906, 378);

      // Tall windows, black garden and small warm lights outside.
      g.fillStyle(0x060908, 1);
      g.fillRect(362, 107, 276, 188);
      g.fillStyle(0x111816, 1);
      g.fillRect(371, 116, 258, 170);
      for (let i = 0; i < 13; i += 1) {
        const tx = 378 + ((i * 43) % 244);
        const ty = 184 + ((i * 29) % 84);
        g.fillStyle(i % 3 === 0 ? 0x25312a : 0x0b100e, 1);
        g.fillTriangle(tx, ty - 34, tx - 22, ty + 13, tx + 22, ty + 13);
        g.fillRect(tx - 4, ty + 10, 8, 24);
      }
      g.fillStyle(0xc69b58, 0.75);
      [[406, 220], [574, 194], [610, 245], [455, 268]].forEach(([x, y]) => g.fillRect(x, y, 4, 5));
      g.lineStyle(5, 0x77776d, 0.95);
      g.strokeRect(362, 107, 276, 188);
      g.lineStyle(2, 0x77776d, 0.8);
      g.lineBetween(500, 108, 500, 294);
      g.lineBetween(363, 200, 637, 200);

      // Wall panels and pilasters.
      g.fillStyle(0x292b27, 1);
      g.fillRect(125, 102, 206, 232);
      g.fillRect(669, 102, 206, 232);
      g.lineStyle(2, 0x54564e, 0.8);
      for (let x = 137; x <= 319; x += 45) {
        g.strokeRect(x, 114, 32, 206);
      }
      for (let x = 681; x <= 863; x += 45) {
        g.strokeRect(x, 114, 32, 206);
      }
      g.fillStyle(0x3c3e37, 1);
      [104, 330, 662, 888].forEach((x) => g.fillRect(x, 82, 16, 300));
      g.fillStyle(0x6a6b60, 1);
      [100, 326, 658, 884].forEach((x) => g.fillRect(x, 82, 24, 7));

      // Doors into the still-closed rooms.
      this.drawDoor(180, 218, 112, 150, "NAPPALI", "01");
      this.drawDoor(708, 218, 112, 150, "KONYHA", "02");
      this.drawDoor(444, 298, 112, 76, "BÁLTEREM", "03");

      // Grand staircase climbing towards the upper gallery.
      this.polygon([{ x: 366, y: 370 }, { x: 634, y: 370 }, { x: 572, y: 168 }, { x: 428, y: 168 }], 0x30322d, 1, 0x77776d, 2);
      for (let i = 0; i < 9; i += 1) {
        const y = 354 - i * 21;
        const inset = i * 7;
        g.fillStyle(i % 2 === 0 ? 0x77776e : 0x55574f, 1);
        g.fillRect(381 + inset, y, 238 - inset * 2, 9);
        g.fillStyle(0x242622, 1);
        g.fillRect(381 + inset, y + 9, 238 - inset * 2, 11);
        g.lineStyle(1, 0x9b9b8c, 0.45);
        g.lineBetween(381 + inset, y, 619 - inset, y);
      }
      g.lineStyle(3, 0x88897d, 0.85);
      g.lineBetween(394, 344, 449, 168);
      g.lineBetween(606, 344, 551, 168);
      g.lineStyle(2, 0x77776c, 0.8);
      g.lineBetween(394, 344, 365, 370);
      g.lineBetween(606, 344, 635, 370);

      // Upper gallery and portrait frames.
      g.fillStyle(0x353730, 1);
      g.fillRect(415, 103, 170, 15);
      g.fillStyle(0x111211, 1);
      g.fillRect(432, 123, 32, 34);
      g.fillRect(536, 123, 32, 34);
      g.lineStyle(2, 0x77776a, 0.8);
      g.strokeRect(429, 120, 38, 40);
      g.strokeRect(533, 120, 38, 40);
      g.fillStyle(0x8e8d7e, 0.55);
      g.fillRect(442, 133, 12, 14);
      g.fillRect(546, 133, 12, 14);

      // Fireplace and wall lamps.
      g.fillStyle(0x090b0a, 1);
      g.fillRect(748, 266, 76, 80);
      g.lineStyle(4, 0x77796e, 0.9);
      g.strokeRect(743, 260, 86, 91);
      g.fillStyle(0xb77b36, 0.34);
      g.fillRect(758, 303, 55, 37);
      g.fillStyle(0xd29b50, 0.82);
      g.fillTriangle(774, 337, 785, 295, 797, 337);
      g.fillStyle(0xffd18a, 0.65);
      g.fillTriangle(780, 337, 786, 312, 791, 337);

      [142, 858].forEach((x) => {
        g.fillStyle(0x514b3c, 1);
        g.fillRect(x - 9, 184, 18, 30);
        g.fillStyle(0xd6a55b, 0.9);
        g.fillRect(x - 3, 191, 6, 14);
        g.fillStyle(0xd6a55b, 0.12);
        g.fillCircle(x, 199, 31);
      });

      // Chandelier.
      g.lineStyle(3, 0x8d8d80, 0.9);
      g.lineBetween(500, 32, 500, 104);
      g.lineBetween(438, 105, 562, 105);
      g.lineBetween(453, 105, 438, 137);
      g.lineBetween(547, 105, 562, 137);
      g.lineBetween(500, 105, 500, 144);
      g.fillStyle(0x77786d, 1);
      g.fillRect(465, 99, 70, 8);
      g.fillStyle(0xdab46c, 0.95);
      [[438, 139], [500, 146], [562, 139], [465, 119], [535, 119]].forEach(([x, y]) => {
        g.fillRect(x - 3, y - 2, 6, 10);
        g.fillStyle(0xd6a55b, 0.1);
        g.fillCircle(x, y + 2, 22);
        g.fillStyle(0xdab46c, 0.95);
      });

      // Marble floor.
      this.polygon([{ x: 24, y: 382 }, { x: 976, y: 382 }, { x: 1080, y: 620 }, { x: -80, y: 620 }], 0x292b27, 1, 0x77786c, 2);
      this.polygon([{ x: 24, y: 382 }, { x: 976, y: 382 }, { x: 1080, y: 620 }, { x: -80, y: 620 }], 0x161816, 0.32);
      g.lineStyle(1, 0x6d7067, 0.42);
      for (let i = 0; i <= 8; i += 1) {
        const y = 394 + i * i * 3.25;
        g.lineBetween(0, y, 1000, y);
      }
      for (let i = 0; i <= 13; i += 1) {
        const x = 35 + i * 73;
        g.lineBetween(500 + (x - 500) * 0.16, 382, x, 620);
      }
      g.lineStyle(2, 0x8e8d7d, 0.25);
      g.lineBetween(60, 410, 940, 410);
      g.lineBetween(18, 603, 982, 603);

      // Rug and subtle amber pool of light.
      this.polygon([{ x: 340, y: 446 }, { x: 660, y: 446 }, { x: 735, y: 570 }, { x: 265, y: 570 }], 0x4a4030, 0.8, 0xa18456, 2);
      this.polygon([{ x: 360, y: 456 }, { x: 640, y: 456 }, { x: 699, y: 560 }, { x: 301, y: 560 }], 0x28251f, 0.9, 0x8b7651, 1);
      g.lineStyle(1, 0xb18a51, 0.4);
      g.strokeRect(399, 472, 202, 74);
      g.fillStyle(0xd1a35c, 0.055);
      g.fillCircle(500, 466, 200);

      // A few architectural pixel details and dust.
      g.fillStyle(0xd5b16b, 0.72);
      for (let i = 0; i < 24; i += 1) {
        const x = 120 + ((i * 137) % 760);
        const y = 385 + ((i * 61) % 212);
        g.fillRect(x, y, 2, 2);
      }
      g.lineStyle(1, 0xaaa99b, 0.22);
      g.strokeRect(95, 53, 810, 325);

      // Room labels and stair marker.
      this.addLabel(236, 392, "NAPPALI AJTÓ", 0xeee9db);
      this.addLabel(762, 392, "KONYHA AJTÓ", 0xeee9db);
      this.addLabel(500, 383, "BÁLTEREM", 0xd8bc84);
      this.addLabel(500, 146, "PADLÁS ↑", 0xd8bc84);
      this.addLabel(500, 27, "ELŐCSARNOK / 001", 0xbeb9ab);
    }

    addLabel(x: number, y: number, text: string, color: number) {
      const label = this.add.text(x, y, text, {
        fontFamily: "monospace",
        fontSize: "9px",
        color: "#" + color.toString(16).padStart(6, "0"),
        letterSpacing: 1.5,
        backgroundColor: "#0a0c0b",
        padding: { x: 5, y: 3 },
      }).setOrigin(0.5, 0.5);
      this.world.add(label);
    }

    drawDoor(x: number, y: number, width: number, height: number, title: string, number: string) {
      const g = this.art;
      g.fillStyle(0x080a09, 1);
      g.fillRect(x - 8, y - 8, width + 16, height + 12);
      g.fillStyle(0x57594f, 1);
      g.fillRect(x, y, width, height);
      g.fillStyle(0x191b18, 1);
      g.fillRect(x + 7, y + 8, width - 14, height - 8);
      g.lineStyle(2, 0x9b9b8b, 0.7);
      g.strokeRect(x + 7, y + 8, width - 14, height - 8);
      g.lineStyle(1, 0x696b60, 0.7);
      g.strokeRect(x + 17, y + 19, width - 34, height - 29);
      g.fillStyle(0xd1a15d, 0.7);
      g.fillCircle(x + width - 20, y + height * 0.58, 3);
      g.fillStyle(0x262822, 1);
      g.fillRect(x + 30, y + 31, width - 60, 3);
      const plaque = this.add.text(x + width / 2, y + height + 16, number + " / " + title, {
        fontFamily: "monospace",
        fontSize: "9px",
        color: "#d0c4aa",
        letterSpacing: 1.2,
        backgroundColor: "#101210",
        padding: { x: 5, y: 3 },
      }).setOrigin(0.5);
      this.world.add(plaque);
    }

    createAvatar(player: PlayerView, isLocal: boolean) {
      const container = this.add.container(player.x * 1000, player.y * 620);
      const graphics = this.add.graphics();
      const colors = [0xe8e5db, 0xd0d0c7, 0xe7d5b5, 0xbfc4bd, 0xf0eee4];
      const suit = colors[Math.abs(player.avatarSeed || 0) % colors.length];
      if (isLocal) {
        graphics.fillStyle(0xd7aa62, 0.17);
        graphics.fillEllipse(0, 18, 54, 18);
        graphics.lineStyle(1, 0xd6ad68, 0.9);
        graphics.strokeCircle(0, -17, 26);
      }
      // Pixel rabbit-mask silhouette.
      graphics.fillStyle(0x090a09, 1);
      graphics.fillRect(-11, -42, 8, 22);
      graphics.fillRect(4, -45, 8, 25);
      graphics.fillStyle(suit, 1);
      graphics.fillRect(-9, -42, 5, 18);
      graphics.fillRect(6, -45, 5, 20);
      graphics.fillStyle(0xb8b8ac, 1);
      graphics.fillRect(-14, -25, 28, 23);
      graphics.fillStyle(0x0a0b0a, 1);
      graphics.fillRect(-13, -25, 26, 22);
      graphics.fillStyle(0xe4e1d7, 1);
      graphics.fillRect(-10, -22, 20, 17);
      graphics.fillStyle(0x101210, 1);
      graphics.fillRect(-6, -15, 4, 3);
      graphics.fillRect(3, -15, 4, 3);
      graphics.fillRect(-2, -9, 4, 2);
      graphics.fillStyle(suit, 1);
      graphics.fillRect(-12, 0, 24, 24);
      graphics.fillStyle(0x111311, 1);
      graphics.fillRect(-15, 21, 12, 7);
      graphics.fillRect(3, 21, 12, 7);
      graphics.fillStyle(0x252822, 1);
      graphics.fillRect(-17, 27, 14, 4);
      graphics.fillRect(3, 27, 14, 4);
      const label = this.add.text(0, -59, player.name.slice(0, 18), {
        fontFamily: "monospace",
        fontSize: "10px",
        color: isLocal ? "#f0d7a4" : "#eeece4",
        backgroundColor: "rgba(5,7,6,.86)",
        padding: { x: 5, y: 3 },
      }).setOrigin(0.5);
      container.add([graphics, label]);
      container.setDepth(Math.round(player.y * 1000));
      this.world.add(container);
      return container;
    }

    syncPlayers(players: PlayerView[], localId: string | null) {
      this.currentPlayers = players;
      this.currentLocalId = localId;
      const activeIds = new Set(players.map((player) => player.id));
      for (const [id, object] of this.playerObjects.entries()) {
        if (!activeIds.has(id)) {
          object.destroy(true);
          this.playerObjects.delete(id);
        }
      }
      for (const player of players) {
        let object = this.playerObjects.get(player.id);
        if (!object) {
          object = this.createAvatar(player, player.id === localId);
          this.playerObjects.set(player.id, object);
        }
        const targetX = player.x * 1000;
        const targetY = player.y * 620;
        object.setDepth(Math.round(targetY * 2));
        this.tweens.add({
          targets: object,
          x: targetX,
          y: targetY,
          duration: player.id === localId ? 300 : 180,
          ease: "Sine.Out",
        });
      }
    }

    moveTo(x: number, y: number) {
      const local = this.currentLocalId;
      if (!local) return;
      const player = this.currentPlayers.find((item) => item.id === local);
      if (!player) return;
      const object = this.playerObjects.get(local);
      if (object) {
        this.tweens.add({ targets: object, x: x * 1000, y: y * 620, duration: 600, ease: "Sine.Out" });
      }
    }

    handlePointer(pointer: any) {
      const scale = this.world.scaleX || 1;
      const x = (pointer.x - this.world.x) / scale;
      const y = (pointer.y - this.world.y) / scale;
      if (x < 0 || x > 1000 || y < 0 || y > 620) return;

      if (y < 330 && x > 135 && x < 330) {
        onDoor("living-room");
        return;
      }
      if (y < 330 && x > 670 && x < 875) {
        onDoor("kitchen");
        return;
      }
      if (y > 270 && y < 410 && x > 420 && x < 580) {
        onDoor("ballroom");
        return;
      }
      if (y < 220 && x > 400 && x < 600) {
        onDoor("attic");
        return;
      }

      if (y < 388 || x < 80 || x > 920 || y > 590) return;
      const targetX = Math.min(0.88, Math.max(0.12, x / 1000));
      const targetY = Math.min(0.91, Math.max(0.65, y / 620));
      this.moveTo(targetX, targetY);
      onMove(targetX, targetY);
    }
  };
}

export default function CastleLobby() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<ScenePort | null>(null);
  const gameRef = useRef<any>(null);
  const roomRef = useRef<any>(null);
  const [nickname, setNickname] = useState("");
  const [nicknameInput, setNicknameInput] = useState("");
  const [nameModal, setNameModal] = useState(true);
  const [status, setStatus] = useState<"loading" | "connected" | "demo" | "offline">("loading");
  const [players, setPlayers] = useState<PlayerView[]>([]);
  const [localId, setLocalId] = useState<string | null>(null);
  const [tab, setTab] = useState<"rooms" | "people" | "chat">("rooms");
  const [messages, setMessages] = useState<ChatMessage[]>(DEMO_MESSAGES);
  const [chatText, setChatText] = useState("");
  const [presenceStatus, setPresenceStatus] = useState("Csak hallgatózom");
  const [notice, setNotice] = useState("");
  const [clock, setClock] = useState("--:--");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [gameError, setGameError] = useState("");
  const playersRef = useRef<PlayerView[]>([]);
  const localIdRef = useRef<string | null>(null);
  playersRef.current = players;
  localIdRef.current = localId;

  const statusLabel = status === "connected" ? "KAPCSOLAT ÉL" : status === "loading" ? "KAPCSOLÓDÁS" : status === "offline" ? "SZERVER NEM ELÉRHETŐ" : "PRÓBAÜZEM";
  const playerCount = status === "connected" ? players.length : players.length;

  useEffect(() => {
    const saved = getLocalName();
    const initial = saved || "éjféli vendég";
    setNickname(initial);
    setNicknameInput(initial);
    setNameModal(!saved);
    const updateClock = () => setClock(new Intl.DateTimeFormat("hu-HU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" }).format(new Date()));
    updateClock();
    const timer = window.setInterval(updateClock, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function bootGame() {
      if (!mountRef.current || gameRef.current) return;
      try {
        await loadScript(PHASER_CDN, "Phaser");
        if (cancelled || !window.Phaser || !mountRef.current) return;
        const PhaserRuntime = window.Phaser;
        const FoyerScene = makeScene(
          PhaserRuntime,
          (scene) => {
            sceneRef.current = scene;
            scene.syncPlayers(playersRef.current, localIdRef.current);
          },
          (x, y) => {
            const activeRoom = roomRef.current;
            if (activeRoom) activeRoom.send("move", { x, y });
            else {
              setPlayers((current) => current.map((player) => player.id === "local-guest" ? { ...player, x, y } : player));
            }
          },
          (roomKey) => {
            const room = ROOMS.find((item) => item.id === roomKey);
            setNotice((room?.name || "A helyiség") + " ajtaja egyelőre zárva van. A következő fejlesztési körben nyílik.");
          },
        );

        gameRef.current = new PhaserRuntime.Game({
          type: PhaserRuntime.AUTO,
          parent: mountRef.current,
          backgroundColor: "#080a09",
          width: 1000,
          height: 620,
          scene: [FoyerScene],
          scale: {
            mode: PhaserRuntime.Scale.RESIZE,
            autoCenter: PhaserRuntime.Scale.CENTER_BOTH,
          },
          render: {
            antialias: false,
            pixelArt: true,
            roundPixels: true,
            powerPreference: "high-performance",
          },
        });
      } catch (error) {
        console.error("[castle] Phaser bootstrap failed", error);
        if (!cancelled) {
          setStatus("offline");
          setGameError("A játéktér nem töltődött be. Frissítsd az oldalt, vagy próbáld meg másik böngészőből.");
        }
      }
    }

    void bootGame();
    return () => {
      cancelled = true;
      if (gameRef.current) {
        gameRef.current.destroy(true);
        gameRef.current = null;
        sceneRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!sceneRef.current) return;
    sceneRef.current.syncPlayers(players, localId);
  }, [players, localId]);

  useEffect(() => {
    if (!nickname || nameModal) return;
    let cancelled = false;

    async function connect() {
      if (!COLYSEUS_URL) {
        setStatus("demo");
        setLocalId("local-guest");
        setPlayers([{ id: "local-guest", name: nickname, x: 0.5, y: 0.83, avatarSeed: 0, status: presenceStatus }, ...DEMO_PLAYERS]);
        return;
      }

      try {
        await loadScript(COLYSEUS_CDN, "Colyseus");
        if (cancelled) return;
        if (!window.Colyseus?.Client) throw new Error("A Colyseus SDK nem érhető el.");
        const client = new window.Colyseus.Client(COLYSEUS_URL);
        const room = await client.joinOrCreate("castle_foyer", {
          name: nickname,
          avatarSeed: Math.floor(Math.random() * 5),
        });
        if (cancelled) {
          await room.leave();
          return;
        }
        roomRef.current = room;
        setLocalId(room.sessionId);
        setStatus("connected");

        const syncState = (state: any) => {
          const next: PlayerView[] = [];
          state.players?.forEach((player: any, id: string) => {
            next.push({
              id,
              name: String(player.name || "vendég"),
              x: Number(player.x || 0.5),
              y: Number(player.y || 0.8),
              avatarSeed: Number(player.avatarSeed || 0),
              status: String(player.status || "Csak hallgatózom"),
            });
          });
          setPlayers(next);
        };

        room.onStateChange((state: any) => syncState(state));
        room.onMessage("chat", (message: any) => {
          setMessages((current) => [...current, {
            id: String(message.id || (Date.now() + Math.random())),
            name: String(message.name || "vendég"),
            text: String(message.text || "").slice(0, 180),
            at: Number(message.at || Date.now()),
          }].slice(-40));
        });
        room.onLeave(() => {
          if (!cancelled) {
            roomRef.current = null;
            setStatus("offline");
          }
        });
        syncState(room.state);
      } catch (error) {
        console.warn("[castle] Colyseus connection unavailable", error);
        if (!cancelled) {
          setStatus("offline");
          setLocalId("local-guest");
          setPlayers([{ id: "local-guest", name: nickname, x: 0.5, y: 0.83, avatarSeed: 0, status: presenceStatus }, ...DEMO_PLAYERS]);
        }
      }
    }

    void connect();

    return () => {
      cancelled = true;
      if (roomRef.current) {
        void roomRef.current.leave();
        roomRef.current = null;
      }
    };
  }, [nickname, nameModal]);

  const saveNickname = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = nicknameInput.trim().replace(/\s+/g, " ").slice(0, 22);
    if (clean.length < 2) return;
    try {
      window.localStorage.setItem("vh_castle_nickname", clean);
    } catch {
      // The session can continue even when local storage is unavailable.
    }
    setNickname(clean);
    setNameModal(false);
  }, [nicknameInput]);

  const sendChat = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = chatText.trim().replace(/[\u0000-\u001f]/g, "").slice(0, 180);
    if (!clean || status !== "connected" || !roomRef.current) return;
    roomRef.current.send("chat", { text: clean });
    setChatText("");
  }, [chatText, status]);

  const updatePresence = useCallback((value: string) => {
    setPresenceStatus(value);
    if (roomRef.current) roomRef.current.send("status", { status: value });
  }, []);

  const rename = useCallback(() => {
    setNicknameInput(nickname);
    setNameModal(true);
  }, [nickname]);

  const showRoomNotice = useCallback((roomKey: RoomKey) => {
    const room = ROOMS.find((item) => item.id === roomKey);
    setNotice((room?.name || "A helyiség") + " ajtaja egyelőre zárva van. Most az előcsarnokban találkozhattok.");
  }, []);

  const sortedPlayers = useMemo(() => [...players].sort((a, b) => a.name.localeCompare(b.name, "hu")), [players]);

  return (
    <main className="castle-app">
      <header className="castle-topbar">
        <a className="castle-brand" href="/karacsony" aria-label="Vissza a kastély kapujához">
          <span className="castle-brand-signature">
            <img className="castle-brand-logo" src="/img/logo.png" alt="Vállalhatatlan" />
            <small>ONLINE / NODE 07</small>
          </span>
        </a>
        <div className="castle-breadcrumb"><span>A KASTÉLY</span><i>/</i><strong>ELŐCSARNOK</strong></div>
        <div className="castle-top-meta">
          <span className={"castle-connection-dot " + status} />
          <span>{statusLabel}</span>
          <b>{status === "connected" ? playerCount : "DEMO"}</b>
          <time>{clock}</time>
        </div>
        <button className="castle-icon-button" type="button" onClick={() => setSettingsOpen((value) => !value)} aria-label="Beállítások"><Settings2 size={17} /></button>
      </header>

      <section className="castle-workspace">
        <div className="castle-stage-column">
          <div className="castle-stage-heading">
            <div><span>01 / KÖZÖS TÉR</span><h1>Az előcsarnok</h1></div>
            <div className="castle-stage-instruction"><span className="castle-keycap">CLICK</span> Kattints a padlóra a mozgáshoz</div>
          </div>
          <div className="castle-game-frame">
            <div className="castle-game-topline"><span>LIVE ENVIRONMENT / FOYER_001</span><span>{status === "connected" ? "MULTIPLAYER" : "LOCAL PREVIEW"}</span></div>
            <div ref={mountRef} className="castle-phaser-mount" aria-label="Interaktív kastély előcsarnok. Kattints a padlóra a karakter mozgatásához." />
            {gameError ? <div className="castle-game-error" role="alert">{gameError}</div> : null}
            <div className="castle-game-coordinates"><span>BUDA / HEGYOLDAL</span><span>23:59:59 — NODE ACTIVE</span></div>
            {notice ? (
              <div className="castle-notice" role="status">
                <Info size={15} /><span>{notice}</span>
                <button type="button" onClick={() => setNotice("")} aria-label="Értesítés bezárása"><X size={14} /></button>
              </div>
            ) : null}
          </div>
          {status !== "connected" ? (
            <div className="castle-preview-note">
              <span className="castle-preview-tag">PRÓBAÜZEM</span>
              <span>A játéktér működik, de a közös multiplayer szerver még nincs csatlakoztatva. A többi figura bemutató szereplő.</span>
            </div>
          ) : null}
          <div className="castle-control-dock">
            <div className="castle-player-card">
              <div className="castle-mini-avatar">兔</div>
              <div><strong>{nickname || "vendég"}</strong><small>{presenceStatus}</small></div>
              <button type="button" onClick={rename} aria-label="Becenév szerkesztése"><MoreHorizontal size={17} /></button>
            </div>
            <div className="castle-status-controls">
              <button type="button" className={presenceStatus === "Beszélgetnék" ? "active" : ""} onClick={() => updatePresence("Beszélgetnék")}>Beszélgetnék</button>
              <button type="button" className={presenceStatus === "Csak hallgatózom" ? "active" : ""} onClick={() => updatePresence("Csak hallgatózom")}>Hallgatózom</button>
              <button type="button" className={presenceStatus === "AFK" ? "active" : ""} onClick={() => updatePresence("AFK")}>AFK</button>
            </div>
            <div className="castle-audio-placeholder" title="A hangkapcsolat a következő fejlesztési fázisban érkezik">
              <MicOff size={16} /><span>HANG / KÉSŐBB</span>
            </div>
          </div>
        </div>

        <aside className="castle-side-panel">
          <div className="castle-side-tabs" role="tablist" aria-label="Előcsarnok panel">
            <button type="button" role="tab" aria-selected={tab === "rooms"} className={tab === "rooms" ? "active" : ""} onClick={() => setTab("rooms")}>SZOBÁK</button>
            <button type="button" role="tab" aria-selected={tab === "people"} className={tab === "people" ? "active" : ""} onClick={() => setTab("people")}>EMBEREK <small>{playerCount}</small></button>
            <button type="button" role="tab" aria-selected={tab === "chat"} className={tab === "chat" ? "active" : ""} onClick={() => setTab("chat")}>CHAT</button>
          </div>

          {tab === "rooms" ? (
            <div className="castle-panel-content">
              <div className="castle-panel-title"><span>HELYISÉGEK / 04</span><strong>Merre tovább?</strong></div>
              <button className="castle-current-room" type="button" onClick={() => setNotice("Már az előcsarnokban vagy. Nézz körül, vagy sétálj egyet a padlón.")}>
                <span className="castle-room-number">00</span>
                <span><strong>Előcsarnok</strong><small>Érkezés · találkozás</small></span>
                <span className="castle-room-state open">ITT VAGY</span>
              </button>
              <div className="castle-room-list">
                {ROOMS.map((room) => (
                  <button className="castle-room-item" type="button" key={room.id} onClick={() => showRoomNotice(room.id)}>
                    <span className="castle-room-number">{room.marker}</span>
                    <span><strong>{room.name}</strong><small>{room.subtitle}</small></span>
                    <span className="castle-room-state">KÉSZÜL</span>
                  </button>
                ))}
              </div>
              <div className="castle-room-footnote"><DoorClosed size={15} /> A többi helyiség a következő építési fázisban nyílik.</div>
            </div>
          ) : null}

          {tab === "people" ? (
            <div className="castle-panel-content">
              <div className="castle-panel-title"><span>JELENLÉT / LIVE</span><strong>{playerCount} szereplő</strong></div>
              {status !== "connected" ? <div className="castle-list-explainer">A bemutató szereplők nem valódi, csatlakozott vendégek.</div> : null}
              <div className="castle-people-list">
                {sortedPlayers.map((player) => (
                  <div className="castle-person" key={player.id}>
                    <span className={"castle-person-avatar seed-" + player.avatarSeed}>兔</span>
                    <span><strong>{player.name}{player.id === localId ? " (te)" : ""}</strong><small>{player.status}</small></span>
                    <i className={player.id === localId ? "self" : ""} />
                  </div>
                ))}
                {sortedPlayers.length === 0 ? <p className="castle-empty">Még senki sincs itt.</p> : null}
              </div>
            </div>
          ) : null}

          {tab === "chat" ? (
            <div className="castle-chat-panel">
              <div className="castle-panel-title"><span>ELŐCSARNOK / KÖZÖS ÜZENŐFAL</span><strong>Beszélgetés</strong></div>
              <div className="castle-chat-messages" aria-live="polite">
                {messages.map((message) => (
                  <div className="castle-chat-message" key={message.id}>
                    <div><strong>{message.name}</strong><time>{timeLabel(message.at)}</time></div>
                    <p>{message.text}</p>
                  </div>
                ))}
              </div>
              <form className="castle-chat-form" onSubmit={sendChat}>
                <input value={chatText} onChange={(event) => setChatText(event.target.value)} placeholder={status === "connected" ? "Írj valamit..." : "Chat a szerver csatlakozása után"} maxLength={180} disabled={status !== "connected"} />
                <button type="submit" disabled={status !== "connected" || !chatText.trim()} aria-label="Üzenet küldése"><Send size={16} /></button>
              </form>
              {status !== "connected" ? <p className="castle-chat-hint">A látható üzenetek minták. Élő chathez csatlakoztatni kell a Colyseus szervert.</p> : null}
            </div>
          ) : null}

          <div className="castle-panel-footer">
            <div><AudioLines size={15} /><span>HANGRENDSZER</span><b>KÖVETKEZIK</b></div>
            <div><Volume2 size={15} /><span>MIKROFON</span><b>KIKAPCSOLVA</b></div>
          </div>
        </aside>
      </section>

      <footer className="castle-footer">
        <span>VÁLLALHATATLAN / A KASTÉLY / 2026</span>
        <span>BUILD 001.01 <i>·</i> {statusLabel}</span>
        <a href="/karacsony"><ArrowLeft size={13} /> VISSZA A KAPUHOZ</a>
      </footer>

      {settingsOpen ? (
        <div className="castle-settings-popover">
          <div><strong>RENDSZERÁLLAPOT</strong><button type="button" onClick={() => setSettingsOpen(false)} aria-label="Beállítások bezárása"><X size={15} /></button></div>
          <p>Játéktér: Phaser 4.3.0</p>
          <p>Multiplayer: {status === "connected" ? "Colyseus / kapcsolódva" : "Colyseus / nincs szerver"}</p>
          <p>Hang és kamera: még nincs aktiválva</p>
        </div>
      ) : null}

      {nameModal ? (
        <div className="castle-modal-backdrop">
          <form className="castle-name-modal" onSubmit={saveNickname}>
            <div className="castle-modal-kicker">INTERCOM SYSTEM / GUEST ID</div>
            <div className="castle-modal-symbol">兔</div>
            <h2>Hogy szólíthatunk?</h2>
            <p>A kastélyban nem kell a valódi neved. Válassz egy becenevet, azt látják majd a többiek.</p>
            <label htmlFor="castle-guest-name">BECENÉV</label>
            <input id="castle-guest-name" value={nicknameInput} onChange={(event) => setNicknameInput(event.target.value)} maxLength={22} minLength={2} autoFocus />
            <button type="submit" disabled={nicknameInput.trim().length < 2}>BELÉPEK AZ ELŐCSARNOKBA <DoorOpen size={16} /></button>
            <small>A becenév ezen az eszközön megmarad. Később bármikor megváltoztathatod.</small>
          </form>
        </div>
      ) : null}
    </main>
  );
}
