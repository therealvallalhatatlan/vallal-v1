import { defineRoom, defineServer } from "colyseus";
import { FoyerRoom } from "./rooms/FoyerRoom.js";

const server = defineServer({
  rooms: {
    castle_foyer: defineRoom(FoyerRoom),
  },
  express: (app) => {
    app.get("/health", (_request, response) => {
      response.json({ ok: true, service: "vallalhatatlan-castle-server" });
    });
  },
});

export default server;
