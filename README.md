# Milina Photo Booth

A two-person photo booth built with Next.js App Router, React, TypeScript and MongoDB. Both people see the same left/right order, pose to one countdown and can download the finished PNG. No login, payment, microphone or third-party photo service is required.

## 1. Run it on your computer

This is the **complete project**. Extract the ZIP and open the folder containing `package.json` in VS Code. Keep your old starter folder as a backup. You can use this project directly without running `create-next-app` again.

Use Node.js 22.13+ or Node.js 24. In the VS Code terminal on Windows, run

```powershell
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). You can test the interface immediately. In development, leaving the MongoDB URI empty keeps rooms in memory on one server. Restarting that server clears those rooms.

For a local two-person test, create an invite and open it in a **second browser or private window** on the same computer. Some webcams only let one app use the camera at a time. For two phones or different cities, use the deployed HTTPS link below. A localhost link only points to the device opening it.

## 2. Configure MongoDB Atlas

**Change the database password you shared before using the cluster.** Use a unique random password, update any existing app using the old login and keep credentials out of Git. A dedicated user with read/write access just to the `photobooth` database is a good fit. The app creates a TTL index on first use.

1. In Atlas, open Database Access and edit your database user. Save the new password.
2. Get your connection string from Connect → Drivers → Node.js. Replace the password placeholder with your **new** password. Percent-encode special characters in the username and password. Keep the host and other options Atlas gives you.
3. In Network Access, authorize your own development IP for local tests and the outbound network of the deployed app. A local allowlist entry alone does not authorize Vercel. Prefer a restricted address range or fixed egress if available. Avoid opening your database to the entire internet.
4. To use Atlas locally, stop the dev server. In PowerShell, run `Copy-Item .env.example .env.local` once. Edit `.env.local` in VS Code, save, then run `npm run dev` again.

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | Your complete Atlas connection string with the new password |
| `MONGODB_DATABASE` | `photobooth` |
| `MONGODB_COLLECTION` | `milina` |

Use the variable names exactly. Keep them server-side. Never prefix any of these three names with `NEXT_PUBLIC_`. Only `.env.example` belongs in Git. No real credential is included in the ZIP.

## 3. Publish on Vercel

1. Push the extracted project to your own Git repository. Keep `package.json` at the repository root or select the folder that contains it as the Vercel root directory.
2. In Vercel, choose Add New → Project and import the repository. Choose Next.js and keep the default build settings. Use a supported Node.js 22 or 24 runtime.
3. Under Environment Variables, enter all three names and values from the table for Production. Use separate test credentials for preview deployments if you enable them. Deploy. If you add or change the variables later, redeploy.
4. Open the production HTTPS URL. Click **Invite partner** to confirm MongoDB is reachable. Send the link from that dialog privately. Sharing just the homepage would open two different booths.

You can also link this directory with `npx vercel link`, set the three variables in the Vercel dashboard, then run `npx vercel --prod`. Use server functions with this app. Static export cannot run the room API.

## 4. Take your pictures

1. Choose a size, frame color, stickers, short caption and 3, 5 or 10 second timer. **Preview** shows the layout with sample mascots.
2. Tap **Invite partner**, copy the full link and send it privately. Keep your tab open. Your partner taps **Join booth** on their own device.
3. Both tap **Turn on camera** and allow access. Use **Mirror** to check your pose. Your half of the live view shows the crop that will be saved. Your partner taps **I’m ready**.
4. The host taps **Take photos**. Keep both tabs visible. After a short setup delay, there is a countdown before each pose. You can change poses between flashes.
5. On the result screen, choose a numbered **Retake** to replace just one pose. Both cameras must stay on and the guest must be ready. The host can still adjust color, caption and stickers.
6. Each person taps **Download** before the host starts a new set or either person ends the room. **End booth** clears the shared session for both people. Downloaded files stay on your devices.

| Print | Paired poses | PNG dimensions |
| --- | ---: | ---: |
| 2 × 6 inch strip | 4 | 600 × 1800 px |
| 4 × 6 inch print | 3 | 1200 × 1800 px |
| 2 × 2 inch square | 1 | 600 × 600 px |

All PNGs have 300 dpi metadata. The date uses Philippine time so both prints show the same day even across time zones. For a physical print, choose the matching paper size at 100% scale.

## How the room works

- MongoDB coordinates the two devices and holds temporary encrypted images. A server clock schedules each pose. Both phones capture their own stills, even if the preview is slow. Timing is approximate and depends on the browser and network.
- The app tries WebRTC for direct camera video while both cameras are on. It uses Google's public STUN server by default. Set `NEXT_PUBLIC_STUN_URL` to a different STUN URL or an empty string before building to change that choice. A direct connection can reveal network addresses to the other participant.
- If direct video is blocked, the server relays small encrypted still previews. Expect lower frame rates in this mode. Each final photo still comes from the local camera. Keeping the booth open generates function requests, database usage and bandwidth, so check your hosting plan limits.
- The first guest to join claims the second seat. Treat the full invite as a private key. Room credentials are kept in session storage when available. Reloading the same tab normally restores your room with the camera off. A new device cannot reuse a claimed invite.
- The browser encrypts stills, relay previews and WebRTC signaling with AES-GCM. The image key is in the invite fragment and stays out of API requests. Room settings including the caption, timestamps and connection status are readable by the server. Never put a secret in a caption.
- Access expires two hours after creation. A TTL index removes expired documents in the background, which can take longer. Ending a booth explicitly requests deletion. Closing a tab by itself leaves the room until expiry.
- This project is for personal use. Anyone who knows the website URL can create their own room. API limits apply per server process. If you promote the site publicly, set platform-wide rate limits and usage alerts first.

## Troubleshooting

| Issue | What to do |
| --- | --- |
| Camera blocked | Use HTTPS or localhost and allow camera permission in site settings. Try Safari or Chrome outside an in-app browser. Close other apps using the camera. |
| Invite is unavailable | Confirm the URI and permissions, Atlas network access, and Vercel environment scope. Redeploy after changing variables. |
| Partner cannot rejoin | Return to the original browser tab. If it was closed or the link was claimed elsewhere, start a new room. |
| One pose is missing | Keep both tabs visible, reconnect both cameras and use the numbered retake. If needed, save other prints before resetting. |
| The preview looks choppy | The fallback is active. Stay on the page and pose for the countdown. |
| Timer or size is locked | Only the host can set them. Start a new set to change them after a capture. |

## Checks for developers

With dependencies installed, run

```powershell
npm run lint
npm run typecheck
npm run build
```

For the included tests, run the local server in another terminal. The API tests create and remove temporary test rooms. The browser test uses two separate Chromium contexts with simulated cameras, disables WebRTC and checks both downloaded PNGs before and after a retake.

```powershell
npx playwright install chromium
npm run test:api
npm run test:e2e
```

The tests default to `http://127.0.0.1:3000`. Set `BOOTH_URL` if using another local port. For a local production-mode test without Atlas, set `$env:BOOTH_MEMORY="1"` before `npm run start` after building. Vercel always requires MongoDB.

## Project map

- `app/page.tsx`, `components/` and `app/globals.css` contain the booth and controls.
- `lib/session.ts` handles synchronization, camera state, capture and retries.
- `lib/live.ts`, `lib/client.ts` and `lib/camera.ts` handle previews, requests, encryption and camera access.
- `app/api/booth/route.ts` and `lib/server/` implement room operations and storage.
- `lib/print.ts`, `lib/print-stickers.ts` and `lib/print-png.ts` draw the print, decorations and export.
- `public/mascots.webp` contains the original illustrated camera placeholders. Fonts are served locally from the Fontsource packages.

## Setup references

[Atlas database users](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/) · [Atlas IP access](https://www.mongodb.com/docs/atlas/security/ip-access-list/) · [MongoDB TTL indexes](https://www.mongodb.com/docs/manual/core/index-ttl/) · [Vercel environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables) · [Browser camera access](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
