"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Coffee,
  Eye,
  Headphones,
  Crosshair,
  Maximize2,
  AudioLines,
  DoorClosed,
  DoorOpen,
  Info,
  MessageCircle,
  Mic,
  MicOff,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Send,
  Settings2,
  Trash2,
  UploadCloud,
  UserRound,
  Users,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
  X,
} from "lucide-react";
import { Room as LiveKitRoom, RoomEvent, DataPacket_Kind, Track } from "livekit-client";
import "./CastleLobby.css";

type PresenceStatus = "Beszélgetnék" | "Csak figyelek" | "Távol vagyok";
type CharacterType = "male" | "female";

const DEFAULT_OUTFIT_COLOR = "#b9a489";
const OUTFIT_COLORS = [
  { name: "Homok", value: "#b9a489" },
  { name: "Olajzöld", value: "#68715b" },
  { name: "Rozsdabarna", value: "#895844" },
  { name: "Bordó", value: "#70454a" },
  { name: "Éjkék", value: "#465568" },
  { name: "Antracit", value: "#55514c" },
  { name: "Fenyő", value: "#4f6257" },
  { name: "Krémszín", value: "#d0c3aa" },
];

type PlayerView = {
  id: string;
  name: string;
  x: number;
  y: number;
  avatarSeed: number;
  avatarUrl?: string;
  characterType: CharacterType;
  outfitColor: string;
  status: string;
};

type ChatMessage = {
  id: string;
  name: string;
  text: string;
  at: number;
};

type LobbyNotice = {
  id: string;
  kind: "info" | "error" | "success";
  message: string;
};

type RoomKey = "living-room" | "kitchen" | "ballroom" | "attic";

type CameraZone = { id: string; label: string; x: number; y: number; zoom: number };

type ScenePort = {
  syncPlayers: (players: PlayerView[], localId: string | null) => void;
  moveTo: (x: number, y: number) => void;
  focusZone: (zoneId: string) => void;
  zoomBy: (factor: number) => void;
  resetView: () => void;
  destroy: () => void;
};

declare global {
  interface Window {
    Phaser?: any;
  }
}

const PHASER_CDN = "https://cdn.jsdelivr.net/npm/phaser@4.3.0/dist/phaser.min.js";

const ROOMS: { id: RoomKey; name: string; subtitle: string; marker: string }[] = [
  { id: "living-room", name: "Nappali", subtitle: "Kanapék · beszélgetés", marker: "01" },
  { id: "kitchen", name: "Konyha", subtitle: "Kötetlen találkozások", marker: "02" },
  { id: "ballroom", name: "Bálterem", subtitle: "Zene · tánc · rádió", marker: "03" },
  { id: "attic", name: "Padlás", subtitle: "Kisebb kör · csendesebb", marker: "04" },
];

const CAMERA_ZONES: CameraZone[] = [
  { id: "lounge", label: "Társalgó", x: 209, y: 444, zoom: 2 },
  { id: "piano", label: "Zongora", x: 714, y: 337, zoom: 2.1 },
  { id: "beanbags", label: "Babzsákok", x: 883, y: 429, zoom: 2.1 },
  { id: "cart", label: "Bevásárlókocsi", x: 469, y: 520, zoom: 2.2 },
  { id: "fireplace", label: "Kandalló", x: 898, y: 283, zoom: 2.05 },
  { id: "staircase", label: "Lépcső", x: 332, y: 199, zoom: 1.8 },
];

type SoundZone = {
  id: string;
  label: string;
  x: number;
  y: number;
  radius: number;
  gain: number;
  src: string;
};

// Mixkit sound effects are licensed for commercial projects and video games.
// The piano recording and foyer room tone are CC0 public-domain recordings.
const SOUND_ZONES: SoundZone[] = [
  { id: "lounge", label: "Társalgó", x: 210, y: 444, radius: 300, gain: 0.19, src: "https://assets.mixkit.co/sfx/preview/mixkit-restaurant-crowd-talking-ambience-444.mp3" },
  { id: "piano", label: "Zongora", x: 714, y: 337, radius: 210, gain: 0.32, src: "https://upload.wikimedia.org/wikipedia/commons/7/70/Emotional_piano.wav" },
  { id: "fireplace", label: "Kandalló és babzsákok", x: 883, y: 429, radius: 225, gain: 0.42, src: "https://assets.mixkit.co/sfx/preview/mixkit-crackling-fire-sound-1170.mp3" },
  { id: "kitchen", label: "Konyha", x: 845, y: 280, radius: 185, gain: 0.22, src: "https://assets.mixkit.co/sfx/preview/mixkit-fan-whirring-541.mp3" },
  { id: "foyer", label: "Előcsarnok", x: 500, y: 515, radius: 245, gain: 0.16, src: "https://sfxmint.com/dl/ambience-room-tone-40.mp3" },
];

const VOICE_AUDIBLE_DISTANCE = 215;

function distanceBetweenPlayers(a: PlayerView, b: PlayerView) {
  return Math.hypot((a.x - b.x) * 1000, (a.y - b.y) * 620);
}

function getSoundZoneLabel(player: PlayerView | undefined) {
  if (!player) return "Előcsarnok";
  const nearest = SOUND_ZONES
    .map((zone) => ({ zone, distance: Math.hypot(player.x * 1000 - zone.x, player.y * 620 - zone.y) }))
    .sort((a, b) => a.distance - b.distance)[0];
  return nearest && nearest.distance < nearest.zone.radius ? nearest.zone.label : "Előcsarnok";
}

