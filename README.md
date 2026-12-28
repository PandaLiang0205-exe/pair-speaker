# Tincan

Play one device's sound on another. Use an iPad as a speaker for your PC, for example. Both devices just open the page in a browser, so there's no app to install.

## How to use it

1. **On the device making the sound (a computer):** open the page in Chrome or Edge, click **Get a code**, then **Start and get a code**. When the browser asks what to share, pick **Entire screen** and turn on **Share system audio**. Only the sound is sent, not your screen.
2. **On the device you want to hear it from (phone, tablet, another computer):** open the page, tap **Enter a code** and type the 6 digits. You can also scan the QR code with the camera.
3. Tap **Connect**. Use the **Boost** slider to go up to 600%. A limiter keeps loud parts from clipping.

## How it works

- The code is the sender's ID on the public [PeerJS](https://peerjs.com/) server. That server only introduces the two devices to each other.
- The audio goes straight between the devices over WebRTC, as stereo Opus at up to 256 kbps.
- It works best with both devices on the same Wi-Fi. Some networks (office networks, mobile data behind strict NAT) block direct connections, and Tincan doesn't run a TURN relay to get around that.

## Limits

- Only Chrome and Edge on a computer can share system audio. On a Mac they can only share a single tab's sound.
- Safari on iPhone and iPad can play sound but can't send it.
- Keep the page open on the device that's playing. If you switch apps or lock the screen, playback may stop. Tap **Tap to resume** when you come back.

## Running it locally

It's a static site, so any static file server works. Sharing audio needs a secure context, so use `localhost` or HTTPS.

## Third-party code

- `vendor/peerjs.min.js`: PeerJS 1.5.4 (MIT)
- `vendor/qrcode.js`: qrcode-generator 1.4.4 (MIT)
- `fonts/bricolage-latin.woff2`: Bricolage Grotesque (SIL OFL 1.1)
- `fonts/plex-mono-digits.woff2`: IBM Plex Mono, digits only (SIL OFL 1.1)
