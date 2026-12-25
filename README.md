# Vault Drop

Send files straight from one device to another in the browser. No account, and nothing is stored on a server.

## How it works

- **Finding each other.** Devices with the same public IP address see each other in a list. Any two devices can also connect with a 6-character code, a link or a QR code.
- **Moving files.** Files go directly between the browsers over WebRTC. If a direct link is not possible, encrypted data is relayed through the server without being stored.
- **Encryption.** Each session makes new ECDH keys in both browsers and derives an AES-256-GCM key from them. The server only passes on public keys. Comparing the security number on both screens helps confirm you reached the right device.
- **Interruptions.** Transfers resume after a dropped connection. A session also survives a page reload or a server restart; a file is sent again from the start if the receiver reloads.

## Run it

Needs Node.js 20.9 or newer.

```bash
npm install
npm run dev     # development, http://localhost:3000
npm test        # server and transfer tests
npm run build && npm start
```

Encryption needs a secure page, so other devices must open the app over `https://` (`localhost` is the only exception). There are no environment variables to set.

## Hosting

Run it as **one Node.js process**: rooms are kept in memory, so serverless platforms and multiple instances will not work. Inbound WebSockets are not needed; signaling uses HTTP long polling, held for up to 20 seconds.

On Hostinger: *Add website → Web app → Import Git repository*, with the Next.js preset. Every push to `main` redeploys. `vercel.json` turns off automatic Vercel deployments for the reason above.

`GET /api/health` reports status and the number of connected clients.

## Layout

| Path | Purpose |
| --- | --- |
| `src/server/hub.js` | Rooms, invites, device list and message delivery |
| `src/app/api/` | HTTP endpoints for the hub |
| `src/lib/signaling-client.js` | Browser side of the long-polling channel |
| `src/lib/peer-session.js` | Connection, encryption and file transfer |
| `src/lib/app-store.js` | App state and actions |
| `src/components/` | Interface |
