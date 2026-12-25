"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Coffee,
  Camera,
  Eye,
  Maximize2,
  Minimize2,
  DoorOpen,
  Info,
  MessageCircle,
  Mic,
  MicOff,
  Send,
  Trash2,
  UploadCloud,
  UserRound,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Room as LiveKitRoom, RoomEvent, DataPacket_Kind, Track } from "livekit-client";
import { createClient } from "@/lib/browser";
// Animal head artwork is rendered as inline SVG so every ear style stays crisp at every zoom level.
import "./CastleLobby.css";
import CastleSupportHUD from "./CastleSupportHUD";
import CastleMusicRoom from "./CastleMusicRoom";

type PresenceStatus = "Beszélgetnék" | "Csak figyelek" | "Távol vagyok";
type PlayerView = {
  id: string;
  name: string;
  x: number;
  y: number;
  avatarSeed: number;
  avatarUrl?: string;
  status: string;
  micEnabled: boolean;
  room: RoomKey;
};

type ChatMessage = {
  id: string;
  senderId: string;
  name: string;
  text: string;
  at: number;
};

type LobbyNotice = {
  id: string;
  kind: "info" | "error" | "success";
  message: string;
};

type RoomKey = "foyer" | "living-room" | "kitchen" | "ballroom" | "attic" | "roof-terrace";

type ScenePort = {
  syncPlayers: (players: PlayerView[], localId: string | null) => void;
  moveTo: (x: number, y: number) => void;
  zoomBy: (factor: number) => void;
  resetView: () => void;
  setAudioEnabled: (enabled: boolean) => void;
  setRoom: (roomKey: RoomKey) => void;
  destroy: () => void;
};

declare global {
  interface Window {
    Phaser?: any;
  }
}

const PHASER_CDN = "https://cdn.jsdelivr.net/npm/phaser@4.3.0/dist/phaser.min.js";
const castleSupabase = createClient();

const ROOMS: { id: RoomKey; name: string; subtitle: string; marker: string }[] = [
  { id: "foyer", name: "Lobby", subtitle: "Közös előcsarnok", marker: "00" },
  { id: "ballroom", name: "Bálterem", subtitle: "Üvegház · zene · tánc", marker: "01" },
  { id: "living-room", name: "Nappali", subtitle: "Kanapék · beszélgetés", marker: "02" },
  { id: "kitchen", name: "Konyha", subtitle: "Kötetlen találkozások", marker: "03" },
  { id: "attic", name: "Padlás", subtitle: "Kisebb kör · csendesebb", marker: "04" },
];

function isRoomKey(value: unknown): value is RoomKey {
  return value === "foyer" || value === "living-room" || value === "kitchen" || value === "ballroom" || value === "attic" || value === "roof-terrace";
}

function presenceStatusLabel(value: string) {
  if (value === "Beszélgetnék") return "Beszélgetnék";
  if (value === "Távol vagyok") return "Nincs gépnél";
  return "Nézelődik";
}

function presenceStatusBadge(value: string) {
  if (value === "Beszélgetnék") {
    return { text: "Beszélgetnék", color: "#e7c99a", backgroundColor: "rgba(54, 43, 29, 0.88)" };
  }
  if (value === "Távol vagyok") {
    return { text: "Nincs gépnél", color: "#aaa99f", backgroundColor: "rgba(35, 38, 34, 0.86)" };
  }
  return { text: "Csak figyelek", color: "#c8c8b9", backgroundColor: "rgba(37, 42, 36, 0.86)" };
}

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
  { id: "dj", label: "DJ-pult", x: 714, y: 337, radius: 950, gain: 0.4, src: "/videos/lobby.mp3" },
  { id: "fireplace", label: "Kandalló és babzsákok", x: 883, y: 429, radius: 225, gain: 0.42, src: "https://assets.mixkit.co/sfx/preview/mixkit-crackling-fire-sound-1170.mp3" },
  { id: "kitchen", label: "Konyha", x: 845, y: 280, radius: 185, gain: 0.22, src: "https://assets.mixkit.co/sfx/preview/mixkit-fan-whirring-541.mp3" },
  { id: "foyer", label: "Előcsarnok", x: 500, y: 515, radius: 245, gain: 0.16, src: "https://sfxmint.com/dl/ambience-room-tone-40.mp3" },
];

const VOICE_AUDIBLE_DISTANCE = 215;
const MIN_LOBBY_ZOOM = 1;
const DEFAULT_LOBBY_ZOOM = 1;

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

/**
 * This project is pinned to livekit-client 1.15.x. In v1, participants are
 * stored in room.participants (keyed by SID); v2 renamed the map to
 * remoteParticipants and keyed it by identity. Find by identity so the
 * messaging UI works with the installed v1 SDK and remains migration-safe.
 */
function findLiveKitRecipient(room: LiveKitRoom | null, identity: string) {
  if (!room || !identity) return null;
  const compatibleRoom = room as unknown as {
    participants?: Map<string, { identity?: string }>;
    remoteParticipants?: Map<string, { identity?: string }>;
  };
  const participantMap = compatibleRoom.remoteParticipants || compatibleRoom.participants;
  if (!participantMap || typeof participantMap.values !== "function") return null;
  for (const participant of participantMap.values()) {
    if (participant?.identity === identity) return participant;
  }
  return null;
}