function loadScript(src: string, globalName: "Phaser") {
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

function getLocalAvatarUrl() {
  try {
    const value = window.localStorage.getItem("vh_castle_avatar_url") || "";
    return /^\/api\/castle\/avatar\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(value) ? value : "";
  } catch {
    return "";
  }
}

function getLocalCharacterType(): CharacterType {
  try {
    return window.localStorage.getItem("vh_castle_character_type") === "female" ? "female" : "male";
  } catch {
    return "male";
  }
}

function getLocalOutfitColor() {
  try {
    const value = window.localStorage.getItem("vh_castle_outfit_color") || DEFAULT_OUTFIT_COLOR;
    return /^#[0-9a-f]{6}$/i.test(value) ? value : DEFAULT_OUTFIT_COLOR;
  } catch {
    return DEFAULT_OUTFIT_COLOR;
  }
}

function isSafeOutfitColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

function phaserColor(value: string) {
  const clean = isSafeOutfitColor(value) ? value.slice(1) : DEFAULT_OUTFIT_COLOR.slice(1);
  return Number.parseInt(clean, 16);
}

function getLocalAvatarDeleteToken() {
  try {
    const value = window.localStorage.getItem("vh_castle_avatar_delete_token") || "";
    return /^[0-9a-f]{64}$/i.test(value) ? value : "";
  } catch {
    return "";
  }
}

function isSafeAvatarUrl(value: unknown): value is string {
  return typeof value === "string" && /^\/api\/castle\/avatar\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(value);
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
    background: any;
    playerObjects = new Map<string, any>();
    currentLocalId: string | null = null;
    currentPlayers: PlayerView[] = [];
    viewZoom = 1;
    focusX = 500;
    focusY = 310;
    baseScale = 1;
    viewportWidth = 1000;
    viewportHeight = 620;
    activePointers = new Map<number, { x: number; y: number }>();
    dragState: { id: number; lastX: number; lastY: number; startX: number; startY: number; moved: boolean } | null = null;
    pinchState: { distance: number; zoom: number; anchorX: number; anchorY: number } | null = null;
    lastTap: { at: number; x: number; y: number } | null = null;
    constructor() {
      super({ key: "CastleFoyer" });
    }

    preload() {
      this.load.image("castle-foyer-background", "/img/castle-foyer-new-4k.webp");
    }

    create() {
      this.world = this.add.container(0, 0);
      this.background = this.add.image(500, 310, "castle-foyer-background").setOrigin(0.5);
      const backgroundScale = Math.max(1000 / this.background.width, 620 / this.background.height);
      this.background.setScale(backgroundScale);
      this.world.add(this.background);

      const atmosphere = this.add.rectangle(500, 310, 1000, 620, 0x17100b, 0.06);
      this.world.add(atmosphere);

      this.art = this.add.graphics();
      this.world.add(this.art);
      this.drawFoyer();
      this.scale.on("resize", () => this.positionWorld());
      this.positionWorld();
      try {
        this.input.addPointer(2);
      } catch {
        // Some Phaser builds already expose additional pointers.
      }
      this.input.on("pointerdown", (pointer: any) => this.handlePointerDown(pointer));
      this.input.on("pointermove", (pointer: any) => this.handlePointerMove(pointer));
      this.input.on("pointerup", (pointer: any) => this.handlePointerUp(pointer));
      this.input.on("pointerupoutside", (pointer: any) => this.handlePointerUp(pointer));
      this.input.on("wheel", (pointer: any, _over: any, _dx: number, deltaY: number) => this.handleWheel(pointer, deltaY));
      this.input.mouse?.disableContextMenu?.();
      onReady(this as unknown as ScenePort);
    }

    positionWorld() {
      this.viewportWidth = this.scale.width || 1000;
      this.viewportHeight = this.scale.height || 620;
      this.baseScale = Math.max(this.viewportWidth / 1000, this.viewportHeight / 620);
      this.applyView();
    }

    applyView(duration = 0) {
      const scale = this.baseScale * this.viewZoom;
      const visibleWidth = this.viewportWidth / scale;
      const visibleHeight = this.viewportHeight / scale;
      const minX = Math.min(500, visibleWidth / 2);
      const maxX = Math.max(500, 1000 - visibleWidth / 2);
      const minY = Math.min(310, visibleHeight / 2);
      const maxY = Math.max(310, 620 - visibleHeight / 2);
      this.focusX = Math.min(maxX, Math.max(minX, this.focusX));
      this.focusY = Math.min(maxY, Math.max(minY, this.focusY));

      const x = this.viewportWidth / 2 - this.focusX * scale;
      const y = this.viewportHeight / 2 - this.focusY * scale;
      this.tweens.killTweensOf(this.world);
      if (duration > 0) {
        this.tweens.add({
          targets: this.world,
          scaleX: scale,
          scaleY: scale,
          x,
          y,
          duration,
          ease: "Cubic.easeInOut",
        });
      } else {
        this.world.setScale(scale);
        this.world.setPosition(x, y);
      }
    }

    screenToWorld(screenX: number, screenY: number) {
      const scale = this.world.scaleX || 1;
      return {
        x: (screenX - this.world.x) / scale,
        y: (screenY - this.world.y) / scale,
      };
    }

    zoomAtScreen(screenX: number, screenY: number, nextZoom: number, duration = 140) {
      const anchor = this.screenToWorld(screenX, screenY);
      this.setZoomAroundWorldPoint(screenX, screenY, anchor.x, anchor.y, nextZoom, duration);
    }

    setZoomAroundWorldPoint(screenX: number, screenY: number, worldX: number, worldY: number, nextZoom: number, duration = 0) {
      this.viewZoom = Math.min(3.2, Math.max(1, nextZoom));
      const scale = this.baseScale * this.viewZoom;
      this.focusX = worldX - (screenX - this.viewportWidth / 2) / scale;
      this.focusY = worldY - (screenY - this.viewportHeight / 2) / scale;
      this.applyView(duration);
    }

    panByScreen(dx: number, dy: number) {
      const scale = this.baseScale * this.viewZoom;
      this.focusX -= dx / scale;
      this.focusY -= dy / scale;
      this.applyView();
    }

    handleWheel(pointer: any, deltaY: number) {
      if (!Number.isFinite(deltaY) || deltaY === 0) return;
      const factor = Math.exp(-deltaY * 0.0011);
      this.zoomAtScreen(pointer.x, pointer.y, this.viewZoom * factor, 120);
    }

    handlePointerDown(pointer: any) {
      this.activePointers.set(pointer.id, { x: pointer.x, y: pointer.y });
      if (this.activePointers.size >= 2) {
        const points = Array.from(this.activePointers.values()).slice(0, 2);
        const midX = (points[0].x + points[1].x) / 2;
        const midY = (points[0].y + points[1].y) / 2;
        const anchor = this.screenToWorld(midX, midY);
        this.pinchState = {
          distance: Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)),
          zoom: this.viewZoom,
          anchorX: anchor.x,
          anchorY: anchor.y,
        };
        this.dragState = null;
        return;
      }

      this.pinchState = null;
      this.dragState = {
        id: pointer.id,
        lastX: pointer.x,
        lastY: pointer.y,
        startX: pointer.x,
        startY: pointer.y,
        moved: false,
      };
    }

    handlePointerMove(pointer: any) {
      if (!this.activePointers.has(pointer.id)) return;
      this.activePointers.set(pointer.id, { x: pointer.x, y: pointer.y });

      if (this.activePointers.size >= 2) {
        const points = Array.from(this.activePointers.values()).slice(0, 2);
        const distance = Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y));
        const midX = (points[0].x + points[1].x) / 2;
        const midY = (points[0].y + points[1].y) / 2;
        if (!this.pinchState) {
          const anchor = this.screenToWorld(midX, midY);
          this.pinchState = {
            distance,
            zoom: this.viewZoom,
            anchorX: anchor.x,
            anchorY: anchor.y,
          };
        }
        this.setZoomAroundWorldPoint(
          midX,
          midY,
          this.pinchState.anchorX,
          this.pinchState.anchorY,
          this.pinchState.zoom * (distance / this.pinchState.distance),
        );
        return;
      }

      const drag = this.dragState;
      if (!drag || drag.id !== pointer.id) return;
      if (Math.hypot(pointer.x - drag.startX, pointer.y - drag.startY) > 7) drag.moved = true;
      if (drag.moved) this.panByScreen(pointer.x - drag.lastX, pointer.y - drag.lastY);
      drag.lastX = pointer.x;
      drag.lastY = pointer.y;
    }

    handlePointerUp(pointer: any) {
      const drag = this.dragState;
      const wasPinching = Boolean(this.pinchState);
      this.activePointers.delete(pointer.id);
      if (wasPinching || this.activePointers.size >= 1) {
        this.pinchState = null;
        this.dragState = null;
        return;
      }

      if (drag && drag.id === pointer.id && !drag.moved) {
        const now = Date.now();
        const isDoubleTap = this.lastTap &&
          now - this.lastTap.at < 330 &&
          Math.hypot(pointer.x - this.lastTap.x, pointer.y - this.lastTap.y) < 34;
        if (isDoubleTap) {
          const target = this.screenToWorld(pointer.x, pointer.y);
          if (this.viewZoom > 1.2) this.resetView();
          else this.focusAt(target.x, target.y, 2.1);
          this.lastTap = null;
        } else {
          this.handlePointer(pointer);
          this.lastTap = { at: now, x: pointer.x, y: pointer.y };
        }
      }
      this.dragState = null;
      this.pinchState = null;
    }

    focusAt(x: number, y: number, zoom = 2.1) {
      this.focusX = x;
      this.focusY = y;
      this.viewZoom = Math.min(3.2, Math.max(1, zoom));
      this.applyView(520);
    }

    focusZone(zoneId: string) {
      const zone = CAMERA_ZONES.find((item) => item.id === zoneId);
      if (zone) this.focusAt(zone.x, zone.y, zone.zoom);
    }

    zoomBy(factor: number) {
      this.zoomAtScreen(this.viewportWidth / 2, this.viewportHeight / 2, this.viewZoom * factor, 160);
    }

    resetView() {
      this.focusX = 500;
      this.focusY = 310;
      this.viewZoom = 1;
      this.applyView(500);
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

      const markers = [
        { x: 160, y: 280, label: "NAPPALI" },
        { x: 845, y: 280, label: "KONYHA" },
        { x: 505, y: 557, label: "BÁLTEREM" },
        { x: 500, y: 100, label: "PADLÁS" },
      ];

      markers.forEach((marker) => {
        g.fillStyle(0xf0bd73, 0.11);
        g.fillCircle(marker.x, marker.y, 26);
        g.lineStyle(2, 0xf0c783, 0.48);
        g.strokeCircle(marker.x, marker.y, 12);
        g.fillStyle(0xffdfaa, 0.8);
        g.fillCircle(marker.x, marker.y, 3);
        this.addLabel(marker.x, marker.y + 35, marker.label, 0xffe6c6);
      });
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
      const suit = phaserColor(player.outfitColor);
      const isFemale = player.characterType === "female";
      const torso = isFemale ? 15 : 18;
      const waist = isFemale ? 12 : 16;
      const hip = isFemale ? 18 : 17;

      // A soft floor shadow keeps the character grounded in the room.
      graphics.fillStyle(0x080706, 0.62);
      graphics.fillEllipse(0, 72, 49, 13);
      graphics.fillStyle(0xe4b66f, isLocal ? 0.2 : 0.055);
      graphics.fillEllipse(0, 66, isLocal ? 66 : 48, 18);

      // Boots and trousers: silhouette changes subtly with the selected model.
      graphics.fillStyle(0x17130f, 1);
      graphics.fillRoundedRect(-13, 47, 12, 24, 4);
      graphics.fillRoundedRect(1, 47, 12, 24, 4);
      graphics.fillStyle(0x25231f, 1);
      graphics.fillRoundedRect(-15, 65, 16, 8, 3);
      graphics.fillRoundedRect(-1, 65, 16, 8, 3);
      graphics.lineStyle(1, 0xb69b72, 0.75);
      graphics.strokeRoundedRect(-13, 47, 12, 24, 4);
      graphics.strokeRoundedRect(1, 47, 12, 24, 4);
      graphics.fillStyle(0x383128, 1);
      graphics.fillRoundedRect(-11, 51, 8, 3, 1);
      graphics.fillRoundedRect(3, 51, 8, 3, 1);
      graphics.lineStyle(1, 0x9b8060, 0.75);
      graphics.lineBetween(-7, 56, -7, 64);
      graphics.lineBetween(7, 56, 7, 64);

      // Backpack, straps and the little rabbit tail.
      graphics.fillStyle(0x17130f, 1);
      graphics.fillRoundedRect(13, -19, 20, 52, 7);
      graphics.fillStyle(0x534638, 1);
      graphics.fillRoundedRect(16, -16, 14, 45, 5);
      graphics.lineStyle(1, 0xc3a77a, 0.75);
      graphics.strokeRoundedRect(16, -16, 14, 45, 5);
      graphics.fillStyle(0x241e18, 1);
      graphics.fillRoundedRect(18, -8, 10, 9, 2);
      graphics.fillStyle(0xd8c4a4, 1);
      graphics.fillCircle(23, -4, 2);
      graphics.fillStyle(0xe4d9c8, 1);
      graphics.fillCircle(19, 39, 7);
      graphics.fillStyle(0xb4a28d, 0.9);
      graphics.fillCircle(19, 39, 4);

      // Legs and reinforced knee pads.
      graphics.fillStyle(0x211c17, 1);
      graphics.fillRoundedRect(-14, 21, 13, 34, 5);
      graphics.fillRoundedRect(1, 21, 13, 34, 5);
      graphics.fillStyle(suit, 1);
      graphics.fillRoundedRect(-12, 20, 10, 33, 5);
      graphics.fillRoundedRect(2, 20, 10, 33, 5);
      graphics.fillStyle(0x5b4b37, 0.72);
      graphics.fillRoundedRect(-12, 38, 10, 10, 3);
      graphics.fillRoundedRect(2, 38, 10, 10, 3);
      graphics.lineStyle(1, 0xd5c3a3, 0.55);
      graphics.strokeRoundedRect(-12, 38, 10, 10, 3);
      graphics.strokeRoundedRect(2, 38, 10, 10, 3);

      // Body shape: broader shoulders for the masculine model, tapered waist for the feminine one.
      graphics.fillStyle(0x17130f, 1);
      graphics.fillRoundedRect(-torso - 3, -23, (torso + 3) * 2, 57, isFemale ? 9 : 7);
      graphics.fillStyle(suit, 1);
      graphics.fillRoundedRect(-torso, -21, torso * 2, 53, isFemale ? 9 : 7);
      graphics.fillStyle(0x211d18, 0.95);
      graphics.fillRoundedRect(-waist, 12, waist * 2, 12, 3);
      graphics.fillStyle(suit, 1);
      graphics.fillRoundedRect(-hip, 27, hip * 2, 14, 4);

      // Sleeves and gloves sit behind the front straps.
      graphics.fillStyle(0x17130f, 1);
      graphics.fillRoundedRect(-torso - 11, -16, 12, 42, 6);
      graphics.fillRoundedRect(torso - 1, -16, 12, 42, 6);
      graphics.fillStyle(suit, 1);
      graphics.fillRoundedRect(-torso - 9, -17, 8, 39, 5);
      graphics.fillRoundedRect(torso + 1, -17, 8, 39, 5);
      graphics.fillStyle(0x211d18, 1);
      graphics.fillRoundedRect(-torso - 10, 18, 10, 8, 3);
      graphics.fillRoundedRect(torso, 18, 10, 8, 3);
      graphics.fillStyle(0x191714, 1);
      graphics.fillCircle(-torso - 5, 31, 5);
      graphics.fillCircle(torso + 5, 31, 5);

      // Front pockets, zipper, chest badge and belt.
      graphics.lineStyle(1, 0x3a3025, 0.85);
      graphics.lineBetween(0, -13, 0, 30);
      graphics.fillStyle(0x2a241d, 1);
      graphics.fillRoundedRect(-torso + 2, -9, 10, 10, 2);
      graphics.fillRoundedRect(torso - 12, -9, 10, 10, 2);
      graphics.lineStyle(1, 0xc7ae84, 0.7);
      graphics.strokeRoundedRect(-torso + 2, -9, 10, 10, 2);
      graphics.strokeRoundedRect(torso - 12, -9, 10, 10, 2);
      graphics.fillStyle(0x191613, 1);
      graphics.fillRoundedRect(-8, -5, 16, 17, 2);
      graphics.fillStyle(0xd8c7a8, 1);
      graphics.fillRoundedRect(-6, -3, 12, 13, 1);
      graphics.fillStyle(0x211b16, 1);
      graphics.fillTriangle(-3, -1, 3, -1, 0, 6);
      graphics.lineStyle(1, 0xe2c18f, 0.9);
      graphics.strokeRoundedRect(-6, -3, 12, 13, 1);
      graphics.fillStyle(0x211b16, 1);
      graphics.fillRoundedRect(-torso - 3, 22, (torso + 3) * 2, 6, 2);
      graphics.fillStyle(0xd1b98e, 1);
      graphics.fillRoundedRect(-4, 21, 8, 8, 2);
      graphics.fillStyle(0x211b16, 1);
      graphics.fillRect(-2, 23, 4, 4);

      // Shoulder straps and utility details.
      graphics.lineStyle(3, 0x3b3024, 0.95);
      graphics.lineBetween(-torso + 2, -20, -6, 20);
      graphics.lineBetween(torso - 2, -20, 8, 20);
      graphics.lineStyle(1, 0xb39a72, 0.7);
      graphics.lineBetween(-torso + 2, -20, -6, 20);
      graphics.lineBetween(torso - 2, -20, 8, 20);
      graphics.fillStyle(0x2b241c, 1);
      graphics.fillRoundedRect(-torso - 12, -10, 7, 13, 2);
      graphics.fillRoundedRect(torso + 5, -10, 7, 13, 2);

      // Scarf, collar, rabbit ears and a noticeably larger helmet/face opening.
      graphics.fillStyle(0x292019, 1);
      graphics.fillRoundedRect(-15, -33, 30, 17, 6);
      graphics.fillStyle(isFemale ? 0x8c4d39 : 0x725542, 1);
      graphics.fillRoundedRect(-12, -32, 24, 10, 4);
      graphics.fillStyle(0x17130f, 1);
      graphics.fillEllipse(-13, -103, 19, 60);
      graphics.fillEllipse(13, -105, 19, 62);
      graphics.fillStyle(0xe9dfcf, 1);
      graphics.fillEllipse(-13, -103, 13, 51);
      graphics.fillEllipse(13, -105, 13, 53);
      graphics.fillStyle(0xb88a7b, 0.72);
      graphics.fillEllipse(-13, -104, 5, 39);
      graphics.fillEllipse(13, -106, 5, 41);
      graphics.lineStyle(1, 0x6f5842, 0.85);
      graphics.strokeEllipse(-13, -103, 19, 60);
      graphics.strokeEllipse(13, -105, 19, 62);

      // Outer shell and padded ring. The portrait sits in the centre of this round mask.
      graphics.fillStyle(0x15120f, 1);
      graphics.fillCircle(0, -56, 35);
      graphics.fillStyle(0x75634e, 1);
      graphics.fillCircle(0, -56, 32);
      graphics.fillStyle(0xc8b79c, 1);
      graphics.fillCircle(0, -56, 29);
      graphics.fillStyle(0x211b16, 1);
      graphics.fillCircle(0, -56, 25.5);
      graphics.lineStyle(1.5, 0xe4d2b7, 0.85);
      graphics.strokeCircle(0, -56, 30);
      graphics.lineStyle(1, 0x4c3b2b, 1);
      graphics.strokeCircle(0, -56, 25.5);
      graphics.fillStyle(0xd7c9b2, 0.9);
      graphics.fillCircle(-22, -56, 1.8);
      graphics.fillCircle(22, -56, 1.8);
      if (isLocal) {
        graphics.lineStyle(2, 0xe7bd7d, 0.82);
        graphics.strokeCircle(0, -56, 39);
      }

      const label = this.add.text(0, -151, player.name.slice(0, 18), {
        fontFamily: "Arial, sans-serif",
        fontSize: "11px",
        color: isLocal ? "#ffe0aa" : "#fff8ed",
        backgroundColor: "rgba(20, 15, 11, .9)",
        padding: { x: 8, y: 5 },
        shadow: { color: "#000000", blur: 8, fill: true, offsetX: 0, offsetY: 2 },
      }).setOrigin(0.5);

      container.add([graphics, label]);
      container.setDepth(Math.round(player.y * 1000));
      container.setData("avatarUrl", "");
      container.setData("characterKey", player.characterType + ":" + player.outfitColor);
      this.world.add(container);
      return container;
    }

    loadAvatarTexture(player: PlayerView, container: any) {
      const avatarUrl = isSafeAvatarUrl(player.avatarUrl) ? player.avatarUrl : "";
      const currentUrl = container.getData("avatarUrl") || "";
      if (currentUrl === avatarUrl) return;

      container.setData("avatarUrl", avatarUrl);
      const previousImage = container.getData("avatarImage");
      if (previousImage) previousImage.destroy();
      container.setData("avatarImage", null);

      const previousTextureKey = container.getData("avatarTextureKey");
      if (previousTextureKey && this.textures.exists(previousTextureKey)) {
        this.textures.remove(previousTextureKey);
      }
      container.setData("avatarTextureKey", null);
      if (!avatarUrl) return;

      const playerKey = String(player.id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "guest";
      const version = (container.getData("avatarVersion") || 0) + 1;
      container.setData("avatarVersion", version);
      const textureKey = "castle-avatar-" + playerKey + "-" + version;
      const image = new Image();
      image.onload = () => {
        if (!container.active || container.getData("avatarVersion") !== version || container.getData("avatarUrl") !== avatarUrl) return;
        const canvas = document.createElement("canvas");
        canvas.width = 128;
        canvas.height = 128;
        const context = canvas.getContext("2d");
        if (!context) return;

        const side = Math.min(image.naturalWidth, image.naturalHeight);
        const sx = (image.naturalWidth - side) / 2;
        const sy = (image.naturalHeight - side) / 2;
        context.save();
        context.beginPath();
        context.arc(64, 64, 63, 0, Math.PI * 2);
        context.clip();
        context.drawImage(image, sx, sy, side, side, 0, 0, 128, 128);
        context.restore();

        this.textures.addCanvas(textureKey, canvas);
        const avatarImage = this.add.image(0, -56, textureKey).setDisplaySize(49, 49);
        container.add(avatarImage);
        container.setData("avatarImage", avatarImage);
        container.setData("avatarTextureKey", textureKey);
      };
      image.onerror = () => {
        // Keep the default rabbit mask when the optional photo cannot be loaded.
      };
      image.src = avatarUrl;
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
        const characterKey = player.characterType + ":" + player.outfitColor;
        if (object && object.getData("characterKey") !== characterKey) {
          const oldTextureKey = object.getData("avatarTextureKey");
          if (oldTextureKey && this.textures.exists(oldTextureKey)) this.textures.remove(oldTextureKey);
          object.destroy(true);
          this.playerObjects.delete(player.id);
          object = undefined;
        }
        if (!object) {
          object = this.createAvatar(player, player.id === localId);
          this.playerObjects.set(player.id, object);
        }
        this.loadAvatarTexture(player, object);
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
      const worldPoint = this.screenToWorld(pointer.x, pointer.y);
      const x = worldPoint.x;
      const y = worldPoint.y;
      if (x < 0 || x > 1000 || y < 0 || y > 620) return;

      if (y > 170 && y < 340 && x < 220) {
        onDoor("living-room");
        return;
      }
      if (y > 170 && y < 340 && x > 780) {
        onDoor("kitchen");
        return;
      }
      if (y > 500 && x > 390 && x < 620) {
        onDoor("ballroom");
        return;
      }
      if (y < 150 && x > 390 && x < 610) {
        onDoor("attic");
        return;
      }

      if (y < 300 || x < 45 || x > 955 || y > 595) return;
      const targetX = Math.min(0.91, Math.max(0.09, x / 1000));
      const targetY = Math.min(0.92, Math.max(0.48, y / 620));
      this.moveTo(targetX, targetY);
      onMove(targetX, targetY);
    }
  };
}

