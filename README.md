# Milina Photo Booth 1.2

Open the same Milina homepage on two devices. One person taps **Invite partner → Copy code** and sends the eight digits privately. The other taps **Join with code**, enters the number and taps **Join booth**. Keep any leading zeros. No sign-in or invitation URL is needed.

## Try the new filters and stickers

**Each person chooses their own filter.** Turn on the camera and choose from Bunny ears, Cat ears, Bear ears, Berry hat, Pink bow, Tiara, Star cap and Daisies in **My filter**. Choose **No filter** to take it off.

- **Auto** follows one face in each camera. Leave space above your head. The first use loads the tracking files from your deployment. The accessory stays centered until the camera can locate a face.
- For a closer fit, tap **Adjust** and change Size or Height. To set the position yourself, choose **Manual**, then drag the accessory on your own camera. You can also use the arrow keys, Size and Tilt. Choose **Auto** to follow your face again.
- The live preview uses each browser's own tracker, so small differences in positioning can appear. The finished print uses the position captured on each person's device. Changing a filter after capture affects the next pose or retake. It leaves earlier photos intact.
- If your camera is working but face tracking is slow, blocked or unavailable, switch to **Manual**. Filters start off each time you load the page.

**The host edits the shared print.** In **Your print**, choose the photo size first. Tap **Customize** beside **Stickers** before or after the shots.

1. Start from **Sweet**, **Picnic** or **Dreamy**, or tap **Clear all** to start fresh. Choosing a preset replaces the current sticker layout. Undo brings it back.
2. Choose any of 12 stickers, then drag it to a spot on the print. Tap it again to resize, rotate or remove it. Use the zoom button on narrow prints for finer adjustments. You can place up to 20 stickers.
3. **Apply stickers** shares the layout with your partner. The close button discards unsaved edits. The switch hides the stickers and dots while preserving the layout. Wait until you both see the finished design before downloading.
4. Each person can download a PNG. The host can change the frame color, caption and stickers again without reshooting. If you change print sizes before shooting, review the positions in the new shape.

The sticker designs include a heart, ribbon, teddy bear, bunny, blossom, cherries, sparkle, star, moon, cloud, love letter and butterfly.

## Update your existing Vercel project

1. Save any photos you want to keep before upgrading. Finish the old room first. Both people need to reload the updated page before you create a fresh code.
2. Back up your current project. Extract the ZIP and open the inner `photo-booth-online` folder. Copy its contents into the root of your existing repository, where your current `package.json` is. Replace the matching files, including `package-lock.json` and `next.config.ts`. Include the entire `public` folder with `face-worker.js`, `looks` and `vision` (including the WASM and TFLite files). Keep your own `.git`, `.vercel` and `.env.local`. Avoid nesting the project inside another `photo-booth-online` folder.
3. Use Node.js 22.13+ or 24. From that folder in VS Code, run the commands below. You can skip creating a new Next.js project.

```powershell
npm ci
npm run build
```

4. Commit the changed source, new files and lockfile. Push to the production branch already connected to Vercel. If you deploy manually, run `npx vercel --prod` from the linked project. Use the Next.js preset with server functions. You can keep your existing database, collection and Vercel project.
5. Wait for the production deployment to finish. Both of you should reload the same HTTPS homepage. Check that **My filter** appears under the camera. Generate a fresh code and try a photo together.

Filters and stickers require no new API keys, database migrations or additional services. Keep the three existing Production variables. Leave the optional relay settings blank on the first try. If you previously shared your Atlas password, rotate it, update the URI wherever it is used and redeploy. Never paste a real credential into a source file or commit it to Git.

| Vercel variable | Value |
| --- | --- |
| `MONGODB_URI` | The complete Atlas connection string with the correct, URL-encoded password |
| `MONGODB_DATABASE` | `photobooth` |
| `MONGODB_COLLECTION` | `milina` |

Keep the three values server-side. Use a dedicated Atlas user with read/write and index creation rights for this database. Allow your deployment to connect in Atlas Network Access. The booth creates its expiry index automatically. No migration or database reset is needed.

## Take photos together

- The host chooses a print size, timer, color, caption and stickers. Tap **Preview** to check the layout.
- Invite one partner with the eight digits. Both people tap **Turn on camera** and allow access. No microphone permission is requested. Use **Mirror** to check the pose.
- The guest taps **I’m ready**. The host taps **Take photos**. Keep both tabs visible and pose for the countdown on your own device.
- Both devices capture their own higher-resolution stills at the scheduled time. The preview quality setting does not shrink these captures. The shutter timing depends on the device, clock estimate and connection.
- The host can retake an individual pose. Each of you should tap **Download** before starting a new set or ending the room. **End booth** closes it for both people.

| Print | Paired poses | PNG at 300 dpi |
| --- | ---: | ---: |
| 2 × 6 inch strip | 4 | 600 × 1800 px |
| 4 × 6 inch print | 3 | 1200 × 1800 px |
| 2 × 2 inch square | 1 | 600 × 600 px |

The prints use the date in Philippine time.

## If the partner camera is delayed

Look at the badge on the partner's picture. Tap it to retry video without leaving your room. Keep the tab visible. If you switched networks or came back from another app, try that button first.

| Badge | Meaning |
| --- | --- |
| **Live** | WebRTC video. The booth asks the browser to send up to 20 fps at a maximum of 650 kbps, with a target long side of 640 px. The browser adapts to available bandwidth. |
| **Fast preview** | When WebRTC cannot connect, a paired WebSocket sends small encrypted frames up to about 12 times a second. It skips backlogged frames. |
| **Snapshots** | The booth exchanges the newest encrypted preview over HTTP. A cycle targets 220 ms, with one request at a time. Slower connections take longer. |

