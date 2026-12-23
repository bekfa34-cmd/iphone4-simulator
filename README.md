# iPhone 4 Simulator

Old-iPhone (3GS/4 era) camera look in the browser: bloom on bright light, auto-exposure pumping, motion smear, crushed shadows with chroma blotches, heavy compression. Ten looks, Frutiger Aero UI. Live webcam, photos, video, camera roll, recording. Everything runs on-device.

## Install on your phone
Open the GitHub Pages link (repo "About" sidebar) in Safari/Chrome, then **Share → Add to Home Screen**. It works offline after the first load.

## Run locally
`python3 -m http.server` in this folder, open http://localhost:8000. Camera needs https or localhost.

`index.html` is the app, `render.js` is the camera (WebGL2: lens, sensor, image processor, compression). No build step.