export default function CastleLobby() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const audioMountRef = useRef<HTMLDivElement | null>(null);
  const ambienceAudioRef = useRef<Record<string, HTMLAudioElement>>({});
  const avatarFileRef = useRef<HTMLInputElement | null>(null);
  const sceneRef = useRef<ScenePort | null>(null);
  const gameRef = useRef<any>(null);
  const roomRef = useRef<any>(null);
  const [nickname, setNickname] = useState("");
  const [nicknameInput, setNicknameInput] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [characterType, setCharacterType] = useState<CharacterType>("male");
  const [outfitColor, setOutfitColor] = useState(DEFAULT_OUTFIT_COLOR);
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [nameModal, setNameModal] = useState(true);
  const [status, setStatus] = useState<"loading" | "connected" | "demo" | "offline">("loading");
  const [players, setPlayers] = useState<PlayerView[]>([]);
  const [localId, setLocalId] = useState<string | null>(null);
  const [tab, setTab] = useState<"rooms" | "people" | "chat">("rooms");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState("");
  const [presenceStatus, setPresenceStatus] = useState<PresenceStatus>("Csak figyelek");
  const [notices, setNotices] = useState<LobbyNotice[]>([]);
  const [clock, setClock] = useState("--:--");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidePanelOpen, setSidePanelOpen] = useState(false);
  const [controlDockOpen, setControlDockOpen] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [audioSetupDismissed, setAudioSetupDismissed] = useState(false);
  const [ambienceVolume, setAmbienceVolume] = useState(0.55);
  const [voiceVolume, setVoiceVolume] = useState(1);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const noticeSequenceRef = useRef(0);
  const noticeTimersRef = useRef<number[]>([]);
  const playersRef = useRef<PlayerView[]>([]);
  const localIdRef = useRef<string | null>(null);
  const localPlayerRef = useRef<PlayerView | null>(null);
  playersRef.current = players;
  localIdRef.current = localId;

  const statusLabel = status === "connected" ? "KAPCSOLAT ÉL" : status === "loading" ? "KAPCSOLÓDÁS" : status === "offline" ? "SZERVER NEM ELÉRHETŐ" : "PRÓBAÜZEM";
  const playerCount = players.length;
  const soundZoneLabel = getSoundZoneLabel(players.find((player) => player.id === localId) || localPlayerRef.current || undefined);

  const pushNotice = useCallback((message: string, kind: LobbyNotice["kind"] = "info") => {
    const id = String(Date.now()) + "-" + String(++noticeSequenceRef.current);
    setNotices((current) => [...current, { id, kind, message }].slice(-3));
    if (kind !== "error") {
      const timer = window.setTimeout(() => {
        setNotices((current) => current.filter((notice) => notice.id !== id));
      }, 7000);
      noticeTimersRef.current.push(timer);
    }
  }, []);

  const dismissNotice = useCallback((id: string) => {
    setNotices((current) => current.filter((notice) => notice.id !== id));
  }, []);

  useEffect(() => {
    const closeLayers = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setUserMenuOpen(false);
      setSettingsOpen(false);
      setAvatarModalOpen(false);
      setNotices([]);
      if (nickname) setNameModal(false);
    };
    window.addEventListener("keydown", closeLayers);
    return () => window.removeEventListener("keydown", closeLayers);
  }, [nickname]);

  useEffect(() => {
    const closeMenuOutside = (event: PointerEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeMenuOutside);
    return () => document.removeEventListener("pointerdown", closeMenuOutside);
  }, []);

  useEffect(() => {
    return () => noticeTimersRef.current.forEach((timer) => window.clearTimeout(timer));
  }, []);


  useEffect(() => {
    const audioElements: Record<string, HTMLAudioElement> = {};
    for (const zone of SOUND_ZONES) {
      const audio = new Audio(zone.src);
      audio.loop = true;
      audio.preload = "none";
      audio.volume = 0;
      audioElements[zone.id] = audio;
    }
    ambienceAudioRef.current = audioElements;

    return () => {
      for (const audio of Object.values(audioElements)) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
      ambienceAudioRef.current = {};
    };
  }, []);

  useEffect(() => {
    const localPlayer = players.find((player) => player.id === localId) || localPlayerRef.current;
    const liveRoom = roomRef.current as LiveKitRoom | null;

    // Proximity audio: voices fade with distance and disappear outside the local conversation radius.
    if (liveRoom && localPlayer) {
      for (const participant of liveRoom.participants.values()) {
        const remotePlayer = players.find((player) => player.id === participant.identity);
        const distance = remotePlayer ? distanceBetweenPlayers(localPlayer, remotePlayer) : Infinity;
        const proximity = distance < VOICE_AUDIBLE_DISTANCE
          ? Math.pow(1 - distance / VOICE_AUDIBLE_DISTANCE, 0.8)
          : 0;
        participant.setVolume(audioEnabled ? Math.max(0, Math.min(1, voiceVolume * proximity)) : 0, Track.Source.Microphone);
      }
    }

    // Ambient audio follows the local character. Nearby zones can overlap softly at their borders.
    for (const zone of SOUND_ZONES) {
      const audio = ambienceAudioRef.current[zone.id];
      if (!audio) continue;

      const distance = localPlayer
        ? Math.hypot(localPlayer.x * 1000 - zone.x, localPlayer.y * 620 - zone.y)
        : Infinity;
      const proximity = distance < zone.radius ? Math.pow(1 - distance / zone.radius, 1.15) : 0;
      const targetVolume = audioEnabled ? Math.min(1, ambienceVolume * zone.gain * proximity) : 0;

      if (targetVolume > 0.003) {
        audio.volume = targetVolume;
        if (audio.paused) void audio.play().catch(() => undefined);
      } else {
        audio.volume = 0;
        if (!audio.paused) audio.pause();
      }
    }
  }, [players, localId, audioEnabled, ambienceVolume, voiceVolume]);

  const setAudioOutputEnabled = useCallback((nextEnabled: boolean) => {
    setAudioEnabled(nextEnabled);

    if (nextEnabled) {
      const localPlayer = players.find((player) => player.id === localId) || localPlayerRef.current;
      for (const zone of SOUND_ZONES) {
        const audio = ambienceAudioRef.current[zone.id];
        if (!audio) continue;

        const distance = localPlayer
          ? Math.hypot(localPlayer.x * 1000 - zone.x, localPlayer.y * 620 - zone.y)
          : Infinity;
        const proximity = distance < zone.radius ? Math.pow(1 - distance / zone.radius, 1.15) : 0;
        const targetVolume = Math.min(1, ambienceVolume * zone.gain * proximity);

        audio.volume = targetVolume;
        if (targetVolume > 0.003) void audio.play().catch(() => undefined);
        else audio.pause();
      }
      const attachedAudio = audioMountRef.current?.querySelectorAll("audio") || [];
      attachedAudio.forEach((audio) => {
        void (audio as HTMLAudioElement).play().catch(() => undefined);
      });
    } else {
      for (const audio of Object.values(ambienceAudioRef.current)) {
        audio.pause();
        audio.volume = 0;
      }
    }
  }, [players, localId, ambienceVolume]);

  const toggleAudioOutput = useCallback(() => {
    setAudioOutputEnabled(!audioEnabled);
  }, [audioEnabled, setAudioOutputEnabled]);

  useEffect(() => {
    const saved = getLocalName();
    const initial = saved || "éjféli vendég";
    setNickname(initial);
    setNicknameInput(initial);
    setAvatarUrl(getLocalAvatarUrl());
    setCharacterType(getLocalCharacterType());
    setOutfitColor(getLocalOutfitColor());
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
            const playerId = localIdRef.current;
            if (localPlayerRef.current && localPlayerRef.current.id === playerId) {
              localPlayerRef.current = { ...localPlayerRef.current, x, y };
            }
            setPlayers((current) => current.map((player) => player.id === playerId ? { ...player, x, y } : player));
            const activeRoom = roomRef.current;
            if (activeRoom && playerId) {
              const packet = new TextEncoder().encode(JSON.stringify({ type: "move", x, y }));
              void activeRoom.localParticipant.publishData(packet, DataPacket_Kind.LOSSY).catch((error: unknown) => {
                console.warn("[castle] Could not publish movement.", error);
              });
            }
          },
          (roomKey) => {
            const room = ROOMS.find((item) => item.id === roomKey);
            pushNotice((room?.name || "A helyiség") + " ajtaja még zárva van. A szobák a következő fejlesztési körben nyílnak.", "info");
          },
        );

        gameRef.current = new PhaserRuntime.Game({
          type: PhaserRuntime.AUTO,
          parent: mountRef.current,
          backgroundColor: "#211b16",
          width: 1000,
          height: 620,
          scene: [FoyerScene],
          scale: {
            mode: PhaserRuntime.Scale.RESIZE,
            autoCenter: PhaserRuntime.Scale.CENTER_BOTH,
          },
          render: {
            antialias: true,
            pixelArt: false,
            roundPixels: false,
            powerPreference: "high-performance",
          },
        });
      } catch (error) {
        console.error("[castle] Phaser bootstrap failed", error);
        if (!cancelled) {
          setStatus("offline");
          pushNotice("A játéktér nem töltődött be. Frissítsd az oldalt, vagy próbáld meg másik böngészőből.", "error");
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
    let activeRoom: LiveKitRoom | null = null;

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const allowedStatuses = ["Beszélgetnék", "Csak figyelek", "Távol vagyok"];

    function normalisePlayer(id: string, raw: any, fallbackName = "vendég"): PlayerView {
      const rawX = Number(raw?.x);
      const rawY = Number(raw?.y);
      const rawSeed = Number(raw?.avatarSeed);
      const status = typeof raw?.status === "string" && allowedStatuses.includes(raw.status)
        ? raw.status
        : "Csak figyelek";
      return {
        id,
        name: (typeof raw?.name === "string" ? raw.name : fallbackName).replace(/[\x00-\x1F<>]/g, "").trim().slice(0, 22) || "vendég",
        x: Number.isFinite(rawX) ? Math.min(0.91, Math.max(0.09, rawX)) : 0.5,
        y: Number.isFinite(rawY) ? Math.min(0.92, Math.max(0.48, rawY)) : 0.83,
        avatarSeed: Number.isFinite(rawSeed) ? Math.min(4, Math.max(0, Math.trunc(rawSeed))) : 0,
        avatarUrl: isSafeAvatarUrl(raw?.avatarUrl) ? raw.avatarUrl : undefined,
        characterType: raw?.characterType === "female" ? "female" : "male",
        outfitColor: isSafeOutfitColor(raw?.outfitColor) ? raw.outfitColor : DEFAULT_OUTFIT_COLOR,
        status,
      };
    }

    async function connect() {
      try {
        const response = await fetch("/api/castle/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ displayName: nickname }),
        });
        const tokenResult = await response.json().catch(() => ({}));
        if (!response.ok || !tokenResult.token || !tokenResult.wsUrl) {
          throw new Error(typeof tokenResult.error === "string" ? tokenResult.error : "A közös kastélykapcsolat nem érhető el.");
        }
        if (cancelled) return;

        const liveRoom = new LiveKitRoom({ adaptiveStream: false, dynacast: false });
        activeRoom = liveRoom;
        roomRef.current = liveRoom;

        let localPlayer: Omit<PlayerView, "id"> = {
          name: nickname,
          x: 0.5,
          y: 0.83,
          avatarSeed: Math.floor(Math.random() * 5),
          avatarUrl: isSafeAvatarUrl(avatarUrl) ? avatarUrl : undefined,
          characterType,
          outfitColor,
          status: "Csak figyelek",
        };

        const publish = (message: Record<string, unknown>, kind = DataPacket_Kind.RELIABLE) => {
          if (!activeRoom || cancelled) return;
          const packet = encoder.encode(JSON.stringify(message));
          void activeRoom.localParticipant.publishData(packet, kind).catch((error: unknown) => {
            console.warn("[castle] LiveKit data publish failed.", error);
          });
        };
        const publishPresence = () => {
          const current = localPlayerRef.current;
          publish({
            type: "presence",
            player: current
              ? { name: current.name, x: current.x, y: current.y, avatarSeed: current.avatarSeed, avatarUrl: current.avatarUrl, characterType: current.characterType, outfitColor: current.outfitColor, status: current.status }
              : localPlayer,
          });
        };

        const upsertPlayer = (id: string, player: PlayerView) => {
          setPlayers((current) => current.some((item) => item.id === id)
            ? current.map((item) => item.id === id ? player : item)
            : [...current, player]);
        };


        liveRoom.on(RoomEvent.TrackSubscribed, (track: any, _publication: any, participant: any) => {
          if (track.kind !== Track.Kind.Audio) return;
          const element = track.attach() as HTMLAudioElement;
          element.autoplay = true;
          element.playsInline = true;
          element.style.display = "none";
          audioMountRef.current?.appendChild(element);
          void element.play().catch(() => undefined);
          const localPlayer = localPlayerRef.current;
          const remotePlayer = playersRef.current.find((player) => player.id === participant.identity);
          const distance = localPlayer && remotePlayer ? distanceBetweenPlayers(localPlayer, remotePlayer) : Infinity;
          const proximity = distance < VOICE_AUDIBLE_DISTANCE
            ? Math.pow(1 - distance / VOICE_AUDIBLE_DISTANCE, 0.8)
            : 0;
          participant.setVolume(audioEnabled ? Math.max(0, Math.min(1, voiceVolume * proximity)) : 0, Track.Source.Microphone);
        });

        liveRoom.on(RoomEvent.TrackUnsubscribed, (track: any) => {
          track.detach().forEach((element: HTMLMediaElement) => element.remove());
        });

        liveRoom.on(RoomEvent.DataReceived, (payload: Uint8Array, participant: any) => {
          if (!participant) return;
          let message: any;
          try {
            message = JSON.parse(decoder.decode(payload));
          } catch {
            return;
          }
          const senderId = String(participant.identity || "");
          if (!senderId) return;

          if (message?.type === "sync_request") {
            publishPresence();
            return;
          }
          if (message?.type === "presence" && message.player && typeof message.player === "object") {
            upsertPlayer(senderId, normalisePlayer(senderId, message.player, participant.name || "vendég"));
            return;
          }
          if (message?.type === "avatar") {
            const nextAvatarUrl = isSafeAvatarUrl(message.avatarUrl) ? message.avatarUrl : undefined;
            setPlayers((current) => current.map((player) => player.id === senderId ? { ...player, avatarUrl: nextAvatarUrl } : player));
            return;
          }
          if (message?.type === "character") {
            const nextCharacterType: CharacterType = message.characterType === "female" ? "female" : "male";
            const nextOutfitColor = isSafeOutfitColor(message.outfitColor) ? message.outfitColor : DEFAULT_OUTFIT_COLOR;
            setPlayers((current) => current.map((player) => player.id === senderId
              ? { ...player, characterType: nextCharacterType, outfitColor: nextOutfitColor }
              : player));
            return;
          }
          if (message?.type === "move") {
            const x = Number(message.x);
            const y = Number(message.y);
            if (!Number.isFinite(x) || !Number.isFinite(y)) return;
            setPlayers((current) => current.map((player) => player.id === senderId
              ? { ...player, x: Math.min(0.91, Math.max(0.09, x)), y: Math.min(0.92, Math.max(0.48, y)) }
              : player));
            return;
          }
          if (message?.type === "status" && typeof message.status === "string" && allowedStatuses.includes(message.status)) {
            setPlayers((current) => current.map((player) => player.id === senderId ? { ...player, status: message.status } : player));
            return;
          }
          if (message?.type === "chat" && typeof message.text === "string") {
            const cleanText = message.text.replace(/[\x00-\x1F<>]/g, "").trim().slice(0, 180);
            if (!cleanText) return;
            setMessages((current) => [...current, {
              id: String(message.id || (senderId + "-" + Date.now())),
              name: String(participant.name || "vendég").slice(0, 22),
              text: cleanText,
              at: Number(message.at) || Date.now(),
            }].slice(-40));
          }
        });

        liveRoom.on(RoomEvent.ParticipantConnected, (participant: any) => {
          const id = String(participant.identity || "");
          if (!id) return;
          upsertPlayer(id, normalisePlayer(id, {
            name: participant.name || "vendég",
            x: 0.5,
            y: 0.83,
            avatarSeed: 0,
            status: "Csak figyelek",
          }));
          publishPresence();
        });

        liveRoom.on(RoomEvent.ParticipantDisconnected, (participant: any) => {
          const id = String(participant.identity || "");
          setPlayers((current) => current.filter((player) => player.id !== id));
        });

        liveRoom.on(RoomEvent.Disconnected, () => {
          if (cancelled) return;
          if (roomRef.current === liveRoom) roomRef.current = null;
          setStatus("offline");
          setMicEnabled(false);
          setPlayers((current) => current.filter((player) => player.id === liveRoom.localParticipant.identity));
          pushNotice("A kapcsolat megszakadt. Frissítsd az oldalt az újbóli csatlakozáshoz.", "error");
        });

        await liveRoom.connect(tokenResult.wsUrl, tokenResult.token);
        if (cancelled) {
          liveRoom.disconnect();
          return;
        }

        const localId = liveRoom.localParticipant.identity;
        setLocalId(localId);
        setStatus("connected");
        const initialLocalPlayer = normalisePlayer(localId, localPlayer, nickname);
        localPlayerRef.current = initialLocalPlayer;
        setPlayers([initialLocalPlayer]);

        for (const participant of liveRoom.participants.values()) {
          const id = String(participant.identity || "");
          if (!id) continue;
          upsertPlayer(id, normalisePlayer(id, {
            name: participant.name || "vendég",
            x: 0.5,
            y: 0.83,
            avatarSeed: 0,
            status: "Csak figyelek",
          }));
        }

        publishPresence();
        publish({ type: "sync_request" });
      } catch (error) {
        console.warn("[castle] LiveKit connection unavailable", error);
        if (!cancelled) {
          if (activeRoom) activeRoom.disconnect();
          if (roomRef.current === activeRoom) roomRef.current = null;
          const localId = "local-guest";
          setStatus("offline");
          setMicEnabled(false);
          setLocalId(localId);
          const localPlayer = {
            id: localId,
            name: nickname,
            x: 0.5,
            y: 0.83,
            avatarSeed: 0,
            avatarUrl: isSafeAvatarUrl(avatarUrl) ? avatarUrl : undefined,
            characterType,
            outfitColor,
            status: "Csak figyelek",
          };
          localPlayerRef.current = localPlayer;
          setPlayers([localPlayer]);
          pushNotice(error instanceof Error ? error.message : "A közös multiplayer kapcsolat nem érhető el.", "error");
        }
      }
    }

    void connect();

    return () => {
      cancelled = true;
      if (activeRoom) activeRoom.disconnect();
      if (roomRef.current === activeRoom) roomRef.current = null;
      localPlayerRef.current = null;
    };
  }, [nickname, nameModal]);

  const syncCharacterStyle = useCallback((nextType: CharacterType, nextColor: string) => {
    const safeType: CharacterType = nextType === "female" ? "female" : "male";
    const safeColor = isSafeOutfitColor(nextColor) ? nextColor.toLowerCase() : DEFAULT_OUTFIT_COLOR;
    setCharacterType(safeType);
    setOutfitColor(safeColor);
    try {
      window.localStorage.setItem("vh_castle_character_type", safeType);
      window.localStorage.setItem("vh_castle_outfit_color", safeColor);
    } catch {
      // The current character remains available for this session.
    }

    const playerId = localIdRef.current;
    const currentPlayer = localPlayerRef.current;
    if (playerId && currentPlayer && currentPlayer.id === playerId) {
      const updated = { ...currentPlayer, characterType: safeType, outfitColor: safeColor };
      localPlayerRef.current = updated;
      setPlayers((current) => current.map((player) => player.id === playerId ? updated : player));
      const activeRoom = roomRef.current as LiveKitRoom | null;
      if (activeRoom) {
        const packet = new TextEncoder().encode(JSON.stringify({
          type: "character",
          characterType: safeType,
          outfitColor: safeColor,
        }));
        void activeRoom.localParticipant.publishData(packet, DataPacket_Kind.RELIABLE).catch((error: unknown) => {
          console.warn("[castle] Could not publish character options.", error);
        });
      }
    }
  }, []);

  const syncLocalAvatar = useCallback((nextAvatarUrl: string, nextDeleteToken = "") => {
    const safeUrl = isSafeAvatarUrl(nextAvatarUrl) ? nextAvatarUrl : "";
    const safeDeleteToken = /^[0-9a-f]{64}$/i.test(nextDeleteToken) ? nextDeleteToken : "";
    setAvatarUrl(safeUrl);
    try {
      if (safeUrl) {
        window.localStorage.setItem("vh_castle_avatar_url", safeUrl);
        if (safeDeleteToken) window.localStorage.setItem("vh_castle_avatar_delete_token", safeDeleteToken);
      } else {
        window.localStorage.removeItem("vh_castle_avatar_url");
        window.localStorage.removeItem("vh_castle_avatar_delete_token");
      }
    } catch {
      // The current session can still use the selected avatar.
    }

    const playerId = localIdRef.current;
    const currentPlayer = localPlayerRef.current;
    if (playerId && currentPlayer && currentPlayer.id === playerId) {
      const updated = { ...currentPlayer, avatarUrl: safeUrl || undefined };
      localPlayerRef.current = updated;
      setPlayers((current) => current.map((player) => player.id === playerId ? updated : player));
      const activeRoom = roomRef.current as LiveKitRoom | null;
      if (activeRoom) {
        const packet = new TextEncoder().encode(JSON.stringify({ type: "avatar", avatarUrl: safeUrl || null }));
        void activeRoom.localParticipant.publishData(packet, DataPacket_Kind.RELIABLE).catch((error: unknown) => {
          console.warn("[castle] Could not publish avatar update.", error);
        });
      }
    }
  }, []);

  useEffect(() => {
    if (status !== "connected" || !localId || !localPlayerRef.current || localPlayerRef.current.id !== localId) return;
    if ((localPlayerRef.current.avatarUrl || "") === avatarUrl) return;
    const updated = { ...localPlayerRef.current, avatarUrl: avatarUrl || undefined };
    localPlayerRef.current = updated;
    setPlayers((current) => current.map((player) => player.id === localId ? updated : player));
    const activeRoom = roomRef.current as LiveKitRoom | null;
    if (activeRoom) {
      const packet = new TextEncoder().encode(JSON.stringify({ type: "avatar", avatarUrl: avatarUrl || null }));
      void activeRoom.localParticipant.publishData(packet, DataPacket_Kind.RELIABLE).catch((error: unknown) => {
        console.warn("[castle] Could not sync saved avatar.", error);
      });
    }
  }, [avatarUrl, localId, status]);

  const handleAvatarFileChange = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      pushNotice("JPG, PNG vagy WebP képet válassz.", "error");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      pushNotice("A kiválasztott kép nagyobb 8 MB-nál.", "error");
      return;
    }

    setAvatarUploading(true);
    setAvatarPreview("");
    try {
      const bitmap = await createImageBitmap(file);
      const side = Math.min(bitmap.width, bitmap.height);
      const sx = (bitmap.width - side) / 2;
      const sy = (bitmap.height - side) / 2;
      const canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 256;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("A képet nem sikerült előkészíteni.");
      context.drawImage(bitmap, sx, sy, side, side, 0, 0, 256, 256);
      bitmap.close();

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => result ? resolve(result) : reject(new Error("A kép tömörítése nem sikerült.")), "image/webp", 0.84);
      });
      const preview = canvas.toDataURL("image/webp", 0.84);
      setAvatarPreview(preview);

      const uploadFile = new File([blob], "castle-avatar.webp", { type: blob.type || "image/webp" });
      const formData = new FormData();
      formData.append("file", uploadFile);
      const response = await fetch("/api/castle/avatar", { method: "POST", body: formData, cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !isSafeAvatarUrl(result.avatarUrl) || typeof result.deleteToken !== "string" || !/^[0-9a-f]{64}$/i.test(result.deleteToken)) {
        throw new Error(typeof result.error === "string" ? result.error : "A feltöltés nem sikerült.");
      }

      const previousUrl = avatarUrl;
      const previousDeleteToken = getLocalAvatarDeleteToken();
      if (previousUrl && previousDeleteToken) {
        try {
          await fetch("/api/castle/avatar", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ avatarUrl: previousUrl, deleteToken: previousDeleteToken }),
          });
        } catch {
          // A new portrait can still replace the old one if cleanup is temporarily unavailable.
        }
      }

      syncLocalAvatar(result.avatarUrl, result.deleteToken);
      setAvatarPreview("");
      setAvatarModalOpen(false);
      pushNotice("Az avatárod frissült. A többiek is látják az új nyúlmaszkodat.", "success");
    } catch (error) {
      pushNotice(error instanceof Error ? error.message : "Az avatár feltöltése nem sikerült.", "error");
    } finally {
      setAvatarUploading(false);
    }
  }, [avatarUrl, pushNotice, syncLocalAvatar]);

  const removeAvatar = useCallback(async () => {
    const currentUrl = avatarUrl || getLocalAvatarUrl();
    const deleteToken = getLocalAvatarDeleteToken();
    setAvatarUploading(true);
    try {
      if (currentUrl && deleteToken) {
        const response = await fetch("/api/castle/avatar", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ avatarUrl: currentUrl, deleteToken }),
          cache: "no-store",
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(typeof result.error === "string" ? result.error : "A feltöltött képet nem sikerült törölni.");
        }
      }
      syncLocalAvatar("");
      setAvatarPreview("");
      setAvatarModalOpen(false);
      pushNotice("Visszaállítottuk az alapértelmezett nyúlmaszkot, a feltöltött képet töröltük.", "success");
    } catch (error) {
      pushNotice(error instanceof Error ? error.message : "Az avatár törlése nem sikerült.", "error");
    } finally {
      setAvatarUploading(false);
    }
  }, [avatarUrl, pushNotice, syncLocalAvatar]);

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
    const clean = chatText.trim().replace(/[\x00-\x1F<>]/g, "").slice(0, 180);
    const activeRoom = roomRef.current;
    if (!clean || status !== "connected" || !activeRoom) return;
    const at = Date.now();
    const id = String(localIdRef.current || "guest") + "-" + at;
    const packet = new TextEncoder().encode(JSON.stringify({ type: "chat", id, text: clean, at }));
    void activeRoom.localParticipant.publishData(packet, DataPacket_Kind.RELIABLE).catch((error: unknown) => {
      console.warn("[castle] Could not send chat message.", error);
    });
    setMessages((current) => [...current, { id, name: nickname || "vendég", text: clean, at }].slice(-40));
    setChatText("");
  }, [chatText, nickname, status]);

  const updatePresence = useCallback((value: PresenceStatus) => {
    setPresenceStatus(value);
    const playerId = localIdRef.current;
    if (playerId && localPlayerRef.current?.id === playerId) {
      localPlayerRef.current = { ...localPlayerRef.current, status: value };
    }
    if (playerId) setPlayers((current) => current.map((player) => player.id === playerId ? { ...player, status: value } : player));
    const activeRoom = roomRef.current;
    if (activeRoom) {
      const packet = new TextEncoder().encode(JSON.stringify({ type: "status", status: value }));
      void activeRoom.localParticipant.publishData(packet, DataPacket_Kind.RELIABLE).catch((error: unknown) => {
        console.warn("[castle] Could not update presence status.", error);
      });
    }
  }, []);

  const toggleMicrophone = useCallback(async () => {
    const liveRoom = roomRef.current as LiveKitRoom | null;
    if (!liveRoom || status !== "connected") {
      pushNotice("A mikrofon a közös kastélykapcsolat létrejötte után használható.", "info");
      return;
    }

    const nextEnabled = !micEnabled;
    if (nextEnabled && !audioEnabled) {
      pushNotice("Először kapcsold be a hangot. Utána engedélyezheted a mikrofont.", "info");
      return;
    }

    try {
      await liveRoom.localParticipant.setMicrophoneEnabled(nextEnabled);
      setMicEnabled(nextEnabled);
      if (nextEnabled) updatePresence("Beszélgetnék");
      if (!nextEnabled && presenceStatus === "Beszélgetnék") updatePresence("Csak figyelek");
      setAudioSetupDismissed(true);
      pushNotice(
        nextEnabled
          ? "A mikrofon aktív. A közeledben lévő vendégek hallhatnak."
          : "A mikrofon kikapcsolva. Továbbra is hallod a kastélyt.",
        nextEnabled ? "success" : "info",
      );
    } catch (error) {
      setMicEnabled(false);
      const errorName = error instanceof DOMException ? error.name : "";
      if (errorName === "NotAllowedError" || errorName === "PermissionDeniedError") {
        pushNotice("A böngésző nem engedélyezte a mikrofont. A címsor melletti webhelybeállításoknál engedélyezd a mikrofon használatát, majd próbáld újra.", "error");
      } else if (errorName === "NotFoundError" || errorName === "DevicesNotFoundError") {
        pushNotice("Nem található mikrofon ezen az eszközön. Csatlakoztass egy mikrofont, majd próbáld újra.", "error");
      } else {
        pushNotice(
          error instanceof Error ? "A mikrofon bekapcsolása nem sikerült: " + error.message : "A mikrofon engedélyezése nem sikerült.",
          "error",
        );
      }
    }
  }, [micEnabled, audioEnabled, status, presenceStatus, updatePresence, pushNotice]);

  const selectPresenceStatus = useCallback(async (nextStatus: PresenceStatus) => {
    if (nextStatus === "Beszélgetnék") {
      if (!audioEnabled) setAudioOutputEnabled(true);
      setAudioSetupDismissed(true);

      if (micEnabled) {
        updatePresence("Beszélgetnék");
        return;
      }

      const liveRoom = roomRef.current as LiveKitRoom | null;
      if (!liveRoom || status !== "connected") {
        updatePresence("Csak figyelek");
        pushNotice("A hang bekapcsolt, de a mikrofonhoz előbb létre kell jönnie a kastélykapcsolatnak.", "info");
        return;
      }

      try {
        await liveRoom.localParticipant.setMicrophoneEnabled(true);
        setMicEnabled(true);
        updatePresence("Beszélgetnék");
        pushNotice("A mikrofon aktív. A közeledben lévő vendégek hallhatnak.", "success");
      } catch (error) {
        setMicEnabled(false);
        updatePresence("Csak figyelek");
        const errorName = error instanceof DOMException ? error.name : "";
        if (errorName === "NotAllowedError" || errorName === "PermissionDeniedError") {
          pushNotice("A mikrofonhoz nem kaptunk engedélyt. A hang bekapcsolva maradt, így továbbra is hallod a többieket. Engedélyezd a mikrofont a böngésző webhelybeállításaiban.", "error");
        } else if (errorName === "NotFoundError" || errorName === "DevicesNotFoundError") {
          pushNotice("Nem található mikrofon ezen az eszközön. A hang bekapcsolva maradt, továbbra is hallod a többieket.", "error");
        } else {
          pushNotice(error instanceof Error ? "A mikrofon bekapcsolása nem sikerült: " + error.message : "A mikrofon bekapcsolása nem sikerült. Továbbra is csak figyelsz.", "error");
        }
      }
      return;
    }

    const shouldDisableMicrophone = micEnabled;
    if (shouldDisableMicrophone) {
      const liveRoom = roomRef.current as LiveKitRoom | null;
      if (!liveRoom) {
        pushNotice("A mikrofon állapota most nem ellenőrizhető. Próbáld újra, amikor a kapcsolat helyreállt.", "error");
        return;
      }

      try {
        await liveRoom.localParticipant.setMicrophoneEnabled(false);
        setMicEnabled(false);
      } catch {
        pushNotice("A mikrofont nem sikerült kikapcsolni. A jelenléti állapotot nem változtattuk meg.", "error");
        return;
      }
    }

    setAudioSetupDismissed(true);
    setAudioOutputEnabled(nextStatus !== "Távol vagyok");
    updatePresence(nextStatus);
  }, [audioEnabled, micEnabled, status, setAudioOutputEnabled, updatePresence, pushNotice]);

  const rename = useCallback(() => {
    setNicknameInput(nickname);
    setUserMenuOpen(false);
    setNameModal(true);
  }, [nickname]);

  const showRoomNotice = useCallback((roomKey: RoomKey) => {
    const room = ROOMS.find((item) => item.id === roomKey);
    pushNotice((room?.name || "A helyiség") + " még nem nyitott. Egyelőre az előcsarnokban találkozhattok.", "info");
  }, [pushNotice]);

  const sortedPlayers = useMemo(() => [...players].sort((a, b) => a.name.localeCompare(b.name, "hu")), [players]);

  const focusZone = useCallback((zoneId: string) => sceneRef.current?.focusZone(zoneId), []);
  const zoomBy = useCallback((factor: number) => sceneRef.current?.zoomBy(factor), []);
  const resetView = useCallback(() => sceneRef.current?.resetView(), []);

  return (
    <main className="castle-app">
      <div ref={audioMountRef} className="castle-audio-mount" aria-hidden="true" />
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
          <b>{status === "connected" ? playerCount : status === "loading" ? "…" : "HELYI"}</b>
          <time>{clock}</time>
        </div>
        <button className="castle-icon-button" type="button" onClick={() => setSettingsOpen((value) => !value)} aria-label="Hangbeállítások" title="Hangbeállítások"><Settings2 size={17} /></button>
      </header>

      <section className="castle-workspace">
        <div className="castle-stage-column">
          <div className="castle-stage-heading">
            <div><span>01 / KÖZÖS TÉR</span><h1>Az előcsarnok</h1></div>
            <div className="castle-stage-instruction"><span className="castle-keycap">CLICK</span> Kattints a padlóra a mozgáshoz</div>
          </div>
          <div className="castle-game-frame">
            <div className="castle-game-topline"><span>LIVE ENVIRONMENT / FOYER_001</span><span>{status === "connected" ? "MULTIPLAYER" : "LOCAL PREVIEW"}</span></div>
            <div ref={mountRef} className="castle-phaser-mount" aria-label="Izometrikus kastély előcsarnok. Kattintással mozgás, görgővel és két ujjal nagyítás, húzással kameramozgatás." />
            <div className="castle-game-coordinates"><span>BUDA / HEGYOLDAL</span><span>NODE ACTIVE</span></div>
          </div>
          <div className="castle-camera-hud" aria-label="Helyszín és gyors fókuszok">
            <div className="castle-camera-toolbar">
              <span className="castle-current-location"><small>ITT VAGY JELENLEG</small>LOBBY</span>
              <div className="castle-camera-zones">
                {CAMERA_ZONES.map((zone) => (
                  <button type="button" key={zone.id} onClick={() => focusZone(zone.id)}>{zone.label}</button>
                ))}
              </div>
              <button className="castle-locations-toggle" type="button" onClick={() => { setTab("rooms"); setSidePanelOpen((open) => !open); }} aria-label="Helyiségek és chat megnyitása">
                <PanelRightOpen size={14} /><span>HELYISÉGEK</span>
              </button>
            </div>
          </div>
          {controlDockOpen ? (
            <div className="castle-control-dock">
              <div className="castle-player-card">
                <div className="castle-mini-avatar">{avatarUrl ? <img src={avatarUrl} alt="" /> : "兔"}</div>
                <div className="castle-player-identity">
                  <strong>{nickname || "vendég"}</strong>
                  <small>
                    {!audioEnabled
                      ? "1/2 · Kapcsold be a hangot"
                      : !audioSetupDismissed && !micEnabled
                        ? "2/2 · Mikrofon csak ha beszélgetnél"
                        : micEnabled
                          ? "Mikrofon aktív · a közelben hallanak"
                          : presenceStatus === "Csak figyelek"
                            ? "Hallod a többieket · téged nem hallanak"
                            : presenceStatus === "Távol vagyok"
                              ? "A hang és a mikrofon kikapcsolva"
                              : "A mikrofon ki van kapcsolva"}
                  </small>
                </div>
                <div className="castle-user-menu-anchor" ref={userMenuRef}>
                  <button type="button" onClick={() => setUserMenuOpen((value) => !value)} aria-label="Vendégmenü megnyitása" aria-expanded={userMenuOpen}>
                    <MoreHorizontal size={18} />
                  </button>
                  {userMenuOpen ? (
                    <div className="castle-user-menu" role="menu">
                      <div className="castle-user-menu-heading"><span>VENDÉGMENÜ</span><button type="button" onClick={() => setUserMenuOpen(false)} aria-label="Menü bezárása"><X size={14} /></button></div>
                      <button type="button" role="menuitem" onClick={() => { setAvatarModalOpen(true); setUserMenuOpen(false); }}>Karakter testreszabása</button>
                      {avatarUrl ? <button type="button" role="menuitem" onClick={removeAvatar}>Alapértelmezett nyúlmaszk</button> : null}
                      <button type="button" role="menuitem" onClick={rename}>Becenév módosítása</button>
                      <button type="button" role="menuitem" onClick={() => { setSettingsOpen(true); setUserMenuOpen(false); }}>Hangbeállítások</button>
                      <button type="button" role="menuitem" onClick={() => { setControlDockOpen(false); setUserMenuOpen(false); }}>Vezérlősáv elrejtése</button>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="castle-dock-status" role="group" aria-label="Jelenléti állapot">
                <button type="button" aria-pressed={presenceStatus === "Beszélgetnék"} className={presenceStatus === "Beszélgetnék" ? "active" : ""} onClick={() => void selectPresenceStatus("Beszélgetnék")}>
                  <MessageCircle size={15} /><span>Beszélgetnék</span>
                </button>
                <button type="button" aria-pressed={presenceStatus === "Csak figyelek"} className={presenceStatus === "Csak figyelek" ? "active" : ""} onClick={() => void selectPresenceStatus("Csak figyelek")}>
                  <Eye size={15} /><span>Csak figyelek</span>
                </button>
                <button type="button" aria-pressed={presenceStatus === "Távol vagyok"} className={presenceStatus === "Távol vagyok" ? "active" : ""} onClick={() => void selectPresenceStatus("Távol vagyok")}>
                  <Coffee size={15} /><span>Távol vagyok</span>
                </button>
              </div>

              <div className="castle-dock-audio" role="group" aria-label="Hangkapcsolatok">
                <button type="button" className={audioEnabled ? "castle-dock-toggle active" : "castle-dock-toggle"} aria-pressed={audioEnabled} onClick={toggleAudioOutput} title={audioEnabled ? "Hang némítása" : "Hang bekapcsolása"}>
                  {audioEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
                  <span>Hang {audioEnabled ? "BE" : "KI"}</span>
                  <small>{audioEnabled ? "Hallod a többieket" : "Nem hallod őket"}</small>
                </button>
                <button type="button" className={micEnabled ? "castle-dock-toggle active" : "castle-dock-toggle"} aria-pressed={micEnabled} onClick={toggleMicrophone} disabled={status !== "connected" && !micEnabled} title={micEnabled ? "Mikrofon kikapcsolása" : "Mikrofon bekapcsolása"}>
                  {micEnabled ? <Mic size={17} /> : <MicOff size={17} />}
                  <span>Mikrofon {micEnabled ? "BE" : "KI"}</span>
                  <small>{micEnabled ? "Hallanak a közelben" : "Nem hallanak téged"}</small>
                </button>
              </div>

              <div className="castle-dock-location" aria-label={"Jelenlegi hangtér: " + soundZoneLabel}>
                <small>HANGTÉR</small>
                <strong>{soundZoneLabel}</strong>
              </div>

              <button className="castle-dock-close" type="button" onClick={() => setControlDockOpen(false)} aria-label="Vezérlősáv elrejtése" title="Vezérlősáv elrejtése">
                <X size={15} />
              </button>
            </div>
          ) : (
            <button className="castle-dock-reopen" type="button" onClick={() => setControlDockOpen(true)}><AudioLines size={15} /> VEZÉRLŐSÁV</button>
          )}
        </div>

        {sidePanelOpen ? (
        <aside className="castle-side-panel">
          <div className="castle-side-tabs" role="tablist" aria-label="Előcsarnok panel">
            <button type="button" role="tab" aria-selected={tab === "rooms"} className={tab === "rooms" ? "active" : ""} onClick={() => setTab("rooms")}>SZOBÁK</button>
            <button type="button" role="tab" aria-selected={tab === "people"} className={tab === "people" ? "active" : ""} onClick={() => setTab("people")}>EMBEREK <small>{playerCount}</small></button>
            <button type="button" role="tab" aria-selected={tab === "chat"} className={tab === "chat" ? "active" : ""} onClick={() => setTab("chat")}>CHAT</button>
            <button className="castle-panel-close" type="button" onClick={() => setSidePanelOpen(false)} aria-label="Helyiségek panel bezárása"><PanelRightClose size={15} /></button>
          </div>

          {tab === "rooms" ? (
            <div className="castle-panel-content">
              <div className="castle-panel-title"><span>HELYISÉGEK / 04</span><strong>Merre tovább?</strong></div>
              <button className="castle-current-room" type="button" onClick={() => pushNotice("Már az előcsarnokban vagy. Kattints a szabad padlófelületre a mozgáshoz.", "info")}>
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
                    <span className={"castle-person-avatar seed-" + player.avatarSeed}>{player.avatarUrl ? <img src={player.avatarUrl} alt="" /> : "兔"}</span>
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
              {status !== "connected" ? <p className="castle-chat-hint">A közös chat a kastélykapcsolat létrejötte után használható.</p> : null}
            </div>
          ) : null}

          <div className="castle-panel-footer">
            <div><AudioLines size={15} /><span>HANG</span><b>{audioEnabled ? "BEKAPCSOLVA" : "KIKAPCSOLVA"}</b></div>
            <div>{micEnabled ? <Mic size={15} /> : <MicOff size={15} />}<span>MIKROFON</span><b>{micEnabled ? "BEKAPCSOLVA" : "KIKAPCSOLVA"}</b></div>
          </div>
        </aside>
        ) : (
          <button className="castle-panel-reopen" type="button" onClick={() => setSidePanelOpen(true)} aria-label="Oldalsó panel megnyitása"><PanelRightOpen size={16} /><span>HELYISÉGEK / CHAT</span></button>
        )}
      </section>

      {notices.length > 0 ? (
        <div className="castle-toast-stack" aria-live="polite" aria-relevant="additions">
          {notices.map((item) => (
            <div className={"castle-toast " + item.kind} key={item.id} role={item.kind === "error" ? "alert" : "status"}>
              {item.kind === "error" ? <AlertTriangle size={17} /> : <Info size={17} />}
              <span>{item.message}</span>
              <button type="button" onClick={() => dismissNotice(item.id)} aria-label="Üzenet bezárása"><X size={15} /></button>
            </div>
          ))}
        </div>
      ) : null}

      <footer className="castle-footer">
        <span>VÁLLALHATATLAN / A KASTÉLY / 2026</span>
        <span>BUILD 001.01 <i>·</i> {statusLabel}</span>
        <a href="/karacsony"><ArrowLeft size={13} /> VISSZA A KAPUHOZ</a>
      </footer>

      {settingsOpen ? (
        <div className="castle-settings-popover">
          <div><strong>HANGBEÁLLÍTÁSOK</strong><button type="button" onClick={() => setSettingsOpen(false)} aria-label="Beállítások bezárása"><X size={15} /></button></div>
          <p className="castle-settings-intro">A hang és a mikrofon be- és kikapcsolását az alsó vezérlősávon találod. Itt a hangerőt állíthatod.</p>
          <p>Kapcsolat: {status === "connected" ? "Csatlakozva" : status === "loading" ? "Kapcsolódás..." : "Nem kapcsolódik"}</p>
          <label className="castle-volume-setting">
            <span>KÖRNYEZETI HANG / {Math.round(ambienceVolume * 100)}%</span>
            <input type="range" min="0" max="1" step="0.05" value={ambienceVolume} onChange={(event) => setAmbienceVolume(Number(event.target.value))} />
          </label>
          <label className="castle-volume-setting">
            <span>BESZÉLGETÉS / {Math.round(voiceVolume * 100)}%</span>
            <input type="range" min="0" max="1" step="0.05" value={voiceVolume} onChange={(event) => setVoiceVolume(Number(event.target.value))} />
          </label>
        </div>
      ) : null}

      {avatarModalOpen ? (
        <div className="castle-modal-backdrop castle-avatar-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !avatarUploading) setAvatarModalOpen(false); }}>
          <section className="castle-avatar-modal" role="dialog" aria-modal="true" aria-labelledby="castle-avatar-title">
            <button className="castle-modal-close" type="button" onClick={() => setAvatarModalOpen(false)} disabled={avatarUploading} aria-label="Karakterablak bezárása"><X size={17} /></button>
            <div className="castle-modal-kicker">GUEST ID / CHARACTER DESIGN</div>
            <div className="castle-avatar-modal-preview">
              {avatarPreview || avatarUrl ? <img src={avatarPreview || avatarUrl} alt="Avatar előnézete" /> : <span>兔</span>}
            </div>
            <h2 id="castle-avatar-title">A te nyúlkaraktered</h2>
            <p>A fotód a maszk mögé kerül. Válassz testmodellt és ruhaszínt, a többi vendég is ezt fogja látni.</p>

            <div className="castle-character-setting">
              <div className="castle-character-setting-heading"><span>TESTMODELL</span><small>VÁLASSZ EGYET</small></div>
              <div className="castle-character-models" role="group" aria-label="Karaktermodell">
                <button type="button" className={characterType === "male" ? "castle-character-choice active" : "castle-character-choice"} aria-pressed={characterType === "male"} onClick={() => syncCharacterStyle("male", outfitColor)}>
                  <span className="castle-character-choice-icon male"><UserRound size={20} /></span>
                  <span><strong>Fiú modell</strong><small>Szélesebb váll</small></span>
                  {characterType === "male" ? <CheckCircle2 size={16} /> : null}
                </button>
                <button type="button" className={characterType === "female" ? "castle-character-choice active" : "castle-character-choice"} aria-pressed={characterType === "female"} onClick={() => syncCharacterStyle("female", outfitColor)}>
                  <span className="castle-character-choice-icon female"><UserRound size={18} /></span>
                  <span><strong>Lány modell</strong><small>Karcsúbb szabás</small></span>
                  {characterType === "female" ? <CheckCircle2 size={16} /> : null}
                </button>
              </div>
            </div>

            <div className="castle-character-setting">
              <div className="castle-character-setting-heading"><span>RUHA SZÍNE</span><small>{outfitColor.toUpperCase()}</small></div>
              <div className="castle-outfit-swatches" role="group" aria-label="Ruhaszín">
                {OUTFIT_COLORS.map((color) => (
                  <button
                    key={color.value}
                    type="button"
                    className={outfitColor.toLowerCase() === color.value ? "castle-outfit-swatch active" : "castle-outfit-swatch"}
                    style={{ backgroundColor: color.value }}
                    aria-label={color.name}
                    aria-pressed={outfitColor.toLowerCase() === color.value}
                    title={color.name}
                    onClick={() => syncCharacterStyle(characterType, color.value)}
                  />
                ))}
                <label className="castle-custom-color">
                  <input type="color" value={outfitColor} onChange={(event) => syncCharacterStyle(characterType, event.target.value)} aria-label="Egyedi ruhaszín kiválasztása" />
                  <span><MoreHorizontal size={17} /></span>
                </label>
              </div>
            </div>

            <div className="castle-avatar-upload-section">
              <div className="castle-character-setting-heading"><span>ARC / AVATAR</span><small>OPCIONÁLIS</small></div>
              <input ref={avatarFileRef} className="castle-avatar-file-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarFileChange} />
              <button className="castle-avatar-upload-button" type="button" onClick={() => avatarFileRef.current?.click()} disabled={avatarUploading}>
                {avatarUploading ? <span className="castle-avatar-spinner" /> : <UploadCloud size={17} />}
                {avatarUploading ? "FELTÖLTÉS..." : avatarUrl ? "ÚJ PROFILKÉP FELTÖLTÉSE" : "PROFILKÉP FELTÖLTÉSE"}
              </button>
              {avatarUrl ? (
                <button className="castle-avatar-remove-button" type="button" onClick={removeAvatar} disabled={avatarUploading}>
                  <Trash2 size={15} /> SAJÁT KÉP ELTÁVOLÍTÁSA
                </button>
              ) : null}
              <small>JPG, PNG vagy WebP · legfeljebb 1 MB-ra tömörítjük. Saját kép nélkül az alapértelmezett nyúlmaszk jelenik meg.</small>
            </div>
          </section>
        </div>
      ) : null}

      {nameModal ? (
        <div className="castle-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && nickname) setNameModal(false); }}>
          <form className="castle-name-modal" onSubmit={saveNickname}>
            {nickname ? <button className="castle-modal-close" type="button" onClick={() => setNameModal(false)} aria-label="Becenévablak bezárása"><X size={17} /></button> : null}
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