The app tries WebRTC again after failures. The faster backup uses Vercel's WebSocket support with Fluid compute. Both sockets must reach the same running function instance. If they cannot pair, snapshots continue automatically. Local Next.js development uses WebRTC and snapshots. Set `BOOTH_WEBSOCKETS=0` before building to disable the WebSocket path. By default the app uses Google's public STUN server for WebRTC. You can configure `NEXT_PUBLIC_STUN_URL` before building.

### Optional TURN relay for different networks

If you often see **Snapshots** or **Fast preview** when one of you is on mobile data, a TURN relay can help maintain WebRTC video through restrictive networks. The app supports either option below. No relay account or paid service is configured in the ZIP. Check your provider's pricing and usage limits before enabling it.

1. In [Cloudflare Realtime TURN](https://developers.cloudflare.com/realtime/turn/generate-credentials/), create a TURN key. Keep the key secret private.
2. Under your Vercel project's **Settings → Environment Variables**, add `CLOUDFLARE_TURN_KEY_ID` for the key ID and `CLOUDFLARE_TURN_API_TOKEN` for the TURN key secret. Use the TURN key secret as the bearer token. Select **Production** and redeploy.
3. Reload both devices and start a new room. The app can now request temporary relay credentials after the guest joins. The **Live** badge covers both direct and relayed WebRTC.

For an existing coturn server in shared-secret mode, set `TURN_URLS` and `TURN_SHARED_SECRET` as shown in `.env.example`. Use your server's real addresses and secret. Never give these secrets a `NEXT_PUBLIC_` prefix.

## Room access and storage

- Keep the code private. The first guest claims the second seat. If an unexpected person joins, end the room and generate a new code. A room expires two hours after creation. Return to the same browser tab to resume if session storage is available. Closing the tab can lose your seat.
- Browsers use fresh per-room device keys to encrypt stills, signaling and fallback images. The server coordinates the public keys. Direct video can expose network addresses to the other participant. Settings, including the caption and print sticker positions, are visible to the server.
- MongoDB holds room data, the latest encrypted HTTP previews and temporary encrypted stills. WebSocket frames are forwarded without a frame history. Ending the booth requests deletion. Expired records are removed in the background by MongoDB's TTL index.
- This is a personal-use project. Anyone who can open a public deployment can create rooms and use configured resources. The app has per-instance limits. Monitor Vercel, database and TURN usage. Consider platform-level access controls and rate limits before promoting a public deployment.

## Troubleshooting

| Problem | Try this |
| --- | --- |
| No **Join with code** button | Check that both browsers show the new production deployment and reload. |
| Invalid or used code | Check all eight digits and the website address. For a claimed seat, return to the original tab or make a new booth. |
| Camera blocked | Use HTTPS or localhost, allow camera permission and close other camera apps. Try a full browser outside your chat app. |
| An invite fails with a DB message | Check the indicated Atlas setting, user permissions and Production variables. Redeploy after changing variables. |
| A pose is missing | Keep both tabs open, reconnect both cameras and retake that numbered pose. |

## Local development and checks

After `npm ci`, run `npm run dev` and open [localhost](http://localhost:3000) in two separate browsers or a private window. Leaving the database URI empty uses temporary in-memory rooms on one development server. Restarting clears them. For a local Atlas test, copy `.env.example` to `.env.local` and use a test database. The Vercel deployment requires MongoDB.

Run these checks in the project folder. Stop the dev server before the production build.

```powershell
npm run lint
npm run typecheck
npm run build
```

For the local integration tests, use the dev server or start a production build in a separate terminal with `$env:BOOTH_MEMORY="1"` and `npm run start`. Leave `MONGODB_URI` empty for in-memory tests. Tests default to `http://127.0.0.1:3000`. Set `BOOTH_URL` to change the local port.

```powershell
npx playwright install chromium
npm run test:api
npm run test:e2e
```

The browser tests use separate Chromium sessions with simulated cameras. They check the code flow, live frame decoding, camera restart, fallback capture, retakes manual filter fallback, sticker synchronization and matching PNG downloads. The TURN provider test uses a simulated provider response.


## How the filter rendering works

- The browser runs one background worker for both cameras, with a single detection in flight. It samples small versions of the visible crop only while automatic placement is active. Your deployment serves the model, runtime and artwork. The worker has a same-origin network policy. The app never stores eye coordinates or sends them to the partner.
- WebRTC retains its original video path. Encrypted signaling carries the accessory selection and adjustments, and each device draws the overlay locally. Direct video still contains the original camera pixels. Accessories should never be used to obscure personal information. Fallback snapshots and final photos include the artwork before encryption.
- `lib/looks.ts` describes the illustrations in `public/looks`. `lib/filters.ts` handles placement and painting. `lib/face-tracking.ts` and `public/face-worker.js` run face detection. `lib/stickers.ts` contains the print presets. `lib/print-stickers.ts` draws the sticker illustrations. The host can preview the print with the original mascots before taking a photo.
- The bundled runtime files are from [MediaPipe Tasks Vision 1.5.0](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/1.5.0). Keep the license and third-party notices in `public/vision`. The bundled `detector.tflite` is Google's [BlazeFace short-range model, float16 version 1](https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite). See the [Face Detector guide](https://ai.google.dev/edge/mediapipe/solutions/vision/face_detector/web_js).