function makeScene(PhaserRuntime: any, onReady: (scene: ScenePort) => void, onMove: (x: number, y: number) => void, onDoor: (room: RoomKey) => void, onPassageOpened: (opened: boolean) => void, onOpenPersonalPanel: () => void) {
  return class FoyerScene extends PhaserRuntime.Scene {
    world: any;
    art: any;
    background: any;
    currentRoom: RoomKey = "foyer";
    roomLabels: any[] = [];
    snowflakes: { object: any; speed: number; drift: number; phase: number }[] = [];
    secretTransitionActive = false;
    secretPassageTimer: any = null;
    atticPassageUnlocked = false;
    atticLightsOverlay: any = null;
    atticDisplayText: any = null;
    atticCaptionText: any = null;
    playerObjects = new Map<string, any>();
    currentLocalId: string | null = null;
    currentPlayers: PlayerView[] = [];
    viewZoom = DEFAULT_LOBBY_ZOOM;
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
      this.load.image("castle-foyer-background", "/img/lobby-bg-6.png");
      this.load.image("castle-ballroom-background", "/img/balterem.png");
      this.load.image("castle-living-room-background", "/img/nappali.png");
      this.load.image("castle-kitchen-background", "/img/konyha.png");
      this.load.image("castle-attic-background", "/img/padlas.png");
      this.load.image("castle-roof-terrace-background", "/img/teto.png");
    }

    create() {
      this.world = this.add.container(0, 0);
      this.background = this.add.image(500, 310, "castle-foyer-background").setOrigin(0.5);
      // Contain the complete uploaded artwork so the wider framing is not cropped.
      const backgroundScale = Math.max(1000 / this.background.width, 620 / this.background.height);
      this.background.setScale(backgroundScale);

      // Apply one restrained saturation grade to every room background.
      // The same background object is reused when the room texture changes.
      try {
        const reduceMotion = typeof window !== "undefined"
          && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        if (typeof this.background.enableFilters === "function") {
          this.background.enableFilters();
          const saturationFilter = this.background.filters?.internal?.addColorMatrix?.();
          const colorMatrix = saturationFilter?.colorMatrix;

          if (colorMatrix) {
            // Keep the average saturation around 80% of the original.
            const saturationState = { value: -0.3 };
            colorMatrix.saturate(saturationState.value);

            // A very narrow, slow pulse remains for users who allow motion.
            // Reduced-motion users get the same calmer color grade, without animation.
            if (!reduceMotion) {
              this.tweens.add({
                targets: saturationState,
                value: -0.22,
                duration: 22000,
                ease: "Sine.easeInOut",
                yoyo: true,
                repeat: -1,
                onUpdate: () => colorMatrix.saturate(saturationState.value),
              });
            }
          }
        }
      } catch (error) {
        console.warn("[castle] Background saturation filter unavailable", error);
      }

      this.world.add(this.background);

      const atmosphere = this.add.rectangle(500, 310, 1000, 620, 0x17100b, 0.06);
      this.world.add(atmosphere);

      this.art = this.add.graphics();
      this.world.add(this.art);
      this.drawFoyer();

      // A dark veil sits above the room artwork and fades away during the reveal.
      const introShade = this.add.rectangle(500, 310, 1000, 620, 0x030403, 0.82);
      this.world.add(introShade);

      this.scale.on("resize", () => this.positionWorld());
      this.positionWorld();

      // Start slightly closer, then pull back to the full-screen lobby framing.
      const introScale = this.baseScale * 1.12;
      this.world.setScale(introScale);
      this.world.setPosition(
        this.viewportWidth / 2 - this.focusX * introScale,
        this.viewportHeight / 2 - this.focusY * introScale,
      );
      this.tweens.add({
        targets: this.world,
        scaleX: this.baseScale,
        scaleY: this.baseScale,
        x: this.viewportWidth / 2 - this.focusX * this.baseScale,
        y: this.viewportHeight / 2 - this.focusY * this.baseScale,
        duration: 1550,
        ease: "Cubic.easeOut",
      });
      this.tweens.add({
        targets: introShade,
        alpha: 0,
        delay: 120,
        duration: 1420,
        ease: "Sine.easeInOut",
        onComplete: () => introShade.destroy(),
      });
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
      // Fit the whole 1000x620 lobby into the available viewport, even on ultrawide or tall screens.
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
      this.viewZoom = Math.min(3.2, Math.max(MIN_LOBBY_ZOOM, nextZoom));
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
      const localPlayer = this.currentPlayers.find((player) => player.id === this.currentLocalId && player.room === this.currentRoom);
      const canvas = (this.game as any)?.canvas as HTMLCanvasElement | undefined;
      if (canvas) {
        const worldPoint = this.screenToWorld(pointer.x, pointer.y);
        const avatarX = localPlayer ? localPlayer.x * 1000 : -Infinity;
        const avatarY = localPlayer ? localPlayer.y * 620 : -Infinity;
        const overAvatar = Boolean(localPlayer)
          && Math.abs(worldPoint.x - avatarX) <= 100
          && worldPoint.y >= avatarY - 78
          && worldPoint.y <= avatarY + 94;
        canvas.style.cursor = overAvatar ? "pointer" : "";
      }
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
        const worldPoint = this.screenToWorld(pointer.x, pointer.y);
        const localPlayer = this.currentPlayers.find((player) => player.id === this.currentLocalId && player.room === this.currentRoom);
        const avatarX = localPlayer ? localPlayer.x * 1000 : -Infinity;
        const avatarY = localPlayer ? localPlayer.y * 620 : -Infinity;
        const tappedLocalAvatar = Boolean(localPlayer)
          && Math.abs(worldPoint.x - avatarX) <= 100
          && worldPoint.y >= avatarY - 78
          && worldPoint.y <= avatarY + 94;
        const isDoubleTap = this.lastTap &&
          now - this.lastTap.at < 330 &&
          Math.hypot(pointer.x - this.lastTap.x, pointer.y - this.lastTap.y) < 34;

        if (tappedLocalAvatar) {
          this.handlePointer(pointer);
          this.lastTap = null;
        } else if (isDoubleTap) {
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

    zoomBy(factor: number) {
      this.zoomAtScreen(this.viewportWidth / 2, this.viewportHeight / 2, this.viewZoom * factor, 160);
    }

    resetView() {
      this.focusX = 500;
      this.focusY = 310;
      this.viewZoom = DEFAULT_LOBBY_ZOOM;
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

    setRoom(roomKey: RoomKey) {
      if (this.currentRoom === roomKey) return;
      this.currentRoom = roomKey;
      if (this.secretPassageTimer) {
        this.secretPassageTimer.remove(false);
        this.secretPassageTimer = null;
      }
      this.secretTransitionActive = false;
      this.clearSnowfall();
      const textureKey = roomKey === "roof-terrace"
        ? "castle-roof-terrace-background"
        : roomKey === "ballroom"
        ? "castle-ballroom-background"
        : roomKey === "living-room"
          ? "castle-living-room-background"
          : roomKey === "kitchen"
            ? "castle-kitchen-background"
            : roomKey === "attic"
              ? "castle-attic-background"
              : "castle-foyer-background";

      const applyRoom = () => {
        this.background.setTexture(textureKey);
        const backgroundScale = Math.max(1000 / this.background.width, 620 / this.background.height);
        this.background.setScale(backgroundScale);
        this.background.setAlpha(0);

        if (this.atticLightsOverlay) {
          this.atticLightsOverlay.destroy();
          this.atticLightsOverlay = null;
        }
        this.roomLabels.forEach((label) => label.destroy());
        this.roomLabels = [];
        this.atticDisplayText = null;
        this.atticCaptionText = null;
        this.art.clear();

        if (roomKey === "foyer") this.drawFoyer();
        if (roomKey === "attic") {
          this.drawAtticSwitch();
          if (this.atticPassageUnlocked) this.createAtticLightsOverlay(0.44);
        }
        if (roomKey === "roof-terrace") this.createSnowfall();

        this.focusX = 500;
        this.focusY = 310;
        this.viewZoom = DEFAULT_LOBBY_ZOOM;
        this.applyView(560);
        this.tweens.add({
          targets: this.background,
          alpha: 1,
          duration: 520,
          ease: "Sine.easeInOut",
        });
        this.syncPlayers(this.currentPlayers, this.currentLocalId);
      };

      this.tweens.add({
        targets: this.background,
        alpha: 0,
        duration: 220,
        ease: "Sine.easeIn",
        onComplete: applyRoom,
      });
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
      this.roomLabels.push(label);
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

    drawAtticSwitch() {
      const g = this.art;
      const isOff = this.atticPassageUnlocked;

      // The control screen is mounted directly onto the HPS support beam.
      g.fillStyle(0xd8a765, 0.12);
      g.fillCircle(560, 238, 34);
      g.fillStyle(0x141a1b, 0.98);
      g.fillRect(539, 220, 42, 31);
      g.lineStyle(2, 0x9d8b6c, 0.92);
      g.strokeRect(539, 220, 42, 31);
      g.fillStyle(isOff ? 0x343b3c : 0x8dd3c5, 0.92);
      g.fillRect(544, 225, 32, 18);
      g.fillStyle(isOff ? 0x15191a : 0x223b3b, 0.9);
      g.fillRect(547, 228, 26, 12);
      g.fillStyle(isOff ? 0xc97958 : 0xe4b66f, 0.95);
      g.fillCircle(575, 246, 2.5);

      const display = this.add.text(560, 234, isOff ? "OFF" : "HPS", {
        fontFamily: "monospace",
        fontSize: "9px",
        fontStyle: "bold",
        color: isOff ? "#e9c88f" : "#bfe5d6",
        letterSpacing: 1,
      }).setOrigin(0.5);
      this.atticDisplayText = display;
      this.world.add(display);
      this.roomLabels.push(display);

      const caption = this.add.text(560, 260, isOff ? "EXIT" : "LIGHTS", {
        fontFamily: "monospace",
        fontSize: "7px",
        color: "#e9c88f",
        letterSpacing: 1.4,
        backgroundColor: "#111512",
        padding: { x: 4, y: 2 },
      }).setOrigin(0.5);
      this.atticCaptionText = caption;
      this.world.add(caption);
      this.roomLabels.push(caption);

      if (isOff) this.drawOpenWindow();
    }

    drawOpenWindow() {
      const glow = this.add.ellipse(812, 184, 112, 112, 0x9bcfe6, 0.18);
      const rim = this.add.ellipse(812, 184, 72, 72, 0x15242d, 0.96)
        .setStrokeStyle(7, 0xb9d5e0, 0.95);
      const opening = this.add.ellipse(812, 184, 50, 50, 0x02080e, 1)
        .setStrokeStyle(2, 0x68899a, 0.82);
      const exitLabel = this.add.text(812, 232, "KILÉPÉS", {
        fontFamily: "monospace",
        fontSize: "8px",
        fontStyle: "bold",
        color: "#d8edf5",
        letterSpacing: 1.6,
        backgroundColor: "#0a141b",
        padding: { x: 5, y: 3 },
      }).setOrigin(0.5);

      [glow, rim, opening, exitLabel].forEach((object) => {
        this.world.add(object);
        this.roomLabels.push(object);
      });
    }

    createAtticLightsOverlay(targetAlpha: number, duration = 0) {
      if (this.atticLightsOverlay) this.atticLightsOverlay.destroy();
      const overlay = this.add.rectangle(
        500,
        310,
        1000,
        620,
        0x03090d,
        duration > 0 ? 0 : targetAlpha,
      );
      // Keep avatars and the interactive switch above the darkened room artwork.
      this.world.addAt(overlay, 2);
      this.atticLightsOverlay = overlay;

      if (duration > 0) {
        this.tweens.add({
          targets: overlay,
          alpha: targetAlpha,
          delay: 180,
          duration,
          ease: "Sine.easeInOut",
        });
      }
      return overlay;
    }

    openSecretPassage() {
      if (this.secretTransitionActive || this.atticPassageUnlocked) return;
      this.secretTransitionActive = true;
      this.createAtticLightsOverlay(0.44, 820);

      const switchGlow = this.add.ellipse(560, 238, 92, 64, 0xe7b96f, 0.24);
      this.world.add(switchGlow);
      this.roomLabels.push(switchGlow);

      // The round window is already part of the attic artwork. These layers
      // turn it into an open, illuminated exit after the HPS lights go dark.
      const windowGlow = this.add.ellipse(812, 184, 112, 112, 0x9bcfe6, 0)
        .setScale(0.16);
      const windowRim = this.add.ellipse(812, 184, 72, 72, 0x15242d, 0)
        .setStrokeStyle(7, 0xb9d5e0, 0.95)
        .setScale(0.2);
      const windowOpening = this.add.ellipse(812, 184, 50, 50, 0x02080e, 0)
        .setStrokeStyle(2, 0x68899a, 0.82)
        .setScale(0.2);
      const hatch = this.add.ellipse(812, 184, 62, 62, 0x41494b, 0.96)
        .setStrokeStyle(5, 0xb8ae9a, 0.95);
      const exitLabel = this.add.text(812, 232, "KILÉPÉS", {
        fontFamily: "monospace",
        fontSize: "8px",
        fontStyle: "bold",
        color: "#d8edf5",
        letterSpacing: 1.6,
        backgroundColor: "#0a141b",
        padding: { x: 5, y: 3 },
      }).setOrigin(0.5).setAlpha(0);

      [windowGlow, windowRim, windowOpening, hatch, exitLabel].forEach((object) => {
        this.world.add(object);
        this.roomLabels.push(object);
      });

      this.tweens.add({
        targets: switchGlow,
        alpha: 0.8,
        scaleX: 1.18,
        scaleY: 1.18,
        duration: 340,
        yoyo: true,
        ease: "Sine.easeInOut",
      });
      this.tweens.add({
        targets: windowGlow,
        alpha: 0.24,
        scaleX: 1.28,
        scaleY: 1.28,
        delay: 380,
        duration: 850,
        ease: "Cubic.easeOut",
      });
      this.tweens.add({
        targets: [windowRim, windowOpening],
        alpha: 1,
        scaleX: 1,
        scaleY: 1,
        delay: 460,
        duration: 780,
        ease: "Cubic.easeOut",
      });
      this.tweens.add({
        targets: hatch,
        x: 858,
        y: 146,
        angle: 128,
        alpha: 0.04,
        delay: 520,
        duration: 850,
        ease: "Cubic.easeIn",
      });
      this.tweens.add({
        targets: exitLabel,
        alpha: 1,
        delay: 900,
        duration: 420,
        ease: "Sine.easeOut",
      });

      this.secretPassageTimer = this.time.delayedCall(1600, () => {
        this.roomLabels = this.roomLabels.filter((object) => object !== switchGlow);
        switchGlow.destroy();
        this.atticPassageUnlocked = true;
        this.secretTransitionActive = false;
        this.atticDisplayText?.setText("OFF");
        this.atticDisplayText?.setColor("#e9c88f");
        this.atticCaptionText?.setText("EXIT");
        this.secretPassageTimer = null;
        onPassageOpened(true);
      });
    }

    clearSnowfall() {
      this.snowflakes.forEach((flake) => flake.object.destroy());
      this.snowflakes = [];
    }

    createSnowfall() {
      this.clearSnowfall();
      for (let index = 0; index < 115; index += 1) {
        const radius = 0.8 + Math.random() * 2.1;
        const flake = this.add.circle(
          Math.random() * 1000,
          Math.random() * 620,
          radius,
          0xf1f6fa,
          0.36 + Math.random() * 0.52,
        );
        this.world.add(flake);
        this.snowflakes.push({
          object: flake,
          speed: 22 + Math.random() * 58,
          drift: -9 + Math.random() * 18,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }

    update(_time: number, delta: number) {
      if (this.currentRoom !== "roof-terrace" || this.snowflakes.length === 0) return;
      const frame = Math.min(delta, 60) / 1000;
      this.snowflakes.forEach((flake) => {
        flake.phase += frame * 0.7;
        flake.object.x += (flake.drift + Math.sin(flake.phase) * 5) * frame;
        flake.object.y += flake.speed * frame;
        if (flake.object.y > 632) {
          flake.object.y = -8 - Math.random() * 35;
          flake.object.x = Math.random() * 1000;
        }
        if (flake.object.x < -10) flake.object.x = 1010;
        if (flake.object.x > 1010) flake.object.x = -10;
      });
    }

    createAvatar(player: PlayerView, isLocal: boolean) {
      const container = this.add.container(player.x * 1000, player.y * 620 + 22)
        .setAlpha(0)
        .setScale(0.72);

      // A single, consistent avatar lockup: portrait, nameplate, then presence.
      const shadow = this.add.graphics();
      shadow.fillStyle(0x080706, 0.68);
      shadow.fillEllipse(0, 82, 72, 14);
      shadow.fillStyle(0xe4b66f, isLocal ? 0.23 : 0.14);
      shadow.fillEllipse(0, 79, isLocal ? 92 : 84, 19);
      container.add(shadow);

      const avatarBacking = this.add.graphics();
      avatarBacking.fillStyle(0x090908, 1);
      avatarBacking.fillCircle(0, -43, 42);
      avatarBacking.lineStyle(2.4, isLocal ? 0xe7bd7d : 0xc49b65, 0.96);
      avatarBacking.strokeCircle(0, -43, 40.5);
      container.add(avatarBacking);

      const fallback = this.add.text(0, -43, (player.name.trim().charAt(0) || "V").toLocaleUpperCase("hu-HU"), {
        fontFamily: "Georgia, serif",
        fontSize: "31px",
        fontStyle: "bold",
        color: "#f5d6a1",
      }).setOrigin(0.5);
      container.add(fallback);

      const labelBackground = this.add.graphics();
      const label = this.add.text(0, 8, "", {
        fontFamily: "Georgia, serif",
        fontSize: "10px",
        fontStyle: "bold",
        letterSpacing: 0.08,
        color: "#f5e3c6",
        padding: { x: 0, y: 0 },
      }).setOrigin(0.5);

      const statusBadgeBackground = this.add.graphics();
      const statusBadgeDot = this.add.graphics();
      const statusBadge = this.add.text(0, 39, "", {
        fontFamily: "Arial, sans-serif",
        fontSize: "7px",
        fontStyle: "bold",
        letterSpacing: 0.8,
        color: "#e7c99a",
        padding: { x: 0, y: 0 },
      }).setOrigin(0.5);

      const presenceIcon = this.add.graphics();
      const microphoneLiveDot = this.add.graphics();
      microphoneLiveDot.fillStyle(0xf05249, 1);
      microphoneLiveDot.fillCircle(41, -28, 4.2);
      microphoneLiveDot.lineStyle(1.25, 0x080908, 1);
      microphoneLiveDot.strokeCircle(41, -28, 4.2);
      microphoneLiveDot.setVisible(false);
      this.tweens.add({
        targets: microphoneLiveDot,
        alpha: 0.18,
        duration: 520,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
      });
      container.add(labelBackground);
      container.add(label);
      container.add(statusBadgeBackground);
      container.add(statusBadgeDot);
      container.add(statusBadge);
      container.add(presenceIcon);
      container.add(microphoneLiveDot);

      container.setData("nameLabel", label);
      container.setData("nameLabelBackground", labelBackground);
      container.setData("statusBadge", statusBadge);
      container.setData("statusBadgeBackground", statusBadgeBackground);
      container.setData("statusBadgeDot", statusBadgeDot);
      container.setData("presenceIcon", presenceIcon);
      container.setData("microphoneLiveDot", microphoneLiveDot);
      container.setData("micEnabled", Boolean(player.micEnabled));
      container.setData("avatarFallback", fallback);
      container.setData("isLocal", isLocal);
      this.updateAvatarNameLabel(container, player.name, isLocal);
      this.updateAvatarStatusBadge(container, player.status);
      this.updateAvatarAudioBadge(container, false);

      container.setDepth(Math.round(player.y * 1000));
      container.setData("avatarUrl", "");
      this.world.add(container);
      return container;
    }

    updateAvatarNameLabel(container: any, name: string, isLocal: boolean) {
      const label = container.getData("nameLabel");
      const background = container.getData("nameLabelBackground");
      if (!label || !background) return;

      const displayName = (isLocal ? "♛ " : "") + name.slice(0, 18);
      label.setText(displayName);
      label.setStyle({
        fontFamily: "Georgia, serif",
        fontSize: "10px",
        fontStyle: "bold",
        letterSpacing: 0.08,
        color: "#f5e3c6",
        padding: { x: 0, y: 0 },
      });
      const fallback = container.getData("avatarFallback");
      if (fallback) fallback.setText((name.trim().charAt(0) || "V").toLocaleUpperCase("hu-HU"));

      const width = Math.min(210, label.width + 24);
      const height = label.height + 10;
      const left = -width / 2;
      const top = 8 - height / 2;
      background.clear();
      background.fillStyle(0x080908, 0.96);
      background.fillRoundedRect(left, top, width, height, 10);
      background.lineStyle(isLocal ? 1.35 : 1.1, isLocal ? 0xdcb474 : 0xb58a55, isLocal ? 0.88 : 0.72);
      background.strokeRoundedRect(left, top, width, height, 13);
    }

    updateAvatarStatusBadge(container: any, status: string) {
      const badge = container.getData("statusBadge");
      const background = container.getData("statusBadgeBackground");
      const dot = container.getData("statusBadgeDot");
      const icon = container.getData("presenceIcon");
      const microphoneLiveDot = container.getData("microphoneLiveDot");
      if (!badge || !background || !dot || !icon) return;

      const talking = status === "Beszélgetnék";
      const away = status === "Távol vagyok";
      const text = talking ? "BESZÉLGETEK" : away ? "NINCS GÉPNÉL" : "HALLGATÓZOM";
      const color = away ? "#a6a297" : talking ? "#f0c987" : "#e5d6bb";
      const dotColor = away ? 0x929087 : talking ? 0xe7b96f : 0xd8c49f;

      badge.setText(text);
      badge.setStyle({
        fontFamily: "Arial, sans-serif",
        fontSize: "7px",
        fontStyle: "bold",
        letterSpacing: 0.8,
        color,
        padding: { x: 0, y: 0 },
      });

      const badgeWidth = badge.width + 20;
      const badgeHeight = badge.height + 8;
      const left = -badgeWidth / 2;
      const centerY = 40;
      background.clear();
      background.fillStyle(0x080908, 0.95);
      background.fillRoundedRect(left, centerY - badgeHeight / 2, badgeWidth, badgeHeight, 9);
      background.lineStyle(0.9, away ? 0x77756b : 0x9b774b, away ? 0.48 : 0.66);
      background.strokeRoundedRect(left, centerY - badgeHeight / 2, badgeWidth, badgeHeight, 11);

      dot.clear();
      dot.fillStyle(dotColor, 1);
      dot.fillCircle(left + 9, centerY, 2.1);
      badge.setPosition(left + 16 + badge.width / 2, centerY);
      if (microphoneLiveDot) microphoneLiveDot.setVisible(talking && Boolean(container.getData("micEnabled")));

      // Status icon pinned to the lower-right edge of the portrait.
      const iconX = 31;
      const iconY = -17;
      icon.clear();
      icon.fillStyle(0x080908, 1);
      icon.fillCircle(iconX, iconY, 12);
      icon.lineStyle(2, 0xe1b875, 0.98);
      icon.strokeCircle(iconX, iconY, 12);

      if (talking) {
        icon.fillStyle(0xf1d3a4, 1);
        icon.fillRoundedRect(iconX - 2.7, iconY - 6, 5.4, 9.5, 2.7);
        icon.lineStyle(1.6, 0xf1d3a4, 1);
        icon.beginPath();
        icon.arc(iconX, iconY - 0.5, 6.3, 0.15, Math.PI - 0.15, false);
        icon.strokePath();
        icon.lineBetween(iconX, iconY + 5.5, iconX, iconY + 8);
        icon.lineBetween(iconX - 4, iconY + 8, iconX + 4, iconY + 8);
      } else if (away) {
        icon.fillStyle(0xe0d4bd, 1);
        icon.fillCircle(iconX, iconY, 4.7);
        icon.fillStyle(0x080908, 1);
        icon.fillCircle(iconX + 2.4, iconY - 2, 4.7);
      } else {
        icon.lineStyle(1.8, 0xf1d3a4, 1);
        icon.strokeEllipse(iconX, iconY, 13, 8);
        icon.fillStyle(0xf1d3a4, 1);
        icon.fillCircle(iconX, iconY, 2.5);
      }
    }

    updateAvatarAudioBadge(container: any, enabled: boolean) {
      // Output volume and mute controls remain in the personal control panel.
      // Keep the state available on the local avatar without adding a second competing badge.
      container.setData("audioEnabled", enabled);
    }

    setAudioEnabled(enabled: boolean) {
      const local = this.currentLocalId ? this.playerObjects.get(this.currentLocalId) : null;
      if (local) this.updateAvatarAudioBadge(local, enabled);
    }

    loadAvatarTexture(player: PlayerView, container: any) {
      const avatarUrl = isSafeAvatarUrl(player.avatarUrl) ? player.avatarUrl : "";
      const currentUrl = container.getData("avatarUrl") || "";
      const fallback = container.getData("avatarFallback");
      if (currentUrl === avatarUrl) {
        if (!avatarUrl && fallback) fallback.setVisible(true);
        return;
      }

      container.setData("avatarUrl", avatarUrl);
      const previousImage = container.getData("avatarImage");
      if (previousImage) previousImage.destroy();
      container.setData("avatarImage", null);

      const previousTextureKey = container.getData("avatarTextureKey");
      if (previousTextureKey && this.textures.exists(previousTextureKey)) {
        this.textures.remove(previousTextureKey);
      }
      container.setData("avatarTextureKey", null);
      if (!avatarUrl) {
        if (fallback) fallback.setVisible(true);
        return;
      }

      const playerKey = String(player.id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "guest";
      const version = (container.getData("avatarVersion") || 0) + 1;
      container.setData("avatarVersion", version);
      const textureKey = "castle-avatar-" + playerKey + "-" + version;
      const image = new Image();
      image.onload = () => {
        if (!container.active || container.getData("avatarVersion") !== version || container.getData("avatarUrl") !== avatarUrl) return;
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 160;
        const context = canvas.getContext("2d");
        if (!context) return;

        const side = Math.min(image.naturalWidth, image.naturalHeight);
        const sx = (image.naturalWidth - side) / 2;
        const sy = (image.naturalHeight - side) / 2;
        context.save();
        context.beginPath();
        context.arc(80, 80, 75, 0, Math.PI * 2);
        context.clip();
        context.drawImage(image, sx, sy, side, side, 5, 5, 150, 150);
        context.restore();

        this.textures.addCanvas(textureKey, canvas);
        const avatarImage = this.add.image(0, -43, textureKey).setDisplaySize(72, 72);
        container.addAt(avatarImage, 2);
        container.setData("avatarImage", avatarImage);
        container.setData("avatarTextureKey", textureKey);
        if (fallback) fallback.setVisible(false);
      };
      image.onerror = () => {
        if (fallback) fallback.setVisible(true);
      };
      image.src = avatarUrl;
    }

    syncPlayers(players: PlayerView[], localId: string | null) {
      this.currentPlayers = players;
      this.currentLocalId = localId;
      const visiblePlayers = players.filter((player) => (player.room || "foyer") === this.currentRoom);
      const activeIds = new Set(visiblePlayers.map((player) => player.id));
      for (const [id, object] of this.playerObjects.entries()) {
        if (!activeIds.has(id)) {
          object.destroy(true);
          this.playerObjects.delete(id);
        }
      }
      visiblePlayers.forEach((player, index) => {
        let object = this.playerObjects.get(player.id);
        const isNewArrival = !object;
        if (!object) {
          object = this.createAvatar(player, player.id === localId);
          this.playerObjects.set(player.id, object);
        }
        this.loadAvatarTexture(player, object);
        this.updateAvatarNameLabel(object, player.name, player.id === localId);
        this.updateAvatarStatusBadge(object, player.status);
        object.setData("micEnabled", Boolean(player.micEnabled));
        const microphoneLiveDot = object.getData("microphoneLiveDot");
        if (microphoneLiveDot) microphoneLiveDot.setVisible(player.status === "Beszélgetnék" && Boolean(player.micEnabled));
        if (player.id === localId) this.updateAvatarAudioBadge(object, Boolean(object.getData("audioEnabled")));
        const targetX = player.x * 1000;
        const targetY = player.y * 620;
        object.setDepth(Math.round(targetY * 2));

        if (isNewArrival) {
          this.tweens.add({
            targets: object,
            x: targetX,
            y: targetY,
            alpha: 1,
            scaleX: 1,
            scaleY: 1,
            delay: Math.min(index * 95, 380),
            duration: 660,
            ease: "Back.easeOut",
          });
        } else {
          this.tweens.add({
            targets: object,
            x: targetX,
            y: targetY,
            duration: player.id === localId ? 300 : 180,
            ease: "Sine.Out",
          });
        }
      });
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

      const localPlayer = this.currentPlayers.find((player) => player.id === this.currentLocalId && player.room === this.currentRoom);
      if (localPlayer) {
        const avatarX = localPlayer.x * 1000;
        const avatarY = localPlayer.y * 620;
        if (Math.abs(x - avatarX) <= 82 && y >= avatarY - 82 && y <= avatarY + 68) {
          onOpenPersonalPanel();
          return;
        }
      }

      if (this.currentRoom === "attic") {
        if (this.secretTransitionActive) return;

        if (this.atticPassageUnlocked && Math.hypot(x - 812, y - 184) < 52) {
          onDoor("roof-terrace");
          return;
        }

        if (!this.atticPassageUnlocked && x > 528 && x < 592 && y > 208 && y < 273) {
          this.openSecretPassage();
          return;
        }
      }
      if (this.currentRoom === "roof-terrace" && x > 75 && x < 300 && y > 438 && y < 595) {
        onDoor("attic");
        return;
      }

      if (this.currentRoom === "foyer") {
        if (y > 170 && y < 340 && x < 220) { onDoor("living-room"); return; }
        if (y > 170 && y < 340 && x > 780) { onDoor("kitchen"); return; }
        if (y > 500 && x > 390 && x < 620) { onDoor("ballroom"); return; }
        if (y < 150 && x > 390 && x < 610) { onDoor("attic"); return; }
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
  const arrivalAudioRef = useRef<HTMLAudioElement | null>(null);
  const roomChangeAudioRef = useRef<HTMLAudioElement | null>(null);
  const avatarFileRef = useRef<HTMLInputElement | null>(null);
  const sceneRef = useRef<ScenePort | null>(null);
  const gameRef = useRef<any>(null);
  const roomRef = useRef<any>(null);
  const [nickname, setNickname] = useState("");
  const [nicknameInput, setNicknameInput] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [avatarActionsOpen, setAvatarActionsOpen] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [nameModal, setNameModal] = useState(true);
  const [status, setStatus] = useState<"loading" | "connected" | "demo" | "offline">("loading");
  const [players, setPlayers] = useState<PlayerView[]>([]);
  const [localId, setLocalId] = useState<string | null>(null);
  const [currentRoom, setCurrentRoom] = useState<RoomKey>("foyer");
  const [atticPassageUnlocked, setAtticPassageUnlocked] = useState(false);
  const currentRoomRef = useRef<RoomKey>("foyer");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatMessagesHydratedRoom, setChatMessagesHydratedRoom] = useState<RoomKey | null>(null);
  const [chatText, setChatText] = useState("");
  const [chatOpen, setChatOpen] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(min-width: 981px)").matches) setChatOpen(true);
  }, []);
  const [communicationTab, setCommunicationTab] = useState<"chat" | "people">("chat");
  const [activeConversation, setActiveConversation] = useState<{ id: string; name: string } | null>(null);
  const [directText, setDirectText] = useState("");
  const [directMessagesByUser, setDirectMessagesByUser] = useState<Record<string, ChatMessage[]>>({});
  const [unreadDirectByUser, setUnreadDirectByUser] = useState<Record<string, number>>({});
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const chatMessagesEndRef = useRef<HTMLDivElement | null>(null);
  const directMessagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatOpenRef = useRef(false);
  const communicationPanelOpenRef = useRef(false);
  const communicationTabRef = useRef<"chat" | "people">("chat");
  const activeConversationIdRef = useRef<string | null>(null);
  const [presenceStatus, setPresenceStatus] = useState<PresenceStatus>("Csak figyelek");
  const [notices, setNotices] = useState<LobbyNotice[]>([]);
  const [arrivalMessage, setArrivalMessage] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [ambienceVolume, setAmbienceVolume] = useState(0.55);
  const [voiceVolume, setVoiceVolume] = useState(1);
  const audioEnabledRef = useRef(false);
  const roomReadyForArrivalsRef = useRef(false);
  const [personalPanelOpen, setPersonalPanelOpen] = useState(false);
  const personalPanelRef = useRef<HTMLElement | null>(null);
  const noticeSequenceRef = useRef(0);
  const noticeTimersRef = useRef<number[]>([]);
  const playersRef = useRef<PlayerView[]>([]);
  const localIdRef = useRef<string | null>(null);
  const localPlayerRef = useRef<PlayerView | null>(null);
  playersRef.current = players;
  localIdRef.current = localId;
  currentRoomRef.current = currentRoom;
  audioEnabledRef.current = audioEnabled;
  chatOpenRef.current = chatOpen && communicationTab === "chat";
  communicationPanelOpenRef.current = chatOpen;
  communicationTabRef.current = communicationTab;
  activeConversationIdRef.current = activeConversation?.id || null;

  useEffect(() => {
    setChatMessagesHydratedRoom(null);
    try {
      const stored = window.localStorage.getItem(`castle:public-chat:v1:${currentRoom}`);
      const parsed = stored ? JSON.parse(stored) : [];
      const restored = Array.isArray(parsed) ? parsed.filter((item): item is ChatMessage =>
        item && typeof item.id === "string" && typeof item.senderId === "string" &&
        typeof item.name === "string" && typeof item.text === "string" &&
        Number.isFinite(Number(item.at))
      ).slice(-40).map((item) => ({
        id: item.id.slice(0, 100),
        senderId: item.senderId.slice(0, 120),
        name: item.name.slice(0, 22),
        text: item.text.replace(/[\x00-\x1F<>]/g, "").slice(0, 180),
        at: Number(item.at),
      })) : [];
      setMessages(restored);
    } catch (error) {
      console.warn("[castle] Could not restore public chat history.", error);
      setMessages([]);
    }
    setChatMessagesHydratedRoom(currentRoom);
  }, [currentRoom]);

  useEffect(() => {
    if (chatMessagesHydratedRoom !== currentRoom) return;
    try {
      window.localStorage.setItem(`castle:public-chat:v1:${currentRoom}`, JSON.stringify(messages.slice(-40)));
    } catch (error) {
      console.warn("[castle] Could not save public chat history.", error);
    }
  }, [messages, currentRoom, chatMessagesHydratedRoom]);

  useEffect(() => {
    if (!chatOpen || communicationTab !== "chat") return;
    setUnreadChatCount(0);
    chatMessagesEndRef.current?.scrollIntoView({
      behavior: messages.length > 0 ? "smooth" : "auto",
      block: "end",
    });
  }, [chatOpen, communicationTab, messages]);

  useEffect(() => {
    if (!chatOpen || communicationTab !== "people" || !activeConversation) return;
    setUnreadDirectByUser((current) => {
      if (!current[activeConversation.id]) return current;
      const next = { ...current };
      delete next[activeConversation.id];
      return next;
    });
    directMessagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [chatOpen, communicationTab, activeConversation, directMessagesByUser]);

  useEffect(() => {
    if (!arrivalMessage) return;
    const timer = window.setTimeout(() => setArrivalMessage(null), 4200);
    return () => window.clearTimeout(timer);
  }, [arrivalMessage]);

  const statusLabel = status === "connected" ? "KAPCSOLAT ÉL" : status === "loading" ? "KAPCSOLÓDÁS" : status === "offline" ? "SZERVER NEM ELÉRHETŐ" : "PRÓBAÜZEM";
  const playerCount = players.length;
  const directUnreadCount = useMemo(
    () => Object.values(unreadDirectByUser).reduce((total, count) => total + count, 0),
    [unreadDirectByUser],
  );
  const unreadTotalCount = unreadChatCount + directUnreadCount;
  const roomCounts = useMemo(() => {
    const counts: Record<RoomKey, number> = {
      foyer: 0,
      ballroom: 0,
      "living-room": 0,
      kitchen: 0,
      attic: 0,
      "roof-terrace": 0,
    };
    players.forEach((player) => {
      counts[player.room || "foyer"] += 1;
    });
    return counts;
  }, [players]);
  const soundZoneLabel = currentRoom === "ballroom"
    ? "Bálterem"
    : currentRoom === "living-room"
      ? "Nappali"
      : currentRoom === "kitchen"
        ? "Konyha"
        : currentRoom === "attic"
          ? "Padlás"
          : currentRoom === "roof-terrace"
            ? "Tetőterasz"
            : getSoundZoneLabel(players.find((player) => player.id === localId) || localPlayerRef.current || undefined);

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

  const openPersonalPanel = useCallback(() => {
    setPersonalPanelOpen(true);
  }, []);

  const changeRoom = useCallback(async (roomKey: RoomKey) => {
    const targetRoom = ROOMS.find((room) => room.id === roomKey) || (roomKey === "roof-terrace" ? { name: "Tetőterasz" } : null);
    if (!targetRoom || !isRoomKey(roomKey)) return;

    const currentPlayer = localPlayerRef.current;
    if (currentRoomRef.current === roomKey || currentPlayer?.room === roomKey) {
      return;
    }

    if (audioEnabledRef.current) {
      const roomChangeAudio = roomChangeAudioRef.current;
      if (roomChangeAudio) {
        roomChangeAudio.currentTime = 0;
        void roomChangeAudio.play().catch(() => undefined);
      }
    }

    const spawn = roomKey === "ballroom"
      ? { x: 0.5, y: 0.56 }
      : roomKey === "living-room"
        ? { x: 0.5, y: 0.58 }
        : roomKey === "kitchen"
          ? { x: 0.5, y: 0.58 }
          : roomKey === "attic"
            ? { x: 0.5, y: 0.58 }
            : roomKey === "roof-terrace"
              ? { x: 0.5, y: 0.58 }
              : { x: 0.5, y: 0.52 };
    const activeRoom = roomRef.current as LiveKitRoom | null;
    if (activeRoom) {
      // Update the LiveKit-backed room marker before mounting the radio UI.
      // This avoids a heartbeat racing ahead of the server-side presence check.
      let currentMetadata: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(activeRoom.localParticipant.metadata || "{}");
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) currentMetadata = parsed;
      } catch { /* start with a clean metadata object */ }
      try {
        await activeRoom.localParticipant.setMetadata(JSON.stringify({ ...currentMetadata, room: roomKey }));
      } catch (error) {
        console.warn("[castle] Could not update verified room metadata.", error);
        pushNotice("A helyiségváltást most nem sikerült hitelesíteni. Próbáld újra.", "error");
        return;
      }
    }

    if (currentPlayer) {
      const updatedPlayer = { ...currentPlayer, room: roomKey, ...spawn };
      localPlayerRef.current = updatedPlayer;
      setPlayers((current) => current.map((player) => player.id === updatedPlayer.id ? updatedPlayer : player));

      if (activeRoom) {
        const { id: _id, ...presencePlayer } = updatedPlayer;
        const packet = new TextEncoder().encode(JSON.stringify({ type: "presence", player: presencePlayer }));
        void activeRoom.localParticipant.publishData(packet, DataPacket_Kind.RELIABLE).catch((error: unknown) => {
          console.warn("[castle] Could not publish room change.", error);
        });
      }
    }

    currentRoomRef.current = roomKey;
    setCurrentRoom(roomKey);
    sceneRef.current?.setRoom(roomKey);
    setArrivalMessage("Megérkeztél: " + targetRoom.name + ".");
  }, [pushNotice]);

  useEffect(() => {
    const syncFullscreenState = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", syncFullscreenState);
    syncFullscreenState();
    return () => document.removeEventListener("fullscreenchange", syncFullscreenState);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }

      const root = document.documentElement;
      if (typeof root.requestFullscreen !== "function") {
        pushNotice("A teljes képernyős módot ez a böngésző nem támogatja. Mobilon a böngésző menüjéből a kezdőképernyőhöz adva indítható alkalmazásként.", "info");
        return;
      }

      await root.requestFullscreen({ navigationUI: "hide" });
    } catch {
      pushNotice("A böngésző nem engedélyezte a teljes képernyőt. Próbáld újra a teljes képernyő ikonnal.", "info");
    }
  }, [pushNotice]);

  useEffect(() => {
    const closeLayers = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setPersonalPanelOpen(false);
      setAvatarModalOpen(false);
      setNotices([]);
      if (nickname) setNameModal(false);
    };
    window.addEventListener("keydown", closeLayers);
    return () => window.removeEventListener("keydown", closeLayers);
  }, [nickname]);

  useEffect(() => {
    const closePersonalPanelOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (personalPanelRef.current && !personalPanelRef.current.contains(target)) {
        setPersonalPanelOpen(false);
      }
    };
    document.addEventListener("pointerdown", closePersonalPanelOutside);
    return () => document.removeEventListener("pointerdown", closePersonalPanelOutside);
  }, []);

  useEffect(() => {
    if (personalPanelOpen) personalPanelRef.current?.focus();
  }, [personalPanelOpen]);

  useEffect(() => {
    return () => noticeTimersRef.current.forEach((timer) => window.clearTimeout(timer));
  }, []);


  useEffect(() => {
    const arrivalAudio = new Audio("/audio/door.mp3");
    arrivalAudio.preload = "auto";
    arrivalAudio.volume = 0.62;
    arrivalAudioRef.current = arrivalAudio;

    const roomChangeAudio = new Audio("/audio/whup2.mp3");
    roomChangeAudio.preload = "auto";
    roomChangeAudio.volume = 0.7;
    roomChangeAudioRef.current = roomChangeAudio;

    return () => {
      arrivalAudio.pause();
      arrivalAudio.removeAttribute("src");
      arrivalAudio.load();
      arrivalAudioRef.current = null;
      roomChangeAudio.pause();
      roomChangeAudio.removeAttribute("src");
      roomChangeAudio.load();
      roomChangeAudioRef.current = null;
    };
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
        const distance = remotePlayer && localPlayer && remotePlayer.room === localPlayer.room ? distanceBetweenPlayers(localPlayer, remotePlayer) : Infinity;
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

      const distance = localPlayer?.room === "foyer"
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
      const arrivalAudio = arrivalAudioRef.current;
      if (arrivalAudio) {
        arrivalAudio.volume = 0;
        void arrivalAudio.play().then(() => {
          arrivalAudio.pause();
          arrivalAudio.currentTime = 0;
          arrivalAudio.volume = 0.62;
        }).catch(() => {
          arrivalAudio.volume = 0.62;
        });
      }

      const roomChangeAudio = roomChangeAudioRef.current;
      if (roomChangeAudio) {
        roomChangeAudio.volume = 0;
        void roomChangeAudio.play().then(() => {
          roomChangeAudio.pause();
          roomChangeAudio.currentTime = 0;
          roomChangeAudio.volume = 0.7;
        }).catch(() => {
          roomChangeAudio.volume = 0.7;
        });
      }

      const localPlayer = players.find((player) => player.id === localId) || localPlayerRef.current;
      for (const zone of SOUND_ZONES) {
        const audio = ambienceAudioRef.current[zone.id];
        if (!audio) continue;

        const distance = localPlayer?.room === "foyer"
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

  useEffect(() => {
    const saved = getLocalName();
    const initial = saved || "éjféli vendég";
    setNickname(initial);
    setNicknameInput(initial);
    setAvatarUrl(getLocalAvatarUrl());
    setNameModal(!saved);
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
            scene.setAudioEnabled(audioEnabledRef.current);
            if (currentRoomRef.current !== "foyer") scene.setRoom(currentRoomRef.current);
            scene.syncPlayers(playersRef.current, localIdRef.current);
          },
          (x, y) => {
            const playerId = localIdRef.current;
            const roomKey = localPlayerRef.current?.room || "foyer";
            if (localPlayerRef.current && localPlayerRef.current.id === playerId) {
              localPlayerRef.current = { ...localPlayerRef.current, x, y, room: roomKey };
            }
            setPlayers((current) => current.map((player) => player.id === playerId ? { ...player, x, y, room: roomKey } : player));
            const activeRoom = roomRef.current;
            if (activeRoom && playerId) {
              const packet = new TextEncoder().encode(JSON.stringify({ type: "move", x, y, room: roomKey }));
              void activeRoom.localParticipant.publishData(packet, DataPacket_Kind.LOSSY).catch((error: unknown) => {
                console.warn("[castle] Could not publish movement.", error);
              });
            }
          },
          (roomKey) => {
            changeRoom(roomKey);
          },
          (opened) => setAtticPassageUnlocked(opened),
          openPersonalPanel,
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
  }, [changeRoom, openPersonalPanel]);

  useEffect(() => {
    if (!sceneRef.current) return;
    sceneRef.current.syncPlayers(players, localId);
    sceneRef.current.setAudioEnabled(audioEnabled);
  }, [players, localId, currentRoom, audioEnabled]);

  useEffect(() => {
    if (!nickname || nameModal) return;
    roomReadyForArrivalsRef.current = false;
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
        y: Number.isFinite(rawY) ? Math.min(0.92, Math.max(0.48, rawY)) : 0.5,
        avatarSeed: Number.isFinite(rawSeed) ? Math.min(4, Math.max(0, Math.trunc(rawSeed))) : 0,
        avatarUrl: isSafeAvatarUrl(raw?.avatarUrl) ? raw.avatarUrl : undefined,
        status,
        micEnabled: raw?.micEnabled === true,
        room: isRoomKey(raw?.room) ? raw.room : "foyer",
      };
    }

    async function connect() {
      try {
        const { data: sessionData, error: sessionError } = await castleSupabase.auth.getSession();
        const accessToken = sessionData.session?.access_token;
        if (sessionError || !accessToken) {
          throw new Error("A kastély használatához jelentkezz be újra.");
        }

        const response = await fetch("/api/castle/token", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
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
          y: 0.5,
          avatarSeed: Math.floor(Math.random() * 5),
          avatarUrl: isSafeAvatarUrl(avatarUrl) ? avatarUrl : undefined,
          status: "Csak figyelek",
          micEnabled: false,
          room: currentRoomRef.current,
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
              ? { name: current.name, x: current.x, y: current.y, avatarSeed: current.avatarSeed, avatarUrl: current.avatarUrl, status: current.status, micEnabled: current.micEnabled, room: current.room }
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
          const distance = localPlayer && remotePlayer && localPlayer.room === remotePlayer.room ? distanceBetweenPlayers(localPlayer, remotePlayer) : Infinity;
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
          if (message?.type === "move") {
            const x = Number(message.x);
            const y = Number(message.y);
            if (!Number.isFinite(x) || !Number.isFinite(y)) return;
            setPlayers((current) => current.map((player) => player.id === senderId
              ? {
                  ...player,
                  x: Math.min(0.91, Math.max(0.09, x)),
                  y: Math.min(0.92, Math.max(0.48, y)),
                  room: isRoomKey(message.room) ? message.room : player.room,
                }
              : player));
            return;
          }
          if (message?.type === "status" && typeof message.status === "string" && allowedStatuses.includes(message.status)) {
            setPlayers((current) => current.map((player) => player.id === senderId ? { ...player, status: message.status } : player));
            return;
          }
          if (message?.type === "microphone" && typeof message.enabled === "boolean") {
            setPlayers((current) => current.map((player) => player.id === senderId ? { ...player, micEnabled: message.enabled } : player));
            return;
          }
          if (message?.type === "direct_message") {
            const recipientId = String(message.to || "");
            if (!recipientId || recipientId !== localIdRef.current || senderId === recipientId) return;
            const cleanText = typeof message.text === "string"
              ? message.text.replace(/[\x00-\x1F<>]/g, "").trim().slice(0, 180)
              : "";
            if (!cleanText) return;
            const sender = playersRef.current.find((player) => player.id === senderId);
            const incoming: ChatMessage = {
              id: String(message.id || (senderId + "-" + Date.now())),
              senderId,
              name: String(sender?.name || participant.name || "vendég").slice(0, 22),
              text: cleanText,
              at: Number(message.at) || Date.now(),
            };
            setDirectMessagesByUser((current) => ({
              ...current,
              [senderId]: [...(current[senderId] || []), incoming].slice(-80),
            }));
            const conversationVisible =
              communicationPanelOpenRef.current &&
              communicationTabRef.current === "people" &&
              activeConversationIdRef.current === senderId;
            if (!conversationVisible) {
              setUnreadDirectByUser((current) => ({
                ...current,
                [senderId]: Math.min(99, (current[senderId] || 0) + 1),
              }));
            }
            return;
          }
          if (message?.type === "chat" && typeof message.text === "string") {
            const cleanText = message.text.replace(/[\x00-\x1F<>]/g, "").trim().slice(0, 180);
            if (!cleanText) return;
            const sender = playersRef.current.find((player) => player.id === senderId);
            setMessages((current) => [...current, {
              id: String(message.id || (senderId + "-" + Date.now())),
              senderId,
              name: String(sender?.name || participant.name || "vendég").slice(0, 22),
              text: cleanText,
              at: Number(message.at) || Date.now(),
            }].slice(-40));
            if (!chatOpenRef.current) {
              setUnreadChatCount((count) => Math.min(99, count + 1));
            }
          }
        });

        liveRoom.on(RoomEvent.ParticipantConnected, (participant: any) => {
          const id = String(participant.identity || "");
          if (!id) return;

          if (roomReadyForArrivalsRef.current && audioEnabledRef.current) {
            const arrivalAudio = arrivalAudioRef.current;
            if (arrivalAudio) {
              arrivalAudio.currentTime = 0;
              void arrivalAudio.play().catch(() => undefined);
            }
          }

          upsertPlayer(id, normalisePlayer(id, {
            name: participant.name || "vendég",
            x: 0.5,
            y: 0.5,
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
          roomReadyForArrivalsRef.current = false;
          if (cancelled) return;
          if (roomRef.current === liveRoom) roomRef.current = null;
          setStatus("offline");
          setMicEnabled(false);
          const disconnectedLocalId = liveRoom.localParticipant.identity;
          if (localPlayerRef.current?.id === disconnectedLocalId) {
            localPlayerRef.current = { ...localPlayerRef.current, micEnabled: false };
          }
          setPlayers((current) => current
            .filter((player) => player.id === disconnectedLocalId)
            .map((player) => ({ ...player, micEnabled: false })));
          pushNotice("A kapcsolat megszakadt. Frissítsd az oldalt az újbóli csatlakozáshoz.", "error");
        });

        await liveRoom.connect(tokenResult.wsUrl, tokenResult.token);
        if (cancelled) {
          liveRoom.disconnect();
          return;
        }

        // If a room button was used while the initial connection was loading,
        // reconcile the token's initial foyer metadata before publishing presence.
        let initialMetadata: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(liveRoom.localParticipant.metadata || "{}");
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) initialMetadata = parsed;
        } catch { /* token metadata should be valid JSON; use a clean fallback */ }
        await liveRoom.localParticipant.setMetadata(JSON.stringify({
          ...initialMetadata,
          room: currentRoomRef.current,
        }));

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
            y: 0.5,
            avatarSeed: 0,
            status: "Csak figyelek",
          }));
        }

        roomReadyForArrivalsRef.current = true;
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
            y: 0.5,
            avatarSeed: 0,
            avatarUrl: isSafeAvatarUrl(avatarUrl) ? avatarUrl : undefined,
            status: "Csak figyelek",
            micEnabled: false,
            room: currentRoomRef.current,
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
      roomReadyForArrivalsRef.current = false;
      if (activeRoom) activeRoom.disconnect();
      if (roomRef.current === activeRoom) roomRef.current = null;
      localPlayerRef.current = null;
    };
  }, [nickname, nameModal]);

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
      setAvatarActionsOpen(false);
      pushNotice("Az avatárod frissült. A többiek is látják az új profilképedet.", "success");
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
      setAvatarActionsOpen(false);
      pushNotice("A profilképed törölve.", "success");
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
    const playerId = localIdRef.current;
    const currentPlayer = localPlayerRef.current;
    if (playerId && currentPlayer && currentPlayer.id === playerId) {
      const updated = { ...currentPlayer, name: clean };
      localPlayerRef.current = updated;
      setPlayers((current) => current.map((player) => player.id === playerId ? updated : player));
      const activeRoom = roomRef.current as LiveKitRoom | null;
      if (activeRoom) {
        const packet = new TextEncoder().encode(JSON.stringify({
          type: "presence",
          player: {
            name: updated.name,
            x: updated.x,
            y: updated.y,
            avatarSeed: updated.avatarSeed,
            avatarUrl: updated.avatarUrl,
            status: updated.status,
          },
        }));
        void activeRoom.localParticipant.publishData(packet, DataPacket_Kind.RELIABLE).catch((error: unknown) => {
          console.warn("[castle] Could not publish updated guest name.", error);
        });
      }
    }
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
    setMessages((current) => [...current, {
      id,
      senderId: localIdRef.current || "guest",
      name: nickname || "vendég",
      text: clean,
      at,
    }].slice(-40));
    setChatText("");
  }, [chatText, nickname, status]);

  const sendDirectMessage = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = directText.trim().replace(/[\x00-\x1F<>]/g, "").slice(0, 180);
    const recipientId = activeConversation?.id || "";
    const activeRoom = roomRef.current as LiveKitRoom | null;
    if (!clean || !recipientId || status !== "connected" || !activeRoom) return;

    const recipient = findLiveKitRecipient(activeRoom, recipientId);
    if (!recipient) {
      pushNotice("Ez a vendég már nincs online. Válassz valakit a jelenlévők közül.", "info");
      return;
    }

    const at = Date.now();
    const id = "dm-" + String(localIdRef.current || "guest") + "-" + recipientId + "-" + at;
    const packet = new TextEncoder().encode(JSON.stringify({
      type: "direct_message",
      id,
      to: recipientId,
      text: clean,
      at,
    }));

    try {
      await activeRoom.localParticipant.publishData(
        packet,
        DataPacket_Kind.RELIABLE,
        [recipient],
      );
      setDirectMessagesByUser((current) => ({
        ...current,
        [recipientId]: [...(current[recipientId] || []), {
          id,
          senderId: localIdRef.current || "guest",
          name: nickname || "vendég",
          text: clean,
          at,
        }].slice(-80),
      }));
      setDirectText("");
    } catch (error) {
      console.warn("[castle] Could not deliver private message.", error);
      pushNotice("A privát üzenetet most nem sikerült elküldeni. Próbáld újra.", "error");
    }
  }, [activeConversation, directText, nickname, status, pushNotice]);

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

  const publishMicrophoneState = useCallback((enabled: boolean) => {
    const playerId = localIdRef.current;
    const currentPlayer = localPlayerRef.current;
    if (playerId && currentPlayer && currentPlayer.id === playerId) {
      const updated = { ...currentPlayer, micEnabled: enabled };
      localPlayerRef.current = updated;
      setPlayers((current) => current.map((player) => player.id === playerId ? updated : player));
    }

    const activeRoom = roomRef.current as LiveKitRoom | null;
    if (activeRoom) {
      const packet = new TextEncoder().encode(JSON.stringify({ type: "microphone", enabled }));
      void activeRoom.localParticipant.publishData(packet, DataPacket_Kind.RELIABLE).catch((error: unknown) => {
        console.warn("[castle] Could not sync microphone state.", error);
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
      publishMicrophoneState(nextEnabled);
      if (nextEnabled) updatePresence("Beszélgetnék");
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
  }, [micEnabled, audioEnabled, status, updatePresence, publishMicrophoneState, pushNotice]);

  const selectPresenceStatus = useCallback(async (nextStatus: PresenceStatus) => {
    // A presence choice describes availability; microphone transmission is a separate control.
    if (nextStatus !== "Beszélgetnék" && micEnabled) {
      const liveRoom = roomRef.current as LiveKitRoom | null;
      if (!liveRoom) {
        pushNotice("A mikrofon állapota most nem ellenőrizhető. Próbáld újra, amikor a kapcsolat helyreáll.", "error");
        return;
      }
      try {
        await liveRoom.localParticipant.setMicrophoneEnabled(false);
        setMicEnabled(false);
        publishMicrophoneState(false);
      } catch {
        pushNotice("A mikrofont nem sikerült kikapcsolni. A jelenléti állapotot nem változtattuk meg.", "error");
        return;
      }
    }

    if (nextStatus === "Beszélgetnék" && !audioEnabled) setAudioOutputEnabled(true);
    if (nextStatus === "Távol vagyok") setAudioOutputEnabled(false);
    updatePresence(nextStatus);
  }, [audioEnabled, micEnabled, setAudioOutputEnabled, updatePresence, publishMicrophoneState, pushNotice]);

  const rename = useCallback(() => {
    setNicknameInput(nickname);
    setPersonalPanelOpen(false);
    setNameModal(true);
  }, [nickname]);

  const logout = useCallback(async () => {
    setPersonalPanelOpen(false);
    try {
      const { error } = await castleSupabase.auth.signOut({ scope: "local" });
      if (error) throw error;
      window.location.replace("/karacsony");
    } catch (error) {
      console.error("[castle] Could not sign out.", error);
      pushNotice("A kilépés most nem sikerült. Próbáld újra.", "error");
    }
  }, [pushNotice]);

  const sortedPlayers = useMemo(() => [...players].sort((a, b) => a.name.localeCompare(b.name, "hu")), [players]);
  const activeConversationPlayer = activeConversation
    ? players.find((player) => player.id === activeConversation.id) || null
    : null;
  const activeConversationName = activeConversationPlayer?.name || activeConversation?.name || "";
  const activeConversationAvatar = activeConversationPlayer?.avatarUrl;
  const activeConversationOnline = Boolean(
    activeConversation &&
    status === "connected" &&
    players.some((player) => player.id === activeConversation.id),
  );

  const zoomBy = useCallback((factor: number) => sceneRef.current?.zoomBy(factor), []);
  const resetView = useCallback(() => sceneRef.current?.resetView(), []);

  return (
    <main className={personalPanelOpen ? "castle-app personal-panel-open" : "castle-app"}>
      <div ref={audioMountRef} className="castle-audio-mount" aria-hidden="true" />
      <header className="castle-topbar">
        <a className="castle-brand" href="/karacsony" aria-label="Vissza a kastély kapujához">
          <span className="castle-brand-signature">
            <img className="castle-brand-logo" src="/img/logo.png" alt="Vállalhatatlan" />
            <small>ONLINE / NODE 07</small>
          </span>
        </a>
        <div className={arrivalMessage ? "castle-breadcrumb arriving" : "castle-breadcrumb"} role="status" aria-live="polite">
          {arrivalMessage ? (
            <strong className="castle-breadcrumb-arrival" key={arrivalMessage}>{arrivalMessage}</strong>
          ) : (
            <>
              <span>A KASTÉLY</span><i>/</i>
              <strong>{currentRoom === "foyer" ? "ELŐCSARNOK" : currentRoom === "ballroom" ? "BÁLTEREM" : currentRoom === "living-room" ? "NAPPALI" : currentRoom === "kitchen" ? "KONYHA" : currentRoom === "attic" ? "PADLÁS" : "TETŐTERASZ"}</strong>
            </>
          )}
        </div>
        <div className="castle-top-meta">
          <span className={"castle-connection-dot " + status} />
          <span>{statusLabel}</span>
          <b>{status === "connected" ? playerCount : status === "loading" ? "…" : "HELYI"}</b>
          <CastleSupportHUD />
          <button
            className="castle-fullscreen-toggle"
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? "Kilépés a teljes képernyőből" : "Teljes képernyő"}
            aria-pressed={isFullscreen}
            title={isFullscreen ? "Kilépés a teljes képernyőből" : "Teljes képernyő"}
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </header>

      <section className="castle-workspace">
        <div className="castle-stage-column">
          <div className="castle-stage-heading">
            <div><span>{currentRoom === "foyer" ? "01 / KÖZÖS TÉR" : currentRoom === "ballroom" ? "02 / ÜVEGHÁZ" : currentRoom === "living-room" ? "03 / LAKÓTÉR" : currentRoom === "kitchen" ? "04 / KONYHA" : currentRoom === "attic" ? "05 / PADLÁS" : "06 / TETŐTERASZ"}</span><h1>{currentRoom === "foyer" ? "Az előcsarnok" : currentRoom === "ballroom" ? "A Bálterem" : currentRoom === "living-room" ? "A Nappali" : currentRoom === "kitchen" ? "A Konyha" : currentRoom === "attic" ? "A Padlás" : "A tetőterasz"}</h1></div>
            <div className="castle-stage-instruction"><span className="castle-keycap">CLICK</span> {currentRoom === "roof-terrace" ? "Kattints a kör alakú kijáratra a visszatéréshez" : currentRoom === "attic" ? (atticPassageUnlocked ? "A kijárat nyitva. Kattints a körablakra a tetőteraszhoz." : "Kattints a gerendán lévő HPS-kijelzőre a körablak kinyitásához.") : "A saját avatarodra kattintva nyílik a személyes vezérlőközpont · a padlóra kattintva mozoghatsz"}</div>
          </div>
          <div className="castle-game-frame">
            <div className="castle-game-topline"><span>LIVE ENVIRONMENT / {currentRoom === "foyer" ? "FOYER_001" : currentRoom === "ballroom" ? "BALLROOM_002" : currentRoom === "living-room" ? "LOUNGE_003" : currentRoom === "kitchen" ? "KITCHEN_004" : currentRoom === "attic" ? "ATTIC_005" : "ROOF_006"}</span><span>{status === "connected" ? "MULTIPLAYER" : "LOCAL PREVIEW"}</span></div>
            <div ref={mountRef} className="castle-phaser-mount" aria-label={currentRoom === "foyer" ? "Izometrikus kastély előcsarnok. Kattintással mozgás, görgővel és két ujjal nagyítás, húzással kameramozgatás." : currentRoom === "ballroom" ? "Üvegtetős Bálterem. Kattintással mozgás, görgővel és két ujjal nagyítás, húzással kameramozgatás." : currentRoom === "living-room" ? "Bohém kastély nappali. Kattintással mozgás, görgővel és két ujjal nagyítás, húzással kameramozgatás." : currentRoom === "kitchen" ? "A kastély közös konyhája, teraszajtókkal és havas kerttel." : currentRoom === "attic" ? "Vállalhatatlan padlása, kör alakú ablakkal és bohém tetőtéri kuckóval." : "Havas tetőterasz, kilátással az éjszakai városra és folyamatos hóeséssel."} />
            <div className="castle-game-coordinates"><span>BUDA / HEGYOLDAL</span><span>NODE ACTIVE</span></div>
          </div>
          <div className="castle-camera-hud" aria-label="Helyszín és gyors fókuszok">
            <div className="castle-camera-toolbar">
              <div className="castle-current-location" aria-label="Jelenlegi helyiség">
                <small>ITT VAGY</small>
                <strong>{currentRoom === "foyer" ? "LOBBY" : currentRoom === "ballroom" ? "BÁLTEREM" : currentRoom === "living-room" ? "NAPPALI" : currentRoom === "kitchen" ? "KONYHA" : currentRoom === "attic" ? "PADLÁS" : "TETŐTERASZ"}</strong>
              </div>
              <nav className="castle-room-tabs" aria-label="Helyiségek">
                {ROOMS.map((room) => (
                  <button
                    className={currentRoom === room.id ? "castle-room-tab active" : "castle-room-tab"}
                    type="button"
                    key={room.id}
                    onClick={() => changeRoom(room.id)}
                    aria-current={currentRoom === room.id ? "page" : undefined}
                    aria-label={`${room.name}, ${roomCounts[room.id]} fő tartózkodik itt`}
                    title={`${room.name} · ${roomCounts[room.id]} fő`}
                    disabled={currentRoom === room.id}
                  >
                    <span>{room.name}</span>
                    <small>{roomCounts[room.id]}</small>
                  </button>
                ))}
              </nav>
            </div>
            {currentRoom === "ballroom" || currentRoom === "attic" || currentRoom === "roof-terrace" ? (
              <CastleMusicRoom
                nickname={nickname}
                audioEnabled={audioEnabled}
                ambienceVolume={ambienceVolume}
                onVolumeChange={setAmbienceVolume}
                onNotice={pushNotice}
              />
            ) : null}
          </div>
        </div>

        {personalPanelOpen ? (
          <aside
            className="castle-personal-panel"
            ref={personalPanelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="false"
            aria-labelledby="castle-personal-title"
          >
            <header className="castle-personal-panel-header">
              <div className="castle-personal-avatar">
                {avatarUrl ? <img src={avatarUrl} alt="" /> : (nickname.trim().charAt(0) || "V").toLocaleUpperCase("hu-HU")}
              </div>
              <div className="castle-personal-panel-identity">
                <small>PERSONAL CONTROL / GUEST ID</small>
                <h2 id="castle-personal-title">{nickname || "vendég"}</h2>
                <p>{presenceStatusLabel(presenceStatus)} <span>·</span> {ROOMS.find((room) => room.id === currentRoom)?.name || "Tetőterasz"}</p>
              </div>
              <button type="button" className="castle-personal-close" onClick={() => setPersonalPanelOpen(false)} aria-label="Személyes vezérlőközpont bezárása">
                <X size={17} />
              </button>
            </header>
            <div className="castle-personal-panel-body">
              <section className="castle-personal-section">
                <div className="castle-personal-section-heading">
                  <div><small>01 / JELENLÉT</small><h3>Most milyen állapotban vagy?</h3></div>
                  <span className="castle-personal-current-status">{presenceStatusLabel(presenceStatus)}</span>
                </div>
                <div className="castle-personal-presence" role="group" aria-label="Jelenléti állapot">
                  <button type="button" aria-pressed={presenceStatus === "Beszélgetnék"} className={presenceStatus === "Beszélgetnék" ? "active" : ""} onClick={() => void selectPresenceStatus("Beszélgetnék")}>
                    <MessageCircle size={16} /><span>Beszélgetnék</span>
                  </button>
                  <button type="button" aria-pressed={presenceStatus === "Csak figyelek"} className={presenceStatus === "Csak figyelek" ? "active" : ""} onClick={() => void selectPresenceStatus("Csak figyelek")}>
                    <Eye size={16} /><span>Nézelődöm</span>
                  </button>
                  <button type="button" aria-pressed={presenceStatus === "Távol vagyok"} className={presenceStatus === "Távol vagyok" ? "active" : ""} onClick={() => void selectPresenceStatus("Távol vagyok")}>
                    <Coffee size={16} /><span>Nincs gépnél</span>
                  </button>
                </div>
                <p className="castle-personal-section-note">A kiválasztott állapot kis jelvényként minden szobában megjelenik az avatarodon.</p>
              </section>

              <section className="castle-personal-section">
                <div className="castle-personal-section-heading">
                  <div><small>02 / HANGKAPCSOLAT</small><h3>Hallás és beszéd</h3></div>
                </div>
                <div className="castle-personal-audio-row">
                  <div className="castle-personal-control-copy">
                    <span className="castle-personal-control-icon"><Volume2 size={17} /></span>
                    <span><strong>Hangkimenet</strong><small>{audioEnabled ? "A kastély hangjai hallhatók" : "Jelenleg minden hang némítva"}</small></span>
                  </div>
                  <button type="button" className={audioEnabled ? "castle-personal-switch active" : "castle-personal-switch"} aria-pressed={audioEnabled} onClick={() => setAudioOutputEnabled(!audioEnabled)} aria-label={audioEnabled ? "Hang kikapcsolása" : "Hang bekapcsolása"}><span /></button>
                </div>
                <div className="castle-personal-audio-row">
                  <div className="castle-personal-control-copy">
                    <span className="castle-personal-control-icon">{micEnabled ? <Mic size={17} /> : <MicOff size={17} />}</span>
                    <span><strong>Mikrofon</strong><small>{micEnabled ? "A közeledben hallanak" : status !== "connected" ? "Élő kapcsolat szükséges" : !audioEnabled ? "Előbb kapcsold be a hangkimenetet" : "Némítva · csak te hallasz"}</small></span>
                  </div>
                  <button
                    type="button"
                    className={micEnabled ? "castle-personal-switch active mic-active" : "castle-personal-switch"}
                    aria-pressed={micEnabled}
                    onClick={() => void toggleMicrophone()}
                    disabled={status !== "connected" || (!audioEnabled && !micEnabled)}
                    aria-label={micEnabled ? "Mikrofon kikapcsolása" : "Mikrofon bekapcsolása"}
                  ><span /></button>
                </div>
                {!audioEnabled ? <p className="castle-personal-inline-hint"><VolumeX size={13} /> A mikrofon bekapcsolása előtt először engedélyezd a hangkimenetet.</p> : null}
                {status !== "connected" ? <p className="castle-personal-inline-hint"><Info size={13} /> A mikrofon a kastélykapcsolat létrejötte után használható.</p> : null}
              </section>

              <section className="castle-personal-section">
                <div className="castle-personal-section-heading">
                  <div><small>03 / HANGERŐ</small><h3>Saját hangkeverő</h3></div>
                  <span className="castle-personal-volume-zone">{soundZoneLabel}</span>
                </div>
                <label className="castle-personal-volume">
                  <span><b><Volume2 size={14} /> Háttérhangok</b><strong>{Math.round(ambienceVolume * 100)}%</strong></span>
                  <input type="range" min="0" max="1" step="0.05" value={ambienceVolume} onChange={(event) => setAmbienceVolume(Number(event.target.value))} aria-label="Háttérhangok hangereje" />
                  <small>Környezeti hangok és a Bálterem közös zenéje.</small>
                </label>
                <label className="castle-personal-volume">
                  <span><b><MessageCircle size={14} /> Beszélgetések</b><strong>{Math.round(voiceVolume * 100)}%</strong></span>
                  <input type="range" min="0" max="1" step="0.05" value={voiceVolume} onChange={(event) => setVoiceVolume(Number(event.target.value))} aria-label="Beszélgetések hangereje" />
                  <small>A közeledben lévő vendégek hangereje.</small>
                </label>
              </section>

              <section className="castle-personal-section castle-personal-profile-section">
                <div className="castle-personal-section-heading">
                  <div><small>04 / PROFIL</small><h3>Karakter és vendégazonosító</h3></div>
                </div>
                <div className="castle-personal-profile-actions">
                  <button type="button" onClick={() => { setAvatarModalOpen(true); setPersonalPanelOpen(false); }}>
                    <Camera size={15} /><span>Avatar módosítása</span>
                  </button>
                  <button type="button" onClick={rename}>
                    <UserRound size={15} /><span>Név módosítása</span>
                  </button>
                  <button type="button" className="logout" onClick={() => void logout()}>
                    <DoorOpen size={15} /><span>Kilépés</span>
                  </button>
                </div>
              </section>
            </div>
            <div className="castle-personal-panel-footer">
              <span><i className={status === "connected" ? "connected" : ""} /> {status === "connected" ? "KASTÉLYKAPCSOLAT ÉL" : status === "loading" ? "KAPCSOLÓDÁS..." : "HELYI MÓD"}</span>
              <button type="button" onClick={() => setPersonalPanelOpen(false)}>KÉSZ</button>
            </div>
          </aside>
        ) : null}

        <button
          className={chatOpen ? "castle-communication-fab active" : "castle-communication-fab"}
          type="button"
          onClick={() => setChatOpen((open) => !open)}
          aria-expanded={chatOpen}
          aria-label={unreadTotalCount > 0 ? `Üzenetek, ${unreadTotalCount} olvasatlan` : "Chat és jelenlévők megnyitása"}
          title="Chat és jelenlévők"
        >
          <MessageCircle size={21} />
          {unreadTotalCount > 0 ? <b>{unreadTotalCount > 9 ? "9+" : unreadTotalCount}</b> : null}
        </button>

        {chatOpen ? (
          <aside className="castle-chat-drawer castle-communication-drawer" aria-label="Kastély kommunikáció">
            <div className="castle-chat-drawer-header">
              <div>
                <small>VÁLLALHATATLAN / NETWORK</small>
                <strong>{communicationTab === "chat" ? "Közös chat" : activeConversation ? activeConversationName : "Jelenlévők"}</strong>
                <span>{communicationTab === "chat"
                  ? `${roomCounts[currentRoom]} fő ebben a szobában · ${playerCount} a kastélyban`
                  : activeConversation
                    ? "PRIVÁT BESZÉLGETÉS · CSAK KETTEN LÁTJÁTOK"
                    : `${playerCount} vendég a kastélyban`}</span>
              </div>
              <button type="button" onClick={() => setChatOpen(false)} aria-label="Kommunikáció bezárása"><X size={17} /></button>
            </div>

            <div className="castle-communication-tabs" role="tablist" aria-label="Kommunikáció">
              <button type="button" role="tab" aria-selected={communicationTab === "chat"} className={communicationTab === "chat" ? "active" : ""} onClick={() => setCommunicationTab("chat")}>
                <MessageCircle size={15} /><span>Közös chat</span>
                {unreadChatCount > 0 ? <b>{unreadChatCount > 9 ? "9+" : unreadChatCount}</b> : null}
              </button>
              <button type="button" role="tab" aria-selected={communicationTab === "people"} className={communicationTab === "people" ? "active" : ""} onClick={() => setCommunicationTab("people")}>
                <Users size={15} /><span>Jelenlévők</span><small>{playerCount}</small>
                {directUnreadCount > 0 ? <b>{directUnreadCount > 9 ? "9+" : directUnreadCount}</b> : null}
              </button>
            </div>

            {communicationTab === "chat" ? (
              <>
                <div className="castle-communication-context">KÖZÖS CSATORNA <span>·</span> {currentRoom === "foyer" ? "LOBBY" : currentRoom === "ballroom" ? "BÁLTEREM" : currentRoom === "living-room" ? "NAPPALI" : currentRoom === "kitchen" ? "KONYHA" : currentRoom === "attic" ? "PADLÁS" : "TETŐTERASZ"}</div>
                <div className="castle-chat-thread" aria-live="polite" aria-relevant="additions">
                  {messages.length === 0 ? (
                    <div className="castle-chat-empty">
                      <MessageCircle size={25} />
                      <strong>Még csend van.</strong>
                      <span>Írd meg az első üzenetet a kastélynak.</span>
                    </div>
                  ) : messages.map((message) => {
                    const sender = players.find((player) => player.id === message.senderId);
                    const ownMessage = message.senderId === localId;
                    return (
                      <div className={ownMessage ? "castle-chat-entry own" : "castle-chat-entry"} key={message.id}>
                        <span className="castle-chat-entry-avatar">
                          {sender?.avatarUrl ? <img src={sender.avatarUrl} alt="" /> : (message.name.trim().charAt(0) || "V").toLocaleUpperCase("hu-HU")}
                        </span>
                        <div className="castle-chat-entry-body">
                          <div className="castle-chat-entry-meta">
                            <strong>{ownMessage ? "Te" : message.name}</strong>
                            <time>{timeLabel(message.at)}</time>
                          </div>
                          <p>{message.text}</p>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={chatMessagesEndRef} />
                </div>
                <form className="castle-chat-composer" onSubmit={sendChat}>
                  <input value={chatText} onChange={(event) => setChatText(event.target.value)} placeholder={status === "connected" ? "Üzenet a kastélynak..." : "Kapcsolódás után írható"} maxLength={180} disabled={status !== "connected"} autoComplete="off" aria-label="Üzenet a közös chatbe" />
                  <button type="submit" disabled={status !== "connected" || !chatText.trim()} aria-label="Üzenet küldése"><Send size={17} /></button>
                </form>
                <div className="castle-chat-drawer-footnote">NYILVÁNOS CSATORNA <span>·</span> MINDENKI LÁTJA</div>
              </>
            ) : (
              <>
                {activeConversation ? (
                  <>
                    <div className="castle-communication-context castle-dm-context">
                      <button type="button" onClick={() => { setActiveConversation(null); setDirectText(""); }} aria-label="Vissza a jelenlévőkhöz">
                        <ArrowLeft size={14} /> <span>JELENLÉVŐK</span>
                      </button>
                      <span>PRIVÁT / CSAK KETTEN LÁTJÁTOK</span>
                    </div>
                    {!activeConversationOnline ? (
                      <div className="castle-dm-offline">A vendég már nincs kapcsolatban. Új üzenetet csak akkor küldhetsz, ha visszatér.</div>
                    ) : null}
                    <div className="castle-chat-thread castle-direct-thread" aria-live="polite" aria-relevant="additions">
                      {(directMessagesByUser[activeConversation.id] || []).length === 0 ? (
                        <div className="castle-chat-empty">
                          <MessageCircle size={25} />
                          <strong>Még nincs üzenet.</strong>
                          <span>Ez a beszélgetés csak kettőtök között látható.</span>
                        </div>
                      ) : (directMessagesByUser[activeConversation.id] || []).map((message) => {
                        const ownMessage = message.senderId === localId;
                        return (
                          <div className={ownMessage ? "castle-chat-entry own" : "castle-chat-entry"} key={message.id}>
                            <span className="castle-chat-entry-avatar">
                              {!ownMessage && activeConversationAvatar
                                ? <img src={activeConversationAvatar} alt="" />
                                : (message.name.trim().charAt(0) || "V").toLocaleUpperCase("hu-HU")}
                            </span>
                            <div className="castle-chat-entry-body">
                              <div className="castle-chat-entry-meta">
                                <strong>{ownMessage ? "Te" : activeConversationName}</strong>
                                <time>{timeLabel(message.at)}</time>
                              </div>
                              <p>{message.text}</p>
                            </div>
                          </div>
                        );
                      })}
                      <div ref={directMessagesEndRef} />
                    </div>
                    <form className="castle-chat-composer" onSubmit={sendDirectMessage}>
                      <input value={directText} onChange={(event) => setDirectText(event.target.value)} placeholder={activeConversationOnline ? "Privát üzenet..." : "A vendég offline"} maxLength={180} disabled={status !== "connected" || !activeConversationOnline} autoComplete="off" aria-label={"Privát üzenet " + activeConversationName + " részére"} />
                      <button type="submit" disabled={status !== "connected" || !activeConversationOnline || !directText.trim()} aria-label="Privát üzenet küldése"><Send size={17} /></button>
                    </form>
                    <div className="castle-chat-drawer-footnote">KÖZVETLEN KAPCSOLAT <span>·</span> CSAK A KÉT BESZÉLGETŐPARTNER KAPJA MEG</div>
                  </>
                ) : (
                  <>
                    <div className="castle-communication-context">JELENLÉT / AZ ÖSSZES HELYISÉGBEN</div>
                    {status !== "connected" ? <div className="castle-list-explainer">A privát üzenetküldéshez élő kastélykapcsolat szükséges.</div> : null}
                    <div className="castle-people-list castle-communication-people">
                      {sortedPlayers.filter((player) => player.id !== localId).map((player) => (
                        <div className="castle-person castle-person-direct" key={player.id} data-user-id={player.id}>
                          <span className={"castle-person-avatar seed-" + player.avatarSeed}>{player.avatarUrl ? <img src={player.avatarUrl} alt="" /> : (player.name.trim().charAt(0) || "V").toLocaleUpperCase("hu-HU")}</span>
                          <span>
                            <strong>{player.name}</strong>
                            <small>{ROOMS.find((room) => room.id === player.room)?.name || (player.room === "roof-terrace" ? "Tetőterasz" : "Kastély")} · {presenceStatusLabel(player.status)}</small>
                          </span>
                          {unreadDirectByUser[player.id] ? <b className="castle-person-unread">{unreadDirectByUser[player.id] > 9 ? "9+" : unreadDirectByUser[player.id]}</b> : null}
                          <i />
                          <button type="button" className="castle-person-message" onClick={() => {
                            setActiveConversation({ id: player.id, name: player.name });
                            setDirectText("");
                            setUnreadDirectByUser((current) => {
                              if (!current[player.id]) return current;
                              const next = { ...current };
                              delete next[player.id];
                              return next;
                            });
                          }} aria-label={"Privát üzenet küldése: " + player.name} title={"Privát üzenet: " + player.name}>
                            <MessageCircle size={15} />
                          </button>
                        </div>
                      ))}
                      {sortedPlayers.every((player) => player.id === localId) ? <p className="castle-empty">Most nincs másik vendég a kastélyban.</p> : null}
                    </div>
                    <div className="castle-chat-drawer-footnote">VÁLASSZ KI EGY VENDÉGET <span>·</span> PRIVÁT BESZÉLGETÉS INDÍTÁSÁHOZ</div>
                  </>
                )}
              </>
            )}
          </aside>
        ) : null}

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

      {avatarModalOpen ? (
        <div className="castle-modal-backdrop castle-avatar-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !avatarUploading) { setAvatarActionsOpen(false); setAvatarModalOpen(false); } }}>
          <section className="castle-avatar-modal" role="dialog" aria-modal="true" aria-labelledby="castle-avatar-title">
            <button className="castle-modal-close" type="button" onClick={() => { setAvatarActionsOpen(false); setAvatarModalOpen(false); }} disabled={avatarUploading} aria-label="Karakterablak bezárása"><X size={17} /></button>
            <div className="castle-modal-kicker">GUEST ID / PROFILE</div>

            <div className="castle-avatar-identity">
              <input ref={avatarFileRef} className="castle-avatar-file-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarFileChange} />
              <button
                className="castle-avatar-modal-preview"
                type="button"
                onClick={() => setAvatarActionsOpen((open) => !open)}
                disabled={avatarUploading}
                aria-label="Profilkép feltöltése vagy eltávolítása"
                aria-expanded={avatarActionsOpen}
                aria-controls="castle-avatar-actions"
              >
                {avatarPreview || avatarUrl ? <img src={avatarPreview || avatarUrl} alt="" /> : <UserRound size={39} strokeWidth={1.2} />}
                <span className="castle-avatar-preview-edit"><Camera size={15} /></span>
              </button>
              {avatarActionsOpen ? (
                <div className="castle-avatar-action-menu" id="castle-avatar-actions">
                  <button type="button" onClick={() => { setAvatarActionsOpen(false); avatarFileRef.current?.click(); }} disabled={avatarUploading}>
                    <UploadCloud size={15} /> PROFILKÉP FELTÖLTÉSE
                  </button>
                  {avatarUrl ? (
                    <button type="button" onClick={() => { setAvatarActionsOpen(false); void removeAvatar(); }} disabled={avatarUploading}>
                      <Trash2 size={15} /> PROFILKÉP ELTÁVOLÍTÁSA
                    </button>
                  ) : null}
                </div>
              ) : null}
              <small className="castle-avatar-hint">Kattints az avatárra a profilkép kezeléséhez.</small>
            </div>

            <h2 id="castle-avatar-title">A te avatarod</h2>
            <p>Tölts fel egy profilképet. Ez jelenik meg a kastélyban, a neveddel együtt.</p>

            <button
              className="castle-character-save-button"
              type="button"
              onClick={() => {
                setAvatarActionsOpen(false);
                setAvatarModalOpen(false);
                pushNotice("Avatarod beállítva.", "success");
              }}
            >
              <CheckCircle2 size={17} /> KÉSZ
            </button>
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
