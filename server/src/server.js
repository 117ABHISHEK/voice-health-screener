import express from "express";
import cors from "cors";
import http from "http";
import { WebSocketServer } from "ws";

import { config } from "./config/env.js";
import { setupCallWebSocket } from "./websocket/callHandler.js";

const app = express();

app.use(
  cors({
    origin: config.clientUrl,
  })
);

app.use(express.json());

/*
|--------------------------------------------------------------------------
| Health Check
|--------------------------------------------------------------------------
*/

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    service: "voice-health-screener-server",
    message: "Server is running",
  });
});

/*
|--------------------------------------------------------------------------
| HTTP Server
|--------------------------------------------------------------------------
*/

const server = http.createServer(app);

/*
|--------------------------------------------------------------------------
| WebSocket Server
|--------------------------------------------------------------------------
*/

const wss = new WebSocketServer({
  server,
});

setupCallWebSocket(wss);

/*
|--------------------------------------------------------------------------
| Start Server
|--------------------------------------------------------------------------
*/

server.listen(config.port, () => {
  console.log("");
  console.log("======================================");
  console.log("     VOICE HEALTH SCREENER SERVER");
  console.log("======================================");
  console.log(`HTTP      → http://localhost:${config.port}`);
  console.log(`WebSocket → ws://localhost:${config.port}`);
  console.log(`Client    → ${config.clientUrl}`);
  console.log("======================================");
  console.log("");
});